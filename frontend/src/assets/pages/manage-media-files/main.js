// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import "./style.scss";
import { translateHTML } from "../../utils/locales";
import {
  validateToken,
  makeActiveInNav,
  updateNavbarBranchName,
  updateNavbarUsername,
  showToast,
  genericFetch,
  selectedBranchID,
  selectedSubOrgID,
  getSubOrgName,
  addDebounceEventListenerToElements,
  addTagToDisplay,
  createCheckboxDropdown,
  createPageSelector,
  debounce,
  getSelectedExtensions,
  initSignOutButton,
  initOrgUrlRouting,
  queryParams,
  showMediaInfoPopover,
  showMediaUsageBlockedPopover,
} from "../../utils/utils";
import { applySuborgSettingsNav } from "../../utils/suborgSettingsNav";
import * as bootstrap from "bootstrap";
import { BASE_URL } from "../../utils/constants";
import { gettext } from "../../utils/locales";
import {
  createUploadEditModals,
  handleEditSubmit,
  handleUploadSubmit,
  initPatternToggleButtons,
  refreshCategories,
  refreshModalTags,
  removeTagFromMedia,
  renderMediaPreviewContent,
  syncFileTitleAndInput,
  updateSelectedMediaTags,
} from "../content-engine/modules/modals/mediaModal.js";

/**
 * @typedef {import("../content-engine/modules/modals/mediaModal.js").MediaModal} MediaModal
 * @typedef {import("../content-engine/modules/modals/mediaModal.js").UploadModal} UploadModal
 * @typedef {import("../content-engine/modules/modals/mediaModal.js").MediaModalUnion} MediaModalUnion
 */

// On page load
document.addEventListener("DOMContentLoaded", async function () {
  translateHTML();
  makeActiveInNav("/manage-media-files");
  initOrgUrlRouting();
  await validateToken();
  // In suborg scope applySuborgChrome() labels the switcher with the suborg
  // name; skip the branch-name fetch so it doesn't race and overwrite it with
  // the entry branch's name.
  if (!selectedSubOrgID) {
    updateNavbarBranchName();
  }
  updateNavbarUsername();
  await applySuborgChrome();
  await initPage();
  initSignOutButton();
});

// In suborg scope, populate the branch filter with the suborg's own branches
// (friendly-named) so the user can narrow the pooled media list by owner.
function createSuborgBranchFilter() {
  if (!isSuborgScope || !mediaBranchEl) return;
  const suborgBranches = associatedBranches
    .filter((b) => String(b.suborganisation?.id) === String(selectedSubOrgID))
    .map((b) => ({ id: b.id, name: friendlyBranchName(b.name) }));
  if (suborgBranches.length === 0) return;

  createCheckboxDropdown(
    mediaBranchEl,
    gettext("Branch"),
    suborgBranches,
    false,
  );
  addDebounceEventListenerToElements(
    mediaBranchEl.querySelectorAll("input"),
    updateFilteringDebounce,
  );
  document
    .getElementById("media-branch-filter-group")
    ?.classList.remove("d-none");
}

// In suborg scope this page is reached from select-sub-org, so trim the
// org-level global-settings navbar and label the page with the suborg, mirroring
// the suborg tags/templates pages.
async function applySuborgChrome() {
  if (!isSuborgScope) return;

  // Show the shared suborg-settings navbar (Templates / Tags & Categories /
  // Media Files), with this page's link active.
  await applySuborgSettingsNav("media");

  const intro = document.querySelector("#sidebar-content > p");
  if (intro) {
    intro.textContent = gettext(
      "Media files belonging to this suborganisation's branches. Upload, edit, or clean up files here.",
    );

    // Toggle to additionally show the organisation's shared (Global) media,
    // which is read-only here. Off by default.
    const toggleWrap = document.createElement("div");
    toggleWrap.className = "form-check mt-2";
    const toggle = document.createElement("input");
    toggle.className = "form-check-input";
    toggle.type = "checkbox";
    toggle.id = "show-shared-media-toggle";
    const label = document.createElement("label");
    label.className = "form-check-label";
    label.htmlFor = toggle.id;
    label.textContent = gettext("Show shared (global) media");
    toggle.addEventListener("change", () => {
      showSharedMedia = toggle.checked;
      loadMediaFiles(1);
    });
    toggleWrap.appendChild(toggle);
    toggleWrap.appendChild(label);
    intro.insertAdjacentElement("afterend", toggleWrap);
  }

  try {
    const suborgName = await getSubOrgName(selectedSubOrgID);
    if (suborgName) {
      const title = document.querySelector(".page-title");
      if (title) {
        title.textContent = `${gettext("Media Management")} – ${suborgName}`;
      }
      const branchNameEl = document.getElementById("branch-name");
      if (branchNameEl) {
        branchNameEl.innerText = suborgName;
      }
    }
  } catch (error) {
    console.error("Failed to load suborganisation name:", error);
  }
}

// Global variables
let currentPage = 1;
let categories = [];
let tags = [];
let associatedBranches = [];
let globalBranchId = null;
let currentlyEditingMedia = null;
const currentMediaTags = new Set();

// When entered from the Suborg Settings area (scope=suborg) this manages a
// single suborganisation's media (pooled across its branches) instead of the
// whole organisation. The list is scoped with suborg_id, and edit/delete act on
// each document's own branch since the pool spans branches. Global Settings runs
// in the "Global" suborg's context, so a suborg in the URL alone isn't enough.
const isSuborgScope =
  queryParams.scope === "suborg" && Boolean(selectedSubOrgID);
// In suborg scope the list shows only the suborg's own media by default; the
// "show shared" toggle additionally pulls in the org's read-only Global media.
let showSharedMedia = false;

// Branch to use for an edit/delete operation. Org-wide management keeps the
// historical behaviour (the entry branch); suborg management targets the
// document's own branch so any branch in the suborg can be cleaned up.
function branchForMedia(media) {
  if (isSuborgScope && media && media.branch) {
    return media.branch;
  }
  return selectedBranchID;
}

// Constants
const videoExtensionsList = ["mp4", "webm", "gif"];
const validExtensions = [
  { value: "PNG" },
  { value: "JPEG" },
  { value: "SVG" },
  { value: "PDF" },
  { value: "MP4" },
  { value: "GIF" },
  { value: "WebP" },
  { value: "WebM" },
];

// Elements

const { uploadMediaElements, editMediaElements } = createUploadEditModals({
  uploadOnOpen: openUploadMediaModal,
  editOnOpen: openEditMediaModal,
});

const previewMediaModalEl = document.getElementById("previewMediaModal");
const previewContainer = document.querySelector("#preview-media-container");

const titleInput = document.querySelector("#titleSearchInput");
const extensionSelectEl = document.querySelector("#extension-select-wrapper");
const mediaTagsWrapperEl = document.querySelector("#media-tags-wrapper");
const mediaCategoryEl = document.querySelector("#media-category-wrapper");
const mediaGrid = document.getElementById("mediaGrid");
const pageSizeEl = document.querySelector("#resultsPerPageDropdown");
const mediaBranchEl = document.querySelector("#media-branch-wrapper");

// Friendly display name for the shared Global branch, used in the suborg branch
// filter and the per-tile owner label. Other branches (including each suborg's
// "<Suborg> - Shared Assets" branch) already have human-readable names.
function friendlyBranchName(name) {
  const n = (name || "").toLowerCase();
  if (n === "global") return gettext("Organisation (shared)");
  return name;
}

// Owning-branch label for a document id, resolved against the fetched branches.
function branchLabelForMedia(branchId) {
  const branch = associatedBranches.find(
    (b) => String(b.id) === String(branchId),
  );
  return branch ? friendlyBranchName(branch.name) : "";
}

// Initialize Bootstrap components
const bsPreviewModal = bootstrap.Modal.getOrCreateInstance(previewMediaModalEl);

// Debounced filtering function
const updateFilteringDebounce = debounce(() => loadMediaFiles(1));

async function initPage() {
  // Initialize components
  categories = await refreshCategories();
  tags = await refreshModalTags(); // Fetch tags
  createExtensionSelect();
  createCheckboxDropdown(
    mediaCategoryEl,
    gettext("Categories"),
    categories,
    false,
  );
  // Add event listeners for category filter checkboxes
  addDebounceEventListenerToElements(
    mediaCategoryEl.querySelectorAll("input"), // Assuming only relevant inputs are checkboxes
    updateFilteringDebounce,
  );
  createTagsCheckboxDropdown(); // Create tags dropdown
  createMediaEditTagsDropdown(uploadMediaElements); // Create media edit tags dropdown
  createMediaEditTagsDropdown(editMediaElements); // Create media edit tags dropdown

  try {
    associatedBranches = await genericFetch(
      `${BASE_URL}/api/branches/?branch_id=${selectedBranchID}`,
    );

    // Find the global branch ID
    const globalBranch = associatedBranches.find(
      (b) => b.name.toLowerCase() === "global",
    );
    if (globalBranch) {
      globalBranchId = globalBranch.id;
    }

    // We don't need to display the branch selector anymore
    // await createUploadedBySelect();
  } catch (error) {
    console.error("Error fetching organisation branches:", error);
    showToast(gettext("Error fetching branches."), "error");
    associatedBranches = [];
  }

  // In suborg scope, offer a branch filter so the pooled list isn't
  // overwhelming and each file's owning branch is clear.
  createSuborgBranchFilter();

  initEventListeners();
  // Calculate how many media items fit in the current viewport and set the
  // page size automatically so pagination matches the visible grid.
  calculateAndSetPageSize();
  loadMediaFiles(1);
}

/**
 * Calculate how many `.media-box` items will fit inside the `mediaGrid`
 * and set the page size dropdown accordingly. Adds an "auto-fit" option
 * to the dropdown when the computed size is not one of the existing
 * options.
 */
function calculateAndSetPageSize() {
  if (!mediaGrid || !pageSizeEl) return;

  // Create a temporary element to measure real rendered size (including padding/border)
  const temp = document.createElement("div");
  temp.className = isSuborgScope ? "media-box has-branch" : "media-box";
  temp.style.visibility = "hidden";
  document.body.appendChild(temp);

  // Use computed styles to include margins
  const tempRect = temp.getBoundingClientRect();
  const cs = window.getComputedStyle(temp);
  const marginRight = parseFloat(cs.marginRight) || 0;
  const marginBottom = parseFloat(cs.marginBottom) || 0;
  const itemWidth = Math.ceil(tempRect.width + marginRight);
  const itemHeight = Math.ceil(tempRect.height + marginBottom);

  document.body.removeChild(temp);

  // Determine container available width/height
  let containerWidth = mediaGrid.clientWidth - 48;
  let containerHeight = mediaGrid.clientHeight - 48;

  // If mediaGrid has no height yet (not visible), fall back to viewport calculations
  if (!containerHeight) {
    const gridTop = mediaGrid.getBoundingClientRect().top;
    const paginationEl = document.querySelector("#media-pagination-wrapper");
    const paginationHeight = paginationEl ? paginationEl.offsetHeight : 0;
    containerHeight = Math.max(
      window.innerHeight - gridTop - paginationHeight - 48,
    ); // small padding
  }

  // Ensure at least 1 column/row
  const cols = Math.max(1, Math.floor(containerWidth / Math.max(1, itemWidth)));
  const rows = Math.max(
    1,
    Math.floor(containerHeight / Math.max(1, itemHeight)),
  );
  const computedPageSize = cols * rows;

  // Cap the page size to a reasonable number (prevents insane values)
  const pageSize = Math.min(Math.max(computedPageSize, 1), 200);

  // If the dropdown already has an option with this value, select it.
  const existingOption = pageSizeEl.querySelector(
    `option[value="${pageSize}"]`,
  );
  // Remove any previous auto option we created
  const prevAuto = pageSizeEl.querySelector("#autoPageSizeOption");
  if (prevAuto) prevAuto.remove();

  if (existingOption) {
    pageSizeEl.value = pageSize;
  } else {
    // Add a temporary auto option and select it so the UI reflects the computed size
    const opt = document.createElement("option");
    opt.id = "autoPageSizeOption";
    opt.value = String(pageSize);
    opt.text = `${pageSize} (fit)`;
    // Append and select
    pageSizeEl.appendChild(opt);
    pageSizeEl.value = String(pageSize);
  }
}

// Recalculate page size on window resize with debounce
window.addEventListener(
  "resize",
  debounce(() => {
    calculateAndSetPageSize();
    // Reload first page so new page size takes effect
    loadMediaFiles(1);
  }, 200),
);

// ============ MEDIA LOADING ============

async function loadMediaFiles(page = 1) {
  showLoadingOverlay(true);
  try {
    const page_size = pageSizeEl.value || 10;

    const filters = getFilters();
    const data = await fetchMedia(filters, {
      branch_id: selectedBranchID,
      page: String(page),
      page_size,
      ...(isSuborgScope
        ? {
            suborg_id: selectedSubOrgID,
            ...(showSharedMedia ? { include_shared: "true" } : {}),
          }
        : {}),
    });
    currentPage = data?.current_page ?? currentPage;

    renderMediaGrid(data.results);
    renderPagination(data);
    showFilters(filters);
  } catch (err) {
    console.error("Error fetching media files:", err);
    showToast(gettext("Failed to load media files"), "Error");
    mediaGrid.innerHTML =
      '<div class="alert alert-danger w-100">' +
      gettext("Failed to load media files") +
      "</div>";
  } finally {
    showLoadingOverlay(false);
  }
}

function renderMediaGrid(mediaFiles) {
  mediaGrid.innerHTML = "";

  if (mediaFiles.length === 0) {
    mediaGrid.innerHTML =
      '<div class="alert alert-primary fw-bold fs-4 w-100 text-center">' +
      gettext("No media files found") +
      "</div>";
    return;
  }

  mediaFiles.forEach((file) => {
    const mediaBox = document.createElement("div");
    mediaBox.className = isSuborgScope ? "media-box has-branch" : "media-box";

    // Conditional rendering for image vs video preview
    let previewHTML;
    if (videoExtensionsList.includes(file.file_type?.toLowerCase())) {
      previewHTML = `
        <div class="preview-container checkerboard-bg">
          <video loop muted playsinline>
            <source src="${file.file_url}" type="video/${file.file_type?.toLowerCase()}">
            ${gettext("Your browser does not support the video tag.")}
          </video>
        </div>`;
    } else {
      previewHTML = `
        <div class="preview-container checkerboard-bg">
          <img src="${file.file_url}" alt="${file.title}">
        </div>`;
    }

    // Create the info section
    const infoHTML = `
      <div class="media-info d-flex flex-column mt-2">
        <p class="media-title m-0 text-truncate" title="${file.title}.${file.file_type?.toLowerCase()}">${file.title}.${file.file_type?.toLowerCase()}</p>
        ${
          isSuborgScope
            ? `<small class="text-muted d-block text-truncate" title="${branchLabelForMedia(file.branch)}">${branchLabelForMedia(file.branch)}</small>`
            : ""
        }
        <div class="media-actions d-flex justify-content-end mt-auto">
          ${
            file.is_owned_by_branch
              ? `
              <div class="dropdown">
                <button class="btn btn-secondary btn-sm py-0 px-1" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                  <span class="material-symbols-outlined">more_horiz</span>
                </button>
                <ul class="dropdown-menu dropdown-menu-end border-lighter-gray shadow-xl p-2">
                  <li>
                    <button class="btn btn-secondary btn-sm d-flex gap-1 align-items-center edit-media-btn">
                      <span class="material-symbols-outlined">edit</span> ${gettext("Edit")}
                    </button>
                  </li>
                  <li class="mt-2">
                    <button class="btn btn-secondary btn-sm d-flex gap-1 align-items-center preview-media-btn">
                      <span class="material-symbols-outlined">zoom_in</span> ${gettext("Preview")}
                    </button>
                  </li>
                  <li class="mt-2">
                    <button class="btn btn-secondary btn-sm d-flex gap-1 align-items-center info-media-btn">
                      <span class="material-symbols-outlined">info</span> ${gettext("Show info")}
                    </button>
                  </li>
                  <li class="mt-2">
                    <button class="btn btn-danger btn-sm d-flex gap-1 align-items-center delete-media-btn">
                      <span class="material-symbols-outlined">delete</span> ${gettext("Delete")}
                    </button>
                  </li>
                </ul>
              </div>
              `
              : `
              <div class="dropdown">
                <button class="btn btn-secondary btn-sm py-0 px-1" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="${gettext("Read-only")}">
                  <span class="material-symbols-outlined">more_horiz</span>
                </button>
                <ul class="dropdown-menu dropdown-menu-end border-lighter-gray shadow-xl p-2">
                  <li>
                    <button class="btn btn-secondary btn-sm d-flex gap-1 align-items-center info-media-btn">
                      <span class="material-symbols-outlined">info</span> ${gettext("Show info")}
                    </button>
                  </li>
                </ul>
              </div>
              `
          }
        </div>
      </div>`;

    // Combine preview and info
    mediaBox.innerHTML = previewHTML + infoHTML;

    const previewEl = mediaBox.querySelector(".preview-container");
    previewEl?.addEventListener("click", () => {
      currentlyEditingMedia = file;
      openPreviewMediaModal();
    });
    previewEl?.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const dropdownBtn = mediaBox.querySelector('[data-bs-toggle="dropdown"]');
      if (dropdownBtn) {
        const dropdown = bootstrap.Dropdown.getOrCreateInstance(dropdownBtn);
        dropdown.show();
      }
    });

    // Add event listeners to the action buttons
    if (file.is_owned_by_branch) {
      const editBtn = mediaBox.querySelector(".edit-media-btn");
      editBtn?.addEventListener("click", () => {
        currentlyEditingMedia = file;
        editMediaElements.open();
      });

      const previewBtn = mediaBox.querySelector(".preview-media-btn");
      previewBtn?.addEventListener("click", () => {
        currentlyEditingMedia = file;
        openPreviewMediaModal();
      });

      const deleteBtn = mediaBox.querySelector(".delete-media-btn");
      deleteBtn?.addEventListener("click", () => {
        currentlyEditingMedia = file;
        confirmDeleteMedia();
      });
    }

    // Available on every tile (owned and read-only/shared media alike).
    const infoBtn = mediaBox.querySelector(".info-media-btn");
    infoBtn?.addEventListener("click", () => {
      currentlyEditingMedia = file;
      showMediaInfoPopover(file.id, branchForMedia(file));
    });

    mediaGrid.appendChild(mediaBox);
  });

  // Add pseudo-items to fill out the grid and prevent spacing issues
  const pageSize = parseInt(pageSizeEl.value, 10);
  const remainingItems = pageSize - mediaFiles.length;
  if (remainingItems > 0) {
    for (let i = 0; i < remainingItems; i++) {
      const pseudoBox = document.createElement("div");
      pseudoBox.className = isSuborgScope
        ? "media-box pseudo-item has-branch"
        : "media-box pseudo-item";
      mediaGrid.appendChild(pseudoBox);
    }
  }

  // Initialize video previews
  mediaGrid.querySelectorAll("video").forEach((video) => {
    video.addEventListener("mouseenter", () => {
      video.play().catch((e) => console.warn("Autoplay blocked:", e));
    });
    video.addEventListener("mouseleave", () => {
      video.pause();
      video.currentTime = 0;
    });
  });
}

function renderPagination(data) {
  const paginationWrapper = document.querySelector("#media-pagination-wrapper");
  paginationWrapper.innerHTML = "";
  paginationWrapper.appendChild(createPageSelector(data, loadMediaFiles));
}

// ============ MODAL FUNCTIONS ============

/**
 * @param {MediaModalUnion} mediaModal
 * @param {any[]} categories
 */
function openModal(mediaModal, categories) {
  // Set up the category select
  const select = mediaModal.formElements.category;
  select.innerHTML = "";
  select.insertAdjacentHTML(
    "beforeend",
    `<option value="">${gettext("None")}</option>`,
  );

  categories.forEach((category) => {
    select.insertAdjacentHTML(
      "beforeend",
      `<option value="${category.id}">${category.name}</option>`,
    );
  });

  // Reset and populate form fields for editing
  currentMediaTags.clear();
  mediaModal.formElements.selectedTagsContainer.innerHTML = "";
  mediaModal.deleteMediaBtn.classList.add("d-none");
}

function openUploadMediaModal() {
  openModal(uploadMediaElements, categories);

  uploadMediaElements.formElements.title.value = "";
  uploadMediaElements.modal.querySelector(".file-extension-display").innerHTML =
    "";

  // Reset tag checkboxes
  createMediaEditTagsDropdown(editMediaElements);
}

function openEditMediaModal() {
  openModal(editMediaElements, categories);

  editMediaElements.formElements.title.value = currentlyEditingMedia.title;
  editMediaElements.modal.querySelector(".file-extension-display").innerHTML =
    "." + currentlyEditingMedia.file_type?.toLowerCase();

  // Set category
  editMediaElements.formElements.category.value =
    currentlyEditingMedia?.category ?? "";

  // Add existing tags to currentMediaTags and display them
  if (currentlyEditingMedia.tags) {
    currentlyEditingMedia.tags.forEach((tagName) => {
      const tagObj = tags.find((t) => t.name === tagName);
      if (tagObj) {
        const idStr = String(tagObj.id);
        currentMediaTags.add(idStr);
        addTagToDisplay(
          editMediaElements.formElements.selectedTagsContainer,
          tagObj.name,
          (tag) =>
            removeTagFromMedia(editMediaElements, currentMediaTags, tag, tags),
        );
      }
    });
  }

  // Update tag checkboxes based on media tags
  createMediaEditTagsDropdown(editMediaElements);

  // Show delete button if owned by branch
  editMediaElements.deleteMediaBtn.classList.toggle(
    "d-none",
    !currentlyEditingMedia.is_owned_by_branch,
  );
}

function openPreviewMediaModal() {
  renderMediaPreviewContent(previewContainer, currentlyEditingMedia);

  bsPreviewModal.show();
}

// ============ EVENT LISTENERS ============

function initEventListeners() {
  // Upload new media button
  document.querySelector("#uploadNewMediaBtn").addEventListener("click", () => {
    currentlyEditingMedia = null;
    uploadMediaElements.open();
  });

  // Amount of media files shown per page
  pageSizeEl.addEventListener("change", () => {
    updateFilteringDebounce(1);
  });

  uploadMediaElements.formElements.form // Submit form
    .addEventListener("submit", uploadMediaSubmit);

  editMediaElements.formElements.form // Submit form
    .addEventListener("submit", editMediaSubmit);

  // Delete button
  uploadMediaElements.deleteMediaBtn?.addEventListener(
    "click",
    confirmDeleteMedia,
  );
  editMediaElements.deleteMediaBtn?.addEventListener(
    "click",
    confirmDeleteMedia,
  );

  // File input change
  uploadMediaElements.formElements.file.addEventListener("change", () =>
    syncFileTitleAndInput(uploadMediaElements),
  );

  // Filter inputs
  titleInput?.addEventListener("input", updateFilteringDebounce);

  // Background Pattern on Media preview (in mediaGrid and media_preview_modal) Toggle Buttons
  initPatternToggleButtons(mediaGrid, previewContainer);
}

// ============ FILTER FUNCTIONS ============

function createExtensionSelect() {
  extensionSelectEl.innerHTML = "";
  createCheckboxDropdown(
    extensionSelectEl,
    gettext("File extensions"),
    validExtensions,
  );

  // Add event listeners for changing the checkboxes
  addDebounceEventListenerToElements(
    extensionSelectEl.querySelectorAll("input"),
    updateFilteringDebounce,
  );
}

function getFilters() {
  // Org scope: restrict to the Global branch (the global media library).
  // Suborg scope: use the branch filter selection (empty = all the suborg's
  // branches, via the backend's suborg_id scoping). Forcing the Global branch
  // here would intersect to nothing with the suborg filter.
  const branches = isSuborgScope
    ? mediaBranchEl
      ? getSelectedExtensions(mediaBranchEl)
      : []
    : globalBranchId
      ? [globalBranchId]
      : [];
  const categories = getSelectedExtensions(mediaCategoryEl);
  const selectedExtensions = getSelectedExtensions(extensionSelectEl).map(
    (value) => value.toLowerCase(),
  );
  const selectedTags = getSelectedExtensions(mediaTagsWrapperEl);

  const title = titleInput.value.trim();

  // Create filters object with explicit property names
  const filters = {
    branches: branches,
    title: title,
  };

  // Add categories if any are selected (using the proper property name expected by the API)
  if (categories.length > 0) {
    filters.categories = categories;
  }

  // Add tags if any are selected
  if (selectedTags.length > 0) {
    filters.tags = selectedTags;
  }

  // Only add file_types if selections exist
  if (selectedExtensions.length > 0) {
    // Map frontend extension strings to backend Document.FileType values
    const extensionMap = {
      pdf: "pdf",
      png: "png",
      jpeg: "jpeg",
      jpg: "jpeg",
      svg: "svg",
      gif: "gif",
      mp4: "mp4",
      webp: "WebP",
      webm: "WebM",
    };

    filters.file_types = selectedExtensions
      .map((ext) => extensionMap[ext] || ext)
      .filter(Boolean);
  }

  return filters;
}

/** Render the chosen filter option(s) in HTML */
function renderFilter(values, targetSelector, data = null) {
  const container = document.querySelector(targetSelector);
  const wrapper = document.createElement("div");

  container.innerHTML = "";

  if (values) {
    values.forEach((val) => {
      // 'val' may only contain an id for the filter option - so find the name from data param
      const match = data?.find((el) => el.id === parseInt(val));
      const name = match ? match.name : val;

      const el = document.createElement("p");
      el.classList = "m-0";
      el.innerHTML = `<span class="material-symbols-outlined fs-6">add</span> ${name}`;
      wrapper.appendChild(el);
    });

    container.innerHTML = wrapper.innerHTML;
  } else {
    // No filters selected
    container.textContent = gettext("Nothing selected");
  }
}

/** Show chosen filter option(s) */
function showFilters(filters) {
  renderFilter(filters["file_types"], "#extensions-active");
  renderFilter(filters["categories"], "#categories-active", categories);
  renderFilter(filters["tags"], "#tags-active", tags);
}

// ============ TAG FILTER FUNCTIONS ============

function createTagsCheckboxDropdown() {
  mediaTagsWrapperEl.innerHTML = "";

  if (!tags || tags.length === 0) {
    console.warn("No tags found.");
    mediaTagsWrapperEl.innerHTML = `<div class="dropdown-item text-muted">${gettext("No tags available")}</div>`;
    return;
  }

  // Create dropdown with tags
  createCheckboxDropdown(mediaTagsWrapperEl, gettext("Tags"), tags, false);

  // Uncheck all items first
  const allItemCheckboxes = mediaTagsWrapperEl.querySelectorAll(
    'input[type="checkbox"]:not(#toggleAll)',
  );
  allItemCheckboxes.forEach((cb) => {
    cb.checked = false;
  });

  // Set Toggle All checkbox to unchecked
  const toggleAllCheckbox = mediaTagsWrapperEl.querySelector("#toggleAll");
  if (toggleAllCheckbox) {
    toggleAllCheckbox.checked = false;
  }

  // Add event listeners for the checkboxes
  addDebounceEventListenerToElements(
    mediaTagsWrapperEl.querySelectorAll("input"),
    updateFilteringDebounce,
  );
}
/**
 *
 * @param {MediaModalUnion} mediaModal
 * @returns
 */
function createMediaEditTagsDropdown(mediaModal) {
  mediaModal.formElements.tagsContainer.innerHTML = "";

  if (!tags || tags.length === 0) {
    console.warn("No tags found for media edit dropdown.");
    mediaModal.formElements.tagsContainer.innerHTML = `<div class="dropdown-item text-muted">${gettext("No tags available")}</div>`;
    return;
  }

  // Create dropdown with tags
  createCheckboxDropdown(
    mediaModal.formElements.tagsContainer,
    gettext("Tags"),
    tags,
    false,
  );

  // Uncheck all items first
  const allItemCheckboxes =
    mediaModal.formElements.tagsContainer.querySelectorAll(
      'input[type="checkbox"]:not(#toggleAll)',
    );
  allItemCheckboxes.forEach((cb) => {
    cb.checked = false;
  });

  // Set Toggle All checkbox to unchecked
  const toggleAllCheckbox =
    mediaModal.formElements.tagsContainer.querySelector("#toggleAll");
  if (toggleAllCheckbox) {
    toggleAllCheckbox.checked = false;
  }

  // Check boxes for tags that are already in currentMediaTags
  mediaModal.formElements.tagsContainer
    .querySelectorAll('input[type="checkbox"]:not(#toggleAll)')
    .forEach((cb) => {
      cb.checked = currentMediaTags.has(cb.value);
    });

  // Add event listeners for changes to update the currentMediaTags
  mediaModal.formElements.tagsContainer
    .querySelectorAll('input[type="checkbox"]:not(#toggleAll)')
    .forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        updateSelectedMediaTags(mediaModal, currentMediaTags, tags);
      });
    });

  // Also handle the toggle all checkbox
  const toggleAll =
    mediaModal.formElements.tagsContainer.querySelector("#toggleAll");
  if (toggleAll) {
    toggleAll.addEventListener("change", () => {
      setTimeout(
        () => updateSelectedMediaTags(mediaModal, currentMediaTags, tags),
        50,
      ); // Small delay to ensure checkboxes are updated
    });
  }
}

// ============ API FUNCTIONS ============

/**
 *
 * @param {*} filters
 * @param {Object} query
 * @param {string} [query.branch_id]
 * @param {string} [query.organisation_id]
 * @param {string} [query.page]
 * @param {string} [query.page_size]
 */
export async function fetchMedia(filters, query) {
  const mediaURL = new URL(`${BASE_URL}/api/documents/list/`);

  Object.entries(query).forEach(([key, value]) =>
    mediaURL.searchParams.append(key, value),
  );

  return genericFetch(mediaURL, "POST", filters);
}

async function confirmDeleteMedia() {
  if (!currentlyEditingMedia) return;
  const title = currentlyEditingMedia.title;

  if (
    confirm(
      `${gettext("Are you sure you want to delete")} "${title}"? ${gettext("This action cannot be undone.")}`,
    )
  ) {
    try {
      showLoadingOverlay(true);
      await genericFetch(
        `${BASE_URL}/api/documents/${currentlyEditingMedia.id}/?branch_id=${branchForMedia(currentlyEditingMedia)}`,
        "DELETE",
      );
      showToast(gettext("Media successfully deleted"), "Success");
      currentlyEditingMedia = null;

      if (editMediaElements) {
        editMediaElements.hide();
      }
      if (bsPreviewModal) {
        bsPreviewModal.hide();
      }

      // Refresh the media grid
      await loadMediaFiles(currentPage);
    } catch (e) {
      if (e && e.usage) {
        showMediaUsageBlockedPopover(title, e.usage);
      } else {
        showToast(e.error || gettext("Failed to delete media"), "Error");
      }
    } finally {
      showLoadingOverlay(false);
    }
  }
}

/**
 * @param {Event} event
 */
async function uploadMediaSubmit(event) {
  event.preventDefault();

  let wasSuccess = false;
  withLoadingOverlay(async () => {
    try {
      wasSuccess = await handleUploadSubmit(
        uploadMediaElements,
        {
          branch_id: selectedBranchID,
        },
        currentMediaTags,
      );
      if (!wasSuccess) {
        return;
      }
      uploadMediaElements.hide();

      // Refresh the media grid
      const page =
        uploadMediaElements.formElements.file.files.length > 1
          ? 1
          : currentPage;
      await loadMediaFiles(page);
    } catch (error) {
      console.error("Failed to upload media");
      showToast(error.message || gettext("Failed to process media"), "Error");
    } finally {
      if (wasSuccess) {
        uploadMediaElements.formElements.file.value = "";
      }
    }
  });
}

/**
 * @param {Event} event
 */
async function editMediaSubmit(event) {
  event.preventDefault();

  withLoadingOverlay(async () => {
    try {
      await handleEditSubmit(
        editMediaElements,
        {
          branch_id: branchForMedia(currentlyEditingMedia),
        },
        currentMediaTags,
        currentlyEditingMedia,
      );

      currentlyEditingMedia = null;
      editMediaElements.hide();

      // Refresh the media grid
      await loadMediaFiles(currentPage);
    } catch (error) {
      console.error("Failed to submit media");
      showToast(error.message || gettext("Failed to process media"), "Error");
    }
  });
}

// ============ HELPER FUNCTIONS ============

/**
 * @description
 * withLoadingOverlay wraps a function with an overlay lifecycle.
 * The overlay is shown, the function runs and then the overlay is hidden
 * @param {() => Promise} fn
 */
async function withLoadingOverlay(fn) {
  showLoadingOverlay(true);

  await fn();

  showLoadingOverlay(false);
}

function showLoadingOverlay(show) {
  let overlay = document.querySelector(".loading-overlay");

  if (show) {
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "loading-overlay";
      overlay.innerHTML = `
        <div class="spinner-border text-primary mb-3" role="status">
          <span class="visually-hidden">${gettext("Loading...")}</span>
        </div>
        <div class="fw-bold">${gettext("Loading...")}</div>
      `;
      document.body.appendChild(overlay);
    }
    overlay.style.display = "flex";
  } else if (overlay) {
    overlay.style.display = "none";
  }
}
