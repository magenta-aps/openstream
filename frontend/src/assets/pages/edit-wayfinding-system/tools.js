/**
 * Canvas tools (WAYFINDING_SPEC.md §5.9 tool rail) and the pointer and
 * keyboard handling that drives them. Each tool is an object with optional
 * pointerDown/pointerMove/pointerUp/keyDown/cancel handlers that receive a
 * context: {event, point (normalized), target (what was hit), canvas}.
 */
import { clamp01 } from "./canvas.js";
import { removeItems } from "./walkways.js";
import {
  currentMap,
  edit,
  findSelected,
  isSelected,
  notify,
  redo,
  select,
  setTool,
  state,
  undo,
} from "./state.js";

const tools = new Map();
const TOOL_KEYS = {
  v: "select",
  h: "pan",
  w: "walkway",
  s: "screen",
  p: "poi",
  c: "connector",
  k: "calibrate",
};

export function registerTool(name, tool) {
  tools.set(name, tool);
}

export const activeTool = () => tools.get(state.tool) || tools.get("select");

/** What the pointer is over: {kind, id, map, handle, index} or null. */
function hitTarget(event) {
  const element = event.target.closest?.("[data-kind]");
  if (!element) return null;
  return {
    kind: element.dataset.kind,
    id: element.dataset.id,
    map: element.dataset.map,
    handle: element.dataset.handle || null,
    ...(element.dataset.index !== undefined && {
      index: Number(element.dataset.index),
    }),
  };
}

/** Resolve a hit's id to the id type stored in the draft (number or text). */
function normalizeTarget(target) {
  if (!target) return null;
  const sameId = (a) => String(a) === String(target.id);
  const map = state.system.maps.find(
    (m) => String(m.id) === String(target.map),
  );
  let id = target.id;
  if (target.kind === "screen")
    id = state.system.screens.find((s) => sameId(s.id))?.id;
  // A place's outline corners and entrances carry the place's id.
  if (["poi", "vertex", "door"].includes(target.kind))
    id = state.system.pois.find((p) => sameId(p.id))?.id;
  if (target.kind === "stop")
    id = state.system.connectors.find((c) => sameId(c.id))?.id;
  return { ...target, id, map: map?.id ?? target.map };
}

export function initPointerHandling(canvas) {
  const viewport = canvas.viewport;
  let pointer = null;

  // Controls floating over the canvas handle their own clicks.
  const isControl = (event) =>
    event.target.closest?.(".wf-zoom-controls, .wf-preview-panel, .wf-empty");

  viewport.addEventListener("pointerdown", (event) => {
    if (!state.system || !currentMap() || isControl(event)) return;
    viewport.setPointerCapture(event.pointerId);
    const panRequested =
      event.button === 1 || canvas.spaceDown || state.tool === "pan";
    if (panRequested) {
      canvas.startPan(event);
      pointer = { panning: true };
      return;
    }
    if (event.button !== 0) return;
    const context = {
      event,
      point: canvas.toNormalized(event),
      target: normalizeTarget(hitTarget(event)),
      canvas,
    };
    pointer = { panning: false };
    activeTool().pointerDown?.(context);
  });

  viewport.addEventListener("pointermove", (event) => {
    if (pointer?.panning) {
      canvas.movePan(event);
      return;
    }
    if (!state.system || !currentMap()) return;
    activeTool().pointerMove?.({
      event,
      point: canvas.toNormalized(event),
      target: normalizeTarget(hitTarget(event)),
      canvas,
      dragging: Boolean(pointer),
    });
  });

  const finish = (event) => {
    if (pointer?.panning) {
      canvas.endPan();
    } else if (pointer) {
      activeTool().pointerUp?.({
        event,
        point: canvas.toNormalized(event),
        target: normalizeTarget(hitTarget(event)),
        canvas,
      });
    }
    pointer = null;
  };
  viewport.addEventListener("pointerup", finish);
  viewport.addEventListener("pointercancel", finish);
  viewport.addEventListener("dblclick", (event) => {
    if (isControl(event)) return;
    activeTool().doubleClick?.({
      event,
      point: canvas.toNormalized(event),
      target: normalizeTarget(hitTarget(event)),
      canvas,
    });
  });
}

const isTyping = (element) =>
  element &&
  (element.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName));

export function initKeyboard(canvas) {
  document.addEventListener("keydown", (event) => {
    if (isTyping(event.target) || document.querySelector(".modal.show")) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (key === " ") {
      canvas.spaceDown = true;
      canvas.viewport.classList.add("is-pan-ready");
      event.preventDefault();
      return;
    }
    if (activeTool().keyDown?.(event)) return;
    if (key === "escape") {
      activeTool().cancel?.();
      select([]);
      return;
    }
    if (key === "delete" || key === "backspace") {
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (TOOL_KEYS[key] && tools.has(TOOL_KEYS[key])) {
      activeTool().cancel?.();
      setTool(TOOL_KEYS[key]);
    }
  });
  document.addEventListener("keyup", (event) => {
    if (event.key === " ") {
      canvas.spaceDown = false;
      canvas.viewport.classList.remove("is-pan-ready");
    }
  });
}

/** Delete everything selected. */
export function deleteSelection() {
  const selection = state.selection.filter((item) => findSelected(item));
  if (!selection.length) return;
  edit((system) => {
    const ids = (kind) =>
      selection.filter((s) => s.kind === kind).map((s) => String(s.id));
    const screens = ids("screen");
    const pois = ids("poi");
    system.screens = system.screens.filter(
      (s) => !screens.includes(String(s.id)),
    );
    system.pois = system.pois.filter((p) => !pois.includes(String(p.id)));
    removePlaceParts(system, selection);
    for (const stop of selection.filter((s) => s.kind === "stop")) {
      const connector = system.connectors.find(
        (c) => String(c.id) === String(stop.id),
      );
      if (connector) {
        connector.stops = connector.stops.filter(
          (s) => String(s.map) !== String(stop.map),
        );
      }
    }
    for (const map of system.maps) {
      const nodes = selection
        .filter((s) => s.kind === "node" && String(s.map) === String(map.id))
        .map((s) => s.id);
      const edges = selection
        .filter((s) => s.kind === "edge" && String(s.map) === String(map.id))
        .map((s) => s.id);
      if (nodes.length || edges.length) {
        map.walkways = removeItems(map.walkways, nodes, edges);
      }
    }
  });
  select([]);
}

// ---------------------------------------------------------------------------
// Select tool: select, move, rotate, box-select; drag on empty space pans.
// ---------------------------------------------------------------------------

/**
 * Remove selected outline corners and entrances. An outline needs three
 * corners, so removing one of the last three removes the whole outline.
 */
function removePlaceParts(system, selection) {
  for (const [kind, list] of [
    ["vertex", "outline"],
    ["door", "doors"],
  ]) {
    for (const poi of system.pois) {
      const indexes = new Set(
        selection
          .filter((s) => s.kind === kind && String(s.id) === String(poi.id))
          .map((s) => Number(s.index)),
      );
      if (!indexes.size) continue;
      poi[list] = (poi[list] || []).filter((_, index) => !indexes.has(index));
      if (kind === "vertex" && poi.outline.length < 3) poi.outline = [];
    }
  }
}

/** True if the normalized point lies inside the polygon of {x, y} points. */
function insidePolygon([x, y], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (
      a.y > y !== b.y > y &&
      x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

/** The place on the current map whose outline holds the point (the smallest). */
export function placeAt(point) {
  const map = currentMap();
  const area = (outline) =>
    Math.abs(
      outline.reduce((sum, a, index) => {
        const b = outline[(index + 1) % outline.length];
        return sum + a.x * b.y - b.x * a.y;
      }, 0),
    );
  return (
    state.system.pois
      .filter(
        (poi) =>
          poi.map === map?.id &&
          (poi.outline || []).length >= 3 &&
          insidePolygon(point, poi.outline),
      )
      .sort((a, b) => area(a.outline) - area(b.outline))[0] || null
  );
}

const movable = new Set(["screen", "poi", "stop", "node", "vertex", "door"]);
let drag = null;
let dragSequence = 0;

function positionOf(item) {
  const object = findSelected(item);
  return object ? [object.x, object.y] : null;
}

function setPosition(system, item, x, y) {
  const sameId = (o) => String(o.id) === String(item.id);
  let object = null;
  if (item.kind === "screen") object = system.screens.find(sameId);
  if (item.kind === "poi") object = system.pois.find(sameId);
  if (item.kind === "stop") {
    object = system.connectors
      .find(sameId)
      ?.stops.find((s) => String(s.map) === String(item.map));
  }
  if (item.kind === "node") {
    object = system.maps
      .find((m) => String(m.id) === String(item.map))
      ?.walkways.nodes.find((n) => n.id === item.id);
  }
  if (item.kind === "vertex" || item.kind === "door") {
    const poi = system.pois.find(sameId);
    object = poi?.[item.kind === "vertex" ? "outline" : "doors"]?.[item.index];
  }
  if (object) {
    object.x = clamp01(x);
    object.y = clamp01(y);
  }
}

/** Rotation in degrees (clockwise from up) from a pin to the pointer. */
function angleTo(canvas, from, event, snap) {
  const rect = canvas.viewport.getBoundingClientRect();
  const [sx, sy] = canvas.toScreen(from[0], from[1]);
  const dx = event.clientX - rect.left - sx;
  const dy = event.clientY - rect.top - sy;
  let angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (snap) angle = Math.round(angle / 15) * 15;
  // Round before wrapping, so 359.7° becomes 0, not 360.
  return (Math.round(angle) + 360) % 360;
}

// The direction a turnable pin points: a screen's view, a place's entrance
// direction, one of a place's entrances. Each finds the object holding the
// direction (with the pin's position) and names the field.
const sameIdAs = (target) => (o) => String(o.id) === String(target.id);
const TURNABLE = {
  screen: [(system, t) => system.screens.find(sameIdAs(t)), "rotation"],
  poi: [(system, t) => system.pois.find(sameIdAs(t)), "entrance_direction"],
  door: [
    (system, t) => system.pois.find(sameIdAs(t))?.doors?.[t.index],
    "direction",
  ],
};

/** True for the rotate handle of a pin that can be turned. */
export const isTurnHandle = (target) =>
  target?.handle === "rotate" && Boolean(TURNABLE[target.kind]);

// Pixels the pointer must move before a press on a handle turns the pin, so
// a click doesn't set a direction by accident.
const TURN_THRESHOLD = 4;
let turnSequence = 0;

/** Start turning the pin `target` from a pointer press. */
export function startTurn(target, event) {
  turnSequence += 1;
  return {
    target,
    sequence: turnSequence,
    start: [event.clientX, event.clientY],
    moved: false,
  };
}

/** Point the turned pin at the pointer; one undo step per turn. */
export function turnTo(canvas, turn, event) {
  if (!turn.moved) {
    const distance = Math.hypot(
      event.clientX - turn.start[0],
      event.clientY - turn.start[1],
    );
    if (distance < TURN_THRESHOLD) return;
    turn.moved = true;
  }
  const { target, sequence } = turn;
  const [find, field] = TURNABLE[target.kind];
  const pin = find(state.system, target);
  if (!pin) return;
  const degrees = angleTo(canvas, [pin.x, pin.y], event, event.shiftKey);
  edit(
    (system) => {
      const draft = find(system, target);
      if (draft) draft[field] = degrees;
    },
    { merge: `rotate-${sequence}` },
  );
}

const selectTool = {
  pointerDown({ event, point, target, canvas }) {
    if (isTurnHandle(target)) {
      drag = { type: "rotate", turn: startTurn(target, event) };
      select(target);
      return;
    }
    if (target && target.kind !== "edge" && movable.has(target.kind)) {
      if (event.shiftKey) {
        select(target, { add: true });
      } else if (!isSelected(target)) {
        select(target);
      }
      dragSequence += 1;
      drag = {
        type: "move",
        start: point,
        sequence: dragSequence,
        items: state.selection
          .filter((item) => movable.has(item.kind))
          .map((item) => ({ item, from: positionOf(item) }))
          .filter((entry) => entry.from),
      };
      return;
    }
    if (target?.kind === "edge") {
      select(target, { add: event.shiftKey });
      return;
    }
    if (event.shiftKey) {
      drag = { type: "box", start: point, current: point };
      return;
    }
    drag = { type: "pan-or-click", start: [event.clientX, event.clientY] };
    canvas.startPan(event);
  },

  pointerMove({ event, point, canvas }) {
    if (!drag) return;
    if (drag.type === "pan-or-click") {
      canvas.movePan(event);
      return;
    }
    if (drag.type === "rotate") {
      turnTo(canvas, drag.turn, event);
      return;
    }
    if (drag.type === "move") {
      const dx = point[0] - drag.start[0];
      const dy = point[1] - drag.start[1];
      edit(
        (system) => {
          for (const { item, from } of drag.items) {
            setPosition(system, item, from[0] + dx, from[1] + dy);
          }
        },
        { merge: `move-${drag.sequence}` },
      );
      return;
    }
    if (drag.type === "box") {
      drag.current = point;
      notify("box");
    }
  },

  pointerUp({ event, point, canvas }) {
    if (drag?.type === "pan-or-click") {
      canvas.endPan();
      const moved = Math.hypot(
        event.clientX - drag.start[0],
        event.clientY - drag.start[1],
      );
      if (moved < 4) {
        // A click inside a place's outline selects the place.
        const poi = placeAt(point);
        select(poi ? { kind: "poi", id: poi.id } : []);
      }
    }
    if (drag?.type === "box") {
      const [x1, y1] = drag.start;
      const [x2, y2] = drag.current;
      const inside = (x, y) =>
        x >= Math.min(x1, x2) &&
        x <= Math.max(x1, x2) &&
        y >= Math.min(y1, y2) &&
        y <= Math.max(y1, y2);
      const map = currentMap();
      const items = [];
      for (const s of state.system.screens) {
        if (s.map === map.id && inside(s.x, s.y))
          items.push({ kind: "screen", id: s.id });
      }
      for (const p of state.system.pois) {
        if (p.map === map.id && inside(p.x, p.y))
          items.push({ kind: "poi", id: p.id });
      }
      for (const c of state.system.connectors) {
        for (const stop of c.stops) {
          if (stop.map === map.id && inside(stop.x, stop.y)) {
            items.push({ kind: "stop", id: c.id, map: map.id });
          }
        }
      }
      for (const n of map.walkways.nodes) {
        if (inside(n.x, n.y))
          items.push({ kind: "node", id: n.id, map: map.id });
      }
      drag = null;
      select(items, { add: event.shiftKey });
      return;
    }
    drag = null;
  },

  cancel() {
    drag = null;
    notify("box");
  },
};

/** The selection rectangle while box-selecting. */
export function selectionBox() {
  return drag?.type === "box" ? [drag.start, drag.current] : null;
}

registerTool("select", selectTool);
registerTool("pan", {});
