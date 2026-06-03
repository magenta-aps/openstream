// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { gettext } from "../../../../utils/locales.js";
import { loadSlide } from "../core/renderSlide.js";
import { scaleSlide } from "../core/renderSlide.js";
import * as bootstrap from "bootstrap";

/**
 * Custom field extractor for MiniSearch to handle tags and category fields
 */
export function customTagsExtractField(document, fieldName) {
  if (fieldName === "tags") {
    return (document.tags || []).map((tag) => tag.name);
  }

  if (fieldName === "category") {
    return document.category ? document.category.name : "";
  }

  if (fieldName === "aspect_ratio") {
    return document.aspect_ratio || "";
  }

  return document[fieldName];
}

/**
 * Build or rebuild the search index with templates
 */
export function buildTemplateSearchIndex(miniSearcher, templates) {
  miniSearcher.removeAll();
  if (Array.isArray(templates) && templates.length > 0) {
    miniSearcher.addAll(templates);
  }
}

/**
 * Build a single filter checkbox row (wrapper + checkbox input + label).
 * Shared by the category/tags/aspect-ratio filter renderers.
 * @param {Object} opts
 * @param {string} opts.wrapperClass - className for the wrapper div
 * @param {string} opts.checkboxClass - extra class added to the input
 * @param {string} opts.id - the input id (also used for the label htmlFor)
 * @param {string|number} opts.value - the input value
 * @param {string} opts.labelText - the label text
 * @param {boolean} [opts.checked=false] - whether the checkbox is checked
 * @returns {HTMLDivElement}
 */
function buildFilterCheckbox({
  wrapperClass,
  checkboxClass,
  id,
  value,
  labelText,
  checked = false,
}) {
  const wrapper = document.createElement("div");
  wrapper.className = wrapperClass;

  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = `form-check-input ${checkboxClass}`;
  input.value = value;
  input.id = id;
  input.checked = checked;

  const label = document.createElement("label");
  label.className = "form-check-label small";
  label.htmlFor = input.id;
  label.textContent = labelText;

  wrapper.appendChild(input);
  wrapper.appendChild(label);

  return wrapper;
}

/**
 * Attach a change handler to every filter checkbox inside a container.
 * Shared by the category/tags/aspect-ratio filter renderers.
 * @param {Element} container - the element holding the checkboxes
 * @param {string} checkboxClass - the class identifying the checkboxes
 * @param {Function|null} onChangeCallback - handler to attach (no-op if falsy)
 */
function attachFilterChangeHandlers(
  container,
  checkboxClass,
  onChangeCallback,
) {
  if (onChangeCallback) {
    const checkboxes = container.querySelectorAll(`.${checkboxClass}`);
    checkboxes.forEach((checkbox) => {
      checkbox.addEventListener("change", onChangeCallback);
    });
  }
}

/**
 * Render category filter checkboxes in the sidebar
 */
export function renderCategoryFilters(modal, templates, options = {}) {
  const {
    sidebarSelector = "#category-filter",
    checkboxClass = "unified-category-filter",
    idPrefix = "cat-",
    onChangeCallback = null,
  } = options;

  const sidebar = modal.querySelector
    ? modal.querySelector(sidebarSelector)
    : document.querySelector(sidebarSelector);

  if (!sidebar) {
    return;
  }

  const categoriesMap = new Map();
  templates.forEach((template) => {
    if (template.category) {
      categoriesMap.set(template.category.id, template.category.name);
    }
  });

  sidebar.innerHTML = "";

  if (categoriesMap.size === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "text-muted small mt-2";
    emptyState.textContent = gettext("No categories available");
    sidebar.appendChild(emptyState);
    return;
  }

  categoriesMap.forEach((name, id) => {
    sidebar.appendChild(
      buildFilterCheckbox({
        wrapperClass: "form-check",
        checkboxClass,
        id: `${idPrefix}${id}`,
        value: id,
        labelText: name,
      }),
    );
  });

  attachFilterChangeHandlers(sidebar, checkboxClass, onChangeCallback);
}

/**
 * Get selected category IDs from filter checkboxes
 */
export function getSelectedCategoryFilterIds(
  modal,
  checkboxClass = "unified-category-filter",
) {
  const container = modal.querySelector ? modal : document;
  return Array.from(container.querySelectorAll(`.${checkboxClass}:checked`))
    .map((checkbox) => parseInt(checkbox.value, 10))
    .filter((value) => !Number.isNaN(value));
}

/**
 * Render tags filter checkboxes
 */
export function renderTagsFilters(modal, templates, options = {}) {
  const {
    containerSelector = "#tags-filter",
    checkboxClass = "unified-tag-filter",
    idPrefix = "tag-",
    onChangeCallback = null,
  } = options;

  const container = modal.querySelector
    ? modal.querySelector(containerSelector)
    : document.querySelector(containerSelector);

  if (!container) {
    return;
  }

  const tagsMap = new Map();
  templates.forEach((template) => {
    if (template.tags && Array.isArray(template.tags)) {
      template.tags.forEach((tag) => {
        const tagName = typeof tag === "string" ? tag : tag.name;
        const tagId = typeof tag === "string" ? tagName : tag.id;
        if (tagName) {
          tagsMap.set(tagId, tagName);
        }
      });
    }
  });

  container.innerHTML = "";

  if (tagsMap.size === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "text-muted small mt-2";
    emptyState.textContent = gettext("No tags available");
    container.appendChild(emptyState);
    return;
  }

  // Sort tags alphabetically by name
  const sortedTags = Array.from(tagsMap.entries()).sort((a, b) =>
    a[1].localeCompare(b[1]),
  );

  sortedTags.forEach(([id, name]) => {
    container.appendChild(
      buildFilterCheckbox({
        wrapperClass: "form-check form-check-inline",
        checkboxClass,
        id: `${idPrefix}${id}`,
        value: String(id),
        labelText: name,
      }),
    );
  });

  attachFilterChangeHandlers(container, checkboxClass, onChangeCallback);
}

/**
 * Get selected tag IDs/names from filter checkboxes
 */
export function getSelectedTagFilters(
  modal,
  checkboxClass = "unified-tag-filter",
) {
  const container = modal.querySelector ? modal : document;
  return Array.from(
    container.querySelectorAll(`.${checkboxClass}:checked`),
  ).map((checkbox) => checkbox.value);
}

/**
 * Determine whether a template passes the selected tag filters. A template
 * passes when no tags are selected, or when any of its tags matches a selected
 * tag id or name. Tags may be plain strings or {id, name} objects.
 * @param {Object} template - The template whose tags are checked
 * @param {Array<string>} selectedTags - Selected tag ids/names
 * @returns {boolean}
 */
export function templateMatchesTags(template, selectedTags) {
  return (
    !selectedTags.length ||
    (template.tags || []).some((tag) => {
      const tagId = typeof tag === "string" ? tag : String(tag.id);
      const tagName = typeof tag === "string" ? tag : tag.name;
      return selectedTags.includes(tagId) || selectedTags.includes(tagName);
    })
  );
}

/**
 * Render aspect ratio filter checkboxes
 */
export function renderAspectRatioFilters(modal, templates, options = {}) {
  document.getElementById("aspect-ratio-filters")?.classList.remove("d-none");
  const {
    containerSelector = "#aspect-ratio-filter",
    checkboxClass = "unified-aspect-filter",
    idPrefix = "unified-aspect-",
    onChangeCallback = null,
  } = options;

  const container = modal.querySelector
    ? modal.querySelector(containerSelector)
    : document.querySelector(containerSelector);

  if (!container) {
    return;
  }

  const ratioSet = new Set();
  templates.forEach((template) => {
    if (template.aspect_ratio) {
      ratioSet.add(template.aspect_ratio);
    }
  });

  const ratios = Array.from(ratioSet).sort((a, b) => a.localeCompare(b));

  if (!ratios.length) {
    container.innerHTML = `<p class="text-muted small mb-0">${gettext("No aspect ratios detected")}</p>`;
    return;
  }

  container.innerHTML = "";

  ratios.forEach((ratio, index) => {
    container.appendChild(
      buildFilterCheckbox({
        wrapperClass: "form-check form-check-inline mb-1",
        checkboxClass,
        id: `${idPrefix}${index}`,
        value: ratio,
        labelText: ratio,
      }),
    );
  });

  attachFilterChangeHandlers(container, checkboxClass, onChangeCallback);
}

/**
 * Get selected aspect ratios from filter checkboxes
 */
export function getSelectedAspectRatios(
  modal,
  checkboxClass = "unified-aspect-filter",
) {
  const container = modal.querySelector ? modal : document;
  return Array.from(
    container.querySelectorAll(`.${checkboxClass}:checked`),
  ).map((checkbox) => checkbox.value);
}

/**
 * Clear the preview area and reset selection
 */
function clearPreviewAndInfo(
  modal,
  previewSelector = "#unifiedTemplatePreview",
) {
  const preview = modal.querySelector
    ? modal.querySelector(previewSelector)
    : document.querySelector(previewSelector);

  if (preview) {
    preview.innerHTML = `<p class="text-muted mb-0">${gettext("Select a template to see preview")}</p>`;
  }

  return { selectedTemplate: null, lastRenderedTemplateId: null };
}

/**
 * Render a template preview in the preview container
 */
export function renderTemplatePreview(modal, template, options = {}) {
  const {
    previewSelector = "#unifiedTemplatePreview",
    previewSlideId = "template-preview",
    setResolutionCallback = null,
  } = options;

  const previewContainer = modal.querySelector
    ? modal.querySelector(previewSelector)
    : document.querySelector(previewSelector);

  if (!previewContainer) {
    return null;
  }

  if (!template) {
    previewContainer.innerHTML = `<p class="text-muted mb-0">${gettext("Select a template to see preview")}</p>`;
    return null;
  }

  // Hide aspect ratio info and show table header if they exist
  const aspectRatioTh = document.querySelector(".aspect-ratio-th");
  const aspectRatioInfo = document.querySelector(".aspect-ratio-info");
  if (aspectRatioTh) aspectRatioTh.classList.remove("d-none");
  if (aspectRatioInfo) aspectRatioInfo.classList.add("d-none");

  previewContainer.innerHTML = "";
  previewContainer.style.backgroundColor = "#f8f9fa";
  previewContainer.style.position = "relative";
  previewContainer.style.overflow = "hidden";

  const wrapper = document.createElement("div");
  wrapper.classList.add("template-preview-wrapper");

  const previewSlide = document.createElement("div");
  previewSlide.classList.add("preview-slide");
  previewSlide.id = previewSlideId;
  previewSlide.style.transform = "";

  wrapper.appendChild(previewSlide);
  previewContainer.appendChild(wrapper);

  // Set resolution if callback provided
  if (template.aspect_ratio && setResolutionCallback) {
    setResolutionCallback(template.aspect_ratio);
  }

  const slideObject = {
    ...template.slide_data,
    preview_width: template.preview_width || 1920,
    preview_height: template.preview_height || 1080,
  };

  loadSlide(slideObject, `#${previewSlideId}`, true);

  setTimeout(() => {
    scaleSlide(wrapper);
  }, 100);

  return template.id;
}

/**
 * Select a template and highlight it in the table
 */
export function selectTemplate(template, modal, state, options = {}) {
  const {
    tableSelector = "#unifiedTemplateTable tbody tr",
    renderPreviewCallback = null,
  } = options;

  if (!template) {
    return clearPreviewAndInfo(modal);
  }

  const wasSameTemplate =
    state.selectedTemplate && state.selectedTemplate.id === template.id;

  const newState = {
    ...state,
    selectedTemplate: template,
  };

  const rows = modal.querySelectorAll(tableSelector);
  rows.forEach((row) => {
    row.classList.toggle(
      "table-active",
      Number(row.getAttribute("data-template-id")) === template.id,
    );
  });

  if (wasSameTemplate && state.lastRenderedTemplateId === template.id) {
    return newState;
  }

  if (renderPreviewCallback) {
    const renderedId = renderPreviewCallback(modal, template);
    newState.lastRenderedTemplateId = renderedId;
  }

  return newState;
}

/**
 * Sort templates by a given column
 */
export function sortFilteredTemplates(templates, sortState) {
  if (!sortState.column) {
    return [...templates];
  }

  return [...templates].sort((a, b) => {
    const multiplier = sortState.order === "asc" ? 1 : -1;

    const getValue = (template) => {
      if (sortState.column === "name") {
        return template.name?.toLowerCase() || "";
      }
      if (sortState.column === "category") {
        return template.category?.name?.toLowerCase() || "";
      }
      if (sortState.column === "tags") {
        return (template.tags || [])
          .map((tag) => (typeof tag === "string" ? tag : tag.name))
          .join(", ")
          .toLowerCase();
      }
      if (sortState.column === "aspect_ratio") {
        return template.aspect_ratio?.toLowerCase() || "";
      }
      return "";
    };

    const aVal = getValue(a);
    const bVal = getValue(b);
    if (aVal < bVal) return -1 * multiplier;
    if (aVal > bVal) return 1 * multiplier;
    return 0;
  });
}

/**
 * Render the template table with the given templates
 */
export function renderTemplateTable(
  modal,
  templates,
  onSelectCallback,
  options = {},
) {
  const {
    tableSelector = "#unifiedTemplateTable tbody",
    noResultsSelector = "#no-templates-found-alert",
    noResultsMessage = null,
    showAspectRatio = false,
  } = options;

  const tableBody = modal.querySelector
    ? modal.querySelector(tableSelector)
    : document.querySelector(tableSelector);

  const noResultsAlert = modal.querySelector
    ? modal.querySelector(noResultsSelector)
    : document.querySelector(noResultsSelector);

  if (!tableBody) {
    return;
  }

  tableBody.innerHTML = "";

  if (!templates.length) {
    if (noResultsAlert) {
      noResultsAlert.classList.remove("d-none");
      if (noResultsMessage) {
        noResultsAlert.textContent = noResultsMessage;
      } else if (!noResultsAlert.textContent) {
        noResultsAlert.textContent = gettext(
          "No templates match your filters.",
        );
      }
    }
    return;
  }

  if (noResultsAlert) {
    noResultsAlert.classList.add("d-none");
  }

  templates.forEach((template) => {
    const tr = document.createElement("tr");
    tr.setAttribute("data-template-id", String(template.id));

    const nameTd = document.createElement("td");
    nameTd.textContent = template.name;
    tr.appendChild(nameTd);

    const categoryTd = document.createElement("td");
    categoryTd.textContent = template.category ? template.category.name : "-";
    tr.appendChild(categoryTd);

    const tagsTd = document.createElement("td");
    const tagNames = (template.tags || []).map((tag) =>
      typeof tag === "string" ? tag : tag.name,
    );
    if (tagNames.length > 0) {
      tagsTd.textContent = tagNames[0];

      if (tagNames.length > 1) {
        const moreCount = tagNames.length - 1;
        const badge = document.createElement("span");
        badge.className = "badge bg-light-gray text-dark fs-6 fw-normal ms-2";
        badge.style.cursor = "pointer";
        badge.textContent = `+${moreCount}`;
        badge.setAttribute("tabindex", "0");
        badge.setAttribute("role", "button");
        badge.setAttribute("data-bs-toggle", "popover");
        badge.setAttribute("data-bs-trigger", "focus");
        badge.setAttribute("data-bs-placement", "top");
        badge.setAttribute("data-bs-html", "true");
        badge.setAttribute("data-bs-title", gettext("Additional Tags"));

        const extraTags = tagNames.slice(1).join("<br>");
        badge.setAttribute("data-bs-content", extraTags);

        tagsTd.appendChild(badge);

        // Initialize Bootstrap popover
        new bootstrap.Popover(badge);

        // Prevent row click when clicking badge
        badge.addEventListener("click", (e) => {
          e.stopPropagation();
        });
      }
    } else {
      tagsTd.textContent = "-";
    }
    tr.appendChild(tagsTd);

    if (showAspectRatio) {
      const aspectTd = document.createElement("td");
      aspectTd.textContent = template.aspect_ratio || "—";
      tr.appendChild(aspectTd);
    }

    tr.addEventListener("click", () => onSelectCallback(template));
    tableBody.appendChild(tr);
  });
}

/**
 * Attach sort handlers to table headers
 */
export function attachSortHandlers(
  modal,
  sortState,
  onSortCallback,
  tableSelector = "#unifiedTemplateTable th[data-sort]",
) {
  const headers = modal.querySelectorAll
    ? modal.querySelectorAll(tableSelector)
    : document.querySelectorAll(tableSelector);

  headers.forEach((th) => {
    th.style.cursor = "pointer";
    th.addEventListener("click", () => {
      const sortKey = th.getAttribute("data-sort");
      if (!sortKey) {
        return;
      }

      const newSortState = {
        column: sortKey,
        order:
          sortState.column === sortKey && sortState.order === "asc"
            ? "desc"
            : "asc",
      };

      onSortCallback(newSortState);
    });
  });
}

/**
 * Ensure initial template selection when modal opens
 */
export function ensureInitialTemplateSelection(
  modal,
  state,
  templates,
  selectCallback,
) {
  if (!modal) {
    return state;
  }

  if (state.selectedTemplate) {
    return selectCallback(state.selectedTemplate, modal);
  }

  if (templates.length > 0) {
    return selectCallback(templates[0], modal);
  }

  return state;
}

/**
 * Initialize collapse icon toggling for filter sections
 */
export function initFilterCollapseIcons(modal) {
  const collapseIds = [
    "category-filter-collapse",
    "tags-filter-collapse",
    "aspect-ratio-filter-collapse",
  ];

  collapseIds.forEach((id) => {
    const collapseEl = modal.querySelector
      ? modal.querySelector(`#${id}`)
      : document.getElementById(id);
    if (!collapseEl) return;

    // Find the toggle button related to this collapse
    const toggleBtn = modal.querySelector
      ? modal.querySelector(`[data-bs-target="#${id}"]`)
      : document.querySelector(`[data-bs-target="#${id}"]`);

    if (!toggleBtn) return;

    const icon = toggleBtn.querySelector(".unified-slide-modal__filter-icon");
    if (!icon) return;

    if (collapseEl.dataset.iconHandlerAttached) return;

    collapseEl.addEventListener("show.bs.collapse", () => {
      icon.textContent = "keyboard_arrow_up";
    });

    collapseEl.addEventListener("hide.bs.collapse", () => {
      icon.textContent = "expand_more";
    });

    collapseEl.dataset.iconHandlerAttached = "true";
  });
}
