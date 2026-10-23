/**
 * Maps (floors): the floor bar, adding maps from the media library or a PDF,
 * and the map settings dialog (WAYFINDING_SPEC.md §5.1).
 */
import * as bootstrap from "bootstrap";
import { displayMediaModal } from "../content-engine/modules/modals/mediaModalLazy.js";
import { gettext } from "../../utils/locales.js";
import { promptDelete, showToast } from "../../utils/utils.js";
import { documentUrl, pdfPages } from "./api.js";
import { currentMap, edit, setMap, state, temporaryId } from "./state.js";
import { issues } from "./validation.js";

const MAP_IMAGE_TYPES = ["png", "jpeg", "jpg", "svg", "webp", "gif"];

/** Maps in display order: by building, then level. */
export function orderedMaps(maps = state.system.maps) {
  return [...maps].sort(
    (a, b) =>
      (a.building || "").localeCompare(b.building || "") ||
      a.level - b.level ||
      String(a.id).localeCompare(String(b.id), undefined, { numeric: true }),
  );
}

/** Natural size of an image URL (0 x 0 when it can't be measured). */
function measureImage(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = url;
  });
}

function nextLevel() {
  const levels = state.system.maps.map((m) => m.level);
  return levels.length ? Math.max(...levels) + 1 : 0;
}

function uniqueMapName(base, taken = []) {
  const names = new Set(
    [...state.system.maps.map((m) => m.name), ...taken].map((n) =>
      n.toLowerCase(),
    ),
  );
  if (!names.has(base.toLowerCase())) return base;
  let number = 2;
  while (names.has(`${base} ${number}`.toLowerCase())) number += 1;
  return `${base} ${number}`;
}

/** A default name for a map on a level: "Ground floor", "Floor 2", ... */
function defaultMapName(level) {
  if (level === 0) return gettext("Ground floor");
  if (level < 0)
    return gettext("Basement %(level)s").replace("%(level)s", -level);
  return gettext("Floor %(level)s").replace("%(level)s", level);
}

/** A new map object for a media library document. */
async function newMap(documentId, level, taken) {
  const url = await documentUrl(documentId);
  const size = await measureImage(url);
  return {
    id: temporaryId("map"),
    name: uniqueMapName(defaultMapName(level), taken),
    image: documentId,
    image_url: url,
    display_image_url: url,
    image_width: size.width,
    image_height: size.height,
    level,
    kind: "indoor",
    building: "",
    metres_per_width: null,
    rotation: 0,
    walkways: { nodes: [], edges: [] },
    poi_marker: "pin",
  };
}

async function addMaps(documentIds) {
  try {
    const level = nextLevel();
    const maps = [];
    for (const [index, documentId] of documentIds.entries()) {
      maps.push(
        await newMap(
          documentId,
          level + index,
          maps.map((m) => m.name),
        ),
      );
    }
    edit((system) => system.maps.push(...maps));
    setMap(maps[0].id);
    openMapSettings();
  } catch {
    showToast(gettext("The map image couldn't be loaded."), "Error");
  }
}

export function chooseMapImage(onChosen = (id) => addMaps([id])) {
  displayMediaModal(
    1,
    (documentId) => onChosen(Number(documentId)),
    { file_types: MAP_IMAGE_TYPES },
    gettext("Image"),
  );
}

// --------------------------------------------------------------------------
// PDF import
// --------------------------------------------------------------------------

let pdfFile = null;
let pdfOnImported = null;

export function openPdfImport(onImported = addMaps, { single = false } = {}) {
  pdfOnImported = onImported;
  pdfFile = null;
  const modalEl = document.getElementById("wfPdfModal");
  modalEl.querySelector("#wf-pdf-file").value = "";
  modalEl.querySelector("#wf-pdf-pages").replaceChildren();
  modalEl.querySelector("#wf-pdf-import").disabled = true;
  modalEl.dataset.single = single ? "true" : "false";
  modalEl.querySelector("#wf-pdf-hint").textContent = single
    ? gettext("Choose the page to use.")
    : gettext(
        "Choose the pages to import. Each page becomes a map, e.g. one per floor.",
      );
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

function selectedPdfPages() {
  return [...document.querySelectorAll("#wf-pdf-pages input:checked")].map(
    (input) => Number(input.value),
  );
}

function initPdfModal() {
  const modalEl = document.getElementById("wfPdfModal");
  const pagesEl = modalEl.querySelector("#wf-pdf-pages");
  const importButton = modalEl.querySelector("#wf-pdf-import");
  const spinner = modalEl.querySelector("#wf-pdf-loading");

  const refreshButton = () => {
    importButton.disabled = selectedPdfPages().length === 0;
  };

  modalEl
    .querySelector("#wf-pdf-file")
    .addEventListener("change", async (event) => {
      pdfFile = event.target.files[0] || null;
      pagesEl.replaceChildren();
      refreshButton();
      if (!pdfFile) return;
      spinner.hidden = false;
      try {
        const { pages } = await pdfPages(pdfFile);
        const single = modalEl.dataset.single === "true";
        for (const page of pages) {
          const label = document.createElement("label");
          label.className = "wf-pdf-page";
          const input = document.createElement("input");
          input.type = single ? "radio" : "checkbox";
          input.name = "wf-pdf-page";
          input.value = page.index;
          input.className = "form-check-input";
          input.checked = page.index === 0;
          input.addEventListener("change", refreshButton);
          const image = document.createElement("img");
          image.src = page.thumbnail;
          image.alt = "";
          const caption = document.createElement("span");
          caption.textContent = gettext("Page %(number)s").replace(
            "%(number)s",
            page.index + 1,
          );
          label.append(input, image, caption);
          pagesEl.appendChild(label);
        }
        refreshButton();
      } catch {
        showToast(gettext("The PDF couldn't be read."), "Error");
      } finally {
        spinner.hidden = true;
      }
    });

  importButton.addEventListener("click", async () => {
    const pages = selectedPdfPages();
    if (!pdfFile || !pages.length) return;
    importButton.disabled = true;
    spinner.hidden = false;
    try {
      const { documents } = await pdfPages(
        pdfFile,
        pages,
        pdfFile.name.replace(/\.pdf$/i, ""),
      );
      bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      await pdfOnImported(documents.map((d) => d.document));
    } catch {
      showToast(gettext("The PDF pages couldn't be imported."), "Error");
    } finally {
      spinner.hidden = true;
      refreshButton();
    }
  });
}

// --------------------------------------------------------------------------
// Floor bar
// --------------------------------------------------------------------------

export function renderFloorBar() {
  const bar = document.getElementById("wf-floors");
  bar.replaceChildren();
  const mapsWithErrors = new Set(
    issues()
      .filter((issue) => issue.severity !== "info" && issue.map !== null)
      .map((issue) => String(issue.map)),
  );
  let building = null;
  for (const map of orderedMaps()) {
    if (
      (map.building || "") !== building &&
      state.system.maps.some((m) => m.building)
    ) {
      building = map.building || "";
      const label = document.createElement("span");
      label.className = "wf-floor-building";
      label.textContent = building || gettext("No building");
      bar.appendChild(label);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn btn-sm wf-floor${map.id === state.mapId ? " active" : ""}`;
    button.textContent = map.name;
    button.title = gettext("Level %(level)s").replace("%(level)s", map.level);
    if (mapsWithErrors.has(String(map.id))) {
      const dot = document.createElement("span");
      dot.className = "wf-floor-dot";
      button.appendChild(dot);
    }
    button.addEventListener("click", () => setMap(map.id));
    button.addEventListener("dblclick", () => openMapSettings());
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      setMap(map.id);
      openMapSettings();
    });
    bar.appendChild(button);
  }
}

// --------------------------------------------------------------------------
// Map settings
// --------------------------------------------------------------------------

let pendingImage = null;

function fillMapSettings(map) {
  const modalEl = document.getElementById("wfMapModal");
  modalEl.querySelector("#wf-map-name").value = map.name;
  modalEl.querySelector("#wf-map-level").value = map.level;
  modalEl.querySelector("#wf-map-kind").value = map.kind;
  modalEl.querySelector("#wf-map-building").value = map.building || "";
  modalEl.querySelector("#wf-map-image-preview").src =
    pendingImage?.image_url || map.image_url || "";
  modalEl.querySelector("#wf-map-image-warning").hidden = true;
  const extra = modalEl.querySelector("#wf-map-extra");
  extra.replaceChildren();
  for (const section of mapSettingsSections) section(extra, map);
}

// Other modules add sections to the map settings (scale, rotation).
const mapSettingsSections = [];
export function addMapSettingsSection(render) {
  mapSettingsSections.push(render);
}

export function openMapSettings() {
  const map = currentMap();
  if (!map) return;
  pendingImage = null;
  fillMapSettings(map);
  bootstrap.Modal.getOrCreateInstance(
    document.getElementById("wfMapModal"),
  ).show();
}

async function replaceImage(documentId, modal) {
  const map = currentMap();
  try {
    const url = await documentUrl(documentId);
    const size = await measureImage(url);
    pendingImage = {
      image: documentId,
      image_url: url,
      display_image_url: url,
      image_width: size.width,
      image_height: size.height,
    };
    fillMapSettings(map);
    const oldRatio = map.image_width / map.image_height;
    const newRatio = size.width / size.height;
    const warning = document.getElementById("wf-map-image-warning");
    warning.hidden = false;
    warning.textContent =
      Math.abs(oldRatio - newRatio) > 0.02
        ? gettext(
            "The new image has a different shape. Everything on the map will be stretched, so check walkways, screens and places afterwards.",
          )
        : gettext(
            "Everything on the map stays where it is. If the new image isn't the same plan, adjust the objects afterwards.",
          );
  } catch {
    showToast(gettext("The map image couldn't be loaded."), "Error");
  } finally {
    modal.show();
  }
}

function initMapSettings() {
  const modalEl = document.getElementById("wfMapModal");
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

  modalEl
    .querySelector("#wf-map-replace-media")
    .addEventListener("click", () => {
      modal.hide();
      chooseMapImage((id) => replaceImage(id, modal));
    });
  modalEl.querySelector("#wf-map-replace-pdf").addEventListener("click", () => {
    modal.hide();
    openPdfImport((ids) => replaceImage(ids[0], modal), { single: true });
  });

  modalEl.querySelector("#wf-map-save").addEventListener("click", () => {
    const map = currentMap();
    const name = modalEl.querySelector("#wf-map-name").value.trim();
    const level = Number.parseInt(
      modalEl.querySelector("#wf-map-level").value,
      10,
    );
    if (!name) {
      showToast(gettext("Name is required."), "Warning");
      return;
    }
    if (
      state.system.maps.some(
        (m) => m.id !== map.id && m.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      showToast(gettext("Another map already has that name."), "Warning");
      return;
    }
    edit((system) => {
      const target = system.maps.find((m) => m.id === map.id);
      target.name = name;
      target.level = Number.isFinite(level) ? level : 0;
      target.kind = modalEl.querySelector("#wf-map-kind").value;
      target.building = modalEl.querySelector("#wf-map-building").value.trim();
      if (pendingImage) Object.assign(target, pendingImage);
    });
    pendingImage = null;
    modal.hide();
  });

  modalEl.querySelector("#wf-map-delete").addEventListener("click", () => {
    const map = currentMap();
    modal.hide();
    promptDelete(map.name, () => {
      edit((system) => {
        system.maps = system.maps.filter((m) => m.id !== map.id);
        system.screens = system.screens.filter((s) => s.map !== map.id);
        system.pois = system.pois.filter((p) => p.map !== map.id);
        for (const connector of system.connectors) {
          connector.stops = connector.stops.filter((s) => s.map !== map.id);
        }
      });
      setMap(orderedMaps()[0]?.id ?? null);
    });
  });
}

export function initFloors() {
  initPdfModal();
  initMapSettings();
  document
    .getElementById("wf-add-map-media")
    .addEventListener("click", () => chooseMapImage());
  document
    .getElementById("wf-add-map-pdf")
    .addEventListener("click", () => openPdfImport());
}
