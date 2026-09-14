// Two-way binding between the local plain-JS store (store.slides) and the
// shared Y.Doc:
//   - Local -> Y: on any store mutation (the existing persisted-state observer),
//     debounced, reconcile store.slides into the doc under LOCAL_ORIGIN.
//   - Y -> Local: on remote doc changes, apply them into store.slides in place
//     (preserving object identity by id so selection survives) and re-render
//     only what changed.
//
// Per-element locking (Phase 4) guarantees a single writer per element, so the
// keyed reconcile below never has to merge concurrent edits to the same field.

import { store, syncIdCountersFromSlides } from "../slideStore.js";
import {
  subscribeToPersistedStateChanges,
  suspendPersistedStateNotifications,
} from "../persistedStateObserver.js";
import {
  loadSlide,
  scaleAllSlides,
  updateSlideElement,
  updateSlideElementGeometry,
} from "../renderSlide.js";
import { renderHooks } from "../renderHooks.js";
import { getElementEditorDisposer } from "../../elements/elementRendererRegistry.js";
import {
  LOCAL_ONLY_KEYS,
  LOCAL_ORIGIN,
  jsonEqual,
  materializeYDoc,
  reconcileSlidesArray,
} from "./collabYjs.js";

const LOCAL_DEBOUNCE_MS = 150;

// --- plain-ifying the store for the Local -> Y direction ---

function plainSlide(slide) {
  const copy = {};
  for (const [k, v] of Object.entries(slide)) {
    if (LOCAL_ONLY_KEYS.has(k)) continue;
    copy[k] = v;
  }
  // JSON round-trip strips proxies and leaves plain JSON for Yjs.
  return JSON.parse(JSON.stringify(copy));
}

function plainSlides() {
  return store.slides.map(plainSlide);
}

// --- structural diffing for the Y -> Local direction ---

function slideShape(slide) {
  return {
    id: slide.id,
    elements: (slide.elements || []).map((e) => e.id),
  };
}

// Structural = slide set/order changed, or any slide's element set/order
// changed. Field-only changes are handled with targeted element re-renders.
function isStructuralChange(oldSlides, newSlides) {
  if (oldSlides.length !== newSlides.length) return true;
  return !jsonEqual(oldSlides.map(slideShape), newSlides.map(slideShape));
}

function changedElementIdsForCurrentSlide(oldSlides, newSlides) {
  const idx = store.currentSlideIndex;
  const oldSlide = oldSlides[idx];
  const newSlide = newSlides[idx];
  const changed = new Set();
  if (!oldSlide || !newSlide || oldSlide.id !== newSlide.id) return changed;
  const oldById = new Map((oldSlide.elements || []).map((e) => [e.id, e]));
  (newSlide.elements || []).forEach((ne) => {
    if (!jsonEqual(oldById.get(ne.id), ne)) changed.add(ne.id);
  });
  return changed;
}

// Element fields that map to the container's position/size/stacking only, and
// can be applied to the existing DOM node without rebuilding it. A remote edit
// that changed nothing else is updated in place so an iframe/embed/video
// element doesn't reload on this client (see updateSlideElementGeometry).
const GEOMETRY_ONLY_KEYS = new Set([
  "gridX",
  "gridY",
  "gridWidth",
  "gridHeight",
  "zIndex",
]);

// True if oldEl and newEl differ ONLY in geometry/stacking fields (and at least
// one such field actually changed).
function onlyGeometryChanged(oldEl, newEl) {
  let changed = false;
  const keys = new Set([...Object.keys(oldEl), ...Object.keys(newEl)]);
  for (const k of keys) {
    if (jsonEqual(oldEl[k], newEl[k])) continue;
    if (!GEOMETRY_ONLY_KEYS.has(k)) return false;
    changed = true;
  }
  return changed;
}

// Re-render one element that a remote change modified. A move/resize/restack-
// only change updates the existing node's geometry in place (recreating it
// would reload an iframe/embed/video element's content); any other field
// change falls back to a full re-render.
function rerenderChangedElement(oldEl, el) {
  if (
    oldEl &&
    onlyGeometryChanged(oldEl, el) &&
    updateSlideElementGeometry(el)
  ) {
    return;
  }
  updateSlideElement(el);
}

// Elements present on the current slide before but gone after. Match the
// current slide by id, NOT positional index: a remote reorder/delete shifts
// indices (that's the whole point of the position model), so indexing by the
// old index would see a different slide and force a needless full reload that
// destroys the element the user is editing. Returns null only when the current
// slide was actually removed from the doc — that's when a full reload (to show
// a different slide) is genuinely needed.
function removedElementsOnCurrentSlide(oldSlides, newSlides) {
  const curId = oldSlides[store.currentSlideIndex]?.id;
  if (curId == null) return null;
  const oldSlide = oldSlides.find((s) => s.id === curId);
  const newSlide = newSlides.find((s) => s.id === curId);
  if (!newSlide) return null;
  const newIds = new Set((newSlide.elements || []).map((e) => e.id));
  return (oldSlide.elements || []).filter((e) => !newIds.has(e.id));
}

// Persistent elements live on one slide but render on EVERY slide's canvas, so a
// remote delete of a persistent element on a slide this client isn't viewing
// leaves an orphan node here: removedElementsOnCurrentSlide (current slide only)
// misses it and loadSlide never removes orphans. Return any persistent element
// present before but gone from the whole document now, so the caller can drop
// its DOM node regardless of which slide is in view.
function removedPersistentElements(oldSlides, newSlides) {
  const newIds = new Set();
  newSlides.forEach((s) => (s.elements || []).forEach((e) => newIds.add(e.id)));
  const removed = [];
  oldSlides.forEach((s) =>
    (s.elements || []).forEach((e) => {
      if (e.isPersistent && !newIds.has(e.id)) removed.push(e);
    }),
  );
  return removed;
}

// Slide-level fields that affect the canvas (vs. just the slide selector).
const VISUAL_SLIDE_KEYS = [
  "backgroundColor",
  "backgroundImage",
  "backgroundSize",
  "backgroundRepeat",
  "backgroundPosition",
  // Margin / grid / snap settings: applied to the live grid, margin inset and
  // Slide Settings panel only inside loadSlide (via applySlideSettings), so a
  // remote change must reload the current slide to take effect on this client.
  "slideSettings",
];

// A slide's non-element, non-local fields (name, duration, activation, bg, ...).
function slideMeta(slide) {
  const meta = {};
  for (const [k, v] of Object.entries(slide)) {
    if (k === "elements" || LOCAL_ONLY_KEYS.has(k)) continue;
    meta[k] = v;
  }
  return meta;
}

function anySlideMetaChanged(oldSlides, newSlides) {
  const oldById = new Map(oldSlides.map((s) => [s.id, s]));
  return newSlides.some((ns) => {
    const os = oldById.get(ns.id);
    return os && !jsonEqual(slideMeta(os), slideMeta(ns));
  });
}

function currentSlideVisualChanged(oldSlides, newSlides) {
  const cur = newSlides[store.currentSlideIndex];
  if (!cur) return false;
  const os = oldSlides.find((s) => s.id === cur.id);
  if (!os) return false;
  return VISUAL_SLIDE_KEYS.some((k) => !jsonEqual(os[k], cur[k]));
}

// --- applying plain objects onto live store objects (identity-preserving) ---

function applyOnto(target, source) {
  for (const k of Object.keys(target)) {
    if (LOCAL_ONLY_KEYS.has(k)) continue;
    if (!(k in source)) delete target[k];
  }
  for (const [k, v] of Object.entries(source)) {
    if (k === "elements") continue;
    if (!jsonEqual(target[k], v)) target[k] = v;
  }
}

function reconcileElementObjs(targetEls, sourceEls) {
  const byId = new Map((targetEls || []).map((e) => [e.id, e]));
  return sourceEls.map((se) => {
    const existing = byId.get(se.id);
    if (!existing) return se;
    applyOnto(existing, se);
    return existing;
  });
}

function reconcileStoreSlides(newSlides) {
  const byId = new Map(store.slides.map((s) => [s.id, s]));
  const result = newSlides.map((ns) => {
    const existing = byId.get(ns.id);
    if (!existing) return ns;
    existing.elements = reconcileElementObjs(
      existing.elements || [],
      ns.elements || [],
    );
    applyOnto(existing, ns);
    return existing;
  });
  store.slides = result;
}

// The currently-running binding, exposed so non-collab features (e.g. version
// restore) can replace the whole document through the same write+apply path
// remote edits use, instead of mutating store.slides directly.
let activeBinding = null;

/**
 * Replace every slide in the shared document with `slides` (a plain array, e.g.
 * a restored published version). Writes them into the Y.Doc under LOCAL_ORIGIN
 * — so the change propagates to other editors and persists — then applies the
 * doc back into the local store and re-renders. Keyed by slide id, so it is
 * idempotent and never leaves stale slides behind. Returns false if no binding
 * is active.
 */
export function replaceAllSlides(
  slides,
  { preview_width, preview_height } = {},
) {
  if (!activeBinding) return false;
  const { ydoc, applyRemote, cancelPendingPush } = activeBinding;
  // Drop any debounced local edit first. Restore deliberately discards
  // unpublished work, and leaving it pending would make applyRemote() flush the
  // old store back over the version we are about to write.
  cancelPendingPush();
  const plain = JSON.parse(JSON.stringify(slides || []));
  ydoc.transact(() => {
    reconcileSlidesArray(ydoc, plain, {
      preview_width: preview_width ?? store.emulatedWidth,
      preview_height: preview_height ?? store.emulatedHeight,
    });
  }, LOCAL_ORIGIN);
  // The LOCAL_ORIGIN write above is ignored by the doc observer, so apply it to
  // the local store/canvas explicitly (the same routine remote edits use).
  applyRemote();
  return true;
}

/**
 * Push any debounced local edit into the shared doc RIGHT NOW and return the
 * doc, so the caller can prove to the sidecar that its edits arrived (see
 * collabFlush.js). Publishing reads Django, which is up to two debounces
 * behind the canvas: this one and the sidecar's write-back. Returns null if no
 * binding is active (non-collab editing).
 */
export function flushPendingLocalEdits() {
  if (!activeBinding) return null;
  activeBinding.flushPendingPush();
  return activeBinding.ydoc;
}

/**
 * Mirror the slideshow name into the shared doc's meta so a rename propagates
 * to other collaborators (Django remains the persistence source of truth via
 * the rename PATCH; this is just the live-notify channel). Written under
 * LOCAL_ORIGIN, so this client's observer ignores it — the local title is
 * already updated by the inline editor. Returns false if no binding is active.
 */
export function setDocName(name) {
  if (!activeBinding || name == null) return false;
  const { ydoc } = activeBinding;
  const ymeta = ydoc.getMap("meta");
  if (ymeta.get("name") === name) return true;
  ydoc.transact(() => {
    ymeta.set("name", name);
  }, LOCAL_ORIGIN);
  return true;
}

// --- 3-way merge for the mid-debounce flush ---
//
// When a remote change arrives while a local edit is still debounced, the flush
// must push ONLY the local user's pending changes — pushing the whole store
// would overwrite the collaborator's edit that just landed in the doc. Merge
// three states keyed by id: `base` (the doc state we last synced), `local` (the
// current store, carrying the pending edit), and `remote` (the current doc,
// carrying the incoming change). Per-element locking makes this conflict-free:
// the local user can only have edited elements no one else holds, so "local
// wins where it changed vs base, else keep remote" never fights a concurrent
// edit to the same element. A null base degrades to "local wins everywhere"
// (the previous whole-store behaviour), which is a safe fallback.
function locallyChanged(localVal, baseVal) {
  return !jsonEqual(localVal, baseVal);
}

function mergeElements(base, local, remote) {
  const baseById = new Map((base || []).map((e) => [e.id, e]));
  const remoteById = new Map((remote || []).map((e) => [e.id, e]));
  const result = [];
  const taken = new Set();

  // Walk local order (preserves local reorders/adds; drops local deletes).
  (local || []).forEach((le) => {
    const be = baseById.get(le.id);
    const re = remoteById.get(le.id);
    if (re === undefined) {
      // Not in remote: locally added (absent from base) -> keep; otherwise
      // remotely deleted -> honour that delete unless we changed it locally.
      if (be === undefined || locallyChanged(le, be)) result.push(le);
    } else {
      // In both: our edit wins only where we changed it vs base; else remote.
      result.push(locallyChanged(le, be) ? le : re);
    }
    taken.add(le.id);
  });

  // Append remote-added elements we don't have, so a remote add isn't dropped.
  (remote || []).forEach((re) => {
    if (taken.has(re.id) || baseById.has(re.id)) return;
    result.push(re);
  });

  return result;
}

// Field-level merge of a slide's non-element keys: keep the local value only
// where we changed it vs base; otherwise keep remote's.
function mergeSlideMeta(merged, base, local) {
  const keys = new Set([
    ...Object.keys(base || {}),
    ...Object.keys(local || {}),
  ]);
  keys.forEach((k) => {
    if (k === "elements") return;
    const lv = local ? local[k] : undefined;
    const bv = base ? base[k] : undefined;
    if (!locallyChanged(lv, bv)) return;
    if (lv === undefined) delete merged[k];
    else merged[k] = lv;
  });
}

function mergeLocalChanges(base, local, remote) {
  const baseById = new Map((base || []).map((s) => [s.id, s]));
  const remoteById = new Map((remote || []).map((s) => [s.id, s]));
  const result = [];
  const taken = new Set();

  (local || []).forEach((ls) => {
    const bs = baseById.get(ls.id);
    const rs = remoteById.get(ls.id);
    if (rs === undefined) {
      // Locally added -> keep; remotely deleted -> drop unless changed locally.
      if (bs === undefined || locallyChanged(ls, bs)) result.push(ls);
    } else {
      const merged = { ...rs };
      merged.elements = mergeElements(
        bs ? bs.elements : [],
        ls.elements || [],
        rs.elements || [],
      );
      mergeSlideMeta(merged, bs, ls);
      result.push(merged);
    }
    taken.add(ls.id);
  });

  // Append remote-added slides we don't have, so a remote add isn't dropped.
  (remote || []).forEach((rs) => {
    if (taken.has(rs.id) || baseById.has(rs.id)) return;
    result.push(rs);
  });

  return result;
}

export function startBinding(ydoc) {
  const yslides = ydoc.getArray("slides");
  const ymeta = ydoc.getMap("meta");

  let applyingRemote = false;
  let debounceTimer = null;
  // Plain snapshot of the doc state this client last synced (after each push or
  // apply). Diffing the store against it isolates the local user's pending
  // changes for the mid-debounce flush (see mergeLocalChanges). Initialised to
  // the doc we just loaded — the store was populated from the same doc, so they
  // start in agreement.
  let lastSynced = materializeYDoc(ydoc).slides;

  function pushLocalToY() {
    debounceTimer = null;
    if (applyingRemote) return;
    const slides = plainSlides();
    ydoc.transact(() => {
      reconcileSlidesArray(ydoc, slides, {
        preview_width: store.emulatedWidth,
        preview_height: store.emulatedHeight,
      });
    }, LOCAL_ORIGIN);
    // Doc and store now agree; these plain slides become the next merge base.
    lastSynced = slides;
  }

  function onLocalChange() {
    if (applyingRemote) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(pushLocalToY, LOCAL_DEBOUNCE_MS);
  }

  function applyRemote() {
    // Merge any pending (debounced) local edits into the doc FIRST, so the
    // snapshot applied below cannot revert them (the later debounce fire
    // would be a no-op and the edit silently lost). Push ONLY the local
    // delta (a 3-way merge against lastSynced), not the whole store — a
    // whole-store flush would overwrite the collaborator's change that just
    // landed in the doc, reverting their edit. Transacting inside an observer
    // is supported by Yjs: the data change applies synchronously, only its
    // events are deferred — and they carry LOCAL_ORIGIN, which the observer
    // ignores.
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
      const merged = mergeLocalChanges(
        lastSynced,
        plainSlides(),
        materializeYDoc(ydoc).slides,
      );
      ydoc.transact(() => {
        reconcileSlidesArray(ydoc, merged, {
          preview_width: store.emulatedWidth,
          preview_height: store.emulatedHeight,
        });
      }, LOCAL_ORIGIN);
    }
    applyingRemote = true;
    const resume = suspendPersistedStateNotifications();
    try {
      const data = materializeYDoc(ydoc);
      const newSlides = data.slides;
      // Diff against what is currently rendered (the store), not a snapshot
      // of the last reconcile: this re-renders exactly what the reconcile
      // below mutates, and skips elements whose store state already matches
      // the doc (e.g. our own just-flushed edits — re-rendering those would
      // reset carets/selection mid-edit).
      const oldSlides = plainSlides();
      // Remember which slide this client is viewing so a remote add/remove/
      // reorder can keep it in view by id rather than by positional index.
      const prevSlideId = oldSlides[store.currentSlideIndex]?.id ?? null;

      const dimsChanged =
        (data.preview_width != null &&
          data.preview_width !== store.emulatedWidth) ||
        (data.preview_height != null &&
          data.preview_height !== store.emulatedHeight);
      if (data.preview_width != null) store.emulatedWidth = data.preview_width;
      if (data.preview_height != null)
        store.emulatedHeight = data.preview_height;

      const structural = isStructuralChange(oldSlides, newSlides);
      // Elements removed from the current slide (null = the current slide's
      // identity changed, so a full reload is needed). Computed before
      // reconcile, while the store still holds the old state.
      const removedEls = structural
        ? removedElementsOnCurrentSlide(oldSlides, newSlides)
        : undefined;
      // Persistent elements deleted on a slide we aren't viewing still render
      // (orphaned) on the current canvas; collect them so the surgical path can
      // remove their nodes too. Computed before reconcile, across all slides.
      const removedPersistentEls = structural
        ? removedPersistentElements(oldSlides, newSlides)
        : undefined;
      const changedElementIds = structural
        ? null
        : changedElementIdsForCurrentSlide(oldSlides, newSlides);
      const metaChanged =
        !structural && anySlideMetaChanged(oldSlides, newSlides);
      const visualChanged =
        metaChanged && currentSlideVisualChanged(oldSlides, newSlides);

      reconcileStoreSlides(newSlides);
      syncIdCountersFromSlides();
      // Store and doc now agree; record the merged state as the next base for
      // the local-delta flush. Cloned because reconcileStoreSlides may adopt
      // newSlides objects into the store (where they get proxied/mutated).
      lastSynced = JSON.parse(JSON.stringify(newSlides));

      // If the element this client had selected was removed by the applied
      // change (version restore, an undone add, …), drop the now-dangling
      // selection so its toolbars/handles don't linger and its lock is
      // released. deselectElement no-ops when nothing is selected.
      const sel = store.selectedElementData;
      if (
        sel &&
        !store.slides.some((s) =>
          (s.elements || []).some((e) => e.id === sel.id),
        )
      ) {
        renderHooks.deselectElement();
      }

      if (structural) {
        // A remote add/remove/reorder shifts positional indices; keep viewing
        // the same slide by id instead of whatever now sits at the old index.
        // If our slide was removed, clamp to the nearest valid index.
        const sameIdx =
          prevSlideId == null
            ? -1
            : store.slides.findIndex((s) => s.id === prevSlideId);
        store.currentSlideIndex =
          sameIdx !== -1
            ? sameIdx
            : Math.min(store.currentSlideIndex, store.slides.length - 1);
        // The slide didn't change, only its index did. Tell loadSlide it's the
        // same slide so it refreshes in place (skipping existing nodes) rather
        // than fade-clearing the canvas — otherwise prepareGridContainer, seeing
        // currentSlideIndex !== lastSlideIndex, would drop the element the user
        // is editing. The force-reload path below ignores this anyway.
        store.lastSlideIndex = store.currentSlideIndex;

        const cur = store.slides[store.currentSlideIndex];
        if (removedEls === null) {
          // Current slide itself changed (slide added/removed/reordered) —
          // force a clean rebuild of the canvas.
          if (cur) loadSlide(cur, ".preview-slide", false, true);
        } else {
          // Same slide: remove deleted elements' DOM (loadSlide skips existing
          // and never removes orphans), then render any newly-added elements.
          removedEls.forEach((el) => {
            document.getElementById("el-" + el.id)?.remove();
            getElementEditorDisposer(el.type)?.(el.id);
          });
          // Also drop any persistent element deleted on another slide — its
          // orphaned node lingers here otherwise (see removedPersistentElements).
          // Overlap with removedEls is harmless: both removals are idempotent.
          removedPersistentEls.forEach((el) => {
            document.getElementById("el-" + el.id)?.remove();
            getElementEditorDisposer(el.type)?.(el.id);
          });
          if (cur) loadSlide(cur);
        }
        renderHooks.updateSlideSelector();
      } else {
        if (changedElementIds && changedElementIds.size) {
          const cur = store.slides[store.currentSlideIndex];
          const oldCur = oldSlides[store.currentSlideIndex];
          const oldById = new Map(
            (oldCur?.elements || []).map((e) => [e.id, e]),
          );
          (cur?.elements || []).forEach((el) => {
            if (!changedElementIds.has(el.id)) return;
            rerenderChangedElement(oldById.get(el.id), el);
          });
        }
        // Persistent elements live on one slide but render on every slide's
        // canvas, so the current-slide diff above misses edits to them when we
        // are viewing a different slide. Re-render any persistent element that
        // changed on another slide.
        const curId = store.slides[store.currentSlideIndex]?.id;
        const oldAllById = new Map();
        oldSlides.forEach((s) =>
          (s.elements || []).forEach((e) => oldAllById.set(e.id, e)),
        );
        store.slides.forEach((s) => {
          if (s.id === curId) return; // current slide handled above
          (s.elements || []).forEach((el) => {
            if (!el.isPersistent) return;
            const oldEl = oldAllById.get(el.id);
            if (jsonEqual(oldEl, el)) return;
            rerenderChangedElement(oldEl, el);
          });
        });
        // An element un-pinned remotely (persistent -> non-persistent) stops
        // rendering on every canvas, but its orphaned node lingers here: the
        // loop above skips it (!isPersistent), the current-slide diff misses it
        // (it lives on another slide), and its node still carries is-persistent
        // so loadSlide's cleanup spares it too. Drop the node for any element
        // that was persistent before and no longer renders on this canvas.
        const newAllById = new Map();
        store.slides.forEach((s) =>
          (s.elements || []).forEach((e) => newAllById.set(e.id, e)),
        );
        const curElems = store.slides[store.currentSlideIndex]?.elements || [];
        oldAllById.forEach((oldEl, id) => {
          if (!oldEl.isPersistent) return;
          const newEl = newAllById.get(id);
          if (!newEl || newEl.isPersistent) return; // gone (structural) or still pinned
          // Still legitimately rendered here? On the current slide (handled by
          // the current-slide diff), or an unpinned element whose origin is the
          // current slide. Otherwise its node is an orphan — remove it.
          const rendersHere =
            curElems.some((e) => e.id === id) ||
            newEl.originSlideIndex === store.currentSlideIndex;
          if (rendersHere) return;
          document.getElementById("el-" + id)?.remove();
          getElementEditorDisposer(oldEl.type)?.(id);
        });
        if (metaChanged) {
          // Slide name/duration/badges live in the slide selector.
          renderHooks.updateSlideSelector();
          // Background color/image affect the canvas; reload the current slide.
          if (visualChanged) {
            const cur = store.slides[store.currentSlideIndex];
            if (cur) loadSlide(cur);
          }
        }
      }
      if (dimsChanged) scaleAllSlides();
      // Reflect a collaborator's slideshow rename in the editor title. The
      // hook diffs and no-ops when unchanged or while the local user is
      // mid-rename, so calling it on every remote change is cheap.
      renderHooks.updateSlideshowTitle(data.name);
    } catch (err) {
      console.error("[collab] failed to apply remote change:", err);
    } finally {
      resume();
      applyingRemote = false;
      // Re-rendering rebuilds element DOM; let lock indicators re-apply.
      document.dispatchEvent(new CustomEvent("collab:rerendered"));
    }
  }

  const onRemote = (_events, txn) => {
    if (txn && txn.origin === LOCAL_ORIGIN) return;
    applyRemote();
  };

  yslides.observeDeep(onRemote);
  ymeta.observe(onRemote);
  const unsubscribeLocal = subscribeToPersistedStateChanges(onLocalChange);

  // Expose this binding for external whole-document replacements (see
  // replaceAllSlides). applyRemote materializes the doc into the store and
  // re-renders; cancelPendingPush drops a debounced local edit so it can't be
  // flushed over an external replacement; flushPendingPush is its opposite —
  // it commits that edit immediately (used before publishing).
  activeBinding = {
    ydoc,
    applyRemote,
    cancelPendingPush() {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    },
    flushPendingPush() {
      if (!debounceTimer) return;
      clearTimeout(debounceTimer);
      pushLocalToY();
    },
  };

  return function stopBinding() {
    if (debounceTimer) clearTimeout(debounceTimer);
    yslides.unobserveDeep(onRemote);
    ymeta.unobserve(onRemote);
    unsubscribeLocal();
    activeBinding = null;
  };
}
