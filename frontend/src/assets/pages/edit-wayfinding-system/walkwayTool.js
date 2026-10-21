/**
 * The walkway tool (WAYFINDING_SPEC.md §5.2): click to add points, double-click
 * or Enter to finish, Esc to cancel, Shift for 0°/45°/90° lines. Points snap
 * onto nearby nodes and edges, and crossings are joined automatically.
 */
import { gettext } from "../../utils/locales.js";
import { addOverlayExtra } from "./overlay.js";
import { currentMap, edit, notify, state, undo, walkwayId } from "./state.js";
import { registerTool } from "./tools.js";
import { registerModule } from "./toolRegistry.js";
import {
  addSegment,
  constrainAngle,
  resolveTarget,
  snapTarget,
} from "./walkways.js";

// Snap radius in screen pixels (fixed, §11).
const SNAP_PIXELS = 12;
const FRESH_MILLISECONDS = 1500;

let lastNodeId = null;
let editsInPolyline = 0;
let preview = null;
let canvasRef = null;

const aspect = (map) => (map.image_width || 1) / (map.image_height || 1);

/** Snap radius in the walkway module's scaled units (image heights). */
function snapRadius(map) {
  return SNAP_PIXELS / ((map.image_height || 1) * canvasRef.zoom);
}

function lastNode(map) {
  return map.walkways.nodes.find((n) => n.id === lastNodeId) || null;
}

function targetFor(point, event) {
  const map = currentMap();
  const radius = snapRadius(map);
  const from = lastNode(map);
  if (event.shiftKey && from) {
    const constrained = constrainAngle([from.x, from.y], point, aspect(map));
    // Straight lines only snap onto nodes, so they stay straight.
    const snapped = snapTarget(
      map.walkways,
      constrained,
      aspect(map),
      radius,
      0,
    );
    return snapped.type === "node"
      ? snapped
      : { type: "free", point: constrained };
  }
  return snapTarget(map.walkways, point, aspect(map), radius, radius);
}

function markFresh(ids) {
  for (const id of ids) state.freshNodes.add(id);
  setTimeout(() => {
    for (const id of ids) state.freshNodes.delete(id);
    notify("fresh");
  }, FRESH_MILLISECONDS);
}

function finish() {
  lastNodeId = null;
  editsInPolyline = 0;
  preview = null;
  notify("walkway");
}

function cancel() {
  for (let i = 0; i < editsInPolyline; i += 1) undo();
  finish();
}

const walkwayTool = {
  hint: () =>
    gettext(
      "Click to add points. Double-click or Enter to finish, Esc to cancel. Hold Shift for straight lines.",
    ),

  pointerDown({ event, point }) {
    const map = currentMap();
    const target = targetFor(point, event);
    if (target.point) {
      target.point = target.point.map((v) => Math.max(0, Math.min(1, v)));
    }
    let created = [];
    let nodeId = null;
    const mapId = map.id;
    edit((system) => {
      const draft = system.maps.find((m) => m.id === mapId);
      const walkways = draft.walkways;
      nodeId = resolveTarget(walkways, target, walkwayId);
      if (lastNodeId && lastNodeId !== nodeId) {
        const result = addSegment(walkways, lastNodeId, nodeId, walkwayId);
        draft.walkways = result.walkways;
        created = result.created;
      }
    });
    editsInPolyline += 1;
    if (target.type === "edge") created.push(nodeId);
    if (created.length) markFresh(created);
    lastNodeId = nodeId;
  },

  pointerMove({ event, point }) {
    if (!currentMap()) return;
    preview = { point, target: targetFor(point, event) };
    notify("walkway-preview");
  },

  doubleClick() {
    finish();
  },

  keyDown(event) {
    if (event.key === "Enter") {
      finish();
      return true;
    }
    if (event.key === "Escape" && lastNodeId) {
      cancel();
      return true;
    }
    return false;
  },

  cancel() {
    finish();
  },
};

// The segment being drawn and where the next point will snap to.
addOverlayExtra(({ canvas, svg, map, svgElement }) => {
  if (state.tool !== "walkway" || !preview) return;
  const target = preview.target;
  let end = target.point;
  if (target.type === "node") {
    const node = map.walkways.nodes.find((n) => n.id === target.id);
    if (node) end = [node.x, node.y];
  }
  if (!end) return;
  const [ex, ey] = canvas.toScreen(end[0], end[1]);
  const from = lastNode(map);
  if (from) {
    const [sx, sy] = canvas.toScreen(from.x, from.y);
    svg.appendChild(
      svgElement("line", {
        x1: sx,
        y1: sy,
        x2: ex,
        y2: ey,
        class: "wf-draft-line",
      }),
    );
  }
  if (target.type !== "free") {
    svg.appendChild(
      svgElement("circle", { cx: ex, cy: ey, r: 9, class: "wf-snap-marker" }),
    );
  }
});

registerTool("walkway", walkwayTool);
registerModule(
  {
    init({ canvas }) {
      canvasRef = canvas;
    },
  },
  [
    {
      id: "walkway",
      icon: "timeline",
      key: "w",
      label: () => gettext("Walkway"),
    },
  ],
);
