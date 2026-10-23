/**
 * Editor state: the system being edited (a draft of the API payload), what is
 * selected, the active tool and floor, and undo/redo history.
 *
 * Every edit goes through edit(), which records an undo step, runs the
 * mutation on the draft and tells subscribers to re-render. Derived data
 * (routes, validation) is computed lazily from the draft by validation.js.
 */

const MAX_HISTORY = 200;

export const state = {
  system: null,
  mapId: null,
  tool: "select",
  // [{kind: "screen" | "poi" | "stop" | "node" | "edge", id, ...}]
  selection: [],
  layers: {
    walkways: true,
    screens: true,
    pois: true,
    connectors: true,
    labels: true,
  },
  mapOpacity: 1,
  savedJson: "",
  saving: false,
  // Walkway nodes just created at a crossing; they pulse briefly.
  freshNodes: new Set(),
};

const listeners = new Set();
let undoStack = [];
let redoStack = [];
let temporaryCounter = 0;

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-render everything that depends on the state. */
export function notify(reason = "change") {
  for (const listener of listeners) listener(reason);
}

const snapshot = () => JSON.stringify(state.system);

/** Load a system as the new saved baseline. */
export function load(system, { keepHistory = false } = {}) {
  state.system = system;
  state.savedJson = snapshot();
  if (!keepHistory) {
    undoStack = [];
    redoStack = [];
  }
  if (!system.maps.some((m) => m.id === state.mapId)) {
    state.mapId = system.maps[0]?.id ?? null;
  }
  state.selection = state.selection.filter((item) => findSelected(item));
  notify("load");
}

/** Apply an edit to the draft, recording an undo step. */
export function edit(mutate, { merge = false } = {}) {
  const before = snapshot();
  mutate(state.system);
  if (snapshot() === before) return;
  // Consecutive edits of the same field (typing in an input) share one step.
  if (
    !merge ||
    !undoStack.length ||
    undoStack[undoStack.length - 1].merge !== merge
  ) {
    undoStack.push({ json: before, merge });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
  }
  redoStack = [];
  notify("edit");
}

function restore(json) {
  state.system = JSON.parse(json);
  state.selection = state.selection.filter((item) => findSelected(item));
  if (!state.system.maps.some((m) => m.id === state.mapId)) {
    state.mapId = state.system.maps[0]?.id ?? null;
  }
  notify("edit");
}

export function undo() {
  const step = undoStack.pop();
  if (!step) return;
  redoStack.push(snapshot());
  restore(step.json);
}

export function redo() {
  const json = redoStack.pop();
  if (!json) return;
  undoStack.push({ json: snapshot(), merge: false });
  restore(json);
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
export const isDirty = () => state.system && snapshot() !== state.savedJson;

/** A temporary id for a new object; the save response maps it to a real id. */
export function temporaryId(prefix) {
  temporaryCounter += 1;
  return `tmp-${prefix}-${Date.now().toString(36)}-${temporaryCounter}`;
}

/** A local id for walkway nodes and edges (they live inside the map's JSON). */
export function walkwayId(prefix) {
  temporaryCounter += 1;
  return `${prefix}${Date.now().toString(36)}${temporaryCounter.toString(36)}`;
}

export const currentMap = () =>
  state.system?.maps.find((m) => m.id === state.mapId) || null;

export const mapById = (id) =>
  state.system?.maps.find((m) => String(m.id) === String(id)) || null;

export function setTool(tool) {
  state.tool = tool;
  notify("tool");
}

export function setMap(mapId) {
  state.mapId = mapId;
  state.selection = [];
  notify("map");
}

export function select(items, { add = false } = {}) {
  const list = Array.isArray(items) ? items : [items];
  if (add) {
    for (const item of list) {
      const index = state.selection.findIndex((s) => sameItem(s, item));
      if (index >= 0) state.selection.splice(index, 1);
      else state.selection.push(item);
    }
  } else {
    state.selection = list.filter(Boolean);
  }
  notify("selection");
}

// Screens and places are identified by id alone; connector stops, walkway
// nodes and edges also need their map.
const MAP_SCOPED = new Set(["stop", "node", "edge"]);

// A place's outline corners and entrances are identified by the place's id
// and their position in its list.
const PLACE_PARTS = { vertex: "outline", door: "doors" };

const sameItem = (a, b) =>
  a.kind === b.kind &&
  String(a.id) === String(b.id) &&
  (!MAP_SCOPED.has(a.kind) || String(a.map) === String(b.map)) &&
  (!PLACE_PARTS[a.kind] || Number(a.index) === Number(b.index));

export const isSelected = (item) =>
  state.selection.some((s) => sameItem(s, item));

/** The object a selection entry points at, or null if it no longer exists. */
export function findSelected(item) {
  const system = state.system;
  if (!system) return null;
  switch (item.kind) {
    case "screen":
      return (
        system.screens.find((s) => String(s.id) === String(item.id)) || null
      );
    case "poi":
      return system.pois.find((p) => String(p.id) === String(item.id)) || null;
    case "stop": {
      const connector = system.connectors.find(
        (c) => String(c.id) === String(item.id),
      );
      return (
        connector?.stops.find((s) => String(s.map) === String(item.map)) || null
      );
    }
    case "vertex":
    case "door": {
      const poi = system.pois.find((p) => String(p.id) === String(item.id));
      return poi?.[PLACE_PARTS[item.kind]]?.[Number(item.index)] || null;
    }
    case "node":
    case "edge": {
      const map = mapById(item.map);
      const list = map?.walkways?.[item.kind === "node" ? "nodes" : "edges"];
      return list?.find((n) => n.id === item.id) || null;
    }
    default:
      return null;
  }
}

/** Replace temporary ids after a save, so selections and the floor survive. */
export function remapIds(idMap) {
  const remap = (value) =>
    value !== null && value !== undefined && idMap[String(value)] !== undefined
      ? idMap[String(value)]
      : value;
  state.mapId = remap(state.mapId);
  state.selection = state.selection.map((item) => ({
    ...item,
    id: item.kind === "node" || item.kind === "edge" ? item.id : remap(item.id),
    map: remap(item.map),
  }));
}
