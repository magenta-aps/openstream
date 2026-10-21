/**
 * The Issues tab and the route preview (WAYFINDING_SPEC.md §5.7, §5.8).
 *
 * Preview mode: click a screen marker, then a place, and the route the
 * display would show is drawn leg by leg, switching floors as it goes. Routes
 * come from the frontend routing engine, so unsaved changes are previewed
 * too.
 */
import { gettext } from "../../utils/locales.js";
import { CONNECTOR_ICONS } from "../../utils/wayfinding/icons.js";
import { walkingMinutes } from "../../utils/wayfinding/walking.js";
import { addAction } from "./menus.js";
import { reveal } from "./objects.js";
import { addOverlayExtra } from "./overlay.js";
import { progress, registerTab } from "./panel.js";
import { mapById, notify, setMap, setTool, state } from "./state.js";
import { registerTool } from "./tools.js";
import { registerModule } from "./toolRegistry.js";
import { button, element, icon } from "./ui.js";
import { derived, issues } from "./validation.js";

// ---------------------------------------------------------------------------
// Issues tab
// ---------------------------------------------------------------------------

const SEVERITY_ICONS = { error: "error", warning: "warning", info: "info" };

function renderIssues(body) {
  const list = issues();
  if (!list.length) {
    const ok = element(
      "p",
      "small text-success d-flex gap-2 align-items-center",
    );
    ok.append(
      icon("check_circle"),
      document.createTextNode(gettext("No problems found.")),
    );
    body.appendChild(ok);
    return;
  }
  const order = { error: 0, warning: 1, info: 2 };
  for (const issue of [...list].sort(
    (a, b) => order[a.severity] - order[b.severity],
  )) {
    const row = element("div", `wf-issue is-${issue.severity}`);
    row.append(
      icon(SEVERITY_ICONS[issue.severity]),
      element("span", "", issue.message),
    );
    row.addEventListener("click", () => {
      if (issue.target) reveal(issue.target);
      else if (issue.map !== null && issue.map !== undefined)
        setMap(mapById(issue.map)?.id);
    });
    body.appendChild(row);
  }
}

registerTab({
  id: "issues",
  label: gettext("Issues"),
  badge() {
    const count = issues().filter((issue) => issue.severity !== "info").length;
    return count ? { text: count, className: "text-bg-danger" } : null;
  },
  render: renderIssues,
});

// ---------------------------------------------------------------------------
// Route preview
// ---------------------------------------------------------------------------

const preview = { screen: null, poi: null, option: 0, leg: 0 };

export function previewRoute() {
  if (preview.screen === null || preview.poi === null) return null;
  const options =
    derived().routes[String(preview.screen)]?.[String(preview.poi)] || null;
  return options;
}

/** The walking legs of an option (transitions are between them). */
const walkingLegs = (option) => option.legs.filter((leg) => !("via" in leg));

function showLeg(index) {
  const options = previewRoute();
  if (!options) return;
  const legs = walkingLegs(options[preview.option]);
  preview.leg = Math.max(0, Math.min(legs.length - 1, index));
  const mapId = mapById(legs[preview.leg].map)?.id;
  if (mapId !== state.mapId) setMap(mapId);
  notify("preview");
}

const byId = (list, id) => list.find((item) => String(item.id) === String(id));

export function formatMinutes(minutes) {
  return minutes
    ? gettext("%(minutes)s min").replace("%(minutes)s", minutes)
    : gettext("< 1 min");
}

function optionLabel(option) {
  if (option.kind === "default") {
    return option.types.length ? null : gettext("Route");
  }
  return {
    elevator: gettext("Elevator"),
    stairs: gettext("Stairs"),
    escalator: gettext("Escalator"),
  }[option.kind];
}

function renderPreviewPanel(container) {
  container.replaceChildren();
  container.hidden = state.tool !== "preview";
  if (container.hidden) return;
  const system = state.system;
  const screen = byId(system.screens, preview.screen);
  const poi = byId(system.pois, preview.poi);
  container.appendChild(
    element("div", "fw-semibold mb-1", gettext("Preview a route")),
  );
  if (!screen) {
    container.appendChild(element("div", "small", gettext("Click a screen.")));
    return;
  }
  if (!poi) {
    container.appendChild(
      element(
        "div",
        "small",
        gettext("From %(screen)s. Now click a place.").replace(
          "%(screen)s",
          screen.name,
        ),
      ),
    );
    return;
  }
  container.appendChild(
    element(
      "div",
      "small mb-2",
      gettext("From %(screen)s to %(place)s")
        .replace("%(screen)s", screen.name)
        .replace("%(place)s", poi.name),
    ),
  );
  const options = previewRoute();
  if (!options) {
    container.appendChild(
      element(
        "div",
        "small text-danger",
        gettext("There is no route between them."),
      ),
    );
    return;
  }

  if (options.length > 1) {
    const choices = element("div", "d-flex gap-1 flex-wrap mb-2");
    options.forEach((option, index) => {
      const minutes = walkingMinutes(option);
      const label = option.types.map((type) => CONNECTOR_ICONS[type]);
      const choice = element(
        "button",
        `btn btn-sm ${index === preview.option ? "btn-primary" : "btn-outline-primary"}`,
      );
      choice.type = "button";
      for (const name of label) choice.appendChild(icon(name));
      const text = optionLabel(option);
      if (text) choice.append(document.createTextNode(` ${text}`));
      if (index === 0)
        choice.append(document.createTextNode(` (${gettext("default")})`));
      if (minutes !== null) {
        choice.append(document.createTextNode(` · ${formatMinutes(minutes)}`));
      }
      choice.addEventListener("click", () => {
        preview.option = index;
        showLeg(0);
      });
      choices.appendChild(choice);
    });
    container.appendChild(choices);
  }

  const option = options[preview.option] || options[0];
  const legs = walkingLegs(option);
  const transitions = option.legs.filter((leg) => "via" in leg);
  const minutes = walkingMinutes(option);
  container.appendChild(
    element(
      "div",
      "small text-muted mb-2",
      minutes === null
        ? gettext("Set the map scale to see walking times.")
        : gettext("About %(minutes)s min walk").replace(
            "%(minutes)s",
            Math.max(minutes, 1),
          ),
    ),
  );
  if (legs.length > 1) {
    const stepper = element("div", "d-flex align-items-center gap-2");
    const previous = button("", "chevron_left", () => showLeg(preview.leg - 1));
    previous.disabled = preview.leg === 0;
    const next = button("", "chevron_right", () => showLeg(preview.leg + 1));
    next.disabled = preview.leg === legs.length - 1;
    stepper.append(
      previous,
      element(
        "span",
        "small",
        `${preview.leg + 1} / ${legs.length} · ${mapById(legs[preview.leg].map)?.name}`,
      ),
      next,
    );
    container.appendChild(stepper);
    const transition = transitions[preview.leg];
    if (transition) {
      const connector = byId(system.connectors, transition.via);
      const target = mapById(transition.to_map);
      container.appendChild(
        element(
          "div",
          "small mt-1",
          gettext("Then take %(connector)s to %(floor)s")
            .replace("%(connector)s", connector?.name || "")
            .replace("%(floor)s", target?.name || ""),
        ),
      );
    }
  }
}

const previewTool = {
  hint: () => gettext("Click a screen, then a place, to see the route."),
  pointerDown({ target, canvas, event }) {
    if (target?.kind === "screen") {
      preview.screen = target.id;
      preview.poi = null;
      preview.option = 0;
      preview.leg = 0;
    } else if (target?.kind === "poi" && preview.screen !== null) {
      preview.poi = target.id;
      preview.option = 0;
      preview.leg = 0;
      if (previewRoute()) progress.previewed = true;
      // Start at the screen's floor.
      showLeg(0);
    } else {
      canvas.startPan(event);
      panning = true;
    }
    notify("preview");
  },
  pointerMove({ event, canvas }) {
    if (panning) canvas.movePan(event);
  },
  pointerUp({ canvas }) {
    if (panning) canvas.endPan();
    panning = false;
  },
  cancel() {
    panning = false;
  },
};
let panning = false;

addOverlayExtra(({ canvas, svg, pins, map, svgElement }) => {
  if (state.tool !== "preview") return;
  const options = previewRoute();
  if (!options) return;
  const option = options[preview.option] || options[0];
  for (const leg of walkingLegs(option)) {
    if (String(leg.map) !== String(map.id)) continue;
    const points = leg.points
      .map(([x, y]) => canvas.toScreen(x, y).join(","))
      .join(" ");
    svg.appendChild(
      svgElement("polyline", { points, class: "wf-route-outline" }),
    );
    svg.appendChild(svgElement("polyline", { points, class: "wf-route-line" }));
  }
  // Highlight the endpoints.
  for (const pin of pins.querySelectorAll(".wf-pin")) {
    const isEnd =
      (pin.dataset.kind === "screen" &&
        String(pin.dataset.id) === String(preview.screen)) ||
      (pin.dataset.kind === "poi" &&
        String(pin.dataset.id) === String(preview.poi));
    pin.classList.toggle("is-route-end", isEnd);
  }
});

registerTool("preview", previewTool);
registerModule({
  init() {
    const panel = element("div", "wf-preview-panel");
    panel.hidden = true;
    document.getElementById("wf-viewport").appendChild(panel);
    // Redrawn with the overlay, which re-renders on every change.
    addOverlayExtra(() => {
      renderPreviewPanel(panel);
      document
        .getElementById("wf-preview")
        ?.classList.toggle("active", state.tool === "preview");
    });
    addAction({
      label: gettext("Preview"),
      iconName: "route",
      id: "wf-preview",
      onClick: () => setTool(state.tool === "preview" ? "select" : "preview"),
    });
  },
});
