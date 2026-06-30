// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import * as bootstrap from "bootstrap";
import "./style.scss";
import {
  makeActiveInNav,
  autoHyphenate,
  createMiniSearchInstance,
  queryParams,
  searchItems,
  token,
  selectedBranchID,
  selectedSubOrgID,
  showToast,
  parentOrgID,
  genericFetch,
  updateNavbarBranchName,
  updateNavbarUsername,
  initSignOutButton,
  setupDeleteConfirmation,
  initOrgUrlRouting,
  createUrl,
  getSelectedTagIds,
  buildActionsMenu,
  scrollRowIntoViewBelowHeader,
} from "../../utils/utils";

updateNavbarUsername();
updateNavbarBranchName();

import { BASE_URL } from "../../utils/constants";

import { translateHTML, gettext } from "../../utils/locales";
import {
  DEFAULT_ASPECT_RATIO,
  DISPLAYABLE_ASPECT_RATIOS,
  ORIENTATION,
  findAspectRatioValueByDimensions,
  getAspectRatiosByOrientation,
  getResolutionForAspectRatio,
  setResolutionOptionDataAttributes,
} from "../../utils/availableAspectRatios";
import { initializeMultiSelectDropdown } from "../../utils/multiSelectDropdownUtils";
import {
  buildRenderUrl,
  mountRenderPreview,
} from "../content-engine/modules/utils/renderPreview";

translateHTML();

makeActiveInNav("/manage-content");

// Global data
let allSlideshows = [];
let categoriesList = [];
let tagsList = [];

let sortBy = "name";
let sortDir = "asc";

function getAspectRatioInfo(slideshow) {
  const width = slideshow.preview_width || 0;
  const height = slideshow.preview_height || 0;
  const widthInt = parseInt(width, 10);
  const heightInt = parseInt(height, 10);
  if (widthInt > 0 && heightInt > 0) {
    return {
      ratioText: findAspectRatioValueByDimensions(widthInt, heightInt),
      pixelText: `${widthInt}x${heightInt}`,
    };
  }
  if (slideshow.aspect_ratio) {
    return {
      ratioText: slideshow.aspect_ratio,
      pixelText: slideshow.aspect_ratio,
    };
  }
  return null;
}

function normalizeSearchTerm(rawValue) {
  if (!rawValue) {
    return "";
  }
  return rawValue.toString().trim();
}

function reorderSlideshowsByQuery(slideshows, query) {
  if (!query) {
    return slideshows;
  }

  const reorderedByAspect = reorderSlideshowsByAspectRatio(slideshows, query);
  return reorderedByAspect ?? slideshows;
}

function reorderSlideshowsByAspectRatio(slideshows, query) {
  const ratioMatch = query.match(/^(\d+)\s*:\s*(\d+)$/);
  if (!ratioMatch) {
    return null;
  }

  const queryWidth = parseInt(ratioMatch[1], 10);
  const queryHeight = parseInt(ratioMatch[2], 10);
  if (!queryWidth || !queryHeight) {
    return null;
  }

  const exactMatches = [];
  const flippedMatches = [];
  const remainder = [];

  slideshows.forEach((slideshow) => {
    const aspectInfo = getAspectRatioInfo(slideshow);
    if (!aspectInfo?.ratioText) {
      remainder.push(slideshow);
      return;
    }

    const ratioParts = aspectInfo.ratioText
      .split(":")
      .map((part) => parseInt(part, 10));
    if (
      ratioParts.length !== 2 ||
      ratioParts.some((part) => Number.isNaN(part))
    ) {
      remainder.push(slideshow);
      return;
    }

    const [ratioWidth, ratioHeight] = ratioParts;
    if (ratioWidth === queryWidth && ratioHeight === queryHeight) {
      exactMatches.push(slideshow);
    } else if (ratioWidth === queryHeight && ratioHeight === queryWidth) {
      flippedMatches.push(slideshow);
    } else {
      remainder.push(slideshow);
    }
  });

  if (exactMatches.length === 0 && flippedMatches.length === 0) {
    return null;
  }

  return [...exactMatches, ...flippedMatches, ...remainder];
}

function customSlideshowExtractField(document, fieldName) {
  switch (fieldName) {
    case "tags": {
      const tags = Array.isArray(document.tags) ? document.tags : [];
      return tags.map((tag) => tag.name);
    }
    case "category": {
      if (document.category?.name) {
        return document.category.name;
      }
      return [gettext("(None)"), "(None)"];
    }
    case "mode": {
      if (!document.mode) {
        return "";
      }
      const translatedMode =
        document.mode === "interactive"
          ? gettext("Interactive")
          : gettext("Slideshow");
      return [document.mode, translatedMode];
    }
    case "aspect_ratio": {
      const aspectInfo = getAspectRatioInfo(document);
      if (!aspectInfo) {
        return "";
      }
      const tokens = [aspectInfo.ratioText];
      if (
        aspectInfo.pixelText &&
        aspectInfo.pixelText !== aspectInfo.ratioText
      ) {
        tokens.push(aspectInfo.pixelText);
      }
      return tokens;
    }
    default:
      return document[fieldName];
  }
}

const miniSearchSlideshows = createMiniSearchInstance(
  ["name", "mode", "category", "tags", "aspect_ratio"],
  {
    extractField: customSlideshowExtractField,
  },
);
const miniSearchTags = createMiniSearchInstance(["name"]);

let searchQuery = "";
let rawSearchQuery = "";
let selectedCategoryIds = new Set();
let selectedModes = new Set(["slideshow", "interactive"]);

const searchInput = document.getElementById("searchInput");
const relevantResultsFirst = document.getElementById("orderByMatching");
const slideshowsTableBody = document
  .getElementById("manage-content-table")
  .getElementsByTagName("tbody")[0];
const emptyListAlert = document.getElementById("emptyListAlert");

let slideshowPreviewHandle = null;
// The slideshow the preview panel is selected on, and the one currently loaded
// in the iframe — tracked so re-renders (search / sort / rename) keep the
// selection instead of snapping back to the first row, and don't needlessly reload.
let selectedSlideshowId = null;
let previewedSlideshowId = null;
// Set when an action (e.g. rename) may move the selected row under the current
// sort; consumed by the next render to scroll that row back into view.
let scrollToSelectedAfterRender = false;

const categoriesFilterContainer = document.getElementById(
  "categoriesFilterContainer",
);
const modesFilterContainer = document.getElementById("modesFilterContainer");

const deleteModalEl = document.getElementById("deleteConfirmModal");
const deleteModal = new bootstrap.Modal(deleteModalEl);

let slideshowIdToDelete = null;

const createSlideshowButton = document.getElementById(
  "create-slideshow-button",
);

const thName = document.getElementById("th-name");
const thMode = document.getElementById("th-mode");
const thCategory = document.getElementById("th-category");
const thTags = document.getElementById("th-tags");
const thAspect = document.getElementById("th-aspect");

const sortIndicatorName = document.getElementById("sortIndicatorName");
const sortIndicatorMode = document.getElementById("sortIndicatorMode");
const sortIndicatorCategory = document.getElementById("sortIndicatorCategory");
const sortIndicatorTags = document.getElementById("sortIndicatorTags");
const sortIndicatorAspect = document.getElementById("sortIndicatorAspect");

const categoryModalEl = document.getElementById("categoryModal");
const categoryModal = new bootstrap.Modal(categoryModalEl);
const categoryForm = document.getElementById("categoryForm");
const categorySelect = document.getElementById("categorySelect");

const tagsModalEl = document.getElementById("tagsModal");
const tagsModal = new bootstrap.Modal(tagsModalEl);
const tagsForm = document.getElementById("tagsForm");

const tagsCheckboxContainer = document.getElementById("tagsCheckboxContainer");
let currentlyEditingTagIds = [];
let currentlyEditingSlideshowId = null;

/* =============================================================================
   1) Initialization: fetch data, set up event listeners
============================================================================= */

function setupSearchAndSortListeners() {
  searchInput.addEventListener("input", (e) => {
    rawSearchQuery = normalizeSearchTerm(e.target.value);
    searchQuery = rawSearchQuery.toLowerCase();
    applySearchFilterSort();
  });

  relevantResultsFirst.addEventListener("input", applySearchFilterSort);

  thName.addEventListener("click", () => handleSortClick("name"));
  thMode.addEventListener("click", () => handleSortClick("mode"));
  thCategory.addEventListener("click", () => handleSortClick("category"));
  thTags.addEventListener("click", () => handleSortClick("tags"));
  thAspect?.addEventListener("click", () => handleSortClick("aspect_ratio"));
}

function renderAspectRatioSelection() {
  const containers = document.querySelectorAll(".js-aspect-ratio-options");

  containers.forEach((container) => {
    const orientation = container.getAttribute("data-orientation");
    let ratios;
    if (orientation === ORIENTATION.LANDSCAPE) {
      ratios = getAspectRatiosByOrientation(ORIENTATION.LANDSCAPE);
    } else if (orientation === ORIENTATION.PORTRAIT) {
      ratios = getAspectRatiosByOrientation(ORIENTATION.PORTRAIT);
    } else if (orientation === ORIENTATION.SQUARE) {
      ratios = getAspectRatiosByOrientation(ORIENTATION.SQUARE);
    } else {
      ratios = DISPLAYABLE_ASPECT_RATIOS;
    }

    container.innerHTML = "";

    ratios.forEach((ratio) => {
      const wrapper = document.createElement("div");
      wrapper.className =
        "resolution-option-wrapper d-flex flex-column align-items-center";

      if (ratio.note) {
        const note = document.createElement("div");
        note.className =
          "resolution-option-note text-darker-gray small text-center";
        note.textContent = ratio.note;
        wrapper.appendChild(note);
      }

      const option = document.createElement("div");
      option.className =
        "create-resolution-option d-flex justify-content-center align-items-center border border-gray rounded-1 bg-white fs-6";
      setResolutionOptionDataAttributes(option, ratio);
      option.style.width = `${ratio.smallMenuPreviewWidth}px`;
      option.style.height = `${ratio.smallMenuPreviewHeight}px`;
      option.title = ratio.label;
      option.textContent = ratio.value;

      wrapper.appendChild(option);
      container.appendChild(wrapper);

      wrapper.addEventListener("click", (event) => {
        if (event.target !== option) {
          option.click();
        }
      });
    });

    // Hide the entire aspect ratio section if there are no ratios to display
    const aspectRatioContainer = container.closest(".js-aspect-ratio-options");
    if (aspectRatioContainer) {
      aspectRatioContainer.classList.toggle("d-none", ratios.length === 0);
    }
  });
}

function initializeAspectRatioSelection(aspectRatioRef) {
  const aspectRatioOptions = document.querySelectorAll(
    ".create-resolution-option",
  );

  aspectRatioOptions.forEach((option) => {
    option.addEventListener("click", () => {
      // Remove active class from all options
      aspectRatioOptions.forEach((opt) => {
        opt.classList.remove("active");
        opt.querySelector("i")?.remove();
      });

      // Add active class to clicked option
      option.classList.add("active");
      const checkedIcon = document.createElement("i");
      checkedIcon.className = "material-symbols-outlined me-1 fs-5";
      checkedIcon.textContent = "check_circle";
      option.insertBefore(checkedIcon, option.firstChild);

      // Store selected aspect ratio
      aspectRatioRef.value = {
        width: parseInt(option.getAttribute("data-width")),
        height: parseInt(option.getAttribute("data-height")),
        ratio: option.getAttribute("data-ratio"),
      };
    });
  });
}

function resetAspectRatioSelection(aspectRatioRef) {
  document.querySelectorAll(".create-resolution-option").forEach((opt) => {
    opt.classList.remove("active");
    opt.querySelector("i")?.remove();
  });
  aspectRatioRef.value = null;
}

function openCreateSlideshowModal(
  aspectRatioRef,
  createSlideshowName,
  createSlideshowMode,
  createSlideshowCategory,
  createSlideshowModal,
) {
  createSlideshowName.value =
    gettext("New content") + ` ${allSlideshows.length + 1}`;
  setTimeout(() => {
    createSlideshowName.focus();
  }, 500); // Focus on name input after modal opens

  createSlideshowMode.value = "slideshow";

  // Reset aspect ratio selection - default to configured default
  resetAspectRatioSelection(aspectRatioRef);
  const defaultOption = document.querySelector(
    `.create-resolution-option[data-ratio="${DEFAULT_ASPECT_RATIO}"]`,
  );
  if (defaultOption) {
    defaultOption.classList.add("active");
    // Add icon to indicate selection
    const checkedIcon = document.createElement("i");
    checkedIcon.className = "material-symbols-outlined me-1 fs-5";
    checkedIcon.textContent = "check_circle";

    defaultOption.insertBefore(checkedIcon, defaultOption.firstChild);
    aspectRatioRef.value = {
      width: parseInt(defaultOption.getAttribute("data-width")),
      height: parseInt(defaultOption.getAttribute("data-height")),
      ratio: defaultOption.getAttribute("data-ratio"),
    };
  } else {
    const resolution = getResolutionForAspectRatio(DEFAULT_ASPECT_RATIO);
    aspectRatioRef.value = {
      width: resolution.width,
      height: resolution.height,
      ratio: DEFAULT_ASPECT_RATIO,
    };
  }

  createSlideshowCategory.innerHTML = "";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "(" + gettext("Nothing selected") + ")";
  noneOpt.className = "text-darker-gray";
  createSlideshowCategory.appendChild(noneOpt);

  categoriesList.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    createSlideshowCategory.appendChild(opt);
  });

  // Initialize tags dropdown
  initializeMultiSelectDropdown(
    tagsList,
    "tagsDropdownBtn",
    "tagsDropdownMenu",
  );

  createSlideshowModal.show();
}

function initCreateSlideshowModal(aspectRatioRef) {
  const createSlideshowModalEl = document.getElementById(
    "createSlideshowModal",
  );
  const createSlideshowModal = new bootstrap.Modal(createSlideshowModalEl);
  const createSlideshowForm = document.getElementById("createSlideshowForm");

  const createSlideshowName = document.getElementById("createSlideshowName");
  const createSlideshowMode = document.getElementById("createSlideshowMode");
  const createSlideshowCategory = document.getElementById(
    "createSlideshowCategory",
  );

  renderAspectRatioSelection();
  initializeAspectRatioSelection(aspectRatioRef);

  createSlideshowMode.addEventListener("input", (e) => {
    document
      .querySelector("#mode-explanation-wrapper")
      ?.classList.toggle("d-none", e.target.value === "slideshow");
  });

  createSlideshowButton.addEventListener("click", () => {
    openCreateSlideshowModal(
      aspectRatioRef,
      createSlideshowName,
      createSlideshowMode,
      createSlideshowCategory,
      createSlideshowModal,
    );
  });

  if (queryParams.createSlideshow === "true") {
    openCreateSlideshowModal(
      aspectRatioRef,
      createSlideshowName,
      createSlideshowMode,
      createSlideshowCategory,
      createSlideshowModal,
    );
  }

  return {
    createSlideshowForm,
    createSlideshowName,
    createSlideshowMode,
    createSlideshowCategory,
    createSlideshowModal,
  };
}

function initCreateSlideshowFormSubmit(
  createSlideshowForm,
  createSlideshowName,
  createSlideshowMode,
  createSlideshowCategory,
  createSlideshowModal,
  aspectRatioRef,
) {
  const slideshowCreatedModalEl = document.getElementById(
    "slideshowCreatedModal",
  );
  const slideshowCreatedModal = new bootstrap.Modal(slideshowCreatedModalEl);

  const slideshowCreatedNameSpan = document.getElementById(
    "slideshowCreatedNameSpan",
  );
  const openSlideshowBtn = document.getElementById("openSlideshowBtn");

  createSlideshowForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = createSlideshowName.value.trim();
    const mode = createSlideshowMode.value;

    const categoryValue = createSlideshowCategory.value;
    const category_id = categoryValue ? parseInt(categoryValue, 10) : null;

    const tag_ids = getSelectedTagIds();

    if (!name) {
      showToast(gettext("Please provide a slideshow name."), "Info");
      return;
    }

    if (!aspectRatioRef.value) {
      showToast(gettext("Please select an aspect ratio."), "Info");
      return;
    }

    const bodyData = {
      name,
      mode,
      preview_width: aspectRatioRef.value.width,
      preview_height: aspectRatioRef.value.height,
    };
    if (category_id) {
      bodyData.category_id = category_id;
    }
    if (tag_ids.length > 0) {
      bodyData.tag_ids = tag_ids;
    }

    try {
      const res = await fetch(
        `${BASE_URL}/api/manage_content/?branch_id=${selectedBranchID}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(bodyData),
        },
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(gettext("Failed to create slideshow."));
      }

      showToast(gettext("Slideshow created!"), "Success");

      createSlideshowModal.hide();

      await fetchAllSlideshows();
      applySearchFilterSort();

      slideshowCreatedNameSpan.textContent = data.name;

      slideshowCreatedModal.show();

      openSlideshowBtn.onclick = () => {
        window.location.href = createUrl(
          `/edit-content?id=${data.id}&mode=edit`,
          true,
          true,
        );
      };
    } catch (err) {
      console.error(err);
      showToast(err.message, "Error");
    }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  initOrgUrlRouting();
  initSignOutButton();
  categoriesList = await fetchCategories();
  await fetchTags();
  await fetchAllSlideshows();

  renderSidebarFilters();
  applySearchFilterSort();

  setupSearchAndSortListeners();

  // aspectRatioRef is a mutable container so helpers can read/write the
  // selected aspect ratio without needing to return it through the call stack.
  const aspectRatioRef = { value: null };

  const {
    createSlideshowForm,
    createSlideshowName,
    createSlideshowMode,
    createSlideshowCategory,
    createSlideshowModal,
  } = initCreateSlideshowModal(aspectRatioRef);

  categoryForm.addEventListener("submit", handleCategoryFormSubmit);
  tagsForm.addEventListener("submit", handleTagsFormSubmit);

  initCreateSlideshowFormSubmit(
    createSlideshowForm,
    createSlideshowName,
    createSlideshowMode,
    createSlideshowCategory,
    createSlideshowModal,
    aspectRatioRef,
  );
});

async function fetchCategories() {
  return await genericFetch(
    `${BASE_URL}/api/categories/?organisation_id=${parentOrgID}&domain=slideshow${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
  );
}
async function fetchTags() {
  tagsList = await genericFetch(
    `${BASE_URL}/api/tags/?organisation_id=${parentOrgID}&domain=slideshow${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
  );
  miniSearchTags.removeAll();
  miniSearchTags.addAll(tagsList);
}

async function fetchAllSlideshows() {
  const result = await genericFetch(
    `${BASE_URL}/api/manage_content/?includeSlideshowData=false&branch_id=${selectedBranchID}`,
  );
  allSlideshows = result;
  miniSearchSlideshows.removeAll();
  miniSearchSlideshows.addAll(allSlideshows);
}

function renderSidebarFilters() {
  categoriesFilterContainer.innerHTML = "";
  categoriesList.forEach((cat) => {
    const div = document.createElement("div");
    div.className = "form-check";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `categoryFilter_${cat.id}`;
    input.value = cat.id;
    if (selectedCategoryIds.has(cat.id)) {
      input.checked = true;
    }
    input.addEventListener("change", () => {
      const val = parseInt(input.value, 10);
      if (input.checked) selectedCategoryIds.add(val);
      else selectedCategoryIds.delete(val);
      applySearchFilterSort();
    });

    const label = document.createElement("label");
    label.className = "form-check-label ms-1";
    label.htmlFor = input.id;
    label.textContent = cat.name;

    div.appendChild(input);
    div.appendChild(label);
    categoriesFilterContainer.appendChild(div);
  });

  modesFilterContainer.innerHTML = "";
  ["slideshow", "interactive"].forEach((m) => {
    const div = document.createElement("div");
    div.className = "form-check";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `modeFilter_${m}`;
    input.value = m;
    if (selectedModes.has(m)) {
      input.checked = true;
    }
    input.addEventListener("change", () => {
      if (input.checked) selectedModes.add(m);
      else selectedModes.delete(m);
      applySearchFilterSort();
    });

    const label = document.createElement("label");
    label.className = "form-check-label ms-1";
    label.htmlFor = input.id;
    label.textContent =
      m === "slideshow" ? gettext("Slideshow") : gettext("Interactive");

    div.appendChild(input);
    div.appendChild(label);
    modesFilterContainer.appendChild(div);
  });
}

function handleSortClick(columnKey) {
  if (sortBy === columnKey) {
    sortDir = sortDir === "asc" ? "desc" : "asc";
  } else {
    sortBy = columnKey;
    sortDir = "asc";
  }
  applySearchFilterSort();
}

function applySearchFilterSort() {
  let searched = searchItems(searchQuery, allSlideshows, miniSearchSlideshows);
  let filtered = searched.filter((ss) => {
    if (selectedCategoryIds.size > 0) {
      const catId = ss.category?.id;
      if (!catId || !selectedCategoryIds.has(catId)) {
        return false;
      }
    }

    return selectedModes.has(ss.mode);
  });

  const skipSorting = Boolean(relevantResultsFirst.checked && rawSearchQuery);
  if (skipSorting) {
    filtered = reorderSlideshowsByQuery(filtered, rawSearchQuery);
  } else {
    filtered.sort((a, b) => {
      const [valA, valB] = getSlideshowSortValues(a, b, sortBy);
      if (valA < valB) return sortDir === "asc" ? -1 : 1;
      if (valA > valB) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }

  renderSlideshowsTable(filtered);
  updateSortIndicators(skipSorting);
}

/**
 * Compute the comparable [valA, valB] pair for two slideshows under the active
 * sort column (tags by count then name, category, numeric aspect ratio, or a
 * lowercased string field).
 */
/** Sort key for the tags column: by tag count, tie-broken by joined tag names. */
function getTagsSortValues(a, b) {
  const aCount = a.tags?.length || 0;
  const bCount = b.tags?.length || 0;
  if (aCount !== bCount) {
    return [aCount, bCount];
  }
  return [
    a.tags?.map((t) => t.name.toLowerCase()).join(",") || "",
    b.tags?.map((t) => t.name.toLowerCase()).join(",") || "",
  ];
}

/** Sort key for the aspect-ratio column: numeric width/height ratio as a string. */
function getAspectRatioSortValues(a, b) {
  // We want a stable sort by numeric ratio (width/height) if available, otherwise fallback to string
  const aW = a.preview_width || 0;
  const aH = a.preview_height || 0;
  const bW = b.preview_width || 0;
  const bH = b.preview_height || 0;
  const aRatio = aW && aH ? aW / aH : 0;
  const bRatio = bW && bH ? bW / bH : 0;
  return [String(aRatio).toLowerCase(), String(bRatio).toLowerCase()];
}

function getSlideshowSortValues(a, b, sortBy) {
  if (sortBy === "tags") {
    return getTagsSortValues(a, b);
  }
  if (sortBy === "category") {
    return [
      a.category?.name?.toLowerCase() || "",
      b.category?.name?.toLowerCase() || "",
    ];
  }
  if (sortBy === "aspect_ratio") {
    return getAspectRatioSortValues(a, b);
  }
  return [a[sortBy]?.toLowerCase() || "", b[sortBy]?.toLowerCase() || ""];
}

function updateSortIndicators(onlyReset) {
  const indicators = [
    sortIndicatorName,
    sortIndicatorMode,
    sortIndicatorCategory,
    sortIndicatorTags,
    sortIndicatorAspect,
  ];
  indicators.forEach((entry) => (entry.textContent = ""));

  let indicatorEl;
  if (!onlyReset) {
    if (sortBy === "name") indicatorEl = sortIndicatorName;
    else if (sortBy === "mode") indicatorEl = sortIndicatorMode;
    else if (sortBy === "category") indicatorEl = sortIndicatorCategory;
    else if (sortBy === "tags") indicatorEl = sortIndicatorTags;
  }
  indicators.forEach((entry) => {
    if (entry === indicatorEl) {
      entry.textContent = sortDir === "asc" ? "arrow_upward" : "arrow_downward";
    } else {
      entry.textContent = "unfold_more";
    }
  });
}

function displayTagsFirst3(tagsArray) {
  if (!tagsArray || tagsArray.length === 0) {
    return "";
  }
  if (tagsArray.length <= 3) {
    return tagsArray.map((t) => t.name).join(", ");
  }
  const firstThree = tagsArray
    .slice(0, 3)
    .map((t) => t.name)
    .join(", ");
  const remainder = tagsArray.length - 3;
  return `${firstThree} ${gettext("and")} ${remainder} ${gettext("more")}`;
}

function renderSlideshowsTable(slideshows) {
  slideshowsTableBody.innerHTML = "";
  if (!slideshows || slideshows.length === 0) {
    emptyListAlert.classList.remove("d-none");
    emptyListAlert.textContent =
      allSlideshows.length > 0
        ? gettext("No matching content found")
        : gettext("No content found. Use the 'Add Content' button to the left");
    return;
  }
  emptyListAlert.classList.add("d-none");

  // Keep the previously-selected slideshow previewed across re-renders; fall back
  // to the first row on initial load or when that slideshow is no longer listed.
  const slideshowToPreview =
    slideshows.find((ss) => ss.id === selectedSlideshowId) || slideshows[0];

  slideshows.forEach((ss) => {
    const row = slideshowsTableBody.insertRow();

    // Clicking anywhere on the row previews it, except on the interactive
    // controls inside (links, action buttons, the inline edit icons), which
    // keep their own behaviour.
    row.style.cursor = "pointer";
    row.addEventListener("click", (e) => {
      if (e.target.closest("a, button, i")) return;
      renderSlideshowPreviewPanel(ss, row);
    });
    // Double-clicking the row opens the editor, same as the "Open" button.
    row.addEventListener("dblclick", (e) => {
      if (e.target.closest("a, button, i")) return;
      // createUrl carries the org/suborg/branch path prefix. The "Open" anchor
      // gets that prefix from initOrgUrlRouting, but a direct location.href
      // assignment bypasses it, so build the prefixed URL explicitly here.
      window.location.href = createUrl(
        `/edit-content?id=${ss.id}&mode=edit`,
        true,
        true,
      );
    });

    if (ss === slideshowToPreview) {
      renderSlideshowPreviewPanel(ss, row);
    }

    const nameCell = row.insertCell();
    const legacyBadge = ss.is_legacy
      ? `<span class='legacy-grid-badge badge bg-warning text-dark ms-2'>${gettext("Legacy grid")}</span>`
      : "";
    nameCell.innerHTML = `
      <span>${autoHyphenate(ss.name)}</span>
      ${legacyBadge}
      <i class="material-symbols-outlined ms-1"
         style="cursor:pointer;" title="${gettext("Edit Name")}">
        edit
      </i>`;
    nameCell
      .querySelector("i")
      .addEventListener("click", () => renameSlideshow(ss.id, ss.name));

    const modeCell = row.insertCell();
    modeCell.insertAdjacentHTML(
      "beforeend",
      `<div>${
        ss.mode === "interactive"
          ? gettext("Interactive")
          : gettext("Slideshow")
      }</div>`,
    );

    const catCell = row.insertCell();
    const catName = ss.category ? ss.category.name : gettext("(None)");
    catCell.innerHTML = `
      <span>${catName}</span>
      <i class="material-symbols-outlined ms-1"
         style="cursor:pointer;" title="${gettext("Edit Category")}">
        edit
      </i>
    `;
    catCell
      .querySelector("i")
      .addEventListener("click", () => showCategoryModal(ss.id, ss.category));

    const tagsCell = row.insertCell();
    const shortTagsStr = displayTagsFirst3(ss.tags || []);
    tagsCell.innerHTML = `
      <span>${shortTagsStr}</span>
      <i class="material-symbols-outlined ms-1"
         style="cursor:pointer;" title="${gettext("Edit Tags")}">
        edit
      </i>
    `;
    tagsCell
      .querySelector("i")
      .addEventListener("click", () => showTagsModal(ss.id, ss.tags));

    const aspectCell = row.insertCell();
    const aspectInfo = getAspectRatioInfo(ss);
    const aspectDisplay = aspectInfo?.ratioText || "-";
    aspectCell.innerHTML = `<div>${aspectDisplay}</div>`;

    const actionsCell = row.insertCell();
    const openBtn = document.createElement("a");
    openBtn.className = "btn btn-primary btn-sm me-2 px-3";
    openBtn.innerHTML = `${gettext("Open")}`;
    openBtn.href = `/edit-content?id=${ss.id}&mode=edit`;
    actionsCell.appendChild(openBtn);

    // The secondary actions live behind a kebab menu to keep the column narrow.
    actionsCell.appendChild(
      buildActionsMenu([
        {
          icon: "visibility",
          label: gettext("Preview"),
          onClick: () => renderSlideshowPreviewPanel(ss, row),
        },
        {
          icon: "file_copy",
          label: gettext("Duplicate"),
          onClick: () => duplicateSlideshow(ss.id),
        },
        {
          icon: "delete",
          iconColor: "var(--error-red)",
          label: gettext("Delete"),
          onClick: () => openDeleteSlideshowModal(ss.id, ss.name), // eslint-disable-line no-undef
        },
      ]),
    );
  });

  // After an action that may have re-sorted the selected row (e.g. rename),
  // bring it back into view.
  if (scrollToSelectedAfterRender) {
    scrollToSelectedAfterRender = false;
    const selectedRow = slideshowsTableBody.querySelector(
      "tr.content-selected",
    );
    if (selectedRow) scrollRowIntoViewBelowHeader(selectedRow);
  }
}

function renderSlideshowPreviewPanel(ss, row) {
  selectedSlideshowId = ss.id;

  const namePreview = document.getElementById("slideshowNamePreview");
  const modePreview = document.getElementById("slideshowModePreview");
  const categoryPreview = document.getElementById("slideshowCategoryPreview");
  const tagsPreview = document.getElementById("slideshowTagsPreview");
  const aspectPreview = document.getElementById("slideshowAspectPreview");

  namePreview.textContent = ss.name;
  modePreview.textContent =
    ss.mode === "interactive" ? gettext("Interactive") : gettext("Slideshow");
  categoryPreview.textContent = ss.category?.name || gettext("(None)");
  tagsPreview.textContent = displayTagsFirst3(ss.tags || []);
  aspectPreview.textContent = getAspectRatioInfo(ss)?.ratioText || "-";

  // Only (re)load the iframe when the previewed slideshow actually changes, so a
  // re-render that keeps the same selection (e.g. after a rename) doesn't flash
  // the spinner. mountRenderPreview overlays a spinner that clears when the
  // render route signals it has painted; tear down the previous iframe first.
  if (previewedSlideshowId !== ss.id) {
    const container = document.getElementById("slideshowPreview");
    const url = buildRenderUrl({
      type: "slideshow",
      id: ss.id,
      branchId: selectedBranchID,
    });
    if (slideshowPreviewHandle) slideshowPreviewHandle.destroy();
    slideshowPreviewHandle = mountRenderPreview(container, url);
    previewedSlideshowId = ss.id;
  }

  // Highlight the previewed row (clear any prior selection first).
  if (row) {
    slideshowsTableBody
      .querySelectorAll("tr.content-selected")
      .forEach((r) => r.classList.remove("content-selected"));
    row.classList.add("content-selected");
  }
}

async function duplicateSlideshow(id) {
  try {
    const slideshowData = await genericFetch(
      `${BASE_URL}/api/manage_content/?branch_id=${selectedBranchID}&id=${id}&organisation_id=${parentOrgID}`,
    );

    slideshowData.name = slideshowData.name + ` (${gettext("Copy")})`;
    delete slideshowData.id;

    delete slideshowData.branch;
    delete slideshowData.created_by;
    delete slideshowData.is_legacy;

    await genericFetch(
      `${BASE_URL}/api/manage_content/?branch_id=${selectedBranchID}`,
      "POST",
      JSON.stringify(slideshowData),
    );
    showToast(gettext("Slideshow duplicated!"), "Success");

    await fetchAllSlideshows();
    applySearchFilterSort();
  } catch (err) {
    console.error(err);
    showToast(err.message, "Error");
  }
}

let currentlyRenamingSlideshowId = null;
let currentNameForRename = "";
const renameModalEl = document.getElementById("renameModal");
const renameModal = new bootstrap.Modal(renameModalEl);
const renameForm = document.getElementById("renameForm");
const renameInput = document.getElementById("renameInput");

function renameSlideshow(id, currentName) {
  currentlyRenamingSlideshowId = id;
  currentNameForRename = currentName;
  renameInput.value = currentName;
  renameModal.show();
}

renameForm.addEventListener("submit", function (e) {
  e.preventDefault();
  const newName = renameInput.value.trim();
  if (!newName || newName === currentNameForRename) {
    renameModal.hide();
    return;
  }
  // Select the renamed slideshow so the re-render previews it and the scroll
  // below lands on it (renaming via the pencil doesn't otherwise select a row).
  selectedSlideshowId = currentlyRenamingSlideshowId;
  scrollToSelectedAfterRender = true;
  patchSlideshow(currentlyRenamingSlideshowId, { name: newName });
  renameModal.hide();
});

window.openDeleteSlideshowModal = (id, name) => {
  slideshowIdToDelete = id;
  document.getElementById("slideshowToDeleteName").textContent = name;

  // Set up confirmation text for typing validation
  const requiredText = `Delete slideshow ${name}`;

  // Use the utility function for delete confirmation setup
  setupDeleteConfirmation(
    "deleteSlideshowInput",
    "confirmDeleteSlideshowButton",
    "deleteSlideshowError",
    "deleteSlideshowTextToType",
    requiredText,
  );

  // Store slideshow info
  document.getElementById("deleteSlideshowId").value = id;
  document.getElementById("deleteSlideshowName").value = name;

  deleteModal.show();
};

async function patchSlideshow(id, partialData) {
  try {
    await genericFetch(
      `${BASE_URL}/api/manage_content/${id}/?branch_id=${selectedBranchID}`,
      "PATCH",
      JSON.stringify(partialData),
    );
    showToast(gettext("Updated slideshow!"), "Success");
    await fetchAllSlideshows();
    applySearchFilterSort();
  } catch (err) {
    console.error(err);

    showToast(err.message || err.detail, "Error");
  }
}

function showCategoryModal(slideshowId, categoryObj) {
  currentlyEditingSlideshowId = slideshowId;

  categorySelect.innerHTML = "";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.text = gettext("(No Category)");
  categorySelect.appendChild(noneOpt);

  categoriesList.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.text = cat.name;
    categorySelect.appendChild(opt);
  });

  if (categoryObj) {
    categorySelect.value = categoryObj.id;
  } else {
    categorySelect.value = "";
  }
  categoryModal.show();
}

function handleCategoryFormSubmit(e) {
  e.preventDefault();
  if (!currentlyEditingSlideshowId) return;

  let category_id = null;
  if (categorySelect.value) {
    category_id = parseInt(categorySelect.value, 10);
  }
  categoryModal.hide();
  patchSlideshow(currentlyEditingSlideshowId, { category_id });
}

function showTagsModal(slideshowId, tagsArr) {
  currentlyEditingSlideshowId = slideshowId;
  if (tagsArr && tagsArr.length > 0) {
    currentlyEditingTagIds = tagsArr.map((t) => t.id);
  } else {
    currentlyEditingTagIds = [];
  }

  renderTagsCheckboxList("");
  tagsModal.show();
}

function createAlertElement(alertText) {
  return `<div class="alert alert-primary text-center mx-0" role="alert">
           ${alertText}
     </div>`;
}

function renderTagsCheckboxList(searchTerm) {
  tagsCheckboxContainer.innerHTML = "";

  let filtered = tagsList;
  if (searchTerm) {
    const lower = searchTerm.toLowerCase();
    filtered = tagsList.filter((tag) => tag.name.toLowerCase().includes(lower));
  }

  if (filtered.length === 0 || tagsList.length === 0) {
    tagsCheckboxContainer.classList.remove("border");
    tagsCheckboxContainer.insertAdjacentHTML(
      "beforeend",
      createAlertElement(
        tagsList.length === 0
          ? gettext("No tags found")
          : gettext("No matching tags"),
      ),
    );
    return;
  }
  tagsCheckboxContainer.classList.add("border");

  filtered.forEach((tag) => {
    const div = document.createElement("div");
    div.className = "form-check mb-1";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `tag_${tag.id}`;
    input.value = tag.id;
    if (currentlyEditingTagIds.includes(tag.id)) {
      input.checked = true;
    }

    const label = document.createElement("label");
    label.className = "form-check-label ms-2";
    label.htmlFor = input.id;
    label.textContent = tag.name;

    input.addEventListener("change", () => {
      const val = parseInt(input.value, 10);
      if (input.checked) {
        if (!currentlyEditingTagIds.includes(val)) {
          currentlyEditingTagIds.push(val);
        }
      } else {
        currentlyEditingTagIds = currentlyEditingTagIds.filter(
          (x) => x !== val,
        );
      }
    });

    div.appendChild(input);
    div.appendChild(label);
    tagsCheckboxContainer.appendChild(div);
  });
}

function handleTagsFormSubmit(e) {
  e.preventDefault();
  if (!currentlyEditingSlideshowId) return;
  tagsModal.hide();
  patchSlideshow(currentlyEditingSlideshowId, {
    tag_ids: currentlyEditingTagIds,
  });
}

document
  .getElementById("confirmDeleteSlideshowButton")
  .addEventListener("click", async () => {
    if (!slideshowIdToDelete) return;

    try {
      await genericFetch(
        `${BASE_URL}/api/manage_content/${slideshowIdToDelete}/?branch_id=${selectedBranchID}`,
        "DELETE",
      );
      showToast(gettext("Slideshow deleted!"), "Success");
      slideshowIdToDelete = null;
      deleteModal.hide();

      await fetchAllSlideshows();
      applySearchFilterSort();
    } catch (err) {
      console.error(err);
      showToast(err.message, "Error");
    }
  });
