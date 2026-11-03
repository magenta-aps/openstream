import "./style.scss";
import * as bootstrap from "bootstrap";
import { gettext } from "../../utils/locales.js";
import { createUrl, showToast } from "../../utils/utils.js";
import { loadSystem, saveSystem } from "./api.js";
import { Canvas } from "./canvas.js";
import {
  chooseMapImage,
  initFloors,
  openMapSettings,
  openPdfImport,
  renderFloorBar,
} from "./floors.js";
import { addOverlayExtra, renderOverlay } from "./overlay.js";
import { renderProperties, renderTabs } from "./panel.js";
import {
  canRedo,
  canUndo,
  currentMap,
  edit,
  isDirty,
  load,
  redo,
  remapIds,
  setTool,
  state,
  subscribe,
  undo,
} from "./state.js";
import {
  activeTool,
  initKeyboard,
  initPointerHandling,
  selectionBox,
} from "./tools.js";
import "./features.js";
import { TOOL_DEFINITIONS, initToolModules } from "./toolRegistry.js";

const viewport = document.getElementById("wf-viewport");
const canvas = new Canvas(viewport);
// undefined until the first sync, so an empty system still shows its empty state.
let imageKey;
let renderQueued = false;

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderToolrail() {
  const rail = document.getElementById("wf-toolrail");
  rail.replaceChildren();
  for (const tool of TOOL_DEFINITIONS) {
    if (tool.phase && !tool.available()) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn wf-tool${state.tool === tool.id ? " active" : ""}`;
    button.title = `${tool.label()} (${tool.key.toUpperCase()})`;
    button.setAttribute("aria-label", tool.label());
    button.setAttribute("aria-pressed", state.tool === tool.id);
    button.innerHTML = `<span class="material-symbols-outlined">${tool.icon}</span>`;
    button.disabled = !currentMap();
    button.addEventListener("click", () => {
      activeTool().cancel?.();
      setTool(tool.id);
    });
    rail.appendChild(button);
  }
}

function renderTopbar() {
  const name = document.getElementById("wf-name");
  if (document.activeElement !== name) name.value = state.system.name;
  document.getElementById("wf-undo").disabled = !canUndo();
  document.getElementById("wf-redo").disabled = !canRedo();
  const status = document.getElementById("wf-save-status");
  if (state.saving) {
    status.textContent = gettext("Saving…");
    status.className = "wf-save-status";
  } else if (isDirty()) {
    status.textContent = `● ${gettext("Unsaved changes")}`;
    status.className = "wf-save-status is-dirty";
  } else {
    status.textContent = gettext("Saved");
    status.className = "wf-save-status is-saved";
  }
}

function renderHint() {
  const definition = TOOL_DEFINITIONS.find((tool) => tool.id === state.tool);
  const hint = document.getElementById("wf-hint");
  const text = activeTool().hint?.() || definition?.hint?.() || "";
  hint.textContent = text;
  hint.hidden = !text || !currentMap();
}

function renderLayers() {
  const container = document.getElementById("wf-layers");
  if (container.childElementCount) {
    for (const input of container.querySelectorAll("input")) {
      input.checked = state.layers[input.value];
    }
    return;
  }
  const labels = {
    walkways: gettext("Walkways"),
    screens: gettext("Screens"),
    pois: gettext("Places"),
    connectors: gettext("Floor connectors"),
    labels: gettext("Labels"),
  };
  for (const [layer, label] of Object.entries(labels)) {
    const wrapper = document.createElement("div");
    wrapper.className = "form-check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `wf-layer-${layer}`;
    input.value = layer;
    input.checked = state.layers[layer];
    input.addEventListener("change", () => {
      state.layers[layer] = input.checked;
      scheduleRender();
    });
    const text = document.createElement("label");
    text.className = "form-check-label";
    text.htmlFor = input.id;
    text.textContent = label;
    wrapper.append(input, text);
    container.appendChild(wrapper);
  }
}

async function syncImage() {
  const map = currentMap();
  const key = map
    ? `${map.id}|${map.image_url}|${map.image_width}x${map.image_height}`
    : null;
  if (key === imageKey) return;
  imageKey = key;
  document.getElementById("wf-empty").hidden = Boolean(map);
  const size = await canvas.setImage(
    map?.image_url,
    map?.image_width,
    map?.image_height,
  );
  // New maps (and SVGs) may not know their size yet: take the image's own.
  if (map && (!map.image_width || !map.image_height) && size.width) {
    edit((system) => {
      const target = system.maps.find((m) => m.id === map.id);
      target.image_width = size.width;
      target.image_height = size.height;
    });
  }
}

function render() {
  renderQueued = false;
  if (!state.system) return;
  syncImage();
  renderOverlay(canvas);
  renderTopbar();
  renderToolrail();
  renderHint();
  renderFloorBar();
  renderLayers();
  // Don't rebuild a panel the admin is typing in.
  if (
    !document.getElementById("wf-properties").contains(document.activeElement)
  ) {
    renderProperties();
  }
  if (
    !document.getElementById("wf-panel-tabs").contains(document.activeElement)
  ) {
    renderTabs();
  }
  viewport.dataset.tool = state.tool;
}

export function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(render);
}

// The rectangle drawn while box-selecting.
addOverlayExtra(({ canvas: c, svg, svgElement }) => {
  const box = selectionBox();
  if (!box) return;
  const [a, b] = box.map(([x, y]) => c.toScreen(x, y));
  svg.appendChild(
    svgElement("rect", {
      x: Math.min(a[0], b[0]),
      y: Math.min(a[1], b[1]),
      width: Math.abs(a[0] - b[0]),
      height: Math.abs(a[1] - b[1]),
      class: "wf-selection-box",
    }),
  );
});

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

async function save(force = false) {
  if (state.saving) return;
  state.saving = true;
  scheduleRender();
  try {
    const response = await saveSystem(state.system, force);
    remapIds(response.id_map || {});
    delete response.id_map;
    load(response);
    showToast(
      response.issue_count
        ? gettext("Saved. %(count)s issue(s) need attention.").replace(
            "%(count)s",
            response.issue_count,
          )
        : gettext("Saved."),
      response.issue_count ? "Warning" : "Success",
    );
  } catch (error) {
    if (error?.status === 409) {
      const overwrite = window.confirm(
        gettext(
          "Someone else saved this wayfinding system after you opened it. Overwrite their changes with yours?",
        ),
      );
      state.saving = false;
      if (overwrite) await save(true);
      return;
    }
    const messages = error?.errors || [
      gettext("The wayfinding system couldn't be saved."),
    ];
    showToast(messages.slice(0, 5).join(" "), "Error");
  } finally {
    state.saving = false;
    scheduleRender();
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

function initTopbar() {
  document.getElementById("wf-back").href = createUrl(
    "manage-wayfinding-systems",
    true,
    true,
  );
  const name = document.getElementById("wf-name");
  name.addEventListener("input", () =>
    edit((system) => (system.name = name.value), { merge: "name" }),
  );
  document.getElementById("wf-undo").addEventListener("click", undo);
  document.getElementById("wf-redo").addEventListener("click", redo);
  document.getElementById("wf-save").addEventListener("click", () => save());
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (isDirty()) event.preventDefault();
  });
}

function initCanvasControls() {
  document
    .getElementById("wf-zoom-in")
    .addEventListener("click", () => canvas.zoomCentered(1.25));
  document
    .getElementById("wf-zoom-out")
    .addEventListener("click", () => canvas.zoomCentered(0.8));
  document
    .getElementById("wf-zoom-fit")
    .addEventListener("click", () => canvas.fit());
  const opacity = document.getElementById("wf-opacity");
  opacity.addEventListener("input", () => {
    state.mapOpacity = Number(opacity.value);
    canvas.setOpacity(state.mapOpacity);
  });
  document
    .getElementById("wf-map-settings")
    .addEventListener("click", () => openMapSettings());
  for (const button of document.querySelectorAll("[data-add-map]")) {
    button.addEventListener("click", () =>
      button.dataset.addMap === "pdf" ? openPdfImport() : chooseMapImage(),
    );
  }
}

async function start() {
  initTopbar();
  initCanvasControls();
  initFloors();
  initPointerHandling(canvas);
  initKeyboard(canvas);
  initToolModules({ canvas, scheduleRender, save });
  canvas.onChange(scheduleRender);
  subscribe(scheduleRender);
  try {
    load(await loadSystem());
  } catch {
    showToast(gettext("The wayfinding system couldn't be loaded."), "Error");
    return;
  }
  bootstrap.Tooltip.getOrCreateInstance(document.body, {
    selector: "[data-bs-toggle='tooltip']",
  });
}

start();
