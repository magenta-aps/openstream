// Shared Yjs helpers for the content-engine collaborative binding.
//
// Y.Doc structure (must match collab-server/lib/slidesDoc.js):
//   ydoc.getMap("meta")     -> preview_width, preview_height, name, mode
//   ydoc.getArray("slides") -> Y.Array<Y.Map(slide)>, slide.elements ->
//                              Y.Array<Y.Map(element)>
//
// Elements are their own Y.Map so concurrent edits to different elements merge
// independently. Field sub-objects (borderData, ...) are stored as plain JSON
// values: a single locked writer owns an element at a time.

import * as Y from "yjs";

// Transaction origin tag for writes this client makes into the doc, so the
// Y -> store observer can ignore them (and not echo our own edits back).
export const LOCAL_ORIGIN = "local";

// Per-client, never synced or persisted. Includes the slideshow undo stacks
// and the template frontend-only metadata (mirrors buildSlideDataForSave's
// FRONTEND_ONLY_KEYS) so a template's synced slide stays clean slide_data;
// each client reconstructs this metadata from its own URL/scope/seed. These
// keys don't exist on slideshow slides, so listing them here is a no-op there.
export const LOCAL_ONLY_KEYS = new Set([
  "undoStack",
  "redoStack",
  "templateId",
  "templateOriginalName",
  "isSuborgTemplate",
  "isGlobalTemplate",
  "organisationId",
  "suborganisationId",
  "parentTemplate",
  "categoryId",
  "tagIds",
  "categoryName",
  "tagNames",
  "created_at",
  "updated_at",
  "aspect_ratio",
  "preview_width",
  "preview_height",
]);

// Strip proxies / non-clonable wrappers and produce a plain JSON value safe to
// store in a Y type. store.slides values are Proxy-wrapped by the persisted
// state observer; Yjs must receive plain values.
function toPlain(value) {
  if (value === null || typeof value !== "object") return value;
  return JSON.parse(JSON.stringify(value));
}

export function jsonEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Drop array entries whose `id` already appeared (keeping the first); entries
// without an id are left untouched. Yjs merges by internal CRDT identity, not
// by our `id` field, so a merge of two seeded states can leave two distinct
// Y.Maps sharing one id. Deduping here means a doubled doc is never rendered;
// reconcileMapArray heals the doc itself on the next local push.
function dedupById(arr) {
  if (!Array.isArray(arr)) return arr;
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const id = item == null ? undefined : item.id;
    if (id != null) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    out.push(item);
  }
  return out;
}

function dedupSlidesById(slides) {
  const deduped = dedupById(slides);
  for (const slide of deduped) {
    if (slide && Array.isArray(slide.elements)) {
      slide.elements = dedupById(slide.elements);
    }
  }
  return deduped;
}

// Slide display order is carried by a per-slide `position` field rather than by
// the slides Y.Array order, so a reorder never has to move (and thus recreate)
// a slide's Y.Map — which would discard a collaborator's in-flight element
// edits. Sort a materialized array into display order; a stable sort keeps the
// existing order for any slide missing a numeric position (legacy / seeding).
// MUST match the server's slidesDoc.js sort so persisted Django order agrees.
function sortSlidesByPosition(slides) {
  return slides
    .map((slide, index) => ({ slide, index }))
    .sort((a, b) => {
      const pa =
        typeof a.slide?.position === "number" ? a.slide.position : a.index;
      const pb =
        typeof b.slide?.position === "number" ? b.slide.position : b.index;
      return pa - pb || a.index - b.index;
    })
    .map((entry) => entry.slide);
}

// Materialize the whole doc to the shape applySlideshowData() expects.
//
// The result is deep-cloned because Y.Map#toJSON returns plain-JSON field
// values (a table's `data`, borderData, ...) BY REFERENCE: the very objects
// held inside the doc. Once such a value lands in the store, an in-place edit
// (e.g. `element.data[r][c] = text`) would also mutate the doc's copy, so the
// next push compares the edited value against itself, sees no change, and the
// edit never reaches the server — it is silently lost on reload/publish.
export function materializeYDoc(ydoc) {
  const meta = ydoc.getMap("meta");
  return {
    slides: sortSlidesByPosition(
      dedupSlidesById(toPlain(ydoc.getArray("slides").toJSON())),
    ),
    preview_width: meta.get("preview_width") ?? null,
    preview_height: meta.get("preview_height") ?? null,
    name: meta.get("name") ?? null,
    mode: meta.get("mode") ?? null,
    aspect_ratio: meta.get("aspect_ratio") ?? null,
  };
}

export function isDocEmpty(ydoc) {
  return ydoc.getArray("slides").length === 0 && ydoc.getMap("meta").size === 0;
}

// --- writing plain JS slides/elements into Y types (integrate-first) ---

// Set/replace only the fields that differ; remove keys no longer present.
// `nestedArrayKey` (if given) is reconciled separately by the caller, not here.
function reconcileScalarFields(ymap, obj, nestedArrayKey) {
  for (const [k, v] of Object.entries(obj)) {
    if (LOCAL_ONLY_KEYS.has(k)) continue;
    if (k === nestedArrayKey) continue;
    const plain = toPlain(v);
    if (!jsonEqual(ymap.get(k), plain)) ymap.set(k, plain);
  }
  for (const k of [...ymap.keys()]) {
    if (k === nestedArrayKey) continue;
    if (!(k in obj)) ymap.delete(k);
  }
}

function populateElementMap(yel, elObj) {
  reconcileScalarFields(yel, elObj, null);
}

function populateSlideMap(yslide, slideObj) {
  reconcileScalarFields(yslide, slideObj, "elements");
  let yelements = yslide.get("elements");
  if (!(yelements instanceof Y.Array)) {
    yelements = new Y.Array();
    yslide.set("elements", yelements);
  }
  reconcileElementsArray(yelements, slideObj.elements || []);
}

function indexOfId(yarr, id) {
  for (let i = 0; i < yarr.length; i++) {
    if (yarr.get(i).get("id") === id) return i;
  }
  return -1;
}

// Generic keyed reconcile of a Y.Array<Y.Map> against a plain array of objects
// keyed by `id`: removes, inserts, reorders, and field-updates in place.
function reconcileMapArray(yarr, items, populate) {
  const ids = new Set(items.map((it) => it.id));
  // Remove entries not in the desired set, plus any duplicate-id entries
  // (keeping the first occurrence). The duplicate removal heals a doc that a
  // prior Yjs merge left with two Y.Maps sharing one id — which the
  // index-of-first-id matching below could otherwise never collapse. Iterate
  // forward, only advancing when an entry is kept, so deletions stay in sync.
  const seen = new Set();
  for (let i = 0; i < yarr.length; ) {
    const id = yarr.get(i).get("id");
    if (!ids.has(id) || seen.has(id)) {
      yarr.delete(i, 1);
    } else {
      seen.add(id);
      i++;
    }
  }
  items.forEach((item, idx) => {
    const yi = indexOfId(yarr, item.id);
    if (yi === -1) {
      const ymap = new Y.Map();
      yarr.insert(Math.min(idx, yarr.length), [ymap]);
      populate(ymap, item);
    } else if (yi !== idx) {
      // Yjs has no in-place move; recreate at the new position. The recreated
      // item's children get fresh Y identity, which is fine for a reorder.
      yarr.delete(yi, 1);
      const ymap = new Y.Map();
      yarr.insert(Math.min(idx, yarr.length), [ymap]);
      populate(ymap, item);
    } else {
      populate(yarr.get(idx), item);
    }
  });
}

function reconcileElementsArray(yelements, elements) {
  reconcileMapArray(yelements, elements, populateElementMap);
}

// Reconcile the slides Y.Array by id WITHOUT reordering it: remove absent /
// duplicate-id entries, append new slides, and field-update existing ones in
// place. Display order is written into each slide's `position` field (from the
// desired array index), so a reorder only updates that scalar and never
// recreates a slide's Y.Map — preserving the element Y.Maps a collaborator may
// be editing. (Elements within a slide still reconcile order-sensitively.)
function reconcileSlidesNoMove(yarr, slides) {
  const ids = new Set(slides.map((s) => s.id));
  const seen = new Set();
  for (let i = 0; i < yarr.length; ) {
    const id = yarr.get(i).get("id");
    if (!ids.has(id) || seen.has(id)) {
      yarr.delete(i, 1);
    } else {
      seen.add(id);
      i++;
    }
  }
  slides.forEach((slide, idx) => {
    const desired =
      slide.position === idx ? slide : { ...slide, position: idx };
    const yi = indexOfId(yarr, slide.id);
    if (yi === -1) {
      const yslide = new Y.Map();
      yarr.push([yslide]);
      populateSlideMap(yslide, desired);
    } else {
      populateSlideMap(yarr.get(yi), desired);
    }
  });
}

// Reconcile the entire store.slides array into the doc. Caller wraps this in a
// ydoc.transact(..., LOCAL_ORIGIN).
export function reconcileSlidesArray(ydoc, slides, meta) {
  reconcileSlidesNoMove(ydoc.getArray("slides"), slides);
  const ymeta = ydoc.getMap("meta");
  if (
    meta.preview_width != null &&
    ymeta.get("preview_width") !== meta.preview_width
  ) {
    ymeta.set("preview_width", meta.preview_width);
  }
  if (
    meta.preview_height != null &&
    ymeta.get("preview_height") !== meta.preview_height
  ) {
    ymeta.set("preview_height", meta.preview_height);
  }
}

export { Y };
