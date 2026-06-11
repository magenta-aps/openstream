// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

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

// Materialize the whole doc to the shape applySlideshowData() expects.
export function materializeYDoc(ydoc) {
  const meta = ydoc.getMap("meta");
  return {
    slides: ydoc.getArray("slides").toJSON(),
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
  for (let i = yarr.length - 1; i >= 0; i--) {
    if (!ids.has(yarr.get(i).get("id"))) yarr.delete(i, 1);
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

// Reconcile the entire store.slides array into the doc. Caller wraps this in a
// ydoc.transact(..., LOCAL_ORIGIN).
export function reconcileSlidesArray(ydoc, slides, meta) {
  reconcileMapArray(ydoc.getArray("slides"), slides, populateSlideMap);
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
