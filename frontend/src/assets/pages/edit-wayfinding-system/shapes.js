/**
 * A place's outline and entrances (WAYFINDING_SPEC.md §5.4): the tools that
 * draw them, their section in the place editor, and property editors for a
 * selected corner or entrance. Corners and entrances are moved and deleted
 * with the select tool, like walkway points.
 */
import { gettext } from "../../utils/locales.js";
import { clamp01 } from "./canvas.js";
import { addOverlayExtra } from "./overlay.js";
import { registerProperties } from "./panel.js";
import { addPoiSection, angleControl } from "./places.js";
import { edit, findSelected, notify, select, setTool, state } from "./state.js";
import { deleteSelection, registerTool } from "./tools.js";
import { doorDirection } from "./validation.js";
import { registerModule } from "./toolRegistry.js";
import { button, element, field, heading } from "./ui.js";

// Screen pixels within which a click closes the outline or lands on it.
const SNAP_PIXELS = 12;

let canvasRef = null;
// The place being drawn on: {poiId, points: [[x, y]], hover: [x, y] | null}.
let drawing = null;

const placeById = (id) =>
  state.system?.pois.find((p) => String(p.id) === String(id)) || null;

const screenDistance = (a, b) => {
  const [ax, ay] = canvasRef.toScreen(a[0], a[1]);
  const [bx, by] = canvasRef.toScreen(b[0], b[1]);
  return Math.hypot(ax - bx, ay - by);
};

/** The closest point on the place's outline, if within snapping distance. */
function snapToOutline(poi, point) {
  const outline = (poi.outline || []).map((p) => [p.x, p.y]);
  let best = null;
  outline.forEach((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const [ax, ay] = canvasRef.toScreen(a[0], a[1]);
    const [bx, by] = canvasRef.toScreen(b[0], b[1]);
    const [px, py] = canvasRef.toScreen(point[0], point[1]);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(
      0,
      Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq),
    );
    const distance = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (distance <= SNAP_PIXELS && (!best || distance < best.distance)) {
      best = {
        distance,
        point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
      };
    }
  });
  return best ? best.point : point;
}

function backToPlace(poiId) {
  drawing = null;
  setTool("select");
  if (placeById(poiId)) select({ kind: "poi", id: placeById(poiId).id });
}

function finishOutline() {
  const { poiId, points } = drawing;
  if (points.length >= 3) {
    edit((system) => {
      const poi = system.pois.find((p) => String(p.id) === String(poiId));
      if (poi) poi.outline = points.map(([x, y]) => ({ x, y }));
    });
  }
  backToPlace(poiId);
}

const outlineTool = {
  hint: () =>
    gettext(
      "Click the corners of the place. Click the first corner, double-click or press Enter to finish. Esc cancels.",
    ),

  pointerDown({ point }) {
    if (!drawing) return;
    const clamped = [clamp01(point[0]), clamp01(point[1])];
    const { points } = drawing;
    if (
      points.length >= 3 &&
      screenDistance(points[0], clamped) <= SNAP_PIXELS
    ) {
      finishOutline();
      return;
    }
    // A double-click's second press lands on the corner just added.
    const last = points[points.length - 1];
    if (last && screenDistance(last, clamped) < 3) return;
    points.push(clamped);
    notify("outline");
  },

  pointerMove({ point }) {
    if (!drawing) return;
    drawing.hover = point;
    notify("outline");
  },

  doubleClick() {
    if (drawing) finishOutline();
  },

  keyDown(event) {
    if (!drawing) return false;
    if (event.key === "Enter") {
      finishOutline();
      return true;
    }
    if (event.key === "Escape") {
      backToPlace(drawing.poiId);
      return true;
    }
    return false;
  },

  cancel() {
    if (drawing) backToPlace(drawing.poiId);
  },
};

const doorTool = {
  hint: () =>
    gettext(
      "Click where the place has an entrance; clicks near its outline land on it. Press Enter or Esc when done.",
    ),

  pointerDown({ point }) {
    const poi = drawing && placeById(drawing.poiId);
    if (!poi) return;
    const [x, y] = snapToOutline(poi, point);
    edit((system) => {
      const target = system.pois.find((p) => String(p.id) === String(poi.id));
      if (target) {
        // Entrances replace the entrance direction.
        target.entrance_direction = null;
        target.doors = [
          ...(target.doors || []),
          { x: clamp01(x), y: clamp01(y), direction: null },
        ];
      }
    });
  },

  keyDown(event) {
    if (!drawing || !["Enter", "Escape"].includes(event.key)) return false;
    backToPlace(drawing.poiId);
    return true;
  },

  cancel() {
    if (drawing) backToPlace(drawing.poiId);
  },
};

// The outline being drawn.
addOverlayExtra(({ canvas, svg, svgElement }) => {
  if (state.tool !== "outline" || !drawing) return;
  const points = [...drawing.points];
  if (drawing.hover) points.push(drawing.hover);
  if (!points.length) return;
  const screenPoints = points
    .map(([x, y]) => canvas.toScreen(x, y).join(","))
    .join(" ");
  // A light fill shows the shape so far without hiding the map under it.
  svg.append(
    svgElement("polygon", { points: screenPoints, class: "wf-draft-outline" }),
    svgElement("polyline", { points: screenPoints, class: "wf-draft-line" }),
  );
  drawing.points.forEach(([x, y], index) => {
    const [cx, cy] = canvas.toScreen(x, y);
    // The first corner closes the outline: it stands out, and more so when
    // the pointer is close enough to close it.
    const closes =
      index === 0 &&
      drawing.points.length >= 3 &&
      drawing.hover &&
      screenDistance(drawing.points[0], drawing.hover) <= SNAP_PIXELS;
    svg.appendChild(
      svgElement("circle", {
        cx,
        cy,
        r: index === 0 ? 8 : 5,
        class: `wf-snap-marker${index === 0 ? " is-first" : ""}${closes ? " is-ready" : ""}`,
      }),
    );
  });
});

function startTool(tool, poi) {
  drawing = { poiId: poi.id, points: [], hover: null };
  setTool(tool);
}

addPoiSection((container, poi) => {
  const outline = poi.outline || [];
  const shape = element("div", "d-flex flex-wrap gap-2");
  if (outline.length) {
    shape.append(
      button(gettext("Redraw"), "draw", () => startTool("outline", poi)),
      button(gettext("Remove"), "close", () =>
        edit((system) => {
          const target = system.pois.find((p) => p.id === poi.id);
          if (target) target.outline = [];
        }),
      ),
    );
  } else {
    shape.appendChild(
      button(gettext("Draw outline"), "pentagon", () =>
        startTool("outline", poi),
      ),
    );
  }
  container.appendChild(
    field(
      gettext("Outline"),
      shape,
      outline.length
        ? gettext(
            "Drag the corners to adjust it. Select a corner and press Delete to remove it.",
          )
        : gettext(
            "The place's shape. The display highlights it when the place is chosen, and tapping inside it opens the place.",
          ),
    ),
  );

  const doors = element("div", "d-flex flex-column gap-1");
  (poi.doors || []).forEach((_, index) => {
    const row = element("div", "d-flex align-items-center gap-2");
    row.append(
      element(
        "span",
        "flex-grow-1",
        gettext("Entrance %(number)s").replace("%(number)s", index + 1),
      ),
      button("", "close", () =>
        edit((system) => {
          const target = system.pois.find((p) => p.id === poi.id);
          if (target)
            target.doors = target.doors.filter((__, i) => i !== index);
        }),
      ),
    );
    doors.appendChild(row);
  });
  const add = button(gettext("Add entrance"), "door_front", () =>
    startTool("door", poi),
  );
  add.classList.add("align-self-start");
  doors.appendChild(add);
  container.appendChild(
    field(
      gettext("Entrances"),
      doors,
      gettext(
        "Routes go to the nearest entrance. Without entrances, they go to the pin.",
      ),
    ),
  );
});

/** Automatic until the entrance's arrow is turned; then it's manual. */
function doorDirectionField(container, poi, index) {
  const direction = doorDirection(poi, index);
  const auto = !direction || direction.auto;
  const setDirection = (degrees) =>
    edit(
      (system) => {
        const door = system.pois.find((p) => p.id === poi.id)?.doors?.[index];
        if (door) door.direction = degrees;
      },
      { merge: `door-${poi.id}-${index}-direction` },
    );
  const wrapper = element("div");
  wrapper.appendChild(angleControl(direction?.degrees ?? 0, setDirection));
  if (auto) {
    wrapper.appendChild(
      element(
        "div",
        "small text-muted",
        gettext("Automatic: faces the nearest walkway."),
      ),
    );
  } else {
    const reset = button(gettext("Back to automatic"), "auto_mode", () =>
      setDirection(null),
    );
    reset.classList.add("mt-1");
    wrapper.appendChild(reset);
  }
  container.appendChild(
    field(
      gettext("Entrance direction (degrees)"),
      wrapper,
      gettext(
        "Routes join the walkway the entrance faces. Drag the arrow on the map if the entrance faces a hall further away than the nearest walkway.",
      ),
    ),
  );
}

/**
 * The panel of a selected corner or entrance. `title(poi, index)` names it
 * with its place, so it's clear which place it belongs to.
 */
function partPanel(title, iconName, help, deleteLabel, fields = null) {
  return (container, [selected]) => {
    const poi = placeById(selected.id);
    if (!findSelected(selected) || !poi) return;
    container.appendChild(
      heading(title(poi, Number(selected.index)), iconName),
    );
    container.appendChild(element("p", "small text-muted", help));
    fields?.(container, poi, Number(selected.index));
    const actions = element("div", "d-flex flex-wrap gap-2");
    actions.append(
      button(poi.name, "location_on", () =>
        select({ kind: "poi", id: poi.id }),
      ),
      button(deleteLabel, "delete", deleteSelection, "btn-outline-danger"),
    );
    container.appendChild(actions);
  };
}

registerProperties(
  "vertex",
  partPanel(
    (poi) =>
      gettext("Outline corner of %(name)s").replace("%(name)s", poi.name),
    "pentagon",
    gettext("Drag the corner to move it."),
    gettext("Delete corner"),
  ),
);
registerProperties(
  "door",
  partPanel(
    (poi, index) =>
      gettext("Entrance %(number)s of %(name)s")
        .replace("%(number)s", index + 1)
        .replace("%(name)s", poi.name),
    "door_front",
    gettext(
      "Drag the entrance to move it. Routes end at the nearest entrance.",
    ),
    gettext("Delete entrance"),
    doorDirectionField,
  ),
);
registerTool("outline", outlineTool);
registerTool("door", doorTool);
registerModule({
  init({ canvas }) {
    canvasRef = canvas;
  },
});
