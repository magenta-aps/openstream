# Hunt bugs in the content-engine, one domain and one bug at a time

A disciplined, human-in-the-loop bug hunt for the content-engine editor
(`frontend/src/assets/pages/content-engine/`). The content-engine is a large,
UI-driven, framework-less editor with **no automated tests**, so every finding
is verified by hand. Work **one domain at a time** and **one bug at a time** to
keep token use low and each fix independently testable.

## Before you start — locate the code

```bash
ls frontend/src/assets/pages/content-engine/modules
```

If that path is missing, find it from the repo root before continuing:

```bash
find . -type d -name content-engine -not -path "*/node_modules/*" 2>/dev/null
```

The editor spans three layers — check all of them when hunting:

- **Entry point:** `frontend/src/assets/pages/content-engine/main.js` — the
  initializer. It registers the render hooks, branches on editor mode
  (`edit` / `template_editor` / `suborg_templates` / `slideshow-player`), and
  calls every `init*` function in order (and dynamically imports collab). Bugs in
  **wiring, init order, mode gating, or a missing/duplicated `init`** live here
  and affect the whole editor — always check it when a feature "never runs",
  runs twice, or behaves differently across modes.
- **Logic:** `frontend/src/assets/pages/content-engine/modules/` (all module paths below are here).
- **Markup:** `frontend/src/components/base/content-engine/*.hbs` — the Handlebars
  templates that define the DOM the JS queries (e.g. `top-menu.hbs`,
  `slide-canvas.hbs`, `sidebar-content.hbs`, and per-element toolbars under
  `element-type-toolbars/`). Many bugs are a mismatch between JS and template:
  an `id`/`data-*`/class the JS expects but the template renamed or dropped, a
  control rendered in the wrong container, or a missing element.
- **Styles:** `frontend/src/assets/pages/content-engine/style.scss` — CSS context
  matters (e.g. `overflow`, stacking/`z-index`, positioning can hide or clip
  what the JS creates).

---

## Architecture facts & known non-bugs (read this first)

A previous hunt burned time on dead ends these facts rule out. Read them before
flagging anything that touches IDs, undo, the collab merge, or toolbars.

### IDs are UUIDs (per client) — collisions are not a bug
- `store.newElementId()` / `store.newSlideId()` return `crypto.randomUUID()`
  (with `getRandomValues`, then `Math.random`, fallbacks for non-secure-context
  HTTP). Every client mints its own UUIDs, so two collaborators creating
  elements at the same time **cannot** collide. Don't flag "concurrent inserts
  share an id."
- `slideIdCounter` / `elementIdCounter` + `syncIdCountersFromSlides()` are
  **legacy**, kept only to tolerate reading pre-collab numeric-id data. With UUID
  ids `Number(id)` is `NaN`, so those counters can go `NaN` — harmless, because
  nothing mints from them anymore. Not a bug.

### The editor is ALWAYS collaborative
- All three edit modes (`edit`, `template_editor`, `suborg_templates`) boot
  through `initCollabEditing` / `initCollabTemplateEditing`. There is no
  non-collab editing path.
- So `pushCurrentSlideState()` (the per-slide `undoStack`/`redoStack` snapshots)
  **always no-ops** in the editor — undo/redo is backed by `Y.UndoManager`
  (`collabUndo.js`). Don't flag "pushes a redundant undo snapshot before a guard
  returns" / undo-stack pollution: those stacks are dead in collab.

### Collab merge & sync model
- **Local→Y** is debounced (`LOCAL_DEBOUNCE_MS`) and reconciles the store into
  the doc; **Y→Local** applies remote changes in place (identity-preserved by
  id). Awareness-only locks (one writer per element, auto-release on disconnect)
  make element edits conflict-free.
- **Slide order rides a per-slide `position` field, not Y.Array order** — a
  reorder updates that scalar so a slide's Y.Map is never recreated (preserving a
  collaborator's in-flight element edits). `materializeYDoc` sorts by `position`
  and this MUST match the server's `slidesDoc.js` sort.
- The mid-debounce flush pushes only the **local delta** (a 3-way merge vs a
  `lastSynced` base), not the whole store. Don't "simplify" it back to a
  whole-store push — that reverts a collaborator's concurrent edit.

### Reproducing collab live-edits by hand
- A drag/resize commits geometry to the store **only on mouse-up**
  (`commitGridGeometry`) — it does NOT keep the debounce window open. To hold a
  debounce open for a race repro, **type in a tiptap text element** (its
  `update`/`transaction` handlers write the store on every keystroke). For a
  sequential two-window repro, temporarily bump `LOCAL_DEBOUNCE_MS` (and revert
  before committing).

### Persistent elements render on every slide
- A persistent element lives on ONE slide in `store.slides` but renders onto
  **every** slide's canvas (`renderPersistentAndUnpinnedElements`, node id
  `el-<id>`). In editor mode only the current slide's canvas is in the DOM.
  "Unpinned" elements also render on their origin slide.
- `loadSlide` **never removes orphan nodes**, and `prepareGridContainer` only
  clears `.slide-element:not(.is-persistent)` (a full `innerHTML` wipe happens
  only on `forceCompleteReload`). So removing/relocating an element needs an
  explicit `getElementById("el-"+id)?.remove()` — this was the root of the
  persistent-element ghost bugs.

### `pointer-events: none` gates right-click / selection
- Both collab-locked elements and `isSelectionBlocked` elements get
  `pointer-events: none`, so they are not right-clickable or selectable. That
  rules out a whole class of "the context menu acts on a locked/blocked element"
  findings — the event never reaches the node.

### `window.selectedElementForUpdate` is polymorphic
- `elementSelector.selectElement` (and `elementTypeConverter`) set it to a
  `{ element, container }` object, but `frontendSlideTypeModal` and the
  dynamic-element converter path set it to a **raw DOM node**. Code that calls
  `.querySelector(...)` on it only works in the DOM-node form, and `.element`
  only exists in the object form — check which shape a path produces before
  assuming a bug (a tempting-but-wrong iframe finding came from this).

### Toolbar sync is registry-driven and can drift from markup
- Per-type toolbar setup runs on selection via `getElementToolbarSetup(type)` /
  `ELEMENT_TOOLBAR_HANDLERS[type].setup`. When a toolbar's controls don't reflect
  the selected element, suspect **JS ↔ `.hbs` selector drift** (a renamed
  `id`/`name`/`title`) before logic. Title-based selectors (`[title="..."]`)
  also silently break under translation.

### Accepted non-bugs (don't re-flag)
- Template **rename** doesn't propagate live to collaborators — accepted
  tradeoff.
- Monaco is **bundled** (not a CDN), so the HTML element's textarea fallback path
  is effectively dead code — bugs in it aren't reproducible.
- The Integrations & Widgets modal not running `cleanupFormEventListeners` on a
  native X/Cancel/Escape close is a **known, accepted non-bug** — it self-heals
  on reopen (only an idle Clock preview interval lingers while closed).

---

## Step 0 — pick ONE domain

Ask the user which domain to hunt in (use the AskUserQuestion tool). Hunt only
within that domain until the user switches. Domains:

| Domain | Path | Repro style |
|---|---|---|
| **Collab / multiplayer** | `core/collab/` (+ how `core/`, `elements/` integrate with locks/binding) | **Two browser tabs/users.** Locks, selection, live sync, reorder, presence, persistence |
| **Elements** | `elements/` (table, tiptap, mask, shape, image, video, iframe, embed-website, html, qrcode, placeholder, box) | Single tab: add / select / edit / resize / delete each element type |
| **Slide types** | `slideTypes/` and `slideTypes/types/` (ddf events, opening hours, date, clock, calendar, news, booking, …) | Add that slide type; network-/data-driven, watch async + error paths |
| **Core editor** | `core/` (renderSlide, elementSelector, sidebars, slideSelector, gridResizer, slideStore, undoRedo, persistedStateObserver, alignmentGuides, contextMenu) | Single tab: render, select, drag/resize, undo/redo, reload |
| **Modals** | `modals/` (mediaModal, templatesModal, activationModal, imageEditorModal) | Open each modal, exercise its actions |
| **Utils & formatting** | `utils/` (statusBar, fontUtils, colorUtils, zoomController, elementTypeConverter, domUtils), `element_formatting/`, `config/` | Exercise the feature the util backs |

---

## Step 1 — investigate within the domain (find ONE candidate bug)

Read the domain's code and look for a concrete defect. Before presenting
anything, **prove it's real**:

- **Trace the actual runtime path, not just static structure.** "Function A
  doesn't call B" is not a bug — follow what actually executes (event handlers,
  guards elsewhere, re-render/observer cycles, what overwrites what). Most false
  alarms come from stopping at the static read.
- **Verify reachability.** Confirm the user can actually reach the buggy path
  through the UI (e.g. a control that's gated behind selection/permission/another
  guard is not reachable).
- **Rule out self-healing.** Check whether something later (a poll, re-render,
  sanitize pass, reconcile, navigation) already corrects it.
- **Cross-check markup and styles.** When the JS does `getElementById` /
  `querySelector` / sets classes or `data-*`, open the matching `.hbs` template
  to confirm the element/attribute exists as expected, and check `style.scss`
  when the symptom is visual (hidden, clipped, mis-stacked).

If it doesn't survive this scrutiny, drop it and keep looking. Do **not** present
low-confidence findings.

---

## Step 2 — present ONE bug to the user

Present a single bug, concisely:

1. **Where** — `file:line` and the function.
2. **Root cause** — the actual mechanism, in 1–3 sentences.
3. **Repro steps** — exact UI steps the user can follow to see it. For collab,
   spell out the two-tab sequence (Tab A / Tab B). If it's genuinely not
   UI-reproducible, say so and explain why.
4. **Suggested fix** — the smallest change that fixes it, shown as a snippet.
   If the fix is large or a judgment call (architecture, tradeoffs), lay out the
   options and ask which direction before writing code.

Then **stop and wait** — the user reproduces the bug themselves first.

---

## Step 3 — apply only after the user accepts

When the user confirms the bug and accepts the fix:

- Make the change (smallest, in-style edit).
- **Lint before handing back** so their manual test isn't blocked by a build or
  format error:
  ```bash
  cd frontend && npx prettier --check <files> && npx eslint <files> && npx knip
  ```
  Fix any issues (e.g. remove a now-unused import/export that knip flags).
- Give the user a short **re-test plan**: the repro steps (should now pass) plus
  any regression checks the change could affect.

Then **stop and wait** for the user to test in the running app.

---

## Step 4 — commit ONLY after the user confirms it works

Do **not** commit until the user has manually tested the fix and confirmed it.
Then commit just that fix (one bug = one commit). End the commit message with the
required `Co-Authored-By` trailer. Push only if the user asks.

If the user's test fails, fix forward or revert — do not leave a broken commit.

---

## Then loop

Go back to Step 1 for the next bug **in the same domain**, until the user wants
to switch domains (return to Step 0) or stop.

## Guardrails

- **One domain, one bug, at a time.** Never fan out across the codebase or batch
  multiple bugs — it wastes tokens and makes manual validation impossible.
- **Be honest about confidence.** If a repro is disproven by the user's testing,
  withdraw the bug cleanly and say what you misread. Wrong static reasoning that
  the user's hands-on test catches is the main failure mode — bias toward
  verifying first.
- **Call diminishing returns.** When a domain's high-value bugs are addressed,
  say so plainly and offer to switch domains rather than manufacturing weak finds.
- **Respect deliberate non-bugs.** Some inconsistencies are accepted tradeoffs;
  if the user says so, don't re-flag them.
