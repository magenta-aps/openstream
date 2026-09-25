# Multiplayer editing for content-engine — design doc

Status: draft for review
Author: (Louis)
Scope: collaborative editing of a single slideshow in the content-engine, via a Yjs WebSocket sidecar (`collab-server/`), keeping Django on gunicorn/WSGI with no WebSockets.

---

## 1. Goals and non-goals

### Goals
- Multiple users edit the **same slideshow** at once and see each other's changes live.
- Concurrent edits to **different elements / different slides** merge cleanly.
- **Per-element locking**: when a user selects an element, that element is locked to them. Others see it's locked (by whom) and cannot edit it until released. No two users co-edit the same element/textbox.
- WebSocket connections live in a Node sidecar, never in gunicorn.
- Authorization is enforced exactly like today: a user may only join a slideshow room if Django says they can edit that slideshow (branch access).
- Persistence stays in Django's `Slideshow.slideshow_data` JSONField. The sidecar is the only writer while a session is live, which removes today's last-write-wins clobber between concurrent editors.

### Non-goals (explicitly out of scope, by decision)
- Character-level / intra-element collaborative text editing. Because an element has a single writer at a time (the lock holder), we do **not** need `y-prosemirror` / `@tiptap/extension-collaboration` / Tiptap CRDT. Tiptap stays a normal local editor; its output HTML is synced as a plain field value.
- Operational-transform merging within an element.
- Collaborative editing across the playlist/deck level (only one `Slideshow` doc at a time).

This single decision (element locking) is what keeps the project small.

---

## 2. Why a sidecar (recap of constraints)

- Production runs `gunicorn project.wsgi:application` (sync WSGI, `cpu*2+1` workers, `backend/docker/gunicorn-settings.py`). A long-lived WS would pin a worker for its lifetime; there is no Channels/ASGI (`asgi.py` is the stock stub).
- Two Node sidecars already exist and prove the pattern: `frontend/` (Express+Vite) and `polling-server/` (Express + `better-sse`, port 3000). Each is its own container on `openstream_net`, its own image in `.gitlab-ci.yml`.
- `collab-server/node_modules` already contains `yjs`, `y-websocket`, `y-protocols`, `y-leveldb`, `ws`, `express`. The dependency choice is already made; there is no `package.json` or `main.js` yet (we add them).

---

## 3. High-level architecture

```
Browser (content-engine, edit mode)        collab-server (Node)                 Django (gunicorn/WSGI)
────────────────────────────────────       ─────────────────────────           ──────────────────────
 Y.Doc(slideshow)                           y-websocket server                  GET  /api/collab/authorize/   (per-connect authz)
   │  WS (y-websocket)  ◄───────────────►   room = slideshow:<id>               PATCH /api/collab/persist/<id>/ (write-back, X-COLLAB-KEY)
   │                                         ├─ Y.Doc in memory                  (existing) GET /api/manage_content/  (cold-start seed)
 store.slides (render)                       ├─ awareness (presence + locks)
 Tiptap (local only)                         ├─ y-leveldb (crash cache)
 lock UI / cursors                           └─ debounced materialize → PATCH
```

- **One `Y.Doc` per slideshow**, room name `slideshow:<id>`. Held in sidecar memory, mirrored to `y-leveldb`, debounce-flushed to Django.
- **Source of truth** is the live `Y.Doc` while anyone is connected; Django's `slideshow_data` is the durable snapshot. Cold start seeds the doc from Django.
- **Locks** ride awareness (ephemeral, auto-released on disconnect). They are not stored in the persisted doc.

---

## 4. Yjs data model

We bind at **element granularity** so different elements merge independently. Within an element we never have concurrent writers (lock), so per-field writes are safe and conflict-free.

```
Y.Doc
├─ Y.Map  "meta"
│    ├─ preview_width   : number
│    ├─ preview_height  : number
│    ├─ slideshowMode   : string
│    └─ name            : string            (optional; rename can stay an HTTP PATCH)
│
└─ Y.Array "slides"                          (membership only; NOT display order)
     └─ Y.Map (one per slide)
          ├─ id, position, name, type, duration, backgroundColor
          ├─ activationEnabled, activationDate, deactivationDate
          └─ Y.Array "elements"
               └─ Y.Map (one per element)
                    ├─ id, type, gridX, gridY, gridWidth, gridHeight
                    ├─ opacity, rotation, scale, zIndex, padding
                    ├─ isLocked, isHidden, isPersistent, originSlideIndex
                    ├─ html, textColor, fontSize, fontFamily
                    └─ borderData, boxShadowData, mirror, ...  (JSON-ish subobjects)
```

### Slide order (`position`)
Display order is carried by a per-slide **`position`** field, **not** by the `slides` Y.Array order. Yjs has no in-place array move, so reordering by array position would require delete+recreate of a slide's `Y.Map` (and its element `Y.Map`s), discarding a collaborator's in-flight edits. Instead, reorder only updates the `position` scalar; the Y.Array keeps slides in insertion order. Both `materializeSlides` (server) and `sortSlidesByPosition` (frontend `collabYjs.js`) sort by `position` so persisted Django order matches display order for non-collab consumers (player, previews). `seed` assigns `position` from seed order when a legacy Django payload lacks it.

### Not in the doc (local-only, never synced)
- `undoStack` / `redoStack` (see §6 undo).
- `selectedElement` (a DOM node), `selectedElementData`, `currentSlideIndex`, `currentScale`, zoom/grid/snap settings — pure UI state.
- Locks (awareness, §7).

### Field-subobjects
`borderData`, `boxShadowData`, `mirror`, etc. can be stored either as nested `Y.Map`s or as plain JSON values inside the element `Y.Map`. Because a subobject is only ever written by the element's lock holder, **store them as plain JSON values** (set the whole subobject at once). Simpler, and no merge benefit is lost. Reserve nested `Y.Map` only if we later want sub-element merging (we don't).

### Element / slide IDs
Today IDs come from `store.elementIdCounter` / `store.slideIdCounter` (shared incrementing integers). Two clients adding concurrently would mint the **same** id. In collab mode, generate IDs that can't collide:
- Use a UUID (or `clientID-counter`) for new elements and slides created while in collab mode.
- Keep them strings; verify lookups (`elements.find(e => e.id === ...)`, `element.id >= store.elementIdCounter`) tolerate string IDs. `fetchSlideshow` currently does `if (element.id >= store.elementIdCounter)` — guard this for non-numeric IDs.

---

## 5. Materialization (Y.Doc ⇄ Django JSON)

The sidecar (and the frontend seed path) need two pure functions:

- `materialize(ydoc) → { slides: [...] , preview_width, preview_height }` producing **exactly** the shape `fetchSlideshow` expects (`slideshowDataManager.js:36`). Strip local-only fields (`undoStack`, `redoStack`).
- `seed(ydoc, json)` building the Y types from a Django payload.

Fidelity notes (from `fetchSlideshow`):
- `fetchSlideshow` re-adds `undoStack`/`redoStack` and `activation*` defaults and runs `splitHtmlElementContent(element)` on load. Keep `undoStack`/`redoStack` **out** of the materialized JSON (they're transient); the frontend re-creates them. Activation defaults should be written into the doc at seed time so they round-trip.
- `saveSlideshow` (`slideshowDataManager.js:244`) sends `{ preview_height, preview_width, slideshow_data: { slides } }`. The sidecar's write-back mirrors this.
- `SPECIAL_SAVE_ENABLED` / `resolveSlidesForSpecialSave` currently transforms slides at save time. Decide whether that transform runs in the sidecar at write-back or stays client-side. Recommended: keep slide data canonical in the doc and apply the special-save transform in the sidecar just before PATCH, so behavior matches today. (Flagged as an open question, §13.)

---

## 6. Frontend integration

### 6.1 New modules
Under `frontend/src/assets/pages/content-engine/modules/core/collab/`:

- `collabClient.js` — creates the `Y.Doc`, the `WebsocketProvider` (from `y-websocket`), and the awareness handle. Owns connect/disconnect, reconnect, status.
- `collabBinding.js` — the two-way bridge between the `Y.Doc` and `store.slides` (§6.3).
- `collabLocks.js` — lock acquire/release via awareness + lock UI (§7).
- `collabPresence.js` — remote cursors / "editing here" badges / avatars (§7).
- `collabMaterialize.js` — `materialize` / `seed` (shared logic, see §5).

### 6.2 Enabling collab mode
- `main.js` already branches on mode (`edit`, `template_editor`, ...). Enable collab **only for `edit` of a real slideshow** (not template editors / player). Add a feature flag / env (`COLLAB_ENABLED`) so it can be turned off.
- When collab is on:
  - **Disable the HTTP autosave entirely.** `initAutoSave` (`slideshowDataManager.js:150`) does not run in edit mode; the sidecar is the sole owner of persistence. The frontend never issues `PATCH /api/manage_content/<id>/` for `slideshow_data`. This is a hard requirement, not a fallback: there is exactly **one** editing flow (collab), never the legacy autosave running in parallel. (Rename via the title edit can stay an HTTP PATCH of `name`, or move to the doc `meta.name` — that field isn't contended; see §13.)
  - `fetchSlideshow` is replaced by **seed-from-doc**: connect to the room; if the doc is empty (brand-new room), the sidecar will have seeded it from Django, so the client just renders whatever arrives in the synced doc. The initial render uses the same `loadSlide` / `scaleAllSlides` path, driven off the first sync event.

### 6.3 The sync bridge (`collabBinding.js`)
Because of locking, the local→remote path is unusually simple: **a client only ever writes the element it currently holds the lock on, plus structural operations it initiates.**

**Local → Y (writes):**
- *Element edits:* the only locally-edited element is `store.selectedElementData` (the locked one). On change (reuse the existing `persistedStateObserver` subscription that today drives autosave), serialize the selected element and write its fields into its element `Y.Map` inside `ydoc.transact(fn, LOCAL_ORIGIN)`. Debounce lightly (~100–200ms) for live preview to others; flush immediately on deselect.
- *Structural ops* (wrap the existing functions in a `transact`):
  - add slide (`addSlide.js`), delete slide, reorder slides → `Y.Array("slides")` insert/delete/move.
  - add element (`boxElement.js` and the other element creators), delete element (`deleteElement.js`) → `Y.Array("elements")` insert/delete.
- *Meta:* preview width/height changes → `meta` map.

**Y → local (remote changes):**
- `slides.observeDeep((events, txn) => ...)`. Ignore events whose `txn.origin === LOCAL_ORIGIN` (don't re-apply our own writes). For remote events:
  - element field change → update `store.slides[...]` and call the existing targeted re-render (`updateSlideElement`).
  - element add/remove → mutate `store.slides[...].elements` and `loadSlide`/render.
  - slide add/remove/reorder → update `store.slides` + `renderHooks.updateSlideSelector()`.
- **Never apply a remote change to the element this client currently holds the lock on.** (It shouldn't receive one — nobody else can write it — but guard anyway.)

This keeps the existing render layer (`renderSlide.js`, `renderHooks`, `updateSlideElement`) untouched; we only change *what triggers* a re-render (Yjs observer instead of nothing / instead of autosave snapshotting).

### 6.4 Undo/redo
Today: per-slide `undoStack` / `redoStack` (`undoRedo.js`). With Yjs, replace with a single `Y.UndoManager` scoped to the `slides` array and tracking only `LOCAL_ORIGIN` transactions, so each user only undoes their **own** edits. This is a behavior change (undo no longer reverts other people's work — which is correct for multiplayer) and must be communicated. Per-slide stacks are removed from the model.

### 6.5 Selection → lock wiring
- `elementSelector.js` is the choke point for selection. On select: call `collabLocks.acquire(elementId)`; only proceed to make the element editable if acquisition succeeds. On deselect / select-other / blur: `collabLocks.release()`.
- Block selecting an element whose lock is held by someone else (show a toast / visual "locked by <name>").

---

## 7. Locking and presence (awareness)

Awareness (`y-protocols/awareness`, already a dep) carries ephemeral per-client state and is auto-cleared when a client disconnects — exactly the lifecycle we want for locks (no ghost locks after a crash/refresh).

### Awareness state per client
```jsonc
{
  "user":     { "id": 42, "name": "Anna", "color": "#3b82f6" },
  "slideId":  "slide-uuid-or-id",        // which slide they're viewing
  "lockedElementId": "el-uuid" | null,   // the element they hold
  "cursor":   { "x": 0, "y": 0 }         // optional, for live cursors
}
```

### Lock acquisition (optimistic with deterministic tiebreak)
Locks are advisory state in awareness, not in the persisted doc. To make concurrent grabs deterministic without a server round-trip:

1. On select, set `lockedElementId = E` in our awareness.
2. Read all awareness states; if any **other** client also claims `E`, the winner is the one with the **lowest `clientID`** (Yjs assigns a stable per-connection clientID). 
3. If we lost, immediately clear our claim, deselect, and show "locked by <name>".
4. If we won (or are sole claimant), proceed to edit.
5. Because awareness propagates asynchronously, the synchronous scan in step 2 can miss a simultaneous claim. The tiebreak is therefore **re-validated on every awareness change**: if another client claims the same element with a lower `clientID`, this client yields (deselect + toast). The same rule runs on all peers, so exactly one winner remains.

Locks also auto-release when the holder navigates to a different slide, and slide-level operations (delete, reorder) are blocked while another user holds a lock on an affected element.

Contention here is rare (two people clicking the same element within the same ~200ms). This avoids a lock server and avoids stale locks. If we later want hard guarantees, promote locks to a `Y.Map("locks")` with a heartbeat + server-side reaper — noted as a possible future hardening, not needed for v1.

### Presence UI
- Slide selector / element badges show who is editing what (color + initials).
- Optional live cursors via the `cursor` field.
- These are purely visual and never persisted.

---

## 8. Authentication and authorization

Two distinct boundaries, matching your decision.

### 8.1 Browser → sidecar (may this user join this room?)
- Client opens `wss://<host>/collab/slideshow:<id>?token=<JWT>&branch_id=<bid>`.
- On WS upgrade, the sidecar extracts `token`, slideshow `id`, `branch_id` and calls Django **`GET /api/collab/authorize/?slideshow_id=<id>&branch_id=<bid>`** with `Authorization: Bearer <token>`.
  - Django reuses existing logic: `handle_branch_request` / `get_branch_from_request` + confirm the slideshow belongs to that branch + `user_can_access_branch(user, branch)`. Returns `200 {user:{id,name}}` or `403`.
- On `200`: attach the room; cache the decision for the connection lifetime (and a short TTL, e.g. 60s) to avoid hammering Django on reconnect storms.
- On `403`/error: refuse the upgrade (close with a policy code). The client surfaces "you don't have access."

Why call Django rather than verify the JWT locally: although SimpleJWT is HS256 signed with `SECRET_KEY` (so the sidecar *could* verify the signature itself), **branch/slideshow authorization lives in Django** and depends on DB membership. Calling Django is the single source of truth and matches "just like it happens now." (We can add local signature pre-check as an optimization later.)

### 8.2 Sidecar → Django (write-back and cold-start seed)
- The sidecar holds the shared service secret `COLLAB_SERVER_API_KEY` (already in `collab-server/.env`, placeholder `1234`).
- Write-back uses a dedicated endpoint **`PATCH /api/collab/persist/<slideshow_id>/`** guarded by header `X-COLLAB-KEY: <COLLAB_SERVER_API_KEY>`. Body: `{ slideshow_data: {slides}, preview_width, preview_height }`. (An earlier draft included `last_editor_id`; write-back attribution is not implemented.)
  - This is a service-to-service endpoint, intentionally separate from the user-facing `manage_content` so we don't entangle per-user auth with service writes. It writes `slideshow_data` (and dims) and lets `updated_at` auto-update.
- Cold-start seed reads the current `slideshow_data`. Reuse `GET /api/manage_content/?id=...&branch_id=...` either with the same collab key (preferred) or by passing through the first joining user's token. Preferred: extend the collab endpoint with a `GET /api/collab/load/<id>/` so seed + persist share one auth path.

### 8.3 Django changes summary
New thin views (DRF or plain), in `app/views/` (e.g. `collab.py`), wired in urls:
- `GET  /api/collab/authorize/` — JWT-auth, returns whether the requesting user may edit `slideshow_id` in `branch_id`.
- `GET  /api/collab/load/<id>/`  — `X-COLLAB-KEY` auth, returns `slideshow_data` + dims for seeding.
- `PATCH /api/collab/persist/<id>/` — `X-COLLAB-KEY` auth, writes `slideshow_data` + dims.

A small `HasCollabServerKey` permission compares `request.headers["X-COLLAB-KEY"]` to `settings.COLLAB_SERVER_API_KEY` (constant-time compare). Add `COLLAB_SERVER_API_KEY` to Django settings/env.

No model changes are required (JSONField already accepts the payload, no schema validation). Optionally add a `last_editor` FK / `last_editor_id` for UX; not required for v1.

---

## 9. Sidecar internals (`collab-server/main.js`)

Built on `y-websocket`'s server utilities (the package ships a server helper) + `express` for health/metrics, mirroring `polling-server` style.

### Responsibilities
- **WS server**: accept upgrades, run §8.1 authorization, bind the connection to the room `slideshow:<id>` and its `Y.Doc`.
- **Room/doc registry**: map `slideshowId → { ydoc, awareness, leveldbPersistence, dirty, lastFlush, clientCount }`.
- **Cold start**: when a room's doc is first created, load from `y-leveldb`; if absent/empty, `GET /api/collab/load/<id>/` and `seed()`. Guard with a per-room init promise so concurrent first-joiners don't double-seed.
- **Persistence cache**: `y-leveldb` bound to each doc for crash recovery (so unflushed edits survive a sidecar restart).
- **Debounced write-back**: on `ydoc.on('update', ...)` mark dirty; flush to Django when (a) idle for N seconds (e.g. 2s) or (b) a max interval elapsed (e.g. 10s) or (c) last client leaves. Serialize flushes per room (no overlapping PATCH — the final flush awaits any in-flight idle/max flush). On PATCH failure, keep dirty and retry with backoff; surface status. Write-back is gated until the cold-start seed resolves, and a failed seed is retried while clients stay connected (write-back stays blocked until a retry succeeds, so an empty doc can never overwrite Django).
- **Room teardown**: when `clientCount` hits 0, do a final flush and unload the doc immediately (y-websocket behavior). A re-join during the final flush awaits the previous incarnation's flush before seeding, so the stale write can't race the fresh seed (this replaces the grace-period idea from an earlier draft).
- **Shutdown**: SIGTERM/SIGINT flushes every dirty doc before exit — the last-disconnect flush never fires for sessions that are still connected when the container stops.

### Protocol versioning
Clients join `…/v<N>/<room>` and flush at `POST /v<N>/flush/<room>`, where `N` is `COLLAB_PROTOCOL_VERSION` (`main.js`, mirrored in the frontend's `collabProtocol.js`). Bumping it is how a release locks out editor tabs still running the previous bundle, for when their writes would be harmful (e.g. a data migration rewrote content they would write back in the old shape). Releases that don't bump it leave open tabs reconnecting across the deploy, as before.

- **Unversioned** clients (bundles from before versioning) are refused with HTTP 426 before the handshake. Accepting and then closing would reset y-websocket's backoff on every attempt (a reconnect each 100ms) and flash the tab to "connected"; a refused handshake keeps it on its backoff and its "disconnected" banner.
- **Other versions** are accepted and closed at once with code `4426` (a refused handshake only surfaces to the browser as 1006). The client stops reconnecting and asks for a reload. The handshake has to succeed for the client to read the code, so the tab shows "connected" for an instant first; that happens once, since it never retries.
- Flushes on an unversioned or mismatched path answer 426 with reason `protocol-mismatch`.
- The version lives in the URL path, not a query param, because y-websocket names its cross-tab BroadcastChannel after the path: old and new tabs in one browser then can't relay edits to each other either.

Bumping cuts off unsaved edits in old tabs, so do it in a quiet window and tell customers first. It does not stop the old sidecar's shutdown flush (SIGTERM → `flushAll`) from writing the old shape once more during the deploy, so a migration paired with a bump still needs a post-deploy cleanup pass.

### On-demand flush (`POST /v<N>/flush/<room>`)
Publishing (`SlideshowPublishAPIView`) snapshots Django's `slideshow_data` row, so the debounced write-back above means the publish button could ship content up to `WRITEBACK_MAX_MS` stale — including edits by *other* editors still sitting in the room's debounce. The editor therefore calls `POST /v<N>/flush/<room>` and waits for it before publishing.

- Authorized like a WS join (§8.1) — the caller is the browser, so it presents the END USER's JWT plus `?branch_id=`, through the same `authorizeCached` path. Not the service key. **`Authorization: Bearer` only**: the WS upgrade accepts `?token=` because browsers can't set headers on a WebSocket, but an HTTP caller always can, and a token in a query string leaks into proxy/access logs.
- Body carries the caller's Y.Doc **state vector** (base64). The client's edits travel over the WebSocket while this request travels over HTTP, so their arrival order isn't guaranteed; the endpoint waits (up to `FLUSH_SYNC_TIMEOUT_MS`) until the room's doc contains every update the caller holds, then materializes. Timing out returns 504 and the client aborts the publish rather than publishing stale content.
- Then forces the room's write-back and awaits the Django PATCH (`flushRoom` in `lib/persistence.js`, sharing all the bookkeeping of the timer-driven flush: no overlapping PATCH, redundant-payload signature check, terminal-4xx blocking). `flushRoom` re-checks its blocking conditions AFTER waiting out an in-flight flush — that flush can hit a terminal 4xx, or the room can start unloading, and both leave the writer un-dirty, which would otherwise read as "Django is up to date".
- A room with nothing dirty returns 200 immediately — Django already holds the content. A room with **no in-memory doc** does so only for a caller that sent no state vector: y-websocket drops a room the moment its last client disconnects, so an unloaded room means the caller isn't connected either and may hold updates its provider has not delivered — exactly the edits a publish would miss. That case returns 503 and the client retries once it is back.
- Failures answer with a stable `reason` code (`not-connected`, `sync-timeout`, `seeding`, `seed-failed`, `blocked`, `unloading`, `forbidden`, `bad-room`, `protocol-mismatch`), never a sentence: the client renders the user-facing message so it can be translated. Technical detail rides along in `error` for the console/logs.
- CORS applies (the frontend is a different origin). Auth is an explicit Bearer token and never cookies, so the default reflects the request origin; set `COLLAB_ALLOWED_ORIGINS` to restrict it.

### Health
- `GET /healthz` for compose/orchestrator. Optional `/metrics` (rooms, clients, dirty count).

### Config (env)
- `PORT` (e.g. 3001), `COLLAB_SERVER_API_KEY`, `DJANGO_BASE_URL` (e.g. `http://openstream:8000`), debounce/idle/max-interval tunables, `LEVELDB_PATH`, `FLUSH_SYNC_TIMEOUT_MS`, `COLLAB_ALLOWED_ORIGINS`.

---

## 10. Deployment

Follow the `polling-server` template exactly.

### Files to add
- `collab-server/package.json` (currently missing). `type: module`, deps `yjs`, `y-websocket`, `y-protocols`, `y-leveldb`, `ws`, `express`; devDep `nodemon`; scripts `dev`/`start` like polling-server.
- `collab-server/main.js` (§9).
- `collab-server/Dockerfile` — copy `polling-server/Dockerfile` (node:24-alpine, deps/runner multistage, `EXPOSE 3001`, `CMD ["node","main.js"]`). Note `y-leveldb` writes to disk — mount a volume for `LEVELDB_PATH` (or accept ephemeral cache; Django remains durable).

### `compose.yaml` service (dev)
```yaml
  collab-server:
    container_name: openstream-collab
    build:
      context: ./collab-server
      dockerfile: Dockerfile
      args:
        NODE_ENV: ${NODE_ENV:-development}
    image: openstreamadminsite-collab
    working_dir: /app
    command: /bin/sh -c "npm install && npm run dev"
    env_file:
      - *env-openstream          # for COLLAB_SERVER_API_KEY etc. (or a dedicated env file)
    environment:
      PORT: "3001"
      DJANGO_BASE_URL: http://openstream:8000
      COLLAB_SERVER_API_KEY: "1234"   # dev only; real value via env in prod
      LEVELDB_PATH: /data/ydb
    networks: *common-networks
    ports:
      - "3001:3001"
    volumes:
      - ./collab-server:/app:Z
      - collab_ydb:/data/ydb:Z
    depends_on:
      - openstream
```
Add `collab_ydb` to top-level `volumes:`.

### `.gitlab-ci.yml`
Mirror the polling-server entries: a `COLLAB_*` var block (§ lines 32–37 style), a `Build Collab Server image` job (target `runner`), and two release jobs (versioned + latest) copying `magentaaps/openstream-collab`.

### Reverse proxy
The proxy in front of gunicorn must route `/collab/` (or a dedicated host) to the sidecar **with WebSocket upgrade headers** (`Upgrade`/`Connection`), like any WS upstream. (No nginx config lives in this repo — coordinate with whoever owns prod proxy config. `polling-server` already implies a Node upstream is routed externally.)

### Frontend config
Add a `COLLAB_WS_URL` (or derive from current host) to the frontend env (`dev-environment/frontend/frontend.env`) and inject via the existing `OPENSTREAM_CONTEXT` mechanism in `frontend/server/main.js`.

---

## 11. Edge cases and failure modes

- **Sidecar down / WS fails to connect:** the sidecar is **required** — there is no fallback to the legacy HTTP autosave. Editing is **blocked** (editor enters a non-editable/read-only state with a clear "reconnecting…/editing unavailable" banner) until the WS connection is (re)established. The client keeps retrying with backoff; on reconnect, Yjs replays any buffered local edits. Rationale: we deliberately maintain **one** editing flow, not two parallel complex paths (collab + legacy autosave).
- **Write-back to Django fails:** doc stays dirty + leveldb-backed; retry with backoff. Show "saving…/save failed" using the existing `showSavingStatus` UI vocabulary.
- **Disconnect mid-edit:** awareness clears → lock auto-releases after the awareness timeout. Local unsynced edits replay on reconnect (Yjs handles offline merge).
- **Two users grab same element simultaneously:** deterministic clientID tiebreak (§7); loser deselects.
- **Brand-new slideshow with no slides:** today `fetchSlideshow` opens the add-slide modal. Preserve that: empty doc → same UX; first added slide is a normal structural op.
- **Stale `elementIdCounter`/`slideIdCounter`:** switch to UUIDs in collab mode (§4) to avoid collisions.
- **`SPECIAL_SAVE_ENABLED` transform:** must run somewhere on write-back to match current persisted shape (§5, §13).
- **Memory growth:** room teardown + leveldb offload bounds it.
- **Rename:** today via title edit → HTTP PATCH `name`. Either keep that (it's a different field, safe) or move name into `meta`. Keeping HTTP rename is fine since it's not contended like slide content.

---

## 12. Phased implementation plan

1. **[DONE] Sidecar skeleton + auth + room** — `package.json`, `main.js` with y-websocket, §8.1 authorize call, one in-memory room. Django `/api/collab/authorize/`. Verified: authorized user joins; malformed room → 400; bad token → 403.
2. **[DONE] Seed + persistence** — cold-start `GET /api/collab/load/<id>/`, debounced write-back `PATCH /api/collab/persist/<id>/` with `X-COLLAB-KEY`, final flush on last disconnect; `initAutoSave` no-ops in collab mode. leveldb is optional/off by default (see §13). Verified end-to-end with a real JWT: seed → edit → write-back lands in Django.
3. **[DONE, pending browser verification] Sync bridge** — `collab/` modules on the frontend: `collabClient.js` (connect + wait-for-seed), `collabYjs.js` (Y.Doc ⇄ store conversion), `collabBinding.js`, `initCollab.js`. Gated behind `COLLAB_ENABLED` (`window.COLLAB_ENABLED`, injected by the frontend server from the `COLLAB_ENABLED` env). `fetchSlideshow`'s post-load processing was extracted into shared `applySlideshowData()`.
   - **Binding approach (revised from the original §6.3 sketch): keyed reconciliation, not per-mutation-site rewrites.** Because the persisted-state observer signals "something changed" without a path, and the locking model guarantees one writer per element, the binding diffs by `id`: Local→Y reconciles `store.slides` into the doc (debounced, under `LOCAL_ORIGIN`); Y→Local applies remote changes into `store.slides` in place (preserving object identity by id so selection survives), re-rendering only changed elements, or `loadSlide` on structural changes. This touches far fewer files than rewriting every mutation site and composes cleanly with locking.
   - **Deferred within this phase:** `Y.UndoManager` (per-slide undo stacks still in use — undo is currently local-only and not collab-aware) and UUID ids (still numeric counters; see §11 collision risk). Runtime two-browser convergence is **not yet verified** (needs a browser).
4. **[DONE, pending browser verification] Locking + presence** — `collab/collabLocks.js`: awareness publishes the selected element's id as a lock; `acquireSelectionLock`/`releaseLock` wired into `selectElement`/`deselectElement` (blocks selecting an element another user holds, with a toast; lowest-clientID tiebreak for simultaneous grabs). Locked elements show a colored outline + the holder's name badge; indicators refresh on awareness change, slide change, and a `collab:rerendered` event the binding emits. Locks live only in awareness (auto-release on disconnect), never in the doc. The module imports no Yjs so `elementSelector.js` can import it unconditionally (no-ops until collab initializes it).
5. **Presence** — basic presence is covered by the lock name-badges (4). Still possible: live cursors, a "who's here" avatar row.
6. **[DONE except proxy] Deployment + hardening** — Dockerfile (done), compose service (done), `.gitlab-ci.yml` image build + release jobs (done), connection-status banner / reconnect handling (done), `Y.UndoManager` collab-aware undo (done), UUID ids (done). Remaining: the production reverse proxy must route `wss://collab.<host>` WebSocket upgrades to the sidecar (config lives outside this repo) — required before this branch reaches production, since editing hard-requires the sidecar.
7. **[DONE] Template redesign (T1–T5)** — the same pipeline extended to org/global/suborg templates: single-template editor mode behind `template_id` URLs (T1), per-template URL navigation (T2), `template:<scope>:<id>` collab rooms (T3), the all-templates editing flow retired (T4), and finally standalone overview pages mirroring manage-content (T5): `/<area>/manage-templates` (org + suborg, where `<area>` is the `global-settings`/`suborg-settings` URL segment that carries the scope) and `/global-templates` are searchable table pages (`src/assets/pages/manage-templates/`) that create/duplicate/delete via the REST API and open templates in a dedicated editor page — `/<area>/edit-template`, or `/edit-global-template` for global templates. The editor never lists templates; visiting it without a `template_id` redirects to the overview.
8. **[DONE] Legacy removal** — the `COLLAB_ENABLED` flag and the entire legacy single-user editing path were removed: `fetchSlideshow` + the slideshow/template HTTP autosaves, `loadSingleTemplate`, `showSavingStatus`, and the numeric id counters for new ids (UUIDs always). Collab is the only editing flow; the sidecar is mandatory everywhere (dev compose includes it). The slideshow title rename remains an HTTP PATCH of `name`.

---

## 13. Resolved decisions and open questions

### Resolved

- **Separate service vs. fold into the SSE `polling-server` — RESOLVED: keep `collab-server` separate.**
  The reuse argument doesn't hold on inspection: `polling-server` has **no auth, no API key, and makes no backend calls** — it's a stateless relay (`/trigger-refresh` → `channel.broadcast` → SSE `/events`). The `COLLAB_SERVER_API_KEY` lives in `collab-server/.env`, not there. The only shared asset is "a Node service in Docker/CI," which `collab-server/` already has scaffolded.

  The decisive reason is **statefulness and scaling**, not code reuse:
  - SSE is a **stateless** broadcast relay → scales by **naive replication** (any replica can rebroadcast).
  - Yjs is **stateful** → one `Y.Doc` per slideshow lives in memory + `y-leveldb` on disk, and a given slideshow's doc must be owned by **exactly one** process. Two replicas holding the same doc diverge → data corruption. Yjs needs sticky per-room routing, not replication.

  Merging would weld a freely-replicable service to one that can't be replicated (blocking horizontal scaling of SSE), couple failure/deploy domains (a collab crash drops every display's refresh listener; a polling redeploy kills every live editing session), and force the lightweight relay to become stateful (disk volume for leveldb). Cost of separation is one small image mirroring the polling-server template — already scaffolded.

  *Escape hatch:* if this ever becomes a permanently single-instance, never-horizontally-scaled deployment, a single Node process could serve both `/events` (SSE) and `/collab` (WS upgrade). Not worth it now; separation keeps the scaling door open at negligible cost.

- **Graceful degrade vs. hard-require — RESOLVED: hard-require, no fallback.**
  The sidecar is mandatory for editing. There is **one** editing flow (collab); the legacy single-user HTTP autosave does not run in edit mode and is not used as a fallback. We explicitly do not want two complex persistence flows live at the same time. If the sidecar is unreachable, the editor goes read-only with a reconnect banner and retries with backoff (Yjs replays buffered edits on reconnect) — see §11.

- **leveldb crash-cache — RESOLVED (for now): disabled by default, Django is the durable store.**
  Implemented as an *optional* layer (`lib/persistence.js`): if `LEVELDB_PATH` is set **and** `y-leveldb` loads, it mirrors updates to disk and restores on cold start; otherwise the sidecar logs and runs Django-only. Off by default because `y-leveldb` pulls in the native `leveldown`, which has no musl/alpine prebuild and would break `npm install` on the `node:24-alpine` image the sibling sidecars use. Acceptable because durability does not depend on it: committed edits live in Django (debounced write-back + final flush on last disconnect), and while clients are connected the full Y.Doc state is replicated in every browser and re-syncs on reconnect. To enable later: switch `collab-server` to a glibc base image (e.g. `node:24-bookworm-slim`), add `y-leveldb` to dependencies, set `LEVELDB_PATH`, mount a volume.

- **Cold-start auth for seed — RESOLVED: collab key.**
  Seed reads via `GET /api/collab/load/<id>/` authenticated with `X-COLLAB-KEY` (`HasCollabServerKey`), same secret as write-back. No user-token passthrough.

- **`SPECIAL_SAVE_ENABLED` / `resolveSlidesForSpecialSave` — RESOLVED: the transform runs server-side at persist.**
  Global templates must persist with media asset ids resolved to direct file
  URLs (they render org-independently). `CollabTemplatePersistView`
  (`app/views/collab.py`, `_resolve_global_template_assets`) applies the
  transform for `template:global:*` persists, mirroring the old frontend
  `resolveSlidesForSpecialSave` exactly (image `content`; mask `maskSourceId`
  / `contentMediaId`; already-URL values untouched). The collab doc stays
  canonical (asset ids); Django resolves Documents natively, no extra HTTP
  hops. The `?special_save` URL param still exists but now only switches
  font scoping to global (fontUtils.js).

### Open questions

- **Slideshow rename:** keep HTTP PATCH `name`, or move `name` into the `meta` map?
- **Awareness lock robustness:** is optimistic clientID tiebreak acceptable for v1, or do we want a `Y.Map("locks")` + reaper from the start?
