import Sortable from "sortablejs";
import "./style.scss";
import * as bootstrap from "bootstrap";
import {
  makeActiveInNav,
  updateNavbarBranchName,
  token,
  selectedBranchID,
  showToast,
  autoHyphenate,
  queryParams,
  updateNavbarUsername,
  setupDeleteConfirmation,
  initOrgUrlRouting,
} from "../../utils/utils";
import { translateHTML, gettext } from "../../utils/locales";
import { BASE_URL } from "../../utils/constants";
import { buildReorderUpdates } from "../../utils/sortingUtils.js";
import {
  DEFAULT_ASPECT_RATIO,
  DISPLAYABLE_ASPECT_RATIOS,
} from "../../utils/availableAspectRatios";
import { mountPersistentRenderPreview } from "../content-engine/modules/utils/renderPreview";

translateHTML();
populatePlaylistAspectRatioSelect();

makeActiveInNav("/slideshow-playlists");
updateNavbarBranchName();
updateNavbarUsername();

// static/js_and_css/pages/slideshow_playlist/slideshow-playlists.js

let currentSlideshowPlaylistId = null;
let currentSlideshowPlaylist = null; // Store the full playlist object
let playlistToRenameId = null;
let initialSelectedPlaylistId = null;
let playlistPreviewHandle = null;

// "Add to playlist" modal state.
let allModalSlideshows = []; // candidates for the current playlist (aspect-filtered)
let selectedAddSlideshowId = null;
let addSlideshowPreviewHandle = null;
// Sentinel for the "uncategorised" choice in the category filter (distinct from
// "" = all categories).
const UNCATEGORISED = "__uncategorised__";

function populatePlaylistAspectRatioSelect() {
  const aspectRatioSelect = document.getElementById("playlist-aspect-ratio");
  if (!aspectRatioSelect) return;

  aspectRatioSelect.innerHTML = "";

  const placeholderOption = document.createElement("option");
  placeholderOption.value = "";
  placeholderOption.textContent = gettext("Select aspect ratio");
  placeholderOption.disabled = true;
  placeholderOption.selected = true;
  aspectRatioSelect.appendChild(placeholderOption);

  DISPLAYABLE_ASPECT_RATIOS.forEach((ratio) => {
    const option = document.createElement("option");
    option.value = ratio.value;
    option.textContent = ratio.label;
    aspectRatioSelect.appendChild(option);
  });
}

async function fetchSlideshowPlaylists() {
  try {
    const response = await fetch(
      `${BASE_URL}/api/slideshow-playlists/?branch_id=${selectedBranchID}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (response.ok) {
      renderSlideshowPlaylists(await response.json());
    } else {
      showToast(gettext("Failed to fetch slideshow playlists."), "Error");
    }
  } catch (error) {
    showToast(gettext("Network error occurred, ") + error, "Error");
  }
}

function renderSlideshowPlaylists(slideshowPlaylists) {
  const list = document.getElementById("slideshow-playlist-list");
  list.innerHTML = "";

  slideshowPlaylists.forEach((pl) => {
    const item = document.createElement("div");
    item.className =
      "d-flex justify-content-between align-items-center p-2 rounded playlist-item";

    // expose id for easy lookup when auto-selecting from URL
    item.dataset.id = pl.id;

    item.style.cursor = "pointer";

    // select + edit on row click
    item.addEventListener("click", () => {
      makeElementActive(item);
      editSlideshowPlaylist(pl);
    });

    // name and aspect ratio container
    const contentContainer = document.createElement("div");
    contentContainer.style.maxWidth = "75%";

    const nameSpan = document.createElement("div");
    nameSpan.innerHTML = autoHyphenate(pl.name);
    nameSpan.style.wordBreak = "break-all";
    nameSpan.style.hyphens = "auto";
    nameSpan.style.fontWeight = "500";

    const aspectRatioSpan = document.createElement("small");
    aspectRatioSpan.textContent = pl.aspect_ratio || DEFAULT_ASPECT_RATIO;
    aspectRatioSpan.className = "text-muted";
    aspectRatioSpan.style.fontSize = "0.75rem";

    contentContainer.appendChild(nameSpan);
    contentContainer.appendChild(aspectRatioSpan);

    // rename btn
    const renameBtn = document.createElement("button");
    renameBtn.className = "btn btn-sm me-2";
    renameBtn.innerHTML = `<i class="material-symbols-outlined">edit</i>`;
    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openRenamePlaylistModal(e, pl.id, pl.name);
    });

    // delete btn
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn btn-sm btn-secondary";
    deleteBtn.innerHTML = `<i class="material-symbols-outlined fs-extra-large">delete_forever</i>`;
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSlideshowPlaylist(pl.id, pl.name);
    });

    const nameDiv = document.createElement("div");
    nameDiv.className = "d-flex justify-content-start align-items-center";
    nameDiv.style.maxWidth = "80%";
    nameDiv.append(contentContainer, renameBtn);
    item.append(nameDiv, deleteBtn);

    if (pl.id === currentSlideshowPlaylistId) {
      item.classList.add("active");
    }

    list.appendChild(item);
  });

  // If the page was opened with a playlist_id query param, try to auto-select it
  if (!currentSlideshowPlaylistId && initialSelectedPlaylistId) {
    const targetPlaylist = slideshowPlaylists.find(
      (pl) => pl.id == initialSelectedPlaylistId,
    );
    if (targetPlaylist) {
      const targetEl = list.querySelector(
        `.playlist-item[data-id="${initialSelectedPlaylistId}"]`,
      );
      if (targetEl) {
        makeElementActive(targetEl);
        editSlideshowPlaylist(targetPlaylist);
        // consumed
        initialSelectedPlaylistId = null;
        return;
      }
    }
  }

  // ——— auto-select first playlist if nothing is selected yet ———
  if (!currentSlideshowPlaylistId && slideshowPlaylists.length > 0) {
    const firstPl = slideshowPlaylists[0];
    const firstItem = list.querySelector(".playlist-item");
    makeElementActive(firstItem);
    editSlideshowPlaylist(firstPl);
  }
}

function openAddPlaylistModal() {
  const form = document.getElementById("add-playlist-form");
  form.reset();
  form.classList.remove("was-validated");
  new bootstrap.Modal(document.getElementById("addPlaylistModal")).show();
}

async function submitAddPlaylist() {
  const form = document.getElementById("add-playlist-form");
  const input = document.getElementById("new-playlist-name");
  const aspectRatioSelect = document.getElementById("playlist-aspect-ratio");

  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  const name = input.value.trim();
  const aspectRatio = aspectRatioSelect.value;

  if (!name)
    return showToast(gettext("Playlist name cannot be empty."), "Warning");
  if (!aspectRatio)
    return showToast(gettext("Please select an aspect ratio."), "Warning");

  try {
    const res = await fetch(
      `${BASE_URL}/api/slideshow-playlists/?branch_id=${selectedBranchID}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, aspect_ratio: aspectRatio }),
      },
    );
    if (!res.ok) {
      const err = await res.json();
      return showToast(
        err.detail || gettext("Failed to create playlist."),
        "Error",
      );
    }
    const newPl = await res.json();
    showToast(gettext("Playlist created!"), "Success");
    bootstrap.Modal.getInstance(
      document.getElementById("addPlaylistModal"),
    ).hide();

    currentSlideshowPlaylistId = newPl.id;

    await fetchSlideshowPlaylists();
    editSlideshowPlaylist(newPl);
  } catch {
    showToast(gettext("An unexpected error occurred."), "Error");
  }
}

function renameActivePlaylist() {
  if (!currentSlideshowPlaylistId) {
    return showToast(gettext("Please select a playlist first."), "Warning");
  }
  // Set up rename modal for the currently active playlist
  playlistToRenameId = currentSlideshowPlaylistId;
  const currentName = document.getElementById(
    "slideshow-playlist-name",
  ).textContent;
  const form = document.getElementById("rename-playlist-form");
  const input = document.getElementById("rename-playlist-name");

  input.value = currentName;
  form.classList.remove("was-validated");
  new bootstrap.Modal(document.getElementById("renamePlaylistModal")).show();
}

document
  .getElementById("rename-active-playlist-btn")
  .addEventListener("click", renameActivePlaylist);

function openRenamePlaylistModal(event, playlistId, currentName) {
  event.stopPropagation();
  playlistToRenameId = playlistId;
  const form = document.getElementById("rename-playlist-form");
  document.getElementById("rename-playlist-name").value = currentName;
  form.classList.remove("was-validated");
  new bootstrap.Modal(document.getElementById("renamePlaylistModal")).show();
}

async function submitRenamePlaylist() {
  const form = document.getElementById("rename-playlist-form");
  const input = document.getElementById("rename-playlist-name");

  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  const name = input.value.trim();
  if (!name)
    return showToast(gettext("Playlist name cannot be empty."), "Warning");

  try {
    const res = await fetch(
      `${BASE_URL}/api/slideshow-playlists/${playlistToRenameId}/?branch_id=${selectedBranchID}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name }),
      },
    );
    if (!res.ok) {
      const err = await res.json();
      return showToast(
        err.detail || gettext("Failed to rename playlist."),
        "Error",
      );
    }
    showToast(gettext("Renamed!"), "Success");
    bootstrap.Modal.getInstance(
      document.getElementById("renamePlaylistModal"),
    ).hide();
    await fetchSlideshowPlaylists();
    if (currentSlideshowPlaylistId === playlistToRenameId) {
      document.getElementById("slideshow-playlist-name").textContent = name;
    }
  } catch {
    showToast(gettext("An unexpected error occurred."), "Error");
  }
}

function deleteSlideshowPlaylist(playlistId, playlistName) {
  window.openDeletePlaylistModal(playlistId, playlistName);
}

window.openDeletePlaylistModal = (id, name) => {
  document.getElementById("playlistToDeleteName").textContent = name;

  // Set up confirmation text for typing validation
  const requiredText = `Delete playlist ${name}`;

  // Use the utility function for delete confirmation setup
  setupDeleteConfirmation(
    "deletePlaylistInput",
    "confirmDeletePlaylistButton",
    "deletePlaylistError",
    "deletePlaylistTextToType",
    requiredText,
  );

  // Store playlist info
  document.getElementById("deletePlaylistId").value = id;
  document.getElementById("deletePlaylistName").value = name;

  const deleteModal = new bootstrap.Modal(
    document.getElementById("deletePlaylistModal"),
  );
  deleteModal.show();
};

function editSlideshowPlaylist(playlist) {
  // Handle both old (id, name) and new (playlist object) parameter formats
  if (typeof playlist === "number" || typeof playlist === "string") {
    currentSlideshowPlaylistId = playlist;
    currentSlideshowPlaylist = null; // Fallback - we don't have the full object
    document.getElementById("slideshow-playlist-name").textContent =
      arguments[1] || "Unknown";
  } else {
    currentSlideshowPlaylistId = playlist.id;
    currentSlideshowPlaylist = playlist;
    document.getElementById("slideshow-playlist-name").textContent =
      playlist.name;

    // Update aspect ratio display
    const aspectRatioDisplay = document.getElementById(
      "playlist-aspect-ratio-display",
    );
    if (aspectRatioDisplay) {
      aspectRatioDisplay.textContent =
        playlist.aspect_ratio || DEFAULT_ASPECT_RATIO;
    }
  }

  document.getElementById("playlist-selected-view").classList.remove("d-none");
  document.getElementById("no-playlist-selected-view").classList.add("d-none");

  document
    .getElementById("no-selection")
    .classList.replace("d-block", "d-none");
  document
    .getElementById("edit-section")
    .classList.replace("d-none", "d-block");
  fetchSlideshowPlaylistItems();

  // Persist selection in the URL so direct links can open this playlist
  setPlaylistQueryParam(currentSlideshowPlaylistId);
}

function hideEditSection() {
  currentSlideshowPlaylistId = null;
  document.getElementById("slideshow-playlist-name").textContent = "";

  document.getElementById("playlist-selected-view").classList.add("d-none");
  document
    .getElementById("no-playlist-selected-view")
    .classList.remove("d-none");

  document
    .getElementById("edit-section")
    .classList.replace("d-block", "d-none");
  document
    .getElementById("no-selection")
    .classList.replace("d-none", "d-block");

  hidePlaylistPreview();

  // Clear query param when nothing is selected
  setPlaylistQueryParam(null);
}

function setPlaylistQueryParam(id) {
  try {
    const url = new URL(window.location.href);
    if (id == null || id === "" || id === undefined) {
      url.searchParams.delete("playlist_id");
    } else {
      url.searchParams.set("playlist_id", String(id));
    }
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore (older browsers) — not critical
  }
}

// Live preview of the selected playlist, rendered in a persistent iframe that
// plays its slideshows one after another. The iframe is mounted once (it boots
// the renderer a single time) and re-shown whenever the items load or change
// (select / reorder / add / remove), so the preview always matches the table.
function showPlaylistPreview() {
  if (!currentSlideshowPlaylistId) return;
  const panel = document.getElementById("playlist-preview-panel");
  const container = document.getElementById("playlistPreview");
  if (!panel || !container) return;
  panel.classList.remove("d-none");
  if (!playlistPreviewHandle) {
    playlistPreviewHandle = mountPersistentRenderPreview(container);
  }
  playlistPreviewHandle.show({
    kind: "playlist",
    playlistId: currentSlideshowPlaylistId,
  });
}

function hidePlaylistPreview() {
  const panel = document.getElementById("playlist-preview-panel");
  if (panel) panel.classList.add("d-none");
  if (playlistPreviewHandle) playlistPreviewHandle.stop();
}

async function fetchSlideshowPlaylistItems() {
  if (!currentSlideshowPlaylistId) return;
  try {
    const res = await fetch(
      `${BASE_URL}/api/slideshow-playlist-items/?playlist_id=${currentSlideshowPlaylistId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error();

    renderSlideshowPlaylistItems(await res.json());
    // Reflect the just-loaded order in the preview (covers select + reorder +
    // add + remove, which all re-fetch the items).
    showPlaylistPreview();
  } catch (error) {
    console.error("Failed to fetch playlist items:", error);
    showToast(gettext("Failed to fetch playlist items."), "Error");
  }
}

function renderSlideshowPlaylistItems(items) {
  const tbody = document.querySelector("#slideshow-playlist-table tbody");
  tbody.innerHTML = "";

  items.forEach(({ slideshow, position, id }) => {
    const row = document.createElement("tr");
    row.dataset.id = id;

    // 1) drag‐handle cell
    const dragTd = document.createElement("td");
    const dragIcon = document.createElement("i");
    dragIcon.className = "material-symbols-outlined";
    dragIcon.style.color = "var(--gray)";
    dragIcon.textContent = "drag_indicator";
    dragTd.appendChild(dragIcon);

    // 2) name cell
    const nameTd = document.createElement("td");
    nameTd.className = "fs-medium";
    nameTd.innerHTML =
      slideshow.is_published === false
        ? `${autoHyphenate(slideshow.name)} (${gettext("not published")})`
        : autoHyphenate(slideshow.name);

    // 3) position cell
    const posTd = document.createElement("td");
    posTd.className = "fs-medium";
    posTd.textContent = position;

    // 4) actions cell
    const actTd = document.createElement("td");
    const delBtn = document.createElement("button");
    delBtn.className = "btn btn-secondary btn-sm";
    delBtn.innerHTML =
      '<i class="material-symbols-outlined fs-extra-large">close</i> ' +
      gettext("Delete");
    delBtn.addEventListener("click", () => deleteSlideshowPlaylistItem(id));
    actTd.appendChild(delBtn);

    row.append(dragTd, nameTd, posTd, actTd);
    tbody.appendChild(row);
  });

  // ← now the whole row is draggable again
  new Sortable(tbody, {
    animation: 150,
    onEnd: updatePositions,
  });
}

async function updatePositions() {
  const tbody = document.querySelector("#slideshow-playlist-table tbody");
  const updates = buildReorderUpdates(tbody);
  try {
    await Promise.all(updates.map(updatePosition));
    await fetchSlideshowPlaylistItems();
    showToast(gettext("Positions updated successfully."), "Success");
  } catch {
    showToast(gettext("Failed to update positions."), "Error");
  }
}

async function updatePosition({ id, position }) {
  const res = await fetch(
    `${BASE_URL}/api/slideshow-playlist-items/${id}/?branch_id=${selectedBranchID}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ position }),
    },
  );
  if (!res.ok) throw new Error();
}

function deleteSlideshowPlaylistItem(itemId) {
  if (
    confirm(
      gettext("Are you sure you want to delete this item from the playlist?"),
    )
  ) {
    (async () => {
      try {
        const res = await fetch(
          `${BASE_URL}/api/slideshow-playlist-items/${itemId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!res.ok) throw new Error();
        showToast(gettext("Item deleted successfully."), "Success");
        await fetchSlideshowPlaylistItems();
      } catch {
        showToast(gettext("Failed to delete item."), "Error");
      }
    })();
  }
}

async function fetchSlideshows() {
  try {
    const res = await fetch(
      `${BASE_URL}/api/manage_content/?branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) throw new Error();
    const data = await res.json();
    // Playlists play linear slideshows, so interactive content isn't offered;
    // a playlist also enforces one aspect ratio, so only matching slideshows are
    // shown (the search + category filters narrow within these).
    let slideshows = data.filter((s) => s.mode.toLowerCase() !== "interactive");
    const ratio = currentSlideshowPlaylist?.aspect_ratio;
    if (ratio) slideshows = slideshows.filter((s) => s.aspect_ratio === ratio);
    allModalSlideshows = slideshows;

    updateModalAspectRatioInfo();
    populateCategoryFilter(allModalSlideshows);
    renderSlideshowResults();
  } catch {
    showToast(gettext("Failed to fetch slideshows"), "Error");
  }
}

// Show/hide the banner noting which aspect ratio the results are limited to.
function updateModalAspectRatioInfo() {
  const info = document.getElementById("playlist-aspect-ratio-info");
  const ratio = currentSlideshowPlaylist?.aspect_ratio;
  if (ratio) {
    document.getElementById("modal-playlist-aspect-ratio").textContent = ratio;
    info.classList.remove("d-none");
  } else {
    info.classList.add("d-none");
  }
}

// Fill the category dropdown from the distinct categories among the available
// slideshows, plus a "(None)" bucket when some are uncategorised. Keeps the
// current choice if it's still offered.
function populateCategoryFilter(slideshows) {
  const select = document.getElementById("slideshow-category-filter");
  const previous = select.value;
  const names = [
    ...new Set(slideshows.map((s) => s.category?.name).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  select.innerHTML = `<option value="">${gettext("All categories")}</option>`;
  names.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    select.appendChild(opt);
  });
  if (slideshows.some((s) => !s.category)) {
    const opt = document.createElement("option");
    opt.value = UNCATEGORISED;
    opt.textContent = gettext("(None)");
    select.appendChild(opt);
  }
  if ([...select.options].some((o) => o.value === previous)) {
    select.value = previous;
  }
}

// Render the results table for the current search + category filters. Clears a
// selection that the filters have hidden.
function renderSlideshowResults() {
  const tbody = document.getElementById("slideshow-results-body");
  const search = document
    .getElementById("slideshow-search")
    .value.trim()
    .toLowerCase();
  const category = document.getElementById("slideshow-category-filter").value;

  const results = allModalSlideshows.filter((s) => {
    if (search) {
      const inName = s.name.toLowerCase().includes(search);
      const inTags = (s.tags || []).some((t) =>
        t.name.toLowerCase().includes(search),
      );
      if (!inName && !inTags) return false;
    }
    if (category === UNCATEGORISED) return !s.category;
    if (category) return s.category?.name === category;
    return true;
  });

  tbody.innerHTML = "";
  if (results.length === 0) {
    const cell = tbody.insertRow().insertCell();
    cell.colSpan = 4;
    cell.className = "text-center text-muted py-4";
    cell.textContent = gettext("No matching slideshows");
  }
  results.forEach((s) => {
    const row = tbody.insertRow();
    row.style.cursor = "pointer";
    row.dataset.id = s.id;
    if (String(s.id) === String(selectedAddSlideshowId)) {
      row.classList.add("table-active");
    }
    row.insertCell().textContent =
      s.is_published === false
        ? `${s.name} (${gettext("not published")})`
        : s.name;
    row.insertCell().textContent = s.category?.name || gettext("(None)");
    const tagsCell = row.insertCell();
    (s.tags || []).forEach((t) => {
      const badge = document.createElement("span");
      badge.className = "badge bg-light-gray text-dark fw-normal me-1";
      badge.textContent = t.name;
      tagsCell.appendChild(badge);
    });
    row.insertCell().textContent = s.aspect_ratio || "-";
    row.addEventListener("click", () => selectAddSlideshow(s, row));
  });

  document.getElementById("slideshow-results-count").textContent =
    `${results.length} ${gettext("slideshows")}`;

  // Drop a selection the filters have hidden.
  if (
    selectedAddSlideshowId != null &&
    !results.some((s) => String(s.id) === String(selectedAddSlideshowId))
  ) {
    clearAddSlideshowSelection();
  }
}

// Select a row: highlight it, preview the slideshow, and enable Save.
function selectAddSlideshow(slideshow, row) {
  selectedAddSlideshowId = slideshow.id;
  document
    .querySelectorAll("#slideshow-results-body tr.table-active")
    .forEach((r) => r.classList.remove("table-active"));
  row.classList.add("table-active");

  document.getElementById("add-slideshow-preview-hint").classList.add("d-none");
  const container = document.getElementById("addSlideshowPreview");
  if (!addSlideshowPreviewHandle) {
    addSlideshowPreviewHandle = mountPersistentRenderPreview(container);
  }
  addSlideshowPreviewHandle.show({
    type: "slideshow",
    id: slideshow.id,
    branchId: selectedBranchID,
    // Playlists play published versions, so preview the published snapshot here
    // too — matching what this slideshow will look like on a screen.
    publishedOnly: true,
  });

  document.getElementById("save-slideshow-btn").disabled = false;
}

function clearAddSlideshowSelection() {
  selectedAddSlideshowId = null;
  document.getElementById("save-slideshow-btn").disabled = true;
  document
    .getElementById("add-slideshow-preview-hint")
    .classList.remove("d-none");
  if (addSlideshowPreviewHandle) addSlideshowPreviewHandle.stop();
}

async function saveSelectedSlideshow() {
  const slideshowId = selectedAddSlideshowId;
  if (!currentSlideshowPlaylistId || slideshowId == null) return;
  try {
    const res = await fetch(
      `${BASE_URL}/api/slideshow-playlist-items/?branch_id=${selectedBranchID}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          slideshow: slideshowId,
          slideshow_playlist: currentSlideshowPlaylistId,
        }),
      },
    );
    if (!res.ok) throw new Error();
    showToast(gettext("Slideshow added to playlist."), "Success");
    bootstrap.Modal.getInstance(document.getElementById("addModal")).hide();
    await fetchSlideshowPlaylistItems();
  } catch {
    showToast(gettext("Failed to add slideshow."), "Error");
  }
}

function makeElementActive(el) {
  document
    .querySelectorAll(".playlist-item")
    .forEach((i) => i.classList.remove("active"));
  el.classList.add("active");
}

// ——— All event listener wiring ———
document.addEventListener("DOMContentLoaded", () => {
  // capture playlist_id from query params so we can auto-select
  try {
    const url = new URL(window.location.href);
    const pid = url.searchParams.get("playlist_id");
    if (pid) initialSelectedPlaylistId = String(pid);
  } catch {
    initialSelectedPlaylistId = null;
  }

  fetchSlideshowPlaylists();
  document
    .querySelector('a[href="/slideshow-playlists"]')
    .classList.add("active");

  document
    .getElementById("open-add-playlist-btn")
    .addEventListener("click", openAddPlaylistModal);
  document
    .getElementById("submit-add-playlist-btn")
    .addEventListener("click", submitAddPlaylist);
  document
    .getElementById("submit-rename-playlist-btn")
    .addEventListener("click", submitRenamePlaylist);
  document
    .getElementById("save-slideshow-btn")
    .addEventListener("click", saveSelectedSlideshow);

  document
    .getElementById("slideshow-search")
    .addEventListener("input", renderSlideshowResults);
  document
    .getElementById("slideshow-category-filter")
    .addEventListener("change", renderSlideshowResults);

  document
    .getElementById("add-playlist-form")
    .addEventListener("submit", (e) => e.preventDefault());
  document
    .getElementById("rename-playlist-form")
    .addEventListener("submit", (e) => e.preventDefault());

  const addModalEl = document.getElementById("addModal");
  addModalEl.addEventListener("show.bs.modal", (e) => {
    if (!currentSlideshowPlaylistId) {
      e.preventDefault();
      showToast(gettext("Please select a playlist first."), "Warning");
      return;
    }
    // Start each open from a clean filter + selection state.
    document.getElementById("slideshow-search").value = "";
    document.getElementById("slideshow-category-filter").value = "";
    clearAddSlideshowSelection();
    fetchSlideshows();
  });
  // Boot the preview renderer once the modal is visible, so previewing the
  // first selected slideshow is instant.
  addModalEl.addEventListener("shown.bs.modal", () => {
    const container = document.getElementById("addSlideshowPreview");
    if (container && !addSlideshowPreviewHandle) {
      addSlideshowPreviewHandle = mountPersistentRenderPreview(container);
    }
  });
  // Stop the preview (and reset selection) when the modal closes so it isn't
  // playing in the background.
  addModalEl.addEventListener("hidden.bs.modal", () => {
    clearAddSlideshowSelection();
  });

  if (queryParams.createPlaylist === "true") {
    openAddPlaylistModal();
  }

  // Delete playlist confirmation
  document
    .getElementById("confirmDeletePlaylistButton")
    .addEventListener("click", async () => {
      const playlistId = document.getElementById("deletePlaylistId").value;
      if (!playlistId) return;

      try {
        const res = await fetch(
          `${BASE_URL}/api/slideshow-playlists/${playlistId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!res.ok) throw new Error();
        showToast("Deleted.", "Success");
        bootstrap.Modal.getInstance(
          document.getElementById("deletePlaylistModal"),
        ).hide();
        if (currentSlideshowPlaylistId === playlistId) hideEditSection();
        await fetchSlideshowPlaylists();
      } catch {
        showToast(gettext("Failed to delete playlist."), "Error");
      }
    });
  initOrgUrlRouting();
});
