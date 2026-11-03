/**
 * Screen markers and places (POIs): their tools and property editors
 * (WAYFINDING_SPEC.md §5.3, §5.4), plus property editors for walkway parts
 * and multi-selections.
 */
import { displayMediaModal } from "../content-engine/modules/modals/mediaModalLazy.js";
import { gettext } from "../../utils/locales.js";
import { PLACE_ICONS } from "../../utils/wayfinding/icons.js";
import { documentUrl, loadDisplays } from "./api.js";
import { clamp01 } from "./canvas.js";
import { addMapSettingsSection } from "./floors.js";
import { iconLabel } from "./iconLabels.js";
import { registerProperties } from "./panel.js";
import {
  currentMap,
  edit,
  findSelected,
  notify,
  select,
  state,
  temporaryId,
} from "./state.js";
import {
  deleteSelection,
  isTurnHandle,
  registerTool,
  startTurn,
  turnTo,
} from "./tools.js";
import { registerModule } from "./toolRegistry.js";
import { entranceDirection } from "./validation.js";
import {
  button,
  element,
  field,
  heading,
  numberInput,
  selectInput,
  textArea,
  textInput,
} from "./ui.js";

const IMAGE_TYPES = ["png", "jpeg", "jpg", "svg", "webp", "gif"];

/** How a place can show on the display's map (WAYFINDING_SPEC.md §7.3). */
const MARKER_OPTIONS = () => [
  ["pin", gettext("Pin with name")],
  ["text", gettext("Name only")],
  ["none", gettext("Nothing (the map image shows it)")],
];

let displays = [];
let lastCategory = null;

const byId = (list, id) => list.find((item) => String(item.id) === String(id));

function nextName(list, base) {
  const names = new Set(list.map((item) => item.name.toLowerCase()));
  let number = list.length + 1;
  while (names.has(`${base} ${number}`.toLowerCase())) number += 1;
  return `${base} ${number}`;
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

let rotating = null;

const screenTool = {
  hint: () =>
    gettext(
      "Click where a physical screen stands. Then drag the pink handle to the direction the viewer faces.",
    ),
  pointerDown({ event, point, target }) {
    if (target?.kind === "screen") {
      select(target);
      if (isTurnHandle(target)) rotating = startTurn(target, event);
      return;
    }
    const id = temporaryId("screen");
    const mapId = currentMap().id;
    edit((system) => {
      system.screens.push({
        id,
        map: mapId,
        name: nextName(system.screens, gettext("Screen")),
        x: clamp01(point[0]),
        y: clamp01(point[1]),
        rotation: 0,
        display: null,
        display_name: null,
      });
    });
    select({ kind: "screen", id });
  },
  pointerMove: turnWhileRotating,
  pointerUp: stopRotating,
  cancel: stopRotating,
};

function turnWhileRotating({ event, canvas }) {
  if (rotating) turnTo(canvas, rotating, event);
}

function stopRotating() {
  rotating = null;
}

/** The category new places get: the last one used, else the first. */
function defaultCategory() {
  const categories = state.system.categories;
  return (
    byId(categories, lastCategory)?.id ??
    [...categories].sort((a, b) => a.position - b.position)[0]?.id ??
    null
  );
}

const poiTool = {
  hint: () =>
    gettext(
      "Click to place a place. It can be inside a room, away from the walkways.",
    ),
  pointerDown({ event, point, target }) {
    if (target?.kind === "poi") {
      select(target);
      if (isTurnHandle(target)) rotating = startTurn(target, event);
      return;
    }
    const category = defaultCategory();
    if (category === null) {
      window.alert(gettext("Add a category first."));
      return;
    }
    const id = temporaryId("poi");
    const mapId = currentMap().id;
    edit((system) => {
      system.pois.push({
        id,
        map: mapId,
        name: nextName(
          system.pois.filter((p) => p.map === mapId),
          gettext("Place"),
        ),
        x: clamp01(point[0]),
        y: clamp01(point[1]),
        entrance_direction: null,
        outline: [],
        doors: [],
        marker: "",
        category,
        icon: "",
        logo: null,
        logo_url: null,
        description: "",
        hours_mode: "building",
        opening_hours: {},
        opening_hours_note: "",
        keywords: "",
        translations: {},
      });
    });
    select({ kind: "poi", id });
  },
  pointerMove: turnWhileRotating,
  pointerUp: stopRotating,
  cancel: stopRotating,
};

// ---------------------------------------------------------------------------
// Property editors
// ---------------------------------------------------------------------------

/** Edit a field of the selected object, merging keystrokes into one undo step. */
function editField(list, id, fieldName, value) {
  edit(
    (system) => {
      const item = byId(system[list], id);
      if (item) item[fieldName] = value;
    },
    { merge: `${list}-${id}-${fieldName}` },
  );
}

function positionFields(container, list, item) {
  const row = element("div", "row g-2");
  for (const axis of ["x", "y"]) {
    const column = element("div", "col");
    column.appendChild(
      field(
        axis.toUpperCase(),
        numberInput(
          Math.round(item[axis] * 1000) / 10,
          (value) => editField(list, item.id, axis, clamp01(value / 100)),
          { min: 0, max: 100, step: 0.1 },
        ),
      ),
    );
    row.appendChild(column);
  }
  container.appendChild(row);
}

/** A slider and a number box for a direction in degrees (0-359). */
export function angleControl(value, onChange) {
  const row = element("div", "d-flex gap-2 align-items-center");
  const range = element("input", "form-range flex-grow-1");
  range.type = "range";
  range.min = 0;
  range.max = 359;
  range.value = value;
  const number = numberInput(
    value,
    (typed) => {
      const degrees = ((Math.round(typed) % 360) + 360) % 360;
      range.value = degrees;
      onChange(degrees);
    },
    { min: 0, max: 359 },
  );
  number.style.width = "5rem";
  range.addEventListener("input", () => {
    number.value = range.value;
    onChange(Number(range.value));
  });
  row.append(range, number);
  row.setValue = (degrees) => {
    range.value = degrees;
    number.value = degrees;
  };
  return row;
}

/** Automatic until the arrow is turned; then it's a manual direction. */
function entranceFields(container, poi) {
  const direction = entranceDirection(poi);
  const auto = !direction || direction.auto;
  const wrapper = element("div");
  wrapper.appendChild(
    angleControl(direction?.degrees ?? 0, (degrees) =>
      editField("pois", poi.id, "entrance_direction", degrees),
    ),
  );
  if (auto) {
    wrapper.appendChild(
      element(
        "div",
        "small text-muted",
        gettext("Automatic: faces the nearest walkway."),
      ),
    );
  } else {
    const reset = button(gettext("Back to automatic"), "auto_mode", () => {
      editField("pois", poi.id, "entrance_direction", null);
      // Let the panel rebuild without the button.
      reset.blur();
    });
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

function deleteButton(label) {
  const wrapper = element("div", "mt-3");
  wrapper.appendChild(
    button(label, "delete", deleteSelection, "btn-outline-danger"),
  );
  return wrapper;
}

function renderScreen(container, [selected]) {
  const screen = findSelected(selected);
  container.appendChild(heading(gettext("Screen"), "tv"));
  container.appendChild(
    field(
      gettext("Name"),
      textInput(screen.name, (value) =>
        editField("screens", screen.id, "name", value),
      ),
    ),
  );

  container.appendChild(
    field(
      gettext("Direction the viewer faces (degrees)"),
      angleControl(screen.rotation, (degrees) =>
        editField("screens", screen.id, "rotation", degrees),
      ),
      gettext(
        "Drag the pink handle on the map, or type the angle. Shift snaps to 15°.",
      ),
    ),
  );

  const others = new Map(
    state.system.screens
      .filter((s) => s.display && String(s.id) !== String(screen.id))
      .map((s) => [String(s.display), s.name]),
  );
  const options = [["", gettext("No display")]];
  for (const display of displays) {
    const at = others.get(String(display.id));
    options.push([
      display.id,
      at
        ? `${display.name} (${gettext("now at %(name)s").replace("%(name)s", at)})`
        : display.name,
    ]);
  }
  container.appendChild(
    field(
      gettext("Linked display"),
      selectInput(options, screen.display ?? "", (value) => {
        const display = value ? Number(value) : null;
        edit((system) => {
          // A display stands at one marker per system: move it here.
          for (const other of system.screens) {
            if (display && other.display === display) other.display = null;
          }
          byId(system.screens, screen.id).display = display;
        });
      }),
      gettext(
        "The display that stands here. It can also be set per display group under Manage Displays.",
      ),
    ),
  );
  positionFields(container, "screens", screen);
  container.appendChild(deleteButton(gettext("Delete screen")));
}

// Other modules add sections to the place editor (opening hours, translations).
const poiSections = [];
export function addPoiSection(render) {
  poiSections.push(render);
}

function categoryOptions() {
  return [...state.system.categories]
    .sort((a, b) => a.position - b.position)
    .map((c) => [c.id, c.name]);
}

function logoField(poi) {
  const wrapper = element("div", "d-flex align-items-center gap-2");
  if (poi.logo_url) {
    const image = element("img", "wf-logo-preview");
    image.src = poi.logo_url;
    image.alt = "";
    wrapper.appendChild(image);
  }
  wrapper.appendChild(
    button(poi.logo ? gettext("Change") : gettext("Choose"), "image", () =>
      displayMediaModal(
        1,
        async (documentId) => {
          const url = await documentUrl(documentId);
          edit((system) => {
            const target = byId(system.pois, poi.id);
            target.logo = Number(documentId);
            target.logo_url = url;
          });
        },
        { file_types: IMAGE_TYPES },
        gettext("Image"),
      ),
    ),
  );
  if (poi.logo) {
    wrapper.appendChild(
      button("", "close", () =>
        edit((system) => {
          const target = byId(system.pois, poi.id);
          target.logo = null;
          target.logo_url = null;
        }),
      ),
    );
  }
  return wrapper;
}

function renderPoi(container, [selected]) {
  const poi = findSelected(selected);
  container.appendChild(heading(gettext("Place"), "location_on"));
  container.appendChild(
    field(
      gettext("Name"),
      textInput(poi.name, (value) => editField("pois", poi.id, "name", value)),
    ),
  );
  container.appendChild(
    field(
      gettext("Category"),
      selectInput(categoryOptions(), poi.category, (value) => {
        lastCategory = value;
        const category = byId(state.system.categories, value);
        editField("pois", poi.id, "category", category.id);
      }),
    ),
  );
  const category = byId(state.system.categories, poi.category);
  container.appendChild(
    field(
      gettext("Icon"),
      selectInput(
        [
          [
            "",
            `${gettext("Same as category")} (${iconLabel(category?.icon || "location_on")})`,
          ],
          ...PLACE_ICONS.map((name) => [name, iconLabel(name)]),
        ],
        poi.icon,
        (value) => editField("pois", poi.id, "icon", value),
      ),
    ),
  );
  const map = state.system.maps.find((m) => m.id === poi.map);
  const mapDefault = MARKER_OPTIONS().find(
    ([value]) => value === (map?.poi_marker || "pin"),
  )?.[1];
  container.appendChild(
    field(
      gettext("On the display's map"),
      selectInput(
        [
          [
            "",
            gettext("Map default (%(marker)s)").replace(
              "%(marker)s",
              mapDefault,
            ),
          ],
          ...MARKER_OPTIONS(),
        ],
        poi.marker || "",
        (value) => editField("pois", poi.id, "marker", value),
      ),
      gettext(
        "The place can always be found by search, and shows when it's chosen.",
      ),
    ),
  );
  container.appendChild(field(gettext("Logo"), logoField(poi)));
  container.appendChild(
    field(
      gettext("Short description"),
      textArea(
        poi.description,
        (value) => editField("pois", poi.id, "description", value),
        {
          maxLength: 200,
        },
      ),
    ),
  );
  container.appendChild(
    field(
      gettext("Search keywords"),
      textInput(
        poi.keywords,
        (value) => editField("pois", poi.id, "keywords", value),
        {
          maxLength: 500,
          placeholder: gettext("E.g. WC, restroom, lavatory"),
        },
      ),
      gettext("Other words visitors might search for, separated by commas."),
    ),
  );
  for (const section of poiSections) section(container, poi);
  // Entrances drawn on the place replace its entrance direction.
  if (!poi.doors?.length) entranceFields(container, poi);
  positionFields(container, "pois", poi);
  container.appendChild(deleteButton(gettext("Delete place")));
}

function renderNode(container) {
  container.appendChild(
    heading(gettext("Walkway point"), "radio_button_checked"),
  );
  container.appendChild(
    element(
      "p",
      "small text-muted",
      gettext("Drag the point to move it. Connected walkways follow."),
    ),
  );
  container.appendChild(deleteButton(gettext("Delete point")));
}

function renderEdge(container) {
  container.appendChild(heading(gettext("Walkway"), "timeline"));
  container.appendChild(deleteButton(gettext("Delete segment")));
}

function renderMultiple(container, selection) {
  container.appendChild(
    heading(
      gettext("%(count)s selected").replace("%(count)s", selection.length),
      "select_all",
    ),
  );
  container.appendChild(
    element(
      "p",
      "small text-muted",
      gettext("Drag any of them to move them together."),
    ),
  );
  const pois = selection.filter((item) => item.kind === "poi");
  if (pois.length) {
    container.appendChild(
      field(
        gettext("Change the category of the selected places"),
        selectInput(
          [["", gettext("Choose a category"), true], ...categoryOptions()],
          "",
          (value) =>
            edit((system) => {
              for (const item of pois) {
                const poi = byId(system.pois, item.id);
                if (poi) poi.category = byId(system.categories, value).id;
              }
            }),
        ),
      ),
    );
  }
  container.appendChild(deleteButton(gettext("Delete selected")));
}

addMapSettingsSection((container, map) => {
  container.appendChild(
    field(
      gettext("Places on the display's map"),
      selectInput(MARKER_OPTIONS(), map.poi_marker || "pin", (value) =>
        edit((system) => {
          system.maps.find((m) => m.id === map.id).poi_marker = value;
        }),
      ),
      gettext(
        "Each place can override this. Choose nothing if the map image already names every shop.",
      ),
    ),
  );
});

registerProperties("screen", renderScreen);
registerProperties("poi", renderPoi);
registerProperties("node", renderNode);
registerProperties("edge", renderEdge);
registerProperties("multiple", renderMultiple);
registerTool("screen", screenTool);
registerTool("poi", poiTool);

registerModule(
  {
    async init() {
      try {
        displays = await loadDisplays();
        notify("displays");
      } catch {
        displays = [];
      }
    },
  },
  [
    { id: "screen", icon: "tv", key: "s", label: () => gettext("Screen") },
    {
      id: "poi",
      icon: "add_location_alt",
      key: "p",
      label: () => gettext("Place"),
    },
  ],
);
