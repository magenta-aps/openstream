import {
  genericFetch,
  selectedBranchID,
  selectedSubOrgID,
  showToast,
  parentOrgID,
  addDebounceEventListenerToElements,
  addTagToDisplay,
  createCheckboxDropdown,
  createPageSelector,
  debounce,
  escapeHTML,
  getSelectedExtensions,
  promptDelete,
  showMediaInfoPopover,
  showMediaUsageBlockedPopover,
  updateTagSearchSuggestions,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { getBranchDisplayName } from "../../../../utils/suborgBranches.js";

// Tag state for modal filters
let modalTags = [];

import * as bootstrap from "bootstrap";

// Modal Elements - Check if they exist before initializing
const mediaListModalEl = document.getElementById("mediaListModal");
const { uploadMediaElements, editMediaElements } = createUploadEditModals();
const previewMediaModalEl = document.getElementById("previewMediaModal");

// Only initialize modals if elements exist
const bsMediaListModal = mediaListModalEl
  ? bootstrap.Modal.getOrCreateInstance(mediaListModalEl)
  : null;
const bsPreviewModal = previewMediaModalEl
  ? bootstrap.Modal.getOrCreateInstance(previewMediaModalEl)
  : null;

const previewContainer = document.querySelector("#preview-media-container");
const titleInput = document.querySelector("#titleSearchInput");
const mediaOwnerEl = document.querySelector("#media-owner-wrapper");
const mediaCategoryEl = document.querySelector("#media-category-wrapper");
const extensionSelectEl = document.querySelector("#extension-select-wrapper");
const tagInput = document.querySelector("#submitMediaTagsInput");
const imageGrid = document.getElementById("imageGrid");

const currentMediaTags = new Set();
const currentFilterTags = new Set();
let currentlyEditingMedia = null;
let categories = [];
let associatedBranches = [];
let currentPage = 1;
let currentOnSelectCallback = null;
let currentInitialFilters = {};
let currentAcceptString = "*";
let firstOpeningFlag = true;
let currentInputType = "Image";

const mimeTypeMap = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  gif: "image/gif",
  webp: "image/webp",
  webm: "video/webm",
};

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

const videoExtensionsList = ["mp4", "webm"];

/**
 * Render a media file preview (video or image) into the given container.
 */
export function renderMediaPreviewContent(container, media) {
  if (videoExtensionsList.includes(media["file_type"]?.toLowerCase())) {
    container.innerHTML = `
      <video loop muted autoplay controls playsinline class="object-fit-contain w-100 h-100 mh-100 mw-100 checkerboard-bg">
        <source src="${media["file_url"]}" type="video/${media["file_type"]?.toLowerCase()}">
        ${gettext("Your browser does not support the video tag.")}
      </video>`;
  } else {
    container.innerHTML = `
      <img src="${media["file_url"]}" alt="${escapeHTML(media["title"])}" class="object-fit-contain w-100 h-100 mh-100 mw-100 checkerboard-bg">`;
  }
}

/**
 * Wire up the checkerboard background pattern toggle buttons so they switch
 * the pattern on the media grid and the preview container in sync.
 */
export function initPatternToggleButtons(grid, previewContainer) {
  const lightPatternBtns = document.querySelectorAll(".pattern-light-btn");
  const darkPatternBtns = document.querySelectorAll(".pattern-dark-btn");

  const patternConfigs = [
    {
      btns: lightPatternBtns,
      add: "checkerboard-light",
      remove: "checkerboard-dark",
    },
    {
      btns: darkPatternBtns,
      add: "checkerboard-dark",
      remove: "checkerboard-light",
    },
  ];

  patternConfigs.forEach(({ btns, add, remove }) => {
    btns?.forEach((btn) => {
      btn.addEventListener("change", () => {
        if (btn.checked) {
          grid?.classList.remove(remove);
          grid?.classList.add(add);
          previewContainer?.classList.remove(remove);
          previewContainer?.classList.add(add);

          // Keep every button of the same pattern checked
          btns.forEach((b) => (b.checked = true));
        }
      });
    });
  });
}

const tagSearch = debounce(updateTagSearchSuggestions, 300);
const updateFilteringDebounce = debounce(() => {
  if (currentOnSelectCallback) {
    displayMediaModal(1, currentOnSelectCallback, currentInitialFilters);
  } else {
    console.warn("Cannot refresh media list - no callback is set.");
  }
});

// Global state for managing selected files
let selectedFilesArray = [];

// ============ MODAL DISPLAY & INITIALIZATION ============

/**
 * @typedef {Object} MediaModal
 * @property {"reg"} type
 * @property {HTMLElement} MediaModal.modal
 * @property {HTMLHeadingElement} MediaModal.label
 * @property {Object} MediaModal.formElements
 * @property {HTMLFormElement} MediaModal.formElements.form - the form element
 * @property {HTMLInputElement} MediaModal.formElements.title - the input field for the name of the media file
 * @property {HTMLSelectElement} MediaModal.formElements.category - the category select element
 * @property {HTMLDivElement} MediaModal.formElements.tagsContainer - the tag selection container
 * @property {HTMLDivElement} MediaModal.formElements.selectedTagsContainer - the container for tags that are selected
 * @property {HTMLButtonElement} MediaModal.saveMediaBtn
 * @property {HTMLButtonElement} MediaModal.deleteMediaBtn
 * @property {HTMLButtonElement} MediaModal.cancelMediaBtn
 * @property {() => void} MediaModal.open
 * @property {() => void} MediaModal.hide
 */

/**
 * @description
 * Creates a media modal object, it contains the modal itself, the form and it's relevant fields and some bootstrap fn's like show and hide
 * @param {string} modalID
 * @param {string} formID - id of the form, will be combined with "-submitMediaForm" e.g. "foo-submitMediaForm"
 * @param {(modal: MediaModal) => void} [onOpen] - runs when the modal is opened
 * @returns {MediaModal | null}
 */
function createMediaModal(modalID, formID, onOpen) {
  const modal = document.getElementById(modalID);
  if (!modal) {
    // The media modals are not present on every page (e.g. the standalone
    // render route renders slides in an iframe with no editor chrome). A
    // genuinely-absent modal is a legitimate state, so return quietly rather
    // than logging an error. Misconfigured-but-present modals are still caught
    // by the field-validation check below.
    return null;
  }

  const label = modal.querySelector(".submit-media-label");
  const form = modal.querySelector(".submit-media-form");
  const title = modal.querySelector(".file-name-input");
  const category = modal.querySelector(".submit-media-ctg-select");
  const tagsContainer = modal.querySelector(".media-edit-tags-select");
  const selectedTagsContainer = modal.querySelector(".selected-tags-container");
  const saveMediaBtn = modal.querySelector(".save-media-btn");
  const deleteMediaBtn = modal.querySelector(".btn-delete-media");
  const cancelMediaBtn = modal.querySelector(".cancel-submit-media-btn");

  if (
    !(label instanceof HTMLHeadingElement) ||
    !(form instanceof HTMLFormElement) ||
    !(title instanceof HTMLInputElement) ||
    !(category instanceof HTMLSelectElement) ||
    !(tagsContainer instanceof HTMLDivElement) ||
    !(selectedTagsContainer instanceof HTMLDivElement) ||
    !(saveMediaBtn instanceof HTMLButtonElement) ||
    !(deleteMediaBtn instanceof HTMLButtonElement) ||
    !(cancelMediaBtn instanceof HTMLButtonElement)
  ) {
    console.error(
      "Could not find all relevant form fields for the media modal, check media_submit_modal",
    );
    return null;
  }

  const bsAPI = bootstrap.Modal.getOrCreateInstance(modal);
  const open = () => {
    if (onOpen) {
      onOpen(modalElements);
    }
    bsAPI.show();
  };
  const hide = () => {
    bsAPI.hide();
  };
  /** @type {MediaModal} */
  const modalElements = {
    type: "reg",
    modal,
    label,
    formElements: {
      form,
      title,
      category,
      tagsContainer,
      selectedTagsContainer,
    },
    saveMediaBtn,
    deleteMediaBtn,
    cancelMediaBtn,
    open,
    hide,
  };

  return modalElements;
}

/**
 * @typedef {Object} UploadModalPrimitive
 * @property {"upload"} UploadModalPrimitive.type
 * @property {HTMLDivElement} UploadModalPrimitive.overlay
 * @property {Object} UploadModalPrimitive.formElements
 * @property {HTMLInputElement} UploadModalPrimitive.formElements.file
 * @property {HTMLDivElement} UploadModalPrimitive.formElements.selectedFilesContainer
 * @property {HTMLDivElement} UploadModalPrimitive.formElements.selectedFilesContainer
 * @property {HTMLDivElement} UploadModalPrimitive.formElements.selectedFilesList
 * @typedef {Omit<MediaModal, "type"> & UploadModalPrimitive} UploadModal
 */

/** @typedef {MediaModal | UploadModal} MediaModalUnion */

/**
 * @description
 * Creates a media modal with a file field
 * @param {string} modalID
 * @param {string} overlayID
 * @param {string} formID - id of the form, will be combined with "-submitMediaForm" e.g. "foo-submitMediaForm"
 * @param {(modal: MediaModal) => void} [onOpen] - will run when modal is opened
 * @returns {UploadModal | null}
 */
function createUploadModal(modalID, overlayID, formID, onOpen) {
  const mediaModal = createMediaModal(modalID, formID, onOpen);
  if (!mediaModal) {
    return null;
  }

  const overlay = mediaModal.modal.querySelector(`#${overlayID}`);
  const file = mediaModal.modal.querySelector(".media-file-input");
  const selectedFilesContainer = mediaModal.modal.querySelector(
    ".selected-files-container",
  );
  const selectedFilesList = mediaModal.modal.querySelector(
    ".selected-files-list",
  );
  if (
    !(overlay instanceof HTMLDivElement) ||
    !(file instanceof HTMLInputElement) ||
    !(selectedFilesContainer instanceof HTMLDivElement) ||
    !(selectedFilesList instanceof HTMLDivElement)
  ) {
    console.error(
      "Could not find all relevant children of upload modal, check media_submit_modal",
    );
    return null;
  }

  return {
    ...mediaModal,
    type: "upload",
    overlay,
    formElements: {
      ...mediaModal.formElements,
      file,
      selectedFilesContainer,
      selectedFilesList,
    },
  };
}

/**
 * @description
 * references a modal for uploading and one for editing, the modals must exist in the dom.
 * @param {Object} [options={uplaodModalID="uploadMediaModal", editModalID="editMediaModal"}]
 * @param {string} [options.uploadModalID]
 * @param {string} [options.overlayID]
 * @param {string} [options.editModalID]
 * @param {() => void} [options.uploadOnOpen]
 * @param {() => void} [options.editOnOpen]
 */
export function createUploadEditModals(
  // default values when options are defined
  {
    uploadModalID = "uploadMediaModal",
    overlayID = "mediaSubmitOverlay",
    editModalID = "editMediaModal",
    uploadOnOpen,
    editOnOpen,
  } = {
    // default values when options are undefined
    uploadModalID: "uploadMediaModal",
    overlayID: "mediaSubmitOverlay",
    editModalID: "editMediaModal",
  },
) {
  const uploadMediaElements = createUploadModal(
    uploadModalID,
    overlayID,
    `${uploadModalID}-submitMediaForm`,
    uploadOnOpen,
  );
  const editMediaElements = createMediaModal(
    editModalID,
    `${editModalID}-submitMediaForm`,
    editOnOpen,
  );

  return { uploadMediaElements, editMediaElements };
}

/**
 * Build the currentAcceptString from initialFilters.file_types.
 * Falls back to all known MIME types when no specific filter is supplied.
 * @param {Object} initialFilters
 */
function updateAcceptString(initialFilters) {
  const allowedTypes = initialFilters.file_types;
  if (allowedTypes && Array.isArray(allowedTypes) && allowedTypes.length > 0) {
    currentAcceptString = allowedTypes
      .map((ext) => mimeTypeMap[ext.toLowerCase()] || `.${ext.toLowerCase()}`)
      .join(",");
  } else {
    // Default: accept all known types if no specific filter is passed
    currentAcceptString = Object.values(mimeTypeMap).join(",");
  }
}

/**
 * Return the inline HTML for a grid-item thumbnail (video or image).
 * @param {Object} file
 * @returns {string}
 */
function buildMediaPreviewHTML(file) {
  if (videoExtensionsList.includes(file.file_type?.toLowerCase())) {
    return `
            <video loop muted playsinline>
              <source src="${file.file_url}" type="video/${file.file_type?.toLowerCase()}">
              Your browser does not support the video tag.
            </video>`;
  }
  return `
            <img src="${file.file_url}" alt="${escapeHTML(file.title)}">`;
}

/**
 * Return the dropdown action-button HTML for a grid item.
 * Owned files get both Edit and Preview; others get Preview only.
 * @param {Object} file
 * @returns {string}
 */
function buildMediaActionButtonHTML(file) {
  if (file.is_owned_by_branch) {
    // Show edit and preview actions btns
    return `<div class="dropdown">
                <button class="btn btn-secondary btn-sm" type="button" data-bs-toggle="dropdown" aria-expanded="false">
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
                </ul>
            </div>`;
  }
  // Read-only file: preview and info only
  return `<div class="dropdown">
                <button class="btn btn-secondary btn-sm" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                  <span class="material-symbols-outlined">more_horiz</span>
                </button>
                <ul class="dropdown-menu dropdown-menu-end border-lighter-gray shadow-xl p-2">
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
                </ul>
            </div>`;
}

/**
 * Build one complete media-grid item element (thumbnail + info bar + listeners).
 * @param {Object} file
 * @returns {HTMLDivElement}
 */
function buildMediaBox(file) {
  const mediaBox = document.createElement("div");
  mediaBox.className = "image-box d-flex flex-column";

  // Set innerHTML for the main mediaBox
  mediaBox.innerHTML = `
          <div class="checkerboard-bg">
            ${buildMediaPreviewHTML(file)}
          </div>
        `;

  // Create the bottom info section
  const infoDiv = document.createElement("div");
  infoDiv.className = "media-info d-flex gap-1 align-items-center mt-2";

  const titleP = document.createElement("p");
  titleP.className = "media-title small flex-grow-1 m-0 text-truncate";
  titleP.title = `${file.title}.${file.file_type?.toLowerCase()}`;
  titleP.textContent = `${file.title}.${file.file_type?.toLowerCase()}`;
  infoDiv.appendChild(titleP);

  infoDiv.insertAdjacentHTML("beforeend", buildMediaActionButtonHTML(file));
  mediaBox.appendChild(infoDiv);

  mediaBox.addEventListener("click", (e) => {
    if (e.target.closest(".dropdown")) {
      return;
    }
    if (bsMediaListModal) {
      bsMediaListModal.hide();
    }
    if (currentOnSelectCallback) {
      currentOnSelectCallback(file.id);
    }
  });

  const editButton = infoDiv.querySelector(".edit-media-btn");
  editButton?.addEventListener("click", (e) => {
    e.stopPropagation();
    currentlyEditingMedia = file;
    editMediaClicked();
  });

  const previewBtn = mediaBox.querySelector(".preview-media-btn");
  previewBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    currentlyEditingMedia = file;
    openPreviewMediaModal();
  });

  const infoBtn = mediaBox.querySelector(".info-media-btn");
  infoBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    showMediaInfoPopover(file.id, selectedBranchID);
  });

  return mediaBox;
}

/**
 * Clear the grid and populate it with result items, or show a "no results" message.
 * @param {HTMLElement} mediaGrid
 * @param {Object[]} results
 */
function populateMediaGrid(mediaGrid, results) {
  mediaGrid.innerHTML = "";
  if (results.length === 0) {
    const currentInputTypeText =
      currentInputType === gettext("Image")
        ? gettext("No images found")
        : gettext("No videos found");

    mediaGrid.insertAdjacentHTML(
      "beforeend",
      `
      <div class="alert alert-primary fw-bold fs-4 w-100 text-center">${currentInputTypeText}</div>
      `,
    );
  } else {
    results.forEach((file) => mediaGrid.appendChild(buildMediaBox(file)));
  }
}

/**
 * Replace the pagination widget below the grid with one reflecting the current page data.
 * @param {Object} data - paginated API response
 */
function updateMediaPagination(data) {
  const paginationWrapper = document.querySelector("#media-pagination-wrapper");
  paginationWrapper.innerHTML = "";
  paginationWrapper.appendChild(
    createPageSelector(data, (newPage) =>
      displayMediaModal(
        newPage,
        currentOnSelectCallback,
        currentInitialFilters,
      ),
    ),
  );
}

/**
 * Update the modal header labels to reflect the current input type (Image / Video).
 */
function updateMediaModalLabels() {
  const typeLabel =
    currentInputType === gettext("Image")
      ? gettext("Image")
      : currentInputType === gettext("Background Image")
        ? gettext("Background Image")
        : gettext("Video");

  document.querySelector("#fileTypeName").textContent = typeLabel;

  const mediaListLabel = document.querySelector("#mediaListLabel");
  if (mediaListLabel) {
    mediaListLabel.textContent = `${gettext("Insert")} ${typeLabel}`;
  }
}

export async function displayMediaModal(
  page = currentPage,
  onSelectCallback,
  initialFilters = {},
  inputType,
) {
  // Check if modal elements exist
  if (!bsMediaListModal || !mediaListModalEl) {
    console.warn("Media modal not available - skipping display");
    return;
  }

  if (!onSelectCallback) {
    console.error("displayMediaModal requires an onSelectCallback function.");
    return;
  }

  // Reset filters if opening with different initialFilters than before
  const isNewMediaType = hasMediaTypeChanged(initialFilters);
  if (isNewMediaType) {
    resetAllFilters();
  }
  if (inputType && inputType !== currentInputType) currentInputType = inputType;

  currentOnSelectCallback = onSelectCallback;
  currentInitialFilters = initialFilters; // Store initial filters for pagination/refresh

  updateAcceptString(initialFilters);

  if (firstOpeningFlag) {
    await initMediaModalInternal(); // Internal init on first open
    firstOpeningFlag = false;
  } else {
    // Always refresh the extension select when the media type changes
    if (isNewMediaType) {
      createExtensionSelect(); // Rebuild extension options
    }
  }

  try {
    // Get user-selected filters WITHOUT merging with initialFilters
    // This ensures user selections take precedence
    const filters = getFilters();

    const data = await fetchMedia(page, filters);

    currentPage = data?.current_page ?? currentPage;

    populateMediaGrid(document.getElementById("imageGrid"), data.results);
    updateMediaPagination(data);
    updateMediaModalLabels();

    if (bsMediaListModal) {
      bsMediaListModal.show();
    }
  } catch (err) {
    console.error("Error fetching media:", err);
  }
}

async function initMediaModalInternal() {
  categories = await refreshCategories();
  modalTags = await refreshModalTags();
  createExtensionSelect();
  if (mediaCategoryEl) {
    createCheckboxDropdown(
      mediaCategoryEl,
      gettext("Categories"),
      categories,
      false,
    );
    // Ensure category checkbox changes trigger filtering (matches manage-media-files behaviour)
    addDebounceEventListenerToElements(
      mediaCategoryEl.querySelectorAll("input"),
      updateFilteringDebounce,
    );
  }
  // Create tag filter dropdown
  const filterTagWrapper = document.querySelector("#media-filter-tags-wrapper");
  if (filterTagWrapper) {
    createCheckboxDropdown(filterTagWrapper, "Tags", modalTags, false);
    addDebounceEventListenerToElements(
      filterTagWrapper.querySelectorAll("input"),
      updateFilteringDebounce,
    );
  }
  // Create tag selection dropdown for submit/edit modal
  [uploadMediaElements, editMediaElements].forEach((mediaModal) => {
    const tagsSelectEl = mediaModal.formElements.tagsContainer;
    if (tagsSelectEl) {
      createCheckboxDropdown(tagsSelectEl, "Tags", modalTags, false);
      // Clear all selections
      tagsSelectEl
        .querySelectorAll('input[type="checkbox"]')
        .forEach((cb) => (cb.checked = false));
      addDebounceEventListenerToElements(
        tagsSelectEl.querySelectorAll('input[type="checkbox"]'),
        () => updateSelectedMediaTags(mediaModal, currentMediaTags, modalTags),
      );
    }
  });
  try {
    associatedBranches = await genericFetch(
      `${BASE_URL}/api/branches/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
    );
  } catch (error) {
    console.error("Error fetching organisation branches:", error);
    showToast(gettext("Error fetching branches."), "Error");
    associatedBranches = [];
  }
  await createUploadedBySelect();
  initEventListeners();
}

function createExtensionSelect() {
  const separatorComment = (text) =>
    `<li class="dropdown-header text-muted p-0 m-0 small">${text}</li>`;

  extensionSelectEl.innerHTML = "";

  const imageExtensions = ["PNG", "JPEG", "SVG", "PDF", "WebP", "GIF"];
  const videoExtensions = ["MP4", "WebM"];

  // Filter extensions based on current media type
  let filteredExtensions = [...validExtensions];

  // If we have file type filters in the initial filters, use those to determine which extensions to show
  if (
    currentInitialFilters.file_types &&
    currentInitialFilters.file_types.length > 0
  ) {
    // Extract lowercase types from the initial filters
    const requestedTypes = currentInitialFilters.file_types.map((type) =>
      type.toLowerCase(),
    );

    // Check if we're looking at images or videos
    const isVideoRequest = requestedTypes.some((type) =>
      videoExtensions.map((e) => e.toLowerCase()).includes(type),
    );
    const isImageRequest = requestedTypes.some((type) =>
      imageExtensions.map((e) => e.toLowerCase()).includes(type),
    );

    // Filter extensions accordingly
    if (isVideoRequest && !isImageRequest) {
      // Only show video extensions
      filteredExtensions = validExtensions.filter((ext) =>
        videoExtensions.includes(ext.value),
      );
    } else if (isImageRequest && !isVideoRequest) {
      // Only show image extensions
      filteredExtensions = validExtensions.filter((ext) =>
        imageExtensions.includes(ext.value),
      );
    }
  }

  // Create the dropdown with the filtered extensions
  createCheckboxDropdown(
    extensionSelectEl,
    gettext("File extensions"),
    filteredExtensions,
  );

  // Select all checkboxes by default for the respective media type
  if (
    currentInitialFilters.file_types &&
    currentInitialFilters.file_types.length > 0
  ) {
    // By default, DO NOT check all checkboxes, let user select specific ones
    extensionSelectEl
      .querySelectorAll(".extension-checkbox")
      .forEach((checkbox) => {
        checkbox.checked = false;
      });

    // Preselect the toggle all checkbox to false as well
    const toggleAll = extensionSelectEl.querySelector("#toggleAll");
    if (toggleAll) toggleAll.checked = false;
  }

  // Add event listeners for changing the checkboxes
  addDebounceEventListenerToElements(
    extensionSelectEl.querySelectorAll("input"),
    updateFilteringDebounce,
  );

  // Add labels for image and video sections if showing both
  if (
    !currentInitialFilters.file_types ||
    (currentInitialFilters.file_types.some((t) =>
      imageExtensions.map((e) => e.toLowerCase()).includes(t.toLowerCase()),
    ) &&
      currentInitialFilters.file_types.some((t) =>
        videoExtensions.map((e) => e.toLowerCase()).includes(t.toLowerCase()),
      ))
  ) {
    extensionSelectEl
      .querySelector("li")
      .insertAdjacentHTML("afterend", separatorComment("Images"));

    let firstVideoLi = null;
    extensionSelectEl
      .querySelectorAll(".extension-checkbox")
      .forEach((checkbox) => {
        if (videoExtensions.includes(checkbox.value) && !firstVideoLi) {
          firstVideoLi = checkbox.closest("li");
        }
      });

    if (firstVideoLi) {
      firstVideoLi.insertAdjacentHTML(
        "beforebegin",
        `<hr class="my-1">${separatorComment("Videos")}`,
      );
    }
  }
}

async function createUploadedBySelect() {
  mediaOwnerEl.innerHTML = ""; // Clear previous options

  if (!associatedBranches || associatedBranches.length === 0) {
    console.warn("No associated branches found or provided.");
    mediaOwnerEl.innerHTML = `<li class="dropdown-item text-muted">${gettext("No branches available")}</li>`;
    return;
  }

  // Find the Global branch and current branch
  const globalBranch = associatedBranches.find(
    (b) => b.name.toLowerCase() === "global",
  );
  const currentBranch = associatedBranches.find(
    (b) => String(b.id) === String(selectedBranchID),
  );
  const currentSuborgId = currentBranch?.suborganisation?.id;

  // The current suborg's "<Suborg> - Shared Assets" branch (suborg logos and
  // shared template media), identified by the is_shared_assets flag.
  const sharedAssetsBranch = associatedBranches.find(
    (b) =>
      b.is_shared_assets &&
      currentSuborgId &&
      String(b.suborganisation?.id) === String(currentSuborgId),
  );

  // Only offer branches relevant to the current suborganisation, plus the
  // organisation-wide Global branch. Other suborgs' branches are never shown
  // here — listing them only cluttered the picker (and made the shared-assets
  // branches of every suborg appear identical).
  const inScope = (b) =>
    (globalBranch && String(b.id) === String(globalBranch.id)) ||
    (currentSuborgId &&
      String(b.suborganisation?.id) === String(currentSuborgId));
  const scopedBranches = associatedBranches.filter(inScope);

  // Create priority branches section: Global (org logos), the shared-assets
  // branch (suborg logos) and the current branch (branch-specific media), all
  // selected by default so the common sources are immediately available.
  let priorityBranches = [];
  const otherBranches = [];

  // Add Global branch first if it exists
  if (globalBranch) {
    priorityBranches.push(globalBranch);
  }

  // Add the shared-assets branch if it exists and isn't already the Global branch
  if (
    sharedAssetsBranch &&
    (!globalBranch || String(sharedAssetsBranch.id) !== String(globalBranch.id))
  ) {
    priorityBranches.push(sharedAssetsBranch);
  }

  // Add current branch if it exists and is different from the above
  if (
    currentBranch &&
    !priorityBranches.some((b) => String(b.id) === String(currentBranch.id))
  ) {
    priorityBranches.push(currentBranch);
  }

  // Add remaining in-scope branches to other section
  scopedBranches.forEach((branch) => {
    const isPriority = priorityBranches.some(
      (b) => String(b.id) === String(branch.id),
    );
    if (!isPriority) {
      otherBranches.push(branch);
    }
  });

  // Create ordered array: priority branches first, then others
  const orderedBranches = [...priorityBranches, ...otherBranches];

  // Render the dropdown, explicitly telling it NOT to check all by default.
  // The dropdown labels each entry with `display`, which localises the
  // auto-generated "Shared Assets" part of the shared-assets branch name.
  createCheckboxDropdown(
    mediaOwnerEl,
    gettext("Uploaded by"),
    orderedBranches.map((branch) => ({
      ...branch,
      display: getBranchDisplayName(branch),
    })),
    false,
  );

  // Add horizontal separator after priority branches if we have both priority and other branches
  if (priorityBranches.length > 0 && otherBranches.length > 0) {
    const ul = mediaOwnerEl.querySelector("ul");
    const lastPriorityBranch = priorityBranches[priorityBranches.length - 1];
    const lastPriorityLi = ul
      .querySelector(`input[value="${lastPriorityBranch.id}"]`)
      ?.closest("li");
    if (lastPriorityLi) {
      lastPriorityLi.insertAdjacentHTML(
        "afterend",
        '<li><hr class="dropdown-divider my-1"></li>',
      );
    }
  }

  // --- Explicitly uncheck all items first ---
  const allItemCheckboxes = mediaOwnerEl.querySelectorAll(
    'input[type="checkbox"]:not(#toggleAll)',
  );
  allItemCheckboxes.forEach((cb) => {
    cb.checked = false;
  });

  // --- Set Toggle All to unchecked initially ---
  const toggleAllCheckbox = mediaOwnerEl.querySelector("#toggleAll");
  if (toggleAllCheckbox) {
    toggleAllCheckbox.checked = false;
  }

  // Check the priority branches (Global and current branch)
  priorityBranches.forEach((branch) => {
    const checkbox = mediaOwnerEl.querySelector(
      `input[type="checkbox"][value="${branch.id}"]`,
    );
    if (checkbox) {
      checkbox.checked = true;
    } else {
      console.warn(
        `Checkbox for branch "${branch.name}" (ID: ${branch.id}) not found.`,
      );
    }
  });

  // Add event listeners AFTER setting the initial state
  addDebounceEventListenerToElements(
    mediaOwnerEl.querySelectorAll("input"),
    updateFilteringDebounce,
  );
}

// ============ SUBMIT/EDIT MODAL ============

/**
 * @description
 * creates a formData instance and inserts data needed for both upload and edit
 * @param {MediaModalUnion} mediaModal
 * @param {string} branchID
 * @param {Set<any>} currentMediaTags
 * @returns {FormData}
 */
function initSubmitMediaFormData(mediaModal, branchID, currentMediaTags) {
  const formData = new FormData();

  formData.append("branch_id", branchID);

  const category = mediaModal.formElements.category;
  if (category.value) formData.append("category", category.value);
  currentMediaTags.forEach((tag) => formData.append("tags[]", tag));

  return formData;
}

/**
 * @description
 * Submits data specific for when uploading media
 * @param {UploadModal} uploadModal
 * @param {MediaSubmitQueryParams} queryParams - relevant query parameters for media request
 * @param {Set<any>} currentMediaTags
 * @returns {Promise<boolean>} indicates if the upload was a success
 */
export async function handleUploadSubmit(
  uploadModal,
  queryParams,
  currentMediaTags,
) {
  const formData = initSubmitMediaFormData(
    uploadModal,
    queryParams.branch_id,
    currentMediaTags,
  );
  if (!formData) {
    return;
  }

  const file = uploadModal.formElements.file;
  const files = Array.from(file.files);
  if (files.length === 0) {
    showToast(gettext("Please select a file to upload."), "Error");
    return false;
  }
  const isMultipleFileUpload = files.length > 1;

  const path = createMediaSubmitURL(queryParams);
  /** @type {Promise<void>[]} */
  let filesUploaded = [];
  if (!isMultipleFileUpload) {
    let title = uploadModal.formElements.title.value.trim();
    if (!title) {
      showToast(gettext("The file must have a name"), "Error");
      return false;
    }

    const singleFile = uploadFile(formData, title, files.at(0), path);
    filesUploaded.push(singleFile);
  } else {
    filesUploaded = files.map(async (file) => {
      const originalName = file.name;

      // The title can be at most 255 characters long.
      let fileName = (
        originalName.substring(0, originalName.lastIndexOf(".")) || originalName
      ).slice(0, 255);

      await uploadFile(formData, fileName, file, path);
    });
  }

  // handle individual rejections
  const uploadResults = await Promise.allSettled(filesUploaded);

  const rejectedUploads = uploadResults.filter(
    (result) => result.status === "rejected",
  );
  const rejectedUploadsAmount = rejectedUploads.length;

  /** @type {{type: "Success" | "Error", msg: string}} */
  const status = {
    type: "Success",
    msg: gettext("Media successfully uploaded"),
  };
  if (rejectedUploadsAmount > 0) {
    console.log(rejectedUploads);
    status.msg =
      rejectedUploads[0].reason["message"] ||
      `${gettext("Failed to upload files")}: ${rejectedUploadsAmount}`;
    status.type = "Error";
  }

  showToast(status.msg, status.type);

  return status.type === "Success";
}

/**
 * @description
 * helper function for uploading a single or multiple files
 * @param {FormData} formData
 * @param {string} title - name of the file
 * @param {File} file
 * @param {string} path - the url path
 */
async function uploadFile(formData, title, file, path) {
  formData.append("title", title);
  // Use original file name; backend will suffix with a content hash
  formData.append("file", file);

  await genericFetch(path, "POST", formData);
}

/**
 * @description
 * Submits data specific for editing media
 * @param {MediaModal} mediaModal
 * @param {MediaSubmitQueryParams} queryParams - relevant query parameters for media request
 * @param {Set<any>} currentMediaTags
 * @param {any} currentlyEditingMedia
 * @returns {Promise<boolean>} -indicates if the edit was a success
 */
export async function handleEditSubmit(
  mediaModal,
  queryParams,
  currentMediaTags,
  currentlyEditingMedia,
) {
  const formData = initSubmitMediaFormData(
    editMediaElements,
    queryParams.branch_id,
    currentMediaTags,
  );
  if (!formData) {
    return false;
  }

  let title = mediaModal.formElements.title.value.trim();
  if (!title) {
    showToast(gettext("The file must have a name"), "Error");
    return false;
  }
  formData.append("title", title);

  const path = createMediaSubmitURL(queryParams, currentlyEditingMedia.id);
  await genericFetch(path, "PATCH", formData);
  showToast(gettext("Media successfully updated"), "Success");

  return true;
}

/**
 * @typedef {Object} MediaSubmitQueryParams
 * @property {string} branch_id
 * @property {string} [organisation_id]
 */

/**
 * @param {MediaSubmitQueryParams} queryParams
 * @param {string} [mediaID] - used for editing existing media
 * @returns {string}
 */
function createMediaSubmitURL(queryParams, mediaID) {
  const url = new URL(`${BASE_URL}/api/documents/`);
  if (mediaID) {
    url.pathname = `${url.pathname}${mediaID}/`;
  }

  Object.entries(queryParams).forEach(([key, value]) =>
    url.searchParams.append(key, value),
  );

  return url.toString();
}

/**
 * @param {MediaModalUnion} mediaModal
 */
function uploadEditMediaClicked(mediaModal) {
  const categoryEl = mediaModal.formElements.category;
  categoryEl.innerHTML = "";
  categoryEl.insertAdjacentHTML(
    "beforeend",
    `<option value="">${gettext("None")}</option>`,
  );
  for (const category of categories) {
    categoryEl.insertAdjacentHTML(
      "beforeend",
      `<option value="${category.id}">${escapeHTML(category.name)}</option>`,
    );
  }

  syncFileTitleAndInput(mediaModal, currentlyEditingMedia);
  currentMediaTags.clear();

  mediaModal.formElements.selectedTagsContainer.innerHTML = "";
  mediaModal.deleteMediaBtn.classList.add("d-none"); // Hide delete button by default
  if (currentlyEditingMedia) {
    currentlyEditingMedia.tags?.forEach((tag) =>
      addTagToMediaList(mediaModal, tag, modalTags),
    );
    categoryEl.value = currentlyEditingMedia?.category ?? "";
    // Only show delete button if owned by branch
    mediaModal.deleteMediaBtn.classList.toggle(
      "d-none",
      !currentlyEditingMedia.is_owned_by_branch,
    );
  }
  // Sync tag dropdown checkboxes to reflect currentMediaTags
  const tagsSelectEl = mediaModal.formElements.tagsContainer;
  if (tagsSelectEl) {
    tagsSelectEl
      .querySelectorAll('input[type="checkbox"]:not(#toggleAll)')
      .forEach((cb) => {
        cb.checked = currentMediaTags.has(cb.value);
      });
  }

  if (bsMediaListModal) {
    bsMediaListModal.hide();
  }

  mediaModal.open();
}

function uploadMediaClicked() {
  uploadMediaElements.label.textContent = `${gettext("Upload")} ${currentInputType.toLowerCase()}`;
  uploadMediaElements.formElements.file.accept =
    currentInputType === "Video"
      ? ".mp4,.webm"
      : ".pdf,.png,.jpeg,.jpg,.svg,.gif,.webp";

  uploadEditMediaClicked(uploadMediaElements);
}

function editMediaClicked() {
  editMediaElements.label.textContent = `${gettext("Update")} ${currentInputType.toLowerCase()}`;
  uploadEditMediaClicked(editMediaElements);
}

/**
 * @param {MediaModalUnion} mediaModal
 */
async function deleteMediaClicked(mediaModal) {
  promptDelete(
    currentlyEditingMedia.title,
    confirmDeleteMedia,
    {
      show: mediaModal.open,
      hide: mediaModal.hide,
    },
    bsMediaListModal, // Return to list modal after delete prompt
  );
}

function openPreviewMediaModal() {
  renderMediaPreviewContent(previewContainer, currentlyEditingMedia);

  if (bsMediaListModal) {
    bsMediaListModal.hide();
  }
  if (bsPreviewModal) {
    bsPreviewModal.show();
  }
}

// ================ API Functions ================

async function fetchMedia(page, filters) {
  return genericFetch(
    `${BASE_URL}/api/documents/list/?page=${page}&branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
    "POST",
    filters,
  );
}

/**
 * @returns {Promise<any[]>}
 */
export async function refreshCategories() {
  /** @type {any[]} */
  let categories;
  try {
    categories = await genericFetch(
      `${BASE_URL}/api/categories/?organisation_id=${parentOrgID}&domain=media${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
    );
  } catch (error) {
    console.error("Failed to fetch categories:", error);
    categories = [];
  }

  return categories;
}

async function confirmDeleteMedia() {
  const title = currentlyEditingMedia?.title;
  try {
    const path = createMediaSubmitURL(
      {
        branch_id: selectedBranchID,
        organisation_id: parentOrgID,
      },
      currentlyEditingMedia.id,
    );
    await genericFetch(path, "DELETE");
    currentlyEditingMedia = null;
    showToast(gettext("Media succesfully deleted"), "Success");
    // Refresh the list modal with the stored callback and filters
    await displayMediaModal(1, currentOnSelectCallback, currentInitialFilters);
  } catch (e) {
    if (e && e.usage) {
      showMediaUsageBlockedPopover(title, e.usage);
    } else {
      showToast(e.error, "Error");
    }
  }
}

/**
 * @param {Event} event
 */
async function submitMediaUpload(event) {
  event.preventDefault();

  let wasUploadSuccess = false;
  toggleMediaUploadDisabled(uploadMediaElements, true);
  try {
    wasUploadSuccess = await handleUploadSubmit(
      uploadMediaElements,
      {
        branch_id: selectedBranchID,
        organisation_id: parentOrgID,
      },
      currentMediaTags,
    );
    if (!wasUploadSuccess) {
      return;
    }

    currentlyEditingMedia = null;
    uploadMediaElements.hide();

    // Refresh the list modal with the stored callback and filters
    displayMediaModal(1, currentOnSelectCallback, currentInitialFilters);
    clearSelectedFilesState(uploadMediaElements);
  } catch (error) {
    console.error("Failed to upload media");
    showToast(error.message, "Error");
  } finally {
    toggleMediaUploadDisabled(uploadMediaElements, false);
    if (wasUploadSuccess) {
      uploadMediaElements.formElements.file.value = "";
    }
  }
}

/**
 * @param {Event} event
 */
async function submitMediaEdit(event) {
  event.preventDefault();

  let wasSuccess = false;
  toggleMediaUploadDisabled(editMediaElements, true);
  try {
    wasSuccess = await handleEditSubmit(
      editMediaElements,
      {
        branch_id: selectedBranchID,
        organisation_id: parentOrgID,
      },
      currentMediaTags,
      currentlyEditingMedia,
    );
    if (!wasSuccess) {
      return;
    }

    currentlyEditingMedia = null;
    editMediaElements.hide();

    // Refresh the list modal with the stored callback and filters
    displayMediaModal(1, currentOnSelectCallback, currentInitialFilters);
  } catch (error) {
    console.error("Failed to edit media");
    showToast(error.message, "Error");
  } finally {
    toggleMediaUploadDisabled(editMediaElements, false);
    if (wasSuccess) {
      uploadMediaElements.formElements.file.value = "";
    }
  }
}

/**
 * @param {MediaModalUnion} mediaModal
 * @param {boolean} disabled
 */
function toggleMediaUploadDisabled(mediaModal, disabled) {
  if (mediaModal.type === "upload") {
    mediaModal.overlay.classList.toggle("d-none", !disabled);
  }
  mediaModal.saveMediaBtn.disabled = disabled;
  mediaModal.deleteMediaBtn.disabled = disabled;
  mediaModal.cancelMediaBtn.disabled = disabled;
}

// ================ Selected Files Display ================

/**
 * @param {UploadModal} uploadModal
 */
function clearSelectedFilesState(uploadModal) {
  selectedFilesArray = [];

  const selectedFilesContainer =
    uploadModal.formElements.selectedFilesContainer;
  const selectedFilesList = uploadModal.formElements.selectedFilesList;
  if (selectedFilesContainer) {
    selectedFilesContainer.classList.add("d-none");
  }
  if (selectedFilesList) {
    selectedFilesList.innerHTML = "";
  }

  const fileInput = uploadModal.formElements.file;
  fileInput.value = "";
  const emptyTransfer = new DataTransfer();
  fileInput.files = emptyTransfer.files;
  syncFileTitleAndInput(uploadMediaElements);
}

/**
 * @param {UploadModal} uploadModal
 */
function displaySelectedFiles(uploadModal) {
  const selectedFilesContainer =
    uploadModal.formElements.selectedFilesContainer;
  const selectedFilesList = uploadModal.formElements.selectedFilesList;

  const fileInput = uploadMediaElements.formElements.file;
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
    // If no files in input but we have files in our array, don't hide the container
    if (selectedFilesArray.length === 0) {
      selectedFilesContainer.classList.add("d-none");
    }
    return;
  }

  // Add new files to existing selection instead of replacing
  const newFiles = Array.from(fileInput.files);
  newFiles.forEach((newFile) => {
    // Check if file is already in the selection (by name and size to avoid duplicates)
    const isDuplicate = selectedFilesArray.some(
      (existingFile) =>
        existingFile.name === newFile.name &&
        existingFile.size === newFile.size,
    );

    if (!isDuplicate) {
      selectedFilesArray.push(newFile);
    }
  });

  // Update the file input to reflect our complete selection
  const dataTransfer = new DataTransfer();
  selectedFilesArray.forEach((file) => {
    dataTransfer.items.add(file);
  });
  fileInput.files = dataTransfer.files;

  // Always show the container if we have any files
  if (selectedFilesArray.length > 0) {
    selectedFilesContainer.classList.remove("d-none");
  } else {
    selectedFilesContainer.classList.add("d-none");
    return;
  }

  selectedFilesList.innerHTML = "";

  selectedFilesArray.forEach((file, index) => {
    const fileItem = document.createElement("div");
    fileItem.className = "file-item";
    fileItem.innerHTML = `
      <span class="file-name">${escapeHTML(file.name)}</span>
      <button type="button" class="btn btn-sm btn-danger remove-file" data-index="${index}" title="${gettext("Remove file")}">
        <span class="material-symbols-outlined">close</span>
      </button>
    `;

    const removeBtn = fileItem.querySelector(".remove-file");
    removeBtn.addEventListener("click", () => removeFileFromSelection(index));

    selectedFilesList.appendChild(fileItem);
  });
}

/**
 * @param {number} indexToRemove
 */
function removeFileFromSelection(indexToRemove) {
  if (indexToRemove < 0 || indexToRemove >= selectedFilesArray.length) return;

  // Remove the file from our array
  selectedFilesArray.splice(indexToRemove, 1);

  // Create a new DataTransfer object to update the file input
  const dataTransfer = new DataTransfer();
  selectedFilesArray.forEach((file) => {
    dataTransfer.items.add(file);
  });

  // Update the file input with the new file list
  uploadMediaElements.formElements.file.files = dataTransfer.files;

  // Refresh the display and sync the title input
  displaySelectedFiles(uploadMediaElements);
  syncFileTitleAndInput(uploadMediaElements);
}

// ================ Tags ================

/**
 * @returns {Promise<any[]>}
 */
export async function refreshModalTags() {
  /** @type {any[]} */
  let tags;
  try {
    tags = await genericFetch(
      `${BASE_URL}/api/tags/?organisation_id=${parentOrgID}&domain=media${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
    );
  } catch (e) {
    console.error("Failed to fetch tags for modal:", e);
    showToast(gettext("Error fetching tags"), "Error");
    tags = [];
  }

  return tags;
}

/**
 * @description
 * Redisplay tagsContainer based on currentMediaTags IDs.
 * @param {MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {any[]} tags
 */
function refreshTagListDisplay(mediaModal, currentMediaTags, tags) {
  const tagsContainer = mediaModal.formElements.selectedTagsContainer;
  tagsContainer.innerHTML = "";

  currentMediaTags.forEach((tagId) => {
    const tagObj = tags.find((t) => String(t.id) === tagId);
    if (tagObj) {
      addTagToDisplay(tagsContainer, tagObj.name, (tag) =>
        removeTagFromMedia(mediaModal, currentMediaTags, tag, tags),
      );
    }
  });
}

/**
 * @description
 * Remove a tag by name: find its ID, remove ID, refresh display and dropdown.
 * @param {MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {*} tagName
 * @param {any[]} tags
 */
export function removeTagFromMedia(
  mediaModal,
  currentMediaTags,
  tagName,
  tags,
) {
  const tagObj = tags.find((t) => t.name === tagName);
  if (tagObj) {
    currentMediaTags.delete(String(tagObj.id));
  }
  // Uncheck in dropdown if present
  const tagsSelectEl = mediaModal.formElements.tagsContainer;
  if (tagsSelectEl) {
    const cbElem = tagsSelectEl.querySelector(`input[value="${tagObj.id}"]`);
    if (cbElem) cbElem.checked = false;
  }
  refreshTagListDisplay(mediaModal, currentMediaTags, tags);
}

/**
 * @description
 * Add a tag by name: look up its ID, store ID, and display name.
 * @param {MediaModal | UploadModal} mediaModal
 * @param {*} name - Name of the tag
 * @param {any[]} tags
 */
function addTagToMediaList(mediaModal, name, tags) {
  if (!name) return;
  const tagObj = tags.find((t) => t.name === name);
  if (!tagObj) return;
  const idStr = String(tagObj.id);
  if (currentMediaTags.has(idStr)) return;
  currentMediaTags.add(idStr);
  addTagToDisplay(
    mediaModal.formElements.selectedTagsContainer,
    tagObj.name,
    (tag) => {
      removeTagFromMedia(mediaModal, currentMediaTags, tag, tags);
    },
  );
}

/**
 * @description
 * Sync selected checkboxes in submit modal to currentMediaTags
 * @param {MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {any[]} tags
 */
export function updateSelectedMediaTags(mediaModal, currentMediaTags, tags) {
  // Clear the current set of tags
  currentMediaTags.clear();

  // Get all checked checkboxes (except the toggle all checkbox)
  const checkedBoxes = mediaModal.formElements.tagsContainer.querySelectorAll(
    'input[type="checkbox"]:checked:not(#toggleAll)',
  );

  // Add each checked tag to the currentMediaTags set
  checkedBoxes.forEach((checkbox) => {
    currentMediaTags.add(checkbox.value);
  });

  // Update the visual display of tags
  refreshTagListDisplay(mediaModal, currentMediaTags, tags);
}

// ========= HELPERS ==================

function getFilters() {
  const branches = getSelectedExtensions(mediaOwnerEl);
  // Read selected categories but treat "select all" as no filtering
  let categories = getSelectedExtensions(mediaCategoryEl);
  try {
    if (mediaCategoryEl) {
      const nonToggleCheckboxes = mediaCategoryEl.querySelectorAll(
        'input[type="checkbox"]:not(#toggleAll)',
      );
      const checkedNonToggle = mediaCategoryEl.querySelectorAll(
        'input[type="checkbox"]:checked:not(#toggleAll)',
      );
      // If every non-toggle checkbox is checked, treat as "no category filter"
      if (
        nonToggleCheckboxes.length > 0 &&
        checkedNonToggle.length === nonToggleCheckboxes.length
      ) {
        categories = []; // omit categories from filters below
      }
    }
  } catch (e) {
    // Defensive: if querySelector fails for whatever reason, fall back to raw categories
    console.warn("getFilters: error evaluating select-all for categories", e);
  }

  // Get selected file extensions from the UI
  const selectedExtensions = getSelectedExtensions(extensionSelectEl).map(
    (value) => value.toLowerCase(),
  );

  // Handle file types based on user selections
  let file_types = [];

  if (selectedExtensions.length > 0) {
    // If user has selected specific extensions, use ONLY those
    // and ignore the initial filters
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

    file_types = selectedExtensions.map((ext) => extensionMap[ext] || ext);
  } else if (
    currentInitialFilters.file_types &&
    currentInitialFilters.file_types.length > 0
  ) {
    // If no extensions are selected, fall back to the initial filters
    // Map initial filters to backend enum casing where necessary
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

    file_types = currentInitialFilters.file_types.map((t) => {
      const lower = String(t).toLowerCase();
      return extensionMap[lower] || t;
    });
  }

  // Get selected tag IDs from dropdown
  const tags = getSelectedExtensions(
    document.querySelector("#media-filter-tags-wrapper"),
  );
  const title = titleInput.value.trim();

  // Create a new filter object without file_types first
  const filters = { categories, branches, tags, title };

  // Only add file_types if we have some to filter by
  if (file_types.length > 0) {
    filters.file_types = file_types;
  }

  return filters;
}

// =========== EVENT LISTENERS SETUP ==============

function initEventListeners() {
  try {
    if (!mediaListModalEl || !uploadMediaElements || !editMediaElements) return;
    const uploadBtn = document.querySelector("#uploadNewMediaBtn");

    if (uploadBtn) {
      uploadBtn.addEventListener("click", () => {
        currentlyEditingMedia = null;
        if (uploadMediaElements.formElements.file)
          uploadMediaElements.formElements.file.accept = currentAcceptString;

        uploadMediaClicked();
      });
    }

    uploadMediaElements.modal.addEventListener("hidden.bs.modal", () => {
      clearSelectedFilesState(uploadMediaElements);
    });

    uploadMediaElements.formElements.form.addEventListener(
      "submit",
      submitMediaUpload,
    );
    editMediaElements.formElements.form.addEventListener(
      "submit",
      submitMediaEdit,
    );

    [uploadMediaElements, editMediaElements].map((mediaModal) =>
      mediaModal.deleteMediaBtn.addEventListener("click", () =>
        deleteMediaClicked(mediaModal),
      ),
    );

    uploadMediaElements.formElements.file.addEventListener("change", (_e) => {
      syncFileTitleAndInput(uploadMediaElements);
      displaySelectedFiles(uploadMediaElements);
    });

    // Background Pattern on Media preview (in mediaGrid and media_preview_modal) Toggle Buttons
    initPatternToggleButtons(imageGrid, previewContainer);

    // Filter Collapse Toggle
    const collapseEl = document.getElementById("filterCollapse");
    const iconEl = document.getElementById("filterToggleIcon");
    const textEl = document.getElementById("filterToggleText");
    if (collapseEl && iconEl && textEl) {
      collapseEl.addEventListener("show.bs.collapse", () => {
        iconEl.textContent = "expand_less";
        textEl.textContent = gettext("Hide Filters");
      });
      collapseEl.addEventListener("hide.bs.collapse", () => {
        iconEl.textContent = "expand_more";
        textEl.textContent = gettext("Show Filters");
      });
    }

    // Filter Inputs
    if (titleInput) {
      titleInput.addEventListener("input", updateFilteringDebounce);
    }

    // Tag Input Suggestions
    const tagMappings = [
      {
        inputField: tagInput,
        containerId: "tagSuggestionsSubmit",
      },
    ];

    tagMappings.forEach((tagMapping) => {
      if (tagMapping.inputField) {
        const handleTagSuggestionSearch = (e) => {
          // Get the DOM element instead of using the string ID
          const containerElement = document.getElementById(
            tagMapping.containerId,
          );
          if (containerElement) {
            tagSearch(
              e.target.value,
              containerElement,
              tagMapping.inputField,
              () => {
                addTagToMediaList(tagInput.value);
                tagInput.focus();
                tagInput.select();
              },
              "media",
            );
          } else {
            console.warn(
              `Tag suggestion container #${tagMapping.containerId} not found`,
            );
          }
        };

        tagMapping.inputField.addEventListener(
          "input",
          handleTagSuggestionSearch,
        );
        tagMapping.inputField.addEventListener(
          "focusin",
          handleTagSuggestionSearch,
        );
        tagMapping.inputField.addEventListener("focusout", (_e) => {
          // Delay hiding suggestions to allow click event on suggestion item
          setTimeout(() => {
            const containerElement = document.getElementById(
              tagMapping.containerId,
            );
            if (containerElement) {
              containerElement.classList.add("d-none");
            }
          }, 150);
        });
      }
    });
  } catch (e) {
    console.warn("initEventListeners error:", e);
  }
}

// Check if media type has changed between calls
function hasMediaTypeChanged(newFilters) {
  // If we have file type filters in both current and new filters, check if they've changed
  if (currentInitialFilters.file_types && newFilters.file_types) {
    // If arrays have different lengths, they're different
    if (
      currentInitialFilters.file_types.length !== newFilters.file_types.length
    ) {
      return true;
    }

    // Compare file types - checking if they're different sets
    const currentTypes = new Set(
      currentInitialFilters.file_types.map((type) => type.toLowerCase()),
    );
    const newTypes = new Set(
      newFilters.file_types.map((type) => type.toLowerCase()),
    );

    // Check if every type in currentTypes exists in newTypes and vice versa
    for (const type of currentTypes) {
      if (!newTypes.has(type)) return true;
    }

    for (const type of newTypes) {
      if (!currentTypes.has(type)) return true;
    }

    return false; // Same file types
  }

  // If one has file types and the other doesn't, they're different
  return !!currentInitialFilters.file_types !== !!newFilters.file_types;
}

// Reset all filter UI elements and internal state
function resetAllFilters() {
  // Clear search input
  if (titleInput) titleInput.value = "";

  // Clear tag filters
  currentFilterTags.clear();
  const tagFilterWrapper = document.querySelector("#tag-filter-wrapper");
  if (tagFilterWrapper) tagFilterWrapper.innerHTML = "";

  // Reset all checkboxes in file extension dropdown
  resetCheckboxGroup(extensionSelectEl);

  // Reset all checkboxes in categories dropdown
  resetCheckboxGroup(mediaCategoryEl);

  // Reset all checkboxes in uploader dropdown
  resetCheckboxGroup(mediaOwnerEl);
}

// Helper to reset all checkboxes in a dropdown group
function resetCheckboxGroup(containerEl) {
  if (!containerEl) return;

  const checkboxes = containerEl.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach((checkbox) => {
    checkbox.checked = false;
  });
}

/**
 * @param {MediaModalUnion} mediaModal
 * @param {*} [currentlyEditingMedia]
 */
export function syncFileTitleAndInput(mediaModal, currentlyEditingMedia) {
  switch (mediaModal.type) {
    case "reg":
      syncFileTitleAndInputEdit(mediaModal, currentlyEditingMedia);
      break;
    case "upload":
      syncFileTitleAndInputUpload(mediaModal);
      break;
  }
}

/**
 * @param {MediaModal} mediaModal
 * @param {*} currentlyEditingMedia
 */
function syncFileTitleAndInputEdit(mediaModal, currentlyEditingMedia) {
  const fileExtensionDisplay = document.querySelector(
    ".file-extension-display",
  );
  const submitMediaFormElements = mediaModal.formElements;

  let fileName = currentlyEditingMedia?.title;
  submitMediaFormElements.title.value = fileName;
  fileExtensionDisplay.innerHTML =
    "." + currentlyEditingMedia.file_type?.toLowerCase();
}

/**
 * @param {UploadModal} uploadModal
 */
function syncFileTitleAndInputUpload(uploadModal) {
  const fileExtensionDisplay = document.querySelector(
    ".file-extension-display",
  );
  const submitMediaFormElements = uploadModal.formElements;
  const tooltip = bootstrap.Tooltip.getOrCreateInstance(
    submitMediaFormElements.title,
  );

  const fileInput = submitMediaFormElements.file;

  if (fileInput.files.length > 1) {
    submitMediaFormElements.title.value = "";
    submitMediaFormElements.title.disabled = true;
    tooltip.enable();
    return;
  } else {
    submitMediaFormElements.title.disabled = false;
    tooltip.hide();
    tooltip.disable();
  }

  let fileName = fileInput.files[0]?.name;
  if (fileName) {
    // Extract filename without extension
    const lastDotIndex = fileName.lastIndexOf(".");
    if (lastDotIndex !== -1) {
      submitMediaFormElements.title.value = fileName.substring(0, lastDotIndex);
      fileExtensionDisplay.textContent = fileName.substring(lastDotIndex);
    } else {
      submitMediaFormElements.title.value = fileName;
      fileExtensionDisplay.innerHTML = "";
    }
  } else {
    submitMediaFormElements.title.value = "";
    fileExtensionDisplay.innerHTML = "";
  }
}
