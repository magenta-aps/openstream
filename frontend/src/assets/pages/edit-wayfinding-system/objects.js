/**
 * The Objects tab (WAYFINDING_SPEC.md §5.9): a searchable list of screens,
 * places (by category) and connectors on all floors, and a table for editing
 * many places at once. Clicking an entry switches floor, centres and
 * selects it.
 */
import { gettext } from "../../utils/locales.js";
import { CONNECTOR_ICONS, placeIcon } from "../../utils/wayfinding/icons.js";
import { openDialog } from "./dialog.js";
import { registerTab } from "./panel.js";
import {
  edit,
  isSelected,
  mapById,
  select,
  setMap,
  state,
  subscribe,
} from "./state.js";
import { registerModule } from "./toolRegistry.js";
import {
  button,
  checkbox,
  element,
  icon,
  selectInput,
  textInput,
} from "./ui.js";

let canvasRef = null;
let filter = "";
// Extra columns for the places table (e.g. opening hours), and actions for
// the selected rows (e.g. "Add exception…").
const tableColumns = [];
const tableActions = [];

export function addPlacesTableColumn(column) {
  tableColumns.push(column);
}

export function addPlacesTableAction(action) {
  tableActions.push(action);
}

/** Switch to an object's floor, centre the view on it and select it. */
export function reveal(item) {
  const system = state.system;
  const sameId = (o) => String(o.id) === String(item.id);
  let object = null;
  if (item.kind === "screen") object = system.screens.find(sameId);
  if (item.kind === "poi") object = system.pois.find(sameId);
  if (item.kind === "stop") {
    object = system.connectors
      .find(sameId)
      ?.stops.find((s) => String(s.map) === String(item.map));
    if (object) object = { ...object, map: object.map };
  }
  if (item.kind === "door") {
    const poi = system.pois.find(sameId);
    const door = poi?.doors?.[item.index];
    if (door) object = { ...door, map: poi.map };
  }
  if (!object) return;
  const mapId = object.map;
  if (mapId !== state.mapId) setMap(mapId);
  requestAnimationFrame(() => canvasRef?.centerOn(object.x, object.y));
  select(item);
}

const matches = (text) =>
  !filter || text.toLowerCase().includes(filter.toLowerCase());

function entry({ iconName, color, label, floor, item }) {
  const node = element(
    "button",
    `wf-object${isSelected(item) ? " is-selected" : ""}`,
  );
  node.type = "button";
  const symbol = icon(iconName);
  if (color) symbol.style.color = color;
  node.append(symbol, element("span", "", label));
  if (floor) node.appendChild(element("span", "wf-object-floor", floor));
  node.addEventListener("click", () => reveal(item));
  return node;
}

function group(container, title, entries) {
  if (!entries.length) return;
  container.appendChild(
    element("div", "wf-object-group", `${title} (${entries.length})`),
  );
  for (const node of entries) container.appendChild(node);
}

function renderObjects(body) {
  const system = state.system;
  const search = textInput(
    filter,
    (value) => {
      filter = value;
      list.replaceChildren();
      fill();
    },
    { placeholder: gettext("Filter…") },
  );
  search.classList.add("mb-2");
  const tableButton = button(
    gettext("Edit places in a table"),
    "table",
    openPlacesTable,
    "btn-outline-primary w-100 mb-2",
  );
  const list = element("div");
  body.append(search, tableButton, list);

  const floorName = (mapId) =>
    system.maps.length > 1 ? mapById(mapId)?.name : "";

  function fill() {
    group(
      list,
      gettext("Screens"),
      system.screens
        .filter((s) => matches(s.name))
        .map((s) =>
          entry({
            iconName: "tv",
            label: s.name,
            floor: floorName(s.map),
            item: { kind: "screen", id: s.id },
          }),
        ),
    );
    const categories = [...system.categories].sort(
      (a, b) => a.position - b.position,
    );
    for (const category of categories) {
      group(
        list,
        category.name,
        system.pois
          .filter(
            (p) =>
              String(p.category) === String(category.id) && matches(p.name),
          )
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((p) =>
            entry({
              iconName: placeIcon(p, category),
              color: category.color,
              label: p.name,
              floor: floorName(p.map),
              item: { kind: "poi", id: p.id },
            }),
          ),
      );
    }
    const stops = [];
    for (const connector of system.connectors) {
      if (!matches(connector.name)) continue;
      for (const stop of connector.stops) {
        stops.push(
          entry({
            iconName: CONNECTOR_ICONS[connector.type] || "swap_vert",
            label: connector.name,
            floor: floorName(stop.map),
            item: { kind: "stop", id: connector.id, map: stop.map },
          }),
        );
      }
    }
    group(list, gettext("Floor connectors"), stops);
    if (!list.childElementCount) {
      list.appendChild(
        element("p", "small text-muted", gettext("Nothing found.")),
      );
    }
  }
  fill();
}

// ---------------------------------------------------------------------------
// The places table
// ---------------------------------------------------------------------------

function editPoi(id, field, value, merge = true) {
  edit(
    (system) => {
      const poi = system.pois.find((p) => p.id === id);
      if (poi) poi[field] = value;
    },
    merge ? { merge: `table-${id}-${field}` } : {},
  );
}

function openPlacesTable() {
  const chosen = new Set();
  openDialog({
    id: "wfPlacesTable",
    title: gettext("Places"),
    iconName: "table",
    size: "modal-xl",
    render(body, dialog) {
      const system = state.system;
      const categories = [...system.categories]
        .sort((a, b) => a.position - b.position)
        .map((c) => [c.id, c.name]);

      const toolbar = element(
        "div",
        "d-flex gap-2 align-items-center mb-2 flex-wrap",
      );
      toolbar.appendChild(
        element(
          "span",
          "small text-muted",
          gettext("%(count)s selected").replace("%(count)s", chosen.size),
        ),
      );
      const bulkCategory = selectInput(
        [["", gettext("Set category…"), true], ...categories],
        "",
        (value) => {
          edit((s) => {
            for (const poi of s.pois) {
              if (chosen.has(poi.id)) {
                poi.category = s.categories.find(
                  (c) => String(c.id) === value,
                ).id;
              }
            }
          });
          dialog.refresh();
        },
      );
      bulkCategory.disabled = !chosen.size;
      bulkCategory.style.width = "auto";
      toolbar.appendChild(bulkCategory);
      for (const action of tableActions) {
        const node = action.render([...chosen], dialog);
        if (node) toolbar.appendChild(node);
      }
      body.appendChild(toolbar);

      const table = element(
        "table",
        "table table-sm align-middle wf-places-table",
      );
      const head = element("thead");
      const headRow = element("tr");
      const all = checkbox(
        "",
        chosen.size === system.pois.length && chosen.size > 0,
        (checked) => {
          chosen.clear();
          if (checked) for (const poi of system.pois) chosen.add(poi.id);
          dialog.refresh();
        },
      );
      const allCell = element("th");
      allCell.appendChild(all);
      headRow.appendChild(allCell);
      for (const title of [
        gettext("Name"),
        gettext("Floor"),
        gettext("Category"),
        gettext("Search keywords"),
      ]) {
        headRow.appendChild(element("th", "", title));
      }
      for (const column of tableColumns)
        headRow.appendChild(element("th", "", column.title()));
      head.appendChild(headRow);
      table.appendChild(head);

      const rows = element("tbody");
      const places = [...system.pois].sort(
        (a, b) =>
          String(mapById(a.map)?.name).localeCompare(
            String(mapById(b.map)?.name),
          ) || a.name.localeCompare(b.name),
      );
      for (const poi of places) {
        const row = element("tr");
        const pick = element("td");
        pick.appendChild(
          checkbox("", chosen.has(poi.id), (checked) => {
            if (checked) chosen.add(poi.id);
            else chosen.delete(poi.id);
            dialog.refresh();
          }),
        );
        const name = element("td");
        name.appendChild(
          textInput(poi.name, (value) => editPoi(poi.id, "name", value)),
        );
        const floor = element("td", "small", mapById(poi.map)?.name || "");
        const category = element("td");
        category.appendChild(
          selectInput(categories, poi.category, (value) =>
            editPoi(
              poi.id,
              "category",
              system.categories.find((c) => String(c.id) === value).id,
              false,
            ),
          ),
        );
        const keywords = element("td");
        keywords.appendChild(
          textInput(
            poi.keywords,
            (value) => editPoi(poi.id, "keywords", value),
            {
              maxLength: 500,
            },
          ),
        );
        row.append(pick, name, floor, category, keywords);
        for (const column of tableColumns) {
          const cell = element("td");
          column.render(cell, poi, dialog);
          row.appendChild(cell);
        }
        rows.appendChild(row);
      }
      table.appendChild(rows);
      body.appendChild(table);
      if (!places.length) {
        body.appendChild(element("p", "text-muted", gettext("No places yet.")));
      }
    },
  });
}

registerTab({
  id: "objects",
  label: gettext("Objects"),
  render: renderObjects,
});

registerModule({
  init({ canvas }) {
    canvasRef = canvas;
    // ?screen=<id> (from manage-displays' "Show on map") opens at that marker.
    const screenId = new URLSearchParams(window.location.search).get("screen");
    if (!screenId) return;
    const unsubscribe = subscribe((reason) => {
      if (reason !== "load") return;
      unsubscribe();
      requestAnimationFrame(() =>
        reveal({ kind: "screen", id: Number(screenId) }),
      );
    });
  },
});
