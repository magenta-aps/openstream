/**
 * Map scale and rotation (WAYFINDING_SPEC.md §4, §5.1).
 *
 * The calibrate tool: draw a line over something of known size and enter its
 * real length; the map's scale (metres per image width) follows. Scales make
 * walking times possible and distances on different floors comparable.
 *
 * The align view: floor images may be drawn in different directions. Each
 * map's rotation offset (relative to the reference map, the first map added)
 * is set by turning it until it lines up with another map shown underneath.
 */
import { gettext } from "../../utils/locales.js";
import { openDialog } from "./dialog.js";
import { addMapSettingsSection, orderedMaps } from "./floors.js";
import { addOverlayExtra } from "./overlay.js";
import { registerProperties } from "./panel.js";
import { currentMap, edit, mapById, notify, state } from "./state.js";
import { registerTool } from "./tools.js";
import { registerModule } from "./toolRegistry.js";
import {
  button,
  element,
  field,
  heading,
  numberInput,
  selectInput,
} from "./ui.js";

// ---------------------------------------------------------------------------
// Calibrate
// ---------------------------------------------------------------------------

let line = null; // {start: [x, y], end: [x, y] | null, done: bool}

/** Metres per image width for a line of `metres` between two normalized points. */
export function scaleFromLine(map, start, end, metres) {
  const pixels = Math.hypot(
    (end[0] - start[0]) * map.image_width,
    (end[1] - start[1]) * map.image_height,
  );
  if (!pixels || !(metres > 0)) return null;
  return (metres / pixels) * map.image_width;
}

/** Metres between two normalized points on a calibrated map. */
export function lineLength(map, start, end) {
  if (!map.metres_per_width) return null;
  const pixels = Math.hypot(
    (end[0] - start[0]) * map.image_width,
    (end[1] - start[1]) * map.image_height,
  );
  return (pixels / map.image_width) * map.metres_per_width;
}

const calibrateTool = {
  hint: () =>
    gettext(
      "Click both ends of something whose length you know, e.g. a wall or a corridor.",
    ),
  pointerDown({ point }) {
    if (!line || line.done) {
      line = { start: point, end: null, done: false };
    } else {
      line.end = point;
      line.done = true;
    }
    notify("calibrate");
  },
  pointerMove({ point }) {
    if (line && !line.done) {
      line.end = point;
      notify("calibrate");
    }
  },
  cancel() {
    line = null;
    notify("calibrate");
  },
};

function calibratePanel(container) {
  const map = currentMap();
  container.appendChild(heading(gettext("Set the map scale"), "straighten"));
  if (map.metres_per_width) {
    container.appendChild(
      element(
        "p",
        "small",
        gettext("This map is %(metres)s m wide.").replace(
          "%(metres)s",
          Math.round(map.metres_per_width * 10) / 10,
        ),
      ),
    );
  }
  if (!line?.done) {
    container.appendChild(
      element(
        "p",
        "small text-muted",
        gettext(
          "Click both ends of something whose length you know, e.g. a wall or a corridor.",
        ),
      ),
    );
    return;
  }
  const measured = lineLength(map, line.start, line.end);
  let metres = measured ? Math.round(measured * 10) / 10 : 10;
  const input = numberInput(metres, (value) => (metres = value), {
    min: 0.1,
    step: 0.1,
  });
  container.appendChild(
    field(gettext("Real length of the line (metres)"), input),
  );
  const row = element("div", "d-flex gap-2");
  row.append(
    button(
      gettext("Set scale"),
      "check",
      () => {
        const scale = scaleFromLine(map, line.start, line.end, metres);
        if (!scale) return;
        const mapId = map.id;
        edit((system) => {
          system.maps.find((m) => m.id === mapId).metres_per_width =
            Math.round(scale * 1000) / 1000;
        });
        line = null;
        notify("calibrate");
      },
      "btn-primary",
    ),
    button(gettext("Draw again"), "restart_alt", () => {
      line = null;
      notify("calibrate");
    }),
  );
  container.appendChild(row);
}

addOverlayExtra(({ canvas, svg, svgElement }) => {
  if (state.tool !== "calibrate" || !line?.end) return;
  const [x1, y1] = canvas.toScreen(...line.start);
  const [x2, y2] = canvas.toScreen(...line.end);
  svg.appendChild(
    svgElement("line", { x1, y1, x2, y2, class: "wf-calibration-line" }),
  );
  for (const [cx, cy] of [
    [x1, y1],
    [x2, y2],
  ]) {
    svg.appendChild(
      svgElement("circle", { cx, cy, r: 5, class: "wf-snap-marker" }),
    );
  }
});

// ---------------------------------------------------------------------------
// Rotation (align view)
// ---------------------------------------------------------------------------

/** The reference map: the server's, or the first map for an unsaved system. */
export function referenceMapId() {
  const system = state.system;
  if (system.maps.some((m) => m.id === system.reference_map))
    return system.reference_map;
  return system.maps[0]?.id ?? null;
}

function setRotation(mapId, degrees) {
  const rotation = ((Math.round(degrees) % 360) + 360) % 360;
  edit(
    (system) => {
      system.maps.find((m) => m.id === mapId).rotation = rotation;
    },
    { merge: `map-rotation-${mapId}` },
  );
  return rotation;
}

export function openAlignView(map) {
  const others = orderedMaps().filter((m) => m.id !== map.id);
  let baseId = referenceMapId() !== map.id ? referenceMapId() : others[0]?.id;
  openDialog({
    id: "wfAlignModal",
    title: gettext("Align %(name)s").replace("%(name)s", map.name),
    iconName: "rotate_right",
    size: "modal-xl",
    render(body, dialog) {
      const base = mapById(baseId);
      body.appendChild(
        element(
          "p",
          "small text-muted",
          gettext(
            "Turn this map until it lines up with the map underneath. Shift snaps to 90°. Most floor plans only need 0, 90, 180 or 270 degrees.",
          ),
        ),
      );
      const controls = element(
        "div",
        "d-flex gap-3 align-items-end flex-wrap mb-3",
      );
      controls.appendChild(
        field(
          gettext("Compare with"),
          selectInput(
            others.map((m) => [m.id, m.name]),
            baseId,
            (value) => {
              baseId = mapById(value).id;
              dialog.refresh();
            },
          ),
        ),
      );
      const current = mapById(map.id);
      const range = element("input", "form-range");
      range.type = "range";
      range.min = 0;
      range.max = 359;
      range.value = current.rotation;
      range.style.width = "18rem";
      const number = numberInput(current.rotation, (value) => update(value), {
        min: 0,
        max: 359,
      });
      number.style.width = "6rem";
      const quick = element("div", "btn-group btn-group-sm");
      for (const angle of [0, 90, 180, 270]) {
        quick.appendChild(button(`${angle}°`, "", () => update(angle)));
      }
      controls.append(
        field(gettext("Rotation (degrees)"), range),
        number,
        quick,
      );
      body.appendChild(controls);

      const stage = element("div", "wf-align-stage");
      const under = element("img", "wf-align-under");
      under.src = base?.image_url || "";
      under.alt = "";
      const over = element("img", "wf-align-over");
      over.src = current.image_url;
      over.alt = "";
      stage.append(under, over);
      body.appendChild(stage);

      // Only the rotation offsets matter for showing the two maps the same way.
      function draw(rotation) {
        under.style.transform = `rotate(${base?.rotation || 0}deg)`;
        over.style.transform = `rotate(${rotation}deg)`;
      }
      function update(value, shift = false) {
        const snapped = shift ? Math.round(value / 90) * 90 : value;
        const rotation = setRotation(map.id, snapped);
        range.value = rotation;
        number.value = rotation;
        draw(rotation);
      }
      let shiftDown = false;
      range.addEventListener(
        "pointerdown",
        (event) => (shiftDown = event.shiftKey),
      );
      range.addEventListener("input", () =>
        update(Number(range.value), shiftDown),
      );
      draw(current.rotation);
    },
  });
}

addMapSettingsSection((container, map) => {
  const scale = element("div", "mb-3");
  scale.appendChild(element("span", "form-label d-block", gettext("Scale")));
  if (map.metres_per_width) {
    scale.appendChild(
      element(
        "div",
        "small",
        gettext("This map is %(metres)s m wide.").replace(
          "%(metres)s",
          Math.round(map.metres_per_width * 10) / 10,
        ),
      ),
    );
    scale.appendChild(
      button(
        gettext("Remove scale"),
        "close",
        () => {
          edit((system) => {
            system.maps.find((m) => m.id === map.id).metres_per_width = null;
          });
          container.replaceChildren();
        },
        "btn-link btn-sm p-0",
      ),
    );
  } else {
    scale.appendChild(
      element(
        "div",
        "small text-muted",
        gettext(
          "No scale yet. Use the calibrate tool (K) to set it, so walking times can be shown.",
        ),
      ),
    );
  }
  container.appendChild(scale);

  if (state.system.maps.length > 1 && referenceMapId() !== map.id) {
    const rotation = element("div", "mb-3");
    rotation.appendChild(
      element("span", "form-label d-block", gettext("Rotation")),
    );
    rotation.appendChild(
      element(
        "div",
        "small mb-1",
        gettext("%(degrees)s° compared with %(reference)s.")
          .replace("%(degrees)s", map.rotation)
          .replace("%(reference)s", mapById(referenceMapId())?.name || ""),
      ),
    );
    rotation.appendChild(
      button(gettext("Align with another map"), "rotate_right", () =>
        openAlignView(map),
      ),
    );
    container.appendChild(rotation);
  }
});

registerTool("calibrate", calibrateTool);
registerProperties("calibrate-tool", calibratePanel);
registerModule({}, [
  {
    id: "calibrate",
    icon: "straighten",
    key: "k",
    label: () => gettext("Calibrate scale"),
  },
]);
