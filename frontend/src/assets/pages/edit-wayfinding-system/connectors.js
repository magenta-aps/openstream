/**
 * Floor connectors (WAYFINDING_SPEC.md §5.5): stairs, elevators, escalators,
 * ramps and exits that link maps. A connector is created once and gets one
 * stop per map it serves; all its stops are linked to each other.
 */
import { gettext } from "../../utils/locales.js";
import { CONNECTOR_ICONS } from "../../utils/wayfinding/icons.js";
import { clamp01 } from "./canvas.js";
import { openDialog } from "./dialog.js";
import { orderedMaps } from "./floors.js";
import { addMenu } from "./menus.js";
import { registerProperties } from "./panel.js";
import {
  currentMap,
  edit,
  notify,
  select,
  setMap,
  setTool,
  state,
  temporaryId,
} from "./state.js";
import { deleteSelection, registerTool } from "./tools.js";
import { registerModule } from "./toolRegistry.js";
import {
  button,
  checkbox,
  element,
  field,
  heading,
  icon,
  numberInput,
  selectInput,
  textInput,
} from "./ui.js";

const COST_FIELDS = ["direction", "base_cost", "cost_per_level", "step_free"];

// The connector whose stops the connector tool places.
let activeConnector = null;

const byId = (id) =>
  state.system.connectors.find((c) => String(c.id) === String(id)) || null;

export function connectorDefaults(type) {
  return (
    state.system.connector_defaults?.[type] || {
      direction: "both",
      step_free: false,
      base_cost: 0,
      cost_per_level: 10,
    }
  );
}

function typeLabel(type) {
  return {
    elevator: gettext("Elevator"),
    stairs: gettext("Stairs"),
    escalator: gettext("Escalator"),
    ramp: gettext("Ramp"),
    exit: gettext("Exit / entrance"),
  }[type];
}

const TYPES = ["elevator", "stairs", "escalator", "ramp", "exit"];

function newConnector(type = "elevator") {
  const count = state.system.connectors.filter((c) => c.type === type).length;
  return {
    id: temporaryId("connector"),
    name: `${typeLabel(type)} ${count + 1}`,
    type,
    ...connectorDefaults(type),
    stops: [],
  };
}

function setField(id, fieldName, value, merge = true) {
  edit(
    (system) => {
      const connector = system.connectors.find(
        (c) => String(c.id) === String(id),
      );
      if (connector) connector[fieldName] = value;
    },
    merge ? { merge: `connector-${id}-${fieldName}` } : {},
  );
}

/** Change the type; fields still at the old type's defaults follow the new one. */
function changeType(id, type) {
  edit((system) => {
    const connector = system.connectors.find(
      (c) => String(c.id) === String(id),
    );
    const before = connectorDefaults(connector.type);
    const after = connectorDefaults(type);
    for (const fieldName of COST_FIELDS) {
      if (connector[fieldName] === before[fieldName]) {
        connector[fieldName] = after[fieldName];
      }
    }
    connector.type = type;
  });
}

function resetDefaults(id) {
  edit((system) => {
    const connector = system.connectors.find(
      (c) => String(c.id) === String(id),
    );
    Object.assign(connector, connectorDefaults(connector.type));
  });
}

/** Add a stop on `mapId` at the same position as the connector's stop on `fromMap`. */
function copyStop(id, fromMap, mapId) {
  edit((system) => {
    const connector = system.connectors.find(
      (c) => String(c.id) === String(id),
    );
    const from = connector.stops.find((s) => s.map === fromMap);
    connector.stops = connector.stops.filter((s) => s.map !== mapId);
    connector.stops.push({ map: mapId, x: from.x, y: from.y });
  });
}

/** Switch to a map with the connector tool ready to place this connector. */
export function placeOn(connectorId, mapId) {
  activeConnector = connectorId;
  setMap(mapId);
  setTool("connector");
}

/** The settings of a connector, shared by the stop editor and the dialog. */
function connectorFields(
  container,
  connector,
  { onStructuralChange = () => {} } = {},
) {
  const defaults = connectorDefaults(connector.type);
  container.appendChild(
    field(
      gettext("Name"),
      textInput(connector.name, (value) =>
        setField(connector.id, "name", value),
      ),
    ),
  );
  container.appendChild(
    field(
      gettext("Type"),
      selectInput(
        TYPES.map((type) => [type, typeLabel(type)]),
        connector.type,
        (value) => {
          changeType(connector.id, value);
          onStructuralChange();
        },
      ),
    ),
  );
  container.appendChild(
    field(
      gettext("Direction"),
      selectInput(
        [
          ["both", gettext("Both ways")],
          ["up_only", gettext("Up only")],
          ["down_only", gettext("Down only")],
        ],
        connector.direction,
        (value) => setField(connector.id, "direction", value, false),
      ),
      gettext(
        "Up means from a lower level to a higher one. An up and a down escalator are two connectors.",
      ),
    ),
  );
  const costs = element("div", "row g-2");
  const base = element("div", "col");
  base.appendChild(
    field(
      gettext("Base cost (m)"),
      numberInput(
        connector.base_cost,
        (value) => setField(connector.id, "base_cost", Math.max(0, value)),
        {
          min: 0,
          step: 1,
        },
      ),
    ),
  );
  const perLevel = element("div", "col");
  perLevel.appendChild(
    field(
      gettext("Cost per level (m)"),
      numberInput(
        connector.cost_per_level,
        (value) => setField(connector.id, "cost_per_level", Math.max(0, value)),
        { min: 0, step: 1 },
      ),
    ),
  );
  costs.append(base, perLevel);
  container.appendChild(costs);
  container.appendChild(
    element(
      "div",
      "form-text mb-2",
      gettext(
        "Costs are in equivalent walking metres. The router prefers a slightly longer walk over an elevator, and an elevator over many flights of stairs.",
      ),
    ),
  );
  container.appendChild(
    checkbox(
      gettext("Step-free (wheelchairs, prams)"),
      connector.step_free,
      (checked) => setField(connector.id, "step_free", checked, false),
    ),
  );
  const changed = COST_FIELDS.some(
    (name) => connector[name] !== defaults[name],
  );
  if (changed) {
    const reset = button(
      gettext("Reset to defaults"),
      "restart_alt",
      () => {
        resetDefaults(connector.id);
        onStructuralChange();
      },
      "btn-link p-0 mt-1",
    );
    container.appendChild(reset);
  }
}

/** Which maps have a stop, with shortcuts to place the missing ones. */
function stopChecklist(container, connector, { closeDialog = () => {} } = {}) {
  container.appendChild(element("div", "form-label mt-3", gettext("Stops")));
  const list = element("div", "wf-stop-list");
  for (const map of orderedMaps()) {
    const stop = connector.stops.find((s) => s.map === map.id);
    const row = element(
      "div",
      "d-flex align-items-center gap-2 mb-1 flex-wrap",
    );
    row.appendChild(
      icon(
        stop ? "check_circle" : "radio_button_unchecked",
        stop ? "text-success" : "text-muted",
      ),
    );
    row.appendChild(element("span", "small flex-grow-1", map.name));
    if (stop) {
      if (map.id !== state.mapId) {
        row.appendChild(
          button(gettext("Show"), "visibility", () => {
            closeDialog();
            setMap(map.id);
            select({ kind: "stop", id: connector.id, map: map.id });
          }),
        );
      }
    } else {
      row.appendChild(
        button(gettext("Place"), "add_location", () => {
          closeDialog();
          placeOn(connector.id, map.id);
        }),
      );
      const source = connector.stops[0];
      if (source) {
        row.appendChild(
          button(gettext("Same position"), "content_copy", () => {
            copyStop(connector.id, source.map, map.id);
            closeDialog();
            setMap(map.id);
            select({ kind: "stop", id: connector.id, map: map.id });
          }),
        );
      }
    }
    list.appendChild(row);
  }
  container.appendChild(list);
  container.appendChild(
    element(
      "div",
      "form-text",
      gettext(
        "A connector only links the maps where it has a stop. All its stops are linked to each other.",
      ),
    ),
  );
}

function renderStop(container, [selected]) {
  const connector = byId(selected.id);
  if (!connector) return;
  container.appendChild(
    heading(connector.name, CONNECTOR_ICONS[connector.type]),
  );
  connectorFields(container, connector, {
    onStructuralChange: () => notify("connector"),
  });
  stopChecklist(container, connector);
  const wrapper = element("div", "mt-3 d-flex gap-2");
  wrapper.appendChild(
    button(
      gettext("Remove this stop"),
      "delete",
      deleteSelection,
      "btn-outline-danger",
    ),
  );
  container.appendChild(wrapper);
}

export function openConnectors() {
  openDialog({
    id: "wfConnectorsModal",
    title: gettext("Floor connectors"),
    iconName: "elevator",
    size: "modal-xl",
    render(body, dialog) {
      body.appendChild(
        element(
          "p",
          "text-muted small",
          gettext(
            "Stairs, elevators, escalators, ramps and exits that take visitors to another map. Create a connector once and give it a stop on every map it serves.",
          ),
        ),
      );
      if (!state.system.connectors.length) {
        body.appendChild(element("p", "", gettext("No floor connectors yet.")));
      }
      const grid = element("div", "wf-connector-grid");
      for (const connector of state.system.connectors) {
        const card = element("div", "wf-connector-card");
        const top = element("div", "d-flex align-items-center gap-2 mb-2");
        top.append(
          icon(CONNECTOR_ICONS[connector.type]),
          element("strong", "flex-grow-1", connector.name),
        );
        top.appendChild(
          button(
            "",
            "delete",
            () => {
              edit((system) => {
                system.connectors = system.connectors.filter(
                  (c) => c.id !== connector.id,
                );
              });
              dialog.refresh();
            },
            "btn-outline-danger",
          ),
        );
        card.appendChild(top);
        connectorFields(card, connector, {
          onStructuralChange: () => dialog.refresh(),
        });
        stopChecklist(card, connector, { closeDialog: () => dialog.hide() });
        grid.appendChild(card);
      }
      body.appendChild(grid);
    },
    footer: [
      (dialog) =>
        button(
          gettext("Add connector"),
          "add",
          () => {
            edit((system) => system.connectors.push(newConnector()));
            dialog.refresh();
          },
          "btn-primary me-auto",
        ),
    ],
  });
}

// ---------------------------------------------------------------------------
// The connector tool: place stops
// ---------------------------------------------------------------------------

function toolPanel(container) {
  container.appendChild(
    heading(gettext("Place a floor connector"), "elevator"),
  );
  const options = state.system.connectors.map((c) => [
    c.id,
    `${c.name} (${typeLabel(c.type)})`,
  ]);
  if (!byId(activeConnector))
    activeConnector = state.system.connectors[0]?.id ?? null;
  const chooser = selectInput(
    [...options, ["__new", `+ ${gettext("New connector")}`]],
    activeConnector ?? "__new",
    (value) => {
      if (value === "__new") {
        const connector = newConnector();
        edit((system) => system.connectors.push(connector));
        activeConnector = connector.id;
      } else {
        activeConnector = byId(value).id;
      }
      notify("connector");
    },
  );
  container.appendChild(field(gettext("Connector"), chooser));
  container.appendChild(
    element(
      "p",
      "small text-muted",
      gettext(
        "Click on the map to place its stop on this floor. Placing it again moves the stop.",
      ),
    ),
  );
  const connector = byId(activeConnector);
  if (connector) stopChecklist(container, connector);
}

const connectorTool = {
  hint: () =>
    gettext("Click to place the chosen connector's stop on this floor."),
  pointerDown({ point, target }) {
    if (target?.kind === "stop") {
      activeConnector = target.id;
      select(target);
      return;
    }
    let connector = byId(activeConnector);
    if (!connector) {
      connector = newConnector();
      const created = connector;
      edit((system) => system.connectors.push(created));
      activeConnector = connector.id;
    }
    const mapId = currentMap().id;
    edit((system) => {
      const draft = system.connectors.find((c) => c.id === connector.id);
      draft.stops = draft.stops.filter((s) => s.map !== mapId);
      draft.stops.push({
        map: mapId,
        x: clamp01(point[0]),
        y: clamp01(point[1]),
      });
    });
    select({ kind: "stop", id: connector.id, map: mapId });
  },
};

registerTool("connector", connectorTool);
registerProperties("stop", renderStop);
registerProperties("connector-tool", toolPanel);

registerModule(
  {
    init() {
      addMenu({
        label: gettext("Floor connectors"),
        iconName: "elevator",
        onClick: openConnectors,
        order: 20,
      });
    },
  },
  [
    {
      id: "connector",
      icon: "elevator",
      key: "c",
      label: () => gettext("Floor connector"),
    },
  ],
);
