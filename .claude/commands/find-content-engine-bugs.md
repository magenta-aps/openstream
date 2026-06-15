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
