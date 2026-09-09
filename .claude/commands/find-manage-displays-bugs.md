# Hunt bugs in manage-displays, one domain and one bug at a time

A disciplined, human-in-the-loop bug hunt for the Manage Displays page
(`frontend/src/assets/pages/manage-displays/`). Manage Displays is a large,
UI-driven, framework-less page with **no automated tests**, so every finding is
verified by hand. Work **one domain at a time** and **one bug at a time** to keep
token use low and each fix independently testable.

## Before you start — locate the code

```bash
ls frontend/src/assets/pages/manage-displays
```

If that path is missing, find it from the repo root before continuing:

```bash
find . -type d -name manage-displays -not -path "*/node_modules/*" 2>/dev/null
```

Unlike the content-engine, this page is **not** modular — almost all logic lives
in **one ~4700-line file**, `main.js`. The page spans four layers — check all of
them when hunting:

- **Entry point:** the `DOMContentLoaded` handler at the **bottom of `main.js`**.
  It runs the boot sequence in order — `initLiveReload()`, `translateHTML()`,
  `fetchAPIKey()`, a `setTimeout(100ms)` settle, then constructs each Bootstrap
  modal (each guarded by an `if (el)`), `setMinimumDatesForInputs()`,
  `initEventListeners()`, `await refreshData()`, `createContextMenu()`,
  `initSidebarResize()`, `initCalendar()`, `initOrgUrlRouting()`. Bugs in
  **boot order, a missing/duplicated init, or a modal that never gets
  constructed** live here and affect the whole page — always check it when a
  feature "never runs", a modal "won't open" (its `*Modal` var is still
  `undefined` because the `if (el)` guard found no element), or a listener is
  wired before the DOM it targets exists.
- **Logic:** `frontend/src/assets/pages/manage-displays/main.js` (every function
  referenced below is here unless stated otherwise).
- **Markup:** `frontend/src/pages/manage-displays.hbs` (sidebar + calendar shell)
  and the modals in `frontend/src/components/pages/manage-displays/modals/*.hbs`
  (`add_group_modal`, `edit_group_modal`, `edit_display_modal`,
  `copy_registration_url`, `confirm_action_modal`,
  `add_scheduled_content_modal`, `edit_scheduled_content_modal`,
  `add_recurring_scheduled_content_modal`,
  `edit_recurring_scheduled_content_modal`). Many bugs are a mismatch between JS
  and template: an `id`/`name` the JS does `getElementById`/`getElementsByName`
  on but the template renamed or dropped, a control rendered in the wrong
  container, or a missing element. The sidebar group tree and the ungrouped list
  are **built in JS** (`renderGroups` / `renderUngroupedDisplays` /
  `buildGroup*` / `createDisplayItem`), not in the `.hbs` — read the JS for that
  DOM, not the template.
- **Styles:** `frontend/src/assets/pages/manage-displays/style.scss` — CSS
  context matters for the sidebar/calendar (overflow, sticky headers,
  drag-ghost/`multiDragCount` badge, `z-index` of the context menu).

---

## Architecture facts (read this first)

These are verifiable truths about how the page works. Read them before flagging
anything that touches the data model, realtime updates, selection, drag-and-drop,
or timezones — several tempting findings are ruled out here.

### REST + SSE, not collaborative editing
- This page is **not** the collab/Yjs editor. State lives in plain module-level
  arrays and is persisted via REST `fetch` calls. There is no `Y.Doc`, no
  awareness, no debounced local→remote merge. Don't import content-engine collab
  reasoning here.
- Every API call hits `${BASE_URL}/api/...` and **must** carry both
  `Authorization: Bearer ${token}` **and** `?branch_id=${selectedBranchID}`.
  Endpoints in use: `branch-api-key`, `display-website-groups`,
  `display-websites`, `scheduled-contents`, `recurring-scheduled-contents`,
  `slideshow-playlists`, `manage_content`. A call missing `branch_id` or the
  token is a real bug (wrong/empty data or 401), but a call that has both and
  still returns nothing is usually a data/permission issue, not a frontend bug.

### State model: arrays → combine → render
- Source-of-truth arrays: `groupsData`, `displaysData`, `scheduledEvents`,
  `recurringEvents`, `slideshowPlaylists`, `slideshows`, plus derived
  `ungroupedDisplays`. `load*()` functions refetch each one.
- `combineGroupsAndDisplays()` is **derive-only**: it assigns
  `group.displays = displaysData.filter(d => d.display_website_group === group.id)`
  and computes `ungroupedDisplays` (those with `display_website_group === null`).
  It mutates `groupsData` in place and reads `displaysData` — it does **not**
  fetch. The canonical refresh cycle after any mutation is
  **`await load*()` → `combineGroupsAndDisplays()` → `renderGroups()` →
  `renderUngroupedDisplays()`**. A mutation that updates the server but skips a
  step of this cycle leaves the DOM stale — that's a common, real bug. But
  before flagging "stale", check the SSE path below isn't already refreshing it.

### Realtime updates come from a server-sent event, and the gates differ per model
- `initLiveReload()` opens an SSE stream (`createLiveReloadEventSource`) and
  listens for `custom-event`. On each event it branches on `data.model` and
  **refetches + re-renders**:
  - `DisplayWebsiteGroup` and `DisplayWebsite` are gated on
    `Number(data.branchId) === Number(selectedBranchID)`.
  - `ScheduledContent` / `RecurringScheduledContent` are gated **differently** —
    on `groupsData.some(g => g.id === Number(data.displayWebsiteGroupId))`, i.e.
    only refresh the calendar if the affected group is currently loaded. Mind
    this asymmetry: a scheduled-content event for a group not in `groupsData`
    is intentionally ignored.
- Because of SSE, "the UI doesn't update after my own action" is only a bug if
  neither the action's own refresh cycle **nor** the SSE handler covers it.
  Reproduce with two tabs to tell them apart.

### Selection is a `Set` of display ids with specific clear semantics
- `selectedDisplayIds` is a `Set` of display ids. `toggleDisplaySelection`
  implements ctrl (toggle one), shift (range from `lastClickedDisplayInfo`), and
  plain-click (clear then select one). It is **cleared** on container-deselect
  (`wireGroupContainerDeselect`), and entries are deleted as displays are
  successfully moved/deleted (`batchMoveDisplays`, `deleteSelectedDisplays`).
  Note `createDisplayItem`/render can `clear()`+re-add a single id when a render
  happens mid-interaction — check whether a re-render is wiping a multi-selection
  before flagging "selection lost".

### Drag-and-drop is SortableJS + a multi-move path
- Dragging uses `Sortable` (`createGroupSortable`) plus module globals
  `globalIsDragging`, `currentlyDraggingDisplayId`, `currentlyDraggingFromGroupId`,
  `headerDropHandled`, `dragOverTimer`, `dragOverGroupEl`. Dropping onto a
  collapsed group is handled separately (`attachCollapsedGroupDropHandlers`,
  with a hover timer to auto-expand).
- A drag of a display that is part of a multi-selection (`size > 1` and the
  dragged id is in the set) moves the **whole selection** via
  `batchMoveDisplays`; otherwise just the one. Before moving, aspect-ratio
  mismatches are checked (`validateDisplayGroupAspectRatio` →
  `warnIfAspectRatioMismatch`) and may warn but still proceed — confirm whether a
  given mismatch is meant to block or just warn before calling it a bug.

### Timezones: stored UTC, displayed and entered in a chosen tz
- The calendar and scheduled-content modals do explicit tz math:
  `getClientTimezone`, `populateTimezoneSelect`, `zonedTimeToUTC`,
  `tzOffsetMillis`, `formatForDatetimeLocalInTz`, `formatTimeInTz`,
  `formatUTCOffset`, and `TZ_FALLBACK_LIST` / `tzOffsetLabelCache`.
  `<input type="datetime-local">` values are **tz-naive wall-clock strings** —
  the code converts them to UTC for the API and back for display. This is the
  richest source of off-by-an-hour / DST / "wrong day at midnight" bugs, but it
  also means a naive "it doesn't use `toISOString`" read is usually wrong — trace
  the actual `zonedTimeToUTC` round-trip before flagging.

### Recurring events are expanded on the client
- `generateRecurringInstances(recurringEvent, startDate, endDate)` materializes
  recurring rows into individual calendar instances for the visible range;
  `getFilteredEvents` merges one-off `scheduledEvents` with generated recurring
  instances. Bugs in range bounds, inclusive/exclusive end, or DST-crossing
  recurrence live here.

### Modals are Bootstrap, constructed once, guarded by presence
- Each `*Modal` global is assigned in `DOMContentLoaded` only if its element
  exists. If a modal's root `id` in the `.hbs` is renamed/removed, the global
  stays `undefined` and the first `.show()` throws — check the `.hbs` id matches
  the `getElementById` string before assuming a logic bug.

---

## Step 0 — pick ONE domain

Ask the user which domain to hunt in (use the AskUserQuestion tool). Hunt only
within that domain until the user switches. Domains:

| Domain | Key functions | Repro style |
|---|---|---|
| **Groups & displays CRUD** | `loadGroups`, `openAdd/EditGroupModal`, `saveGroupChanges`, `deleteGroup`, `saveNewGroup`, `openEditDisplayModal`, `readDisplayEditForm`, `saveDisplayChanges`, `applyDisplayGroupChange`, `deleteDisplay`, `copyDisplayUrl` | Single tab: add/edit/delete groups and displays; check the refresh cycle after each |
| **Drag & drop + multi-select** | `createGroupSortable`, `batchMoveDisplays`, `validateDisplayGroupAspectRatio`, `warnIfAspectRatioMismatch`, `attachCollapsedGroupDropHandlers`, `toggleDisplaySelection`, `createContextMenu`/`showContextMenu`, `deleteSelectedDisplays`, `wireMultiDragBadge` | Drag a display between groups; multi-select with ctrl/shift; drop on a collapsed group; right-click menu |
| **Group tree rendering** | `combineGroupsAndDisplays`, `renderGroups`, `renderUngroupedDisplays`, `buildGroupCheckbox/Header/DisplaysSection/Element`, `createDisplayItem`, `toggleGroup`, `toggleExpandAll`, `toggleCheckAll`, `updateSelectAllCheckbox`, `collapsedGroupIds` | Expand/collapse, select-all, the ungrouped section, group checkboxes |
| **Calendar & views** | `initCalendar`, `buildCalendarOptions`, `buildCalendarEventContent`, `styleCalendarButtons`, `setupViewSelectorDropdown`, `toggleView`, `initListView`/`renderListView`/`createListEventElement`, `getFilteredEvents` | Switch calendar/list views, navigate months, click events |
| **Scheduled & recurring content** | `openAdd/EditScheduledModal`, `save/updateScheduledContent`, `deleteScheduledContent`, `openAdd/EditRecurringScheduledModal`, `save/updateRecurringScheduledContent`, `deleteRecurringScheduledContent`, `generateRecurringInstances`, `wireScheduledContentTypeToggles`, `wireCombineInputMappings`, content/playlist dropdowns | Create/edit one-off and recurring content; toggle slideshow vs playlist; combine-with-default |
| **Timezone & datetime** | `getAvailableTimezones`, `getClientTimezone`, `populateTimezoneSelect`, `zonedTimeToUTC`, `tzOffsetMillis`, `formatForDatetimeLocalInTz`, `formatTimeInTz`, `setMinimumDatesForInputs`, `setupDateTimeValidation` | Create events across timezones / near DST / at midnight; check the UTC round-trip and min-date guards |
| **Realtime & data refresh** | `initLiveReload` (SSE), `refreshData`, `refreshCalendarEvents`, the `load*` family, `fetchAPIKey`, `copyAPIKey`/`copyRegistrationUrl` | **Two tabs:** change data in tab A, watch tab B refresh (mind the per-model gating) |

---

## Step 1 — investigate within the domain (find ONE candidate bug)

Read the domain's code and look for a concrete defect. Before presenting
anything, **prove it's real**:

- **Trace the actual runtime path, not just static structure.** "Function A
  doesn't call B" is not a bug — follow what actually executes (event handlers,
  the SSE refresh, the array→combine→render cycle, what re-render overwrites).
  Most false alarms come from stopping at the static read.
- **Verify reachability.** Confirm the user can actually reach the buggy path
  through the UI (a control gated behind selection/permission/another guard, or a
  modal that's only opened in one mode, may not be reachable).
- **Rule out self-healing.** Check whether the SSE handler, a later `refreshData`,
  a re-render, or a min-date/aspect-ratio guard already corrects it.
- **Cross-check markup and styles.** When the JS does `getElementById` /
  `getElementsByName` / `querySelector` / sets classes or `data-*`, open the
  matching `.hbs` (page or modal) to confirm the element/attribute exists as
  expected, and check `style.scss` when the symptom is visual (hidden, clipped,
  mis-stacked, drag ghost, sticky header).
- **For timezone/recurrence findings, do the arithmetic.** Pick a concrete date
  (ideally across a DST boundary) and walk the `zonedTimeToUTC` ↔
  `formatForDatetimeLocalInTz` round-trip by hand before claiming an off-by-one.

If it doesn't survive this scrutiny, drop it and keep looking. Do **not** present
low-confidence findings.

---

## Step 2 — present ONE bug to the user

Present a single bug, concisely:

1. **Where** — `file:line` and the function.
2. **Root cause** — the actual mechanism, in 1–3 sentences.
3. **Repro steps** — exact UI steps the user can follow to see it. For realtime
   bugs, spell out the two-tab sequence (Tab A / Tab B). For timezone/recurrence,
   give a concrete date and tz. If it's genuinely not UI-reproducible, say so and
   explain why.
4. **Suggested fix** — the smallest change that fixes it, shown as a snippet. If
   the fix is large or a judgment call (architecture, tradeoffs), lay out the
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
  any regression checks the change could affect (e.g. a fix to the refresh cycle
  should be re-checked against both the direct action and the SSE path).

Then **stop and wait** for the user to test in the running app.

---

## Step 4 — commit ONLY after the user confirms it works

Do **not** commit until the user has manually tested the fix and confirmed it.
Then commit just that fix (one bug = one commit). End the commit message with the
required `Co-Authored-By` trailer. Push only if the user asks.

If the user's test fails, fix forward or revert — do not leave a broken commit.

---

## Then loop

Go back to Step 1 for the next bug **in the same domain**, until the user wants to
switch domains (return to Step 0) or stop.

## Guardrails

- **One domain, one bug, at a time.** Never fan out across the file or batch
  multiple bugs — it wastes tokens and makes manual validation impossible.
- **Be honest about confidence.** If a repro is disproven by the user's testing,
  withdraw the bug cleanly and say what you misread. Wrong static reasoning that
  the user's hands-on test catches is the main failure mode — bias toward
  verifying first, especially for timezone math.
- **Call diminishing returns.** When a domain's high-value bugs are addressed, say
  so plainly and offer to switch domains rather than manufacturing weak finds.
- **Don't re-derive ruled-out classes.** The SSE gating asymmetry, the tz-naive
  `datetime-local` round-trip, and the derive-only `combineGroupsAndDisplays` are
  by design — don't flag them as bugs without a concrete failing repro.
