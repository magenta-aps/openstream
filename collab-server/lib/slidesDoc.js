// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Canonical Y.Doc <-> Django JSON conversion for a slideshow.
//
// Y.Doc structure (see collab-server/DESIGN.md §4):
//   ydoc.getMap("meta")     -> preview_width, preview_height, name, mode
//   ydoc.getArray("slides") -> Y.Array<Y.Map(slide)>
//        slide.elements     -> Y.Array<Y.Map(element)>
//
// Elements are their own Y.Map so concurrent edits to different elements merge
// independently (Phase 3 binding/locking relies on this granularity). Field
// sub-objects (borderData, boxShadowData, ...) are stored as plain JSON values
// because a single locked writer owns an element at a time.

// Load the CommonJS build of Yjs — the SAME module instance that
// y-websocket/bin/utils.cjs loads via require("yjs"). Importing "yjs" as ESM
// would resolve to dist/yjs.mjs (a second instance), and Y types created from
// it are not recognized inside y-websocket's doc ("Unexpected content type").
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Y = require("yjs");

// Transaction origin tag for seed writes, so the write-back observer can ignore
// them (seeding from Django must not trigger a write back to Django).
export const SEED_ORIGIN = "seed";

// Per-client, never persisted or synced.
const LOCAL_ONLY_KEYS = new Set(["undoStack", "redoStack"]);

// Parse a room name into a typed descriptor:
//   "slideshow:<id>"        -> { type: "slideshow", id }
//   "template:<scope>:<id>" -> { type: "template", scope, id }  (org|global|suborg)
// Returns null for unrecognised rooms.
export function parseRoom(docName) {
  let m = /^slideshow:(\d+)$/.exec(docName || "");
  if (m) return { type: "slideshow", id: m[1] };
  m = /^template:(org|global|suborg):(\d+)$/.exec(docName || "");
  if (m) return { type: "template", scope: m[1], id: m[2] };
  return null;
}

// Drop array entries whose `id` already appeared (keeping the first); entries
// without an id are left untouched. Yjs merges by internal CRDT identity, not
// by our `id` field, so a doc that was seeded twice and then merged can hold
// two distinct Y.Maps sharing one id. This collapses them — a defensive
// backstop so a doubled doc is never materialized, persisted, or re-seeded.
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

// Dedup slides by id and, within each surviving slide, dedup elements by id.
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
// the slides Y.Array order, so a reorder never moves (and thus recreates) a
// slide's Y.Map. Sort a materialized array into display order before it is
// persisted back to Django, so non-collab consumers (player, previews) read
// the correct order. Stable: slides missing a numeric position keep array
// order. MUST match the frontend collabYjs.js sortSlidesByPosition.
function sortByPosition(slides) {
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

// Raw materialization shared by both room types: { slides, preview_*, name }.
export function materializeSlides(ydoc) {
  const meta = ydoc.getMap("meta");
  return {
    slides: sortByPosition(dedupSlidesById(ydoc.getArray("slides").toJSON())),
    preview_width: meta.get("preview_width") ?? null,
    preview_height: meta.get("preview_height") ?? null,
    name: meta.get("name") ?? null,
    aspect_ratio: meta.get("aspect_ratio") ?? null,
  };
}

export function isEmpty(ydoc) {
  return ydoc.getArray("slides").length === 0 && ydoc.getMap("meta").size === 0;
}

// Stable signature of a materialized payload, used to skip a write-back when the
// doc serializes to exactly what Django already holds (idempotent reconciliation
// writes from the keyed binding emit Yjs updates without changing content).
export function materializeSignature(materialized) {
  return JSON.stringify([
    materialized.slides,
    materialized.preview_width ?? null,
    materialized.preview_height ?? null,
  ]);
}

// Build an element Y.Map into an already-integrated parent Y.Array. We attach
// the child first (push), then populate it — Yjs requires nested types to be
// integrated into their parent before being read/written.
function appendElement(yelements, elObj) {
  const yel = new Y.Map();
  yelements.push([yel]);
  for (const [k, v] of Object.entries(elObj)) yel.set(k, v);
}

function appendSlide(yslides, slideObj, index) {
  const yslide = new Y.Map();
  yslides.push([yslide]);
  let elements = null;
  let hasPosition = false;
  for (const [k, v] of Object.entries(slideObj)) {
    if (LOCAL_ONLY_KEYS.has(k)) continue;
    if (k === "elements" && Array.isArray(v)) {
      elements = new Y.Array();
      yslide.set("elements", elements);
      for (const elObj of v) appendElement(elements, elObj);
    } else {
      if (k === "position") hasPosition = true;
      yslide.set(k, v);
    }
  }
  if (elements === null) yslide.set("elements", new Y.Array());
  // Display order is carried by `position`; assign it from seed order when the
  // persisted Django payload predates positional ordering, so the doc always
  // has a position to sort by.
  if (!hasPosition) yslide.set("position", index);
}

// Populate an empty Y.Doc from a Django payload. No-op-safe on missing fields.
export function seed(ydoc, json) {
  const slides = dedupSlidesById(
    Array.isArray(json?.slides) ? json.slides : [],
  );
  ydoc.transact(() => {
    const yslides = ydoc.getArray("slides");
    slides.forEach((slideObj, index) => appendSlide(yslides, slideObj, index));
    const meta = ydoc.getMap("meta");
    if (json?.preview_width != null)
      meta.set("preview_width", json.preview_width);
    if (json?.preview_height != null)
      meta.set("preview_height", json.preview_height);
    if (json?.name != null) meta.set("name", json.name);
    if (json?.mode != null) meta.set("mode", json.mode);
    if (json?.aspect_ratio != null) meta.set("aspect_ratio", json.aspect_ratio);
  }, SEED_ORIGIN);
}
