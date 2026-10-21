/**
 * The wayfinding element (WAYFINDING_SPEC.md §8.2): a wayfinding system shown
 * inside a slide. Its only stored setting is the system id; which screen
 * marker it stands at comes from the display it plays on, so the same
 * slideshow works on every display.
 *
 * The view is kept per element and re-attached when the slide is rendered
 * again, so it keeps its state (selected place, route, zoom) when it's pinned
 * across slides or when an interactive slideshow switches pages, until the
 * idle timeout resets it.
 */
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { GRID_CONFIG } from "../config/gridConfig.js";
import {
  createUrl,
  genericFetch,
  queryParams,
  selectedBranchID,
  token,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { mountWayfinding } from "../../../../utils/wayfinding/player.js";

export const WAYFINDING_ELEMENT_TYPE = "wayfinding";

const EDITOR_MODES = ["edit", "template_editor", "suborg_templates"];
// element id -> {key, view, loading}
const views = new Map();
// element id -> screen marker id previewed in the editor (not saved)
const previewScreens = new Map();
let systemList = null;

const isEditor = () => EDITOR_MODES.includes(queryParams.mode);

function placeholder(container, text) {
  const box = document.createElement("div");
  box.className = "wayfinding-element-placeholder";
  Object.assign(box.style, {
    width: "100%",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.5rem",
    background: "#ebf0f2",
    color: "#72787b",
    fontSize: "1.5rem",
  });
  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.textContent = "explore";
  const label = document.createElement("span");
  label.textContent = text;
  box.append(icon, label);
  container.appendChild(box);
}

export function _renderWayfinding(el, container) {
  container.classList.add("wayfinding-element");
  if (!el.wayfindingSystemId) {
    placeholder(container, gettext("Choose a wayfinding system"));
    return;
  }
  const host = document.createElement("div");
  host.className = "wayfinding-element-host";
  Object.assign(host.style, { width: "100%", height: "100%" });
  // In the editor the element is dragged and resized, not used.
  if (isEditor()) host.style.pointerEvents = "none";
  container.appendChild(host);
  mountInto(el, host);
}

/** Show the element's system in `host`, reusing its view when possible. */
function mountInto(el, host) {
  const systemId = el.wayfindingSystemId;
  const displayId = queryParams.displayWebsiteId || null;
  const screenId = displayId ? null : previewScreens.get(el.id) || null;
  const key = `${systemId}:${displayId || ""}:${screenId || ""}`;

  const existing = views.get(el.id);
  if (existing && existing.key === key) {
    existing.host = host;
    existing.view?.attachTo(host);
    return;
  }
  existing?.view?.destroy();
  const entry = { key, view: null, host, element: el };
  views.set(el.id, entry);
  mountWayfinding(host, {
    systemId,
    displayId,
    screenId,
    apiKey: queryParams.apiKey || null,
    token,
    source: `element-${el.id}`,
    interactive: !isEditor(),
  })
    .then((view) => {
      if (views.get(el.id) !== entry) {
        view.destroy();
        return;
      }
      entry.view = view;
      // The slide may have been rendered again while the data loaded.
      view.attachTo(entry.host);
    })
    .catch((error) => {
      console.error("Wayfinding element couldn't be loaded:", error);
      entry.host.replaceChildren();
      placeholder(
        entry.host,
        gettext("The wayfinding system couldn't be loaded."),
      );
    });
}

/** Mount the element again (its preview screen changed). */
function remount(element) {
  const entry = views.get(element.id);
  if (!entry) {
    rerenderSelected();
    return;
  }
  entry.view?.destroy();
  views.delete(element.id);
  entry.host.replaceChildren();
  mountInto(element, entry.host);
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

async function loadSystems() {
  if (systemList) return systemList;
  try {
    systemList = await genericFetch(
      `${BASE_URL}/api/wayfinding-systems/?branch_id=${selectedBranchID}`,
      "GET",
    );
  } catch {
    systemList = [];
  }
  return systemList;
}

async function loadScreens(systemId) {
  try {
    const system = await genericFetch(
      `${BASE_URL}/api/wayfinding-systems/${systemId}/?branch_id=${selectedBranchID}`,
      "GET",
    );
    return system.screens;
  } catch {
    return [];
  }
}

function fillSelect(select, options, value, placeholderText) {
  select.innerHTML = "";
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholderText;
  select.appendChild(empty);
  for (const [optionValue, label] of options) {
    const option = document.createElement("option");
    option.value = optionValue;
    option.textContent = label;
    select.appendChild(option);
  }
  select.value = value ?? "";
}

async function addWayfindingElementToSlide() {
  const systems = await loadSystems();
  pushCurrentSlideState();
  const element = {
    id: store.newElementId(),
    type: WAYFINDING_ELEMENT_TYPE,
    wayfindingSystemId: systems[0]?.id ?? null,
    // Full slide by default: wayfinding needs room.
    gridX: 0,
    gridY: 0,
    gridWidth: GRID_CONFIG.COLUMNS,
    gridHeight: GRID_CONFIG.ROWS,
    backgroundColor: "#ffffff",
    zIndex: getNewZIndex(),
    originSlideIndex: store.currentSlideIndex,
    isLocked: false,
    isHidden: false,
  };
  store.slides[store.currentSlideIndex].elements.push(element);
  loadSlide(store.slides[store.currentSlideIndex]);
  const pushed = store.slides[store.currentSlideIndex].elements.at(-1);
  selectElement(document.getElementById("el-" + element.id), pushed);
}

/** Entry point for the "Add Element" menu. */
export function handleAddWayfinding() {
  return addWayfindingElementToSlide();
}

function rerenderSelected() {
  const selected = window.selectedElementForUpdate;
  if (!selected) return;
  loadSlide(store.slides[store.currentSlideIndex]);
}

/** Fill the toolbar when a wayfinding element is selected. */
export async function setupWayfindingToolbar(element) {
  const systemSelect = document.getElementById("wayfinding-system-select");
  const screenSelect = document.getElementById("wayfinding-preview-screen");
  const editLink = document.getElementById("wayfinding-edit-link");
  if (!systemSelect) return;
  const systems = await loadSystems();
  fillSelect(
    systemSelect,
    systems.map((s) => [s.id, s.name]),
    element.wayfindingSystemId,
    systems.length
      ? gettext("Select a wayfinding system")
      : gettext("No wayfinding systems yet"),
  );
  if (editLink) {
    editLink.hidden = !element.wayfindingSystemId;
    editLink.href = element.wayfindingSystemId
      ? createUrl(
          `edit-wayfinding-system?id=${element.wayfindingSystemId}`,
          true,
          true,
        )
      : "#";
  }
  if (screenSelect) {
    const screens = element.wayfindingSystemId
      ? await loadScreens(element.wayfindingSystemId)
      : [];
    fillSelect(
      screenSelect,
      screens.map((s) => [s.id, s.name]),
      previewScreens.get(element.id),
      gettext("No screen (no You are here)"),
    );
  }
}

export function initWayfindingElement() {
  document
    .getElementById("wayfinding-system-select")
    ?.addEventListener("change", (event) => {
      const selected = window.selectedElementForUpdate;
      if (selected?.element.type !== WAYFINDING_ELEMENT_TYPE) return;
      pushCurrentSlideState();
      selected.element.wayfindingSystemId = event.target.value
        ? Number(event.target.value)
        : null;
      previewScreens.delete(selected.element.id);
      rerenderSelected();
      setupWayfindingToolbar(selected.element);
    });
  document
    .getElementById("wayfinding-preview-screen")
    ?.addEventListener("change", (event) => {
      const selected = window.selectedElementForUpdate;
      if (selected?.element.type !== WAYFINDING_ELEMENT_TYPE) return;
      if (event.target.value) {
        previewScreens.set(selected.element.id, Number(event.target.value));
      } else {
        previewScreens.delete(selected.element.id);
      }
      remount(selected.element);
    });
}
