/**
 * Draws the current map's objects on the canvas overlay (WAYFINDING_SPEC.md
 * §5.9 visual language): walkways and their nodes in SVG, the dashed lines
 * joining pins to walkways, and HTML pins for screens, places and connector
 * stops. Each drawn object carries data-kind/data-id/data-map so pointer
 * events can find what was hit.
 */
import { doorKey, stopKey, pinKey } from "../../utils/wayfinding/routing.js";
import { CONNECTOR_ICONS, placeIcon } from "../../utils/wayfinding/icons.js";
import { state, isSelected } from "./state.js";
import {
  derived,
  doorDirection,
  entranceDirection,
  pinStatus,
} from "./validation.js";

const SVG = "http://www.w3.org/2000/svg";
// Distinct tints for disconnected walkway parts.
const COMPONENT_COLORS = [
  "#0057d7",
  "#d35d08",
  "#8853d3",
  "#007f51",
  "#9700b9",
];
const LABEL_MIN_SPACING = 56;

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return element;
}

const categoryOf = (poi) =>
  state.system.categories.find((c) => String(c.id) === String(poi.category));

/** Extra drawing hooks (e.g. the walkway being drawn, a route preview). */
const extras = new Set();
export function addOverlayExtra(draw) {
  extras.add(draw);
}

/** The place a selected place, corner or entrance belongs to, if one. */
function selectedPlaceId() {
  const kinds = new Set(["poi", "vertex", "door"]);
  const ids = new Set(
    state.selection.filter((s) => kinds.has(s.kind)).map((s) => String(s.id)),
  );
  return ids.size === 1 ? [...ids][0] : null;
}

/** The place whose corner or entrance is selected (not the place itself). */
function ownerOfSelectedPart() {
  const parts = state.selection.filter(
    (s) => s.kind === "vertex" || s.kind === "door",
  );
  const ids = new Set(parts.map((s) => String(s.id)));
  return ids.size === 1 ? [...ids][0] : null;
}

/**
 * Places' outlines, the corners of the selected place's outline, and every
 * place's entrances. Corners and entrances can be selected and dragged.
 */
function drawPlaceShapes(map, svg, pins, toScreen) {
  const active = selectedPlaceId();
  const handle = (className, kind, poi, index, point, content = []) => {
    const [left, top] = toScreen(point.x, point.y);
    const item = { kind, id: poi.id, index };
    const node = document.createElement("div");
    const status = kind === "door" && pinStatus(kind, poi.id, map.id, index);
    node.className = `${className}${isSelected(item) ? " is-selected" : ""}${
      status === "error" ? " has-error" : ""
    }`;
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    Object.assign(node.dataset, { kind, id: poi.id, map: map.id, index });
    node.append(...content);
    pins.appendChild(node);
  };
  const group = svgElement("g", { class: "wf-outlines" });
  for (const poi of state.system.pois) {
    if (poi.map !== map.id) continue;
    const outline = poi.outline || [];
    const isActive = String(poi.id) === active;
    if (outline.length >= 3) {
      const shape = svgElement("polygon", {
        points: outline.map((p) => toScreen(p.x, p.y).join(",")).join(" "),
        class: `wf-outline${isActive ? " is-active" : ""}`,
      });
      const color = categoryOf(poi)?.color;
      if (color) shape.style.setProperty("--wf-outline-color", color);
      group.appendChild(shape);
      if (isActive) {
        outline.forEach((point, index) =>
          handle("wf-vertex", "vertex", poi, index, point),
        );
      }
    }
    (poi.doors || []).forEach((door, index) => {
      // A selected entrance is tied to its place's pin by a dashed line.
      if (isSelected({ kind: "door", id: poi.id, index })) {
        const [x1, y1] = toScreen(door.x, door.y);
        const [x2, y2] = toScreen(poi.x, poi.y);
        group.appendChild(
          svgElement("line", { x1, y1, x2, y2, class: "wf-owner-line" }),
        );
      }
      const content = [];
      // The way the entrance faces, with a handle to turn it.
      const direction = doorDirection(poi, index);
      if (direction) {
        const arrow = document.createElement("div");
        arrow.className = `wf-entrance${direction.auto ? " is-auto" : ""}`;
        arrow.style.transform = `rotate(${direction.degrees}deg)`;
        const turn = document.createElement("div");
        turn.className = "wf-rotate-handle";
        for (const element of [arrow, turn]) {
          Object.assign(element.dataset, {
            kind: "door",
            id: poi.id,
            map: map.id,
            index,
            handle: "rotate",
          });
        }
        arrow.appendChild(turn);
        content.push(arrow);
      }
      const symbol = document.createElement("span");
      symbol.className = "material-symbols-outlined";
      symbol.textContent = "door_front";
      content.push(symbol);
      handle("wf-door", "door", poi, index, door, content);
    });
  }
  svg.appendChild(group);
}

export function renderOverlay(canvas) {
  const svg = canvas.svg;
  const pins = canvas.pins;
  svg.replaceChildren();
  pins.replaceChildren();
  const map = state.system?.maps.find((m) => m.id === state.mapId);
  if (!map) return;
  const { attachments, components } = derived();
  const toScreen = (x, y) => canvas.toScreen(x, y);

  // Connector edges: pin -> where it joins the walkway.
  if (state.layers.walkways) {
    const lines = svgElement("g", { class: "wf-connector-edges" });
    const join = (key, x, y) => {
      const attachment = attachments.get(key);
      if (!attachment) return;
      const [x1, y1] = toScreen(x, y);
      const [x2, y2] = toScreen(attachment.x, attachment.y);
      lines.appendChild(
        svgElement("line", { x1, y1, x2, y2, class: "wf-connector-edge" }),
      );
    };
    for (const s of state.system.screens) {
      if (s.map === map.id) join(pinKey("screen", s.id), s.x, s.y);
    }
    for (const p of state.system.pois) {
      if (p.map !== map.id) continue;
      join(pinKey("poi", p.id), p.x, p.y);
      (p.doors || []).forEach((door, index) =>
        join(doorKey(p.id, index), door.x, door.y),
      );
    }
    for (const c of state.system.connectors) {
      for (const stop of c.stops) {
        if (stop.map === map.id) join(stopKey(c.id, map.id), stop.x, stop.y);
      }
    }
    svg.appendChild(lines);
  }

  // Walkways.
  if (state.layers.walkways) {
    const walkways = map.walkways || { nodes: [], edges: [] };
    const nodes = new Map(walkways.nodes.map((n) => [n.id, n]));
    const parts = components.get(map.id) || new Map();
    const multiple = new Set(parts.values()).size > 1;
    const edgeGroup = svgElement("g", { class: "wf-walkways" });
    for (const edge of walkways.edges) {
      const a = nodes.get(edge.a);
      const b = nodes.get(edge.b);
      if (!a || !b) continue;
      const [x1, y1] = toScreen(a.x, a.y);
      const [x2, y2] = toScreen(b.x, b.y);
      const item = { kind: "edge", id: edge.id, map: map.id };
      const color = multiple
        ? COMPONENT_COLORS[parts.get(edge.a) % COMPONENT_COLORS.length]
        : null;
      const visible = svgElement("line", {
        x1,
        y1,
        x2,
        y2,
        class: `wf-walkway${isSelected(item) ? " is-selected" : ""}`,
      });
      if (color) visible.style.stroke = color;
      const hit = svgElement("line", {
        x1,
        y1,
        x2,
        y2,
        class: "wf-walkway-hit",
        "data-kind": "edge",
        "data-id": edge.id,
        "data-map": map.id,
      });
      edgeGroup.append(visible, hit);
    }
    svg.appendChild(edgeGroup);

    const nodeGroup = svgElement("g", { class: "wf-nodes" });
    for (const node of walkways.nodes) {
      const [cx, cy] = toScreen(node.x, node.y);
      const item = { kind: "node", id: node.id, map: map.id };
      nodeGroup.appendChild(
        svgElement("circle", {
          cx,
          cy,
          r: 6,
          class: `wf-node${isSelected(item) ? " is-selected" : ""}${
            state.freshNodes.has(node.id) ? " is-fresh" : ""
          }`,
          "data-kind": "node",
          "data-id": node.id,
          "data-map": map.id,
        }),
      );
    }
    svg.appendChild(nodeGroup);
  }

  if (state.layers.pois) drawPlaceShapes(map, svg, pins, toScreen);

  // Pins.
  const placed = [];
  const addPin = ({
    kind,
    id,
    x,
    y,
    className,
    icon,
    color,
    label,
    rotation,
    entrance,
  }) => {
    const [left, top] = toScreen(x, y);
    const item = { kind, id, map: map.id };
    const pin = document.createElement("div");
    const status = pinStatus(kind, id, map.id);
    // The place a selected corner or entrance belongs to.
    const owner = kind === "poi" && String(id) === ownerOfSelectedPart();
    pin.className = `wf-pin ${className}${isSelected(item) ? " is-selected" : ""}${
      status === "error" ? " has-error" : ""
    }${status === "ok" ? " is-ok" : ""}${owner ? " is-owner" : ""}`;
    pin.style.left = `${left}px`;
    pin.style.top = `${top}px`;
    pin.dataset.kind = kind;
    pin.dataset.id = id;
    pin.dataset.map = map.id;
    // A screen's view cone or a place's entrance arrow, with a handle to
    // turn it.
    const direction = (className, degrees) => {
      const pointer = document.createElement("div");
      pointer.className = className;
      pointer.dataset.kind = kind;
      pointer.dataset.id = id;
      pointer.dataset.map = map.id;
      pointer.dataset.handle = "rotate";
      pointer.style.transform = `rotate(${degrees}deg)`;
      const handle = document.createElement("div");
      handle.className = "wf-rotate-handle";
      handle.dataset.kind = kind;
      handle.dataset.id = id;
      handle.dataset.map = map.id;
      handle.dataset.handle = "rotate";
      pointer.appendChild(handle);
      pin.appendChild(pointer);
    };
    if (rotation !== undefined) direction("wf-cone", rotation);
    if (entrance) {
      direction(
        `wf-entrance${entrance.auto ? " is-auto" : ""}`,
        entrance.degrees,
      );
    }
    const body = document.createElement("div");
    body.className = "wf-pin-body";
    if (color) body.style.background = color;
    const symbol = document.createElement("span");
    symbol.className = "material-symbols-outlined";
    symbol.textContent = icon;
    body.appendChild(symbol);
    pin.appendChild(body);
    if (label) {
      const text = document.createElement("div");
      text.className = "wf-pin-label";
      text.textContent = label;
      pin.appendChild(text);
      placed.push({ left, top, text });
    }
    pins.appendChild(pin);
  };

  if (state.layers.connectors) {
    for (const connector of state.system.connectors) {
      for (const stop of connector.stops) {
        if (stop.map !== map.id) continue;
        addPin({
          kind: "stop",
          id: connector.id,
          x: stop.x,
          y: stop.y,
          className: "wf-pin-stop",
          icon: CONNECTOR_ICONS[connector.type] || "swap_vert",
          label: state.layers.labels ? connector.name : "",
        });
      }
    }
  }
  if (state.layers.pois) {
    for (const poi of state.system.pois) {
      if (poi.map !== map.id) continue;
      const category = categoryOf(poi);
      addPin({
        kind: "poi",
        id: poi.id,
        x: poi.x,
        y: poi.y,
        className: "wf-pin-poi",
        icon: placeIcon(poi, category),
        color: category?.color,
        label: state.layers.labels ? poi.name : "",
        entrance: entranceDirection(poi),
      });
    }
  }
  if (state.layers.screens) {
    for (const screen of state.system.screens) {
      if (screen.map !== map.id) continue;
      addPin({
        kind: "screen",
        id: screen.id,
        x: screen.x,
        y: screen.y,
        className: "wf-pin-screen",
        icon: "tv",
        label: state.layers.labels ? screen.name : "",
        rotation: screen.rotation || 0,
      });
    }
  }

  // Hide labels that would overlap a label already shown.
  const shown = [];
  for (const entry of placed) {
    const crowded = shown.some(
      (other) =>
        Math.abs(other.left - entry.left) < LABEL_MIN_SPACING * 2 &&
        Math.abs(other.top - entry.top) < LABEL_MIN_SPACING / 2.5,
    );
    if (crowded) entry.text.hidden = true;
    else shown.push(entry);
  }

  for (const draw of extras) draw({ canvas, svg, pins, map, svgElement });
}
