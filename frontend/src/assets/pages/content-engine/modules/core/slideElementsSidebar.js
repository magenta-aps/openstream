// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { selectElement, deselectElement } from "./elementSelector.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { updateSlideElement } from "./renderSlide.js";
import { queryParams } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import { showToast } from "../../../../utils/utils.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import {
  replaceElementWithType,
  getAvailableElementTypes,
  isConversionSupported,
} from "../utils/elementTypeConverter.js";
import Sortable from "sortablejs";
import { renderElementStyleSidebar } from "./elementStyleSidebar.js";

const ALWAYS_ON_TOP_BASE = 100000;
const ALWAYS_ON_TOP_PRIORITY_SPAN = 1000;
const POLL_INTERVAL_MS = 600;
const NO_ELEMENTS_HTML = `<div class="text-muted small px-2 py-0">${gettext("No elements")}</div>`;

let globalExpandState = false; // Track global expand/collapse state

function safePushCurrentSlideState() {
  try {
    pushCurrentSlideState();
  } catch (err) {
    console.warn("Failed to push undo state:", err);
  }
}

function safeShowToast(message, level = "Info") {
  try {
    showToast(message, level);
  } catch (err) {
    console.warn("Failed to show toast:", err);
  }
}

function safeUpdateSlideElement(elData) {
  try {
    updateSlideElement(elData);
  } catch (err) {
    console.warn("Failed to update slide element", err);
  }
}

function isTemplateEditorMode() {
  return queryParams.mode === "template_editor";
}

function isSuborgTemplatesMode() {
  return queryParams.mode === "suborg_templates";
}

function isEditMode() {
  return queryParams.mode === "edit";
}

function isInteractiveEditMode() {
  return store.slideshowMode === "interactive" && isEditMode();
}

function hasSuborgTemplateLock(elData) {
  if (!isSuborgTemplatesMode() || !elData?.preventSettingsChanges) return false;
  return elData.lockedSettingsSubOrgTemplate != null;
}

function hasParentTemplateLock(elData) {
  if (!isSuborgTemplatesMode() || !elData?.preventSettingsChanges) return false;
  return elData.lockedSettingsSubOrgTemplate == null;
}

function getAlwaysOnTopPriority(elData) {
  if (!elData?.isAlwaysOnTop) return 0;
  if (isSuborgTemplatesMode() && hasParentTemplateLock(elData)) return 3;
  if (elData?.preventSettingsChanges) return 2;
  return 1;
}

function isSettingsChangeLocked(elData) {
  if (isTemplateEditorMode()) return false;
  if (isSuborgTemplatesMode()) {
    return hasParentTemplateLock(elData);
  }
  return !!elData?.preventSettingsChanges;
}

function guardSettingsChange(elData, revert) {
  if (!isSettingsChangeLocked(elData)) return true;
  safeShowToast(
    gettext("This element's settings are enforced by the template."),
    "Info",
  );
  if (typeof revert === "function") {
    revert();
  }
  return false;
}

function computeZOrderRanks(slideElements) {
  const withIndex = slideElements.map((el, idx) => ({ el, idx }));
  withIndex.sort((a, b) => {
    const priorityDiff =
      getAlwaysOnTopPriority(b.el) - getAlwaysOnTopPriority(a.el);
    if (priorityDiff) return priorityDiff;
    return (b.el.zIndex || 0) - (a.el.zIndex || 0);
  });
  const rankMap = {};
  withIndex.forEach((item, sortedPos) => {
    rankMap[item.el.id] = sortedPos + 1;
  });
  return rankMap;
}

function elementSummary(dataObj) {
  const type = dataObj.type || "?";
  const pos =
    typeof dataObj.gridX !== "undefined"
      ? `${dataObj.gridX}, ${dataObj.gridY}`
      : `${dataObj.x ?? "-"}, ${dataObj.y ?? "-"}`;
  const size =
    typeof dataObj.gridWidth !== "undefined" &&
    typeof dataObj.gridHeight !== "undefined"
      ? `${dataObj.gridWidth}x${dataObj.gridHeight}`
      : `${dataObj.width ?? "-"}x${dataObj.height ?? "-"}`;
  return { type, pos, size };
}

function applyTemplateLockStyling(row, elData) {
  if (!row) return;
  if (isSuborgTemplatesMode()) {
    if (hasParentTemplateLock(elData)) {
      row.classList.add("element-locked-from-template");
    }
  } else if (!isTemplateEditorMode() && elData.preventSettingsChanges) {
    row.classList.add("element-locked-from-template");
  }
}

function collectSidebarElements() {
  const currentSlide = store.slides?.[store.currentSlideIndex];
  const elementsMap = new Map();

  if (currentSlide?.elements) {
    currentSlide.elements.forEach((el) => {
      elementsMap.set(el.id, el);
    });
  }

  (store.slides || []).forEach((slide) => {
    (slide.elements || []).forEach((el) => {
      if (el.isPersistent) {
        elementsMap.set(el.id, el);
      }
    });
  });

  return Array.from(elementsMap.values());
}

function sortElementsForSidebar(elements) {
  return [...elements].sort((a, b) => {
    const priorityDiff = getAlwaysOnTopPriority(b) - getAlwaysOnTopPriority(a);
    if (priorityDiff) return priorityDiff;
    const aZ = typeof a.zIndex === "number" ? a.zIndex : 0;
    const bZ = typeof b.zIndex === "number" ? b.zIndex : 0;
    if (bZ !== aZ) return bZ - aZ;
    return 0;
  });
}

function buildActiveIconsHtml(elData) {
  const icons = [];
  if (
    elData.isPersistent &&
    !isTemplateEditorMode() &&
    !isSuborgTemplatesMode()
  ) {
    icons.push(
      `<span class="active-setting-icon" title="${gettext("Pinned")}"><i class="material-symbols-outlined">push_pin</i></span>`,
    );
  }
  if (elData.isLocked) {
    icons.push(
      `<span class="active-setting-icon" title="${gettext("Locked")}"><i class="material-symbols-outlined">lock</i></span>`,
    );
  }
  if (elData.isSelectionBlocked) {
    icons.push(
      `<span class="active-setting-icon" title="${gettext("Selection blocked")}"><i class="material-symbols-outlined">block</i></span>`,
    );
  }
  if (elData.isAlwaysOnTop) {
    icons.push(
      `<span class="active-setting-icon" title="${gettext("Always on top")}"><i class="material-symbols-outlined">vertical_align_top</i></span>`,
    );
  }
  if (
    (isTemplateEditorMode() || isSuborgTemplatesMode()) &&
    elData.preventSettingsChanges
  ) {
    let lockTitle = gettext("Settings locked");
    if (isSuborgTemplatesMode()) {
      if (hasParentTemplateLock(elData)) {
        lockTitle = gettext("Settings locked by parent template");
      } else if (hasSuborgTemplateLock(elData)) {
        lockTitle = gettext("Settings locked by this template");
      }
    }
    icons.push(
      `<span class="active-setting-icon" title="${lockTitle}"><i class="material-symbols-outlined">lock_person</i></span>`,
    );
  }
  return icons.join("");
}

function getElementTypeIcon(type) {
  const iconMap = {
    image: "image",
    "tiptap-textbox": "text_fields",
    video: "videocam",
    "dynamic-element": "dynamic_feed",
    "embed-website": "language",
    shape: "interests",
    mask: "comedy_mask",
    "html-element": "code_xml",
    html: "code_xml",
    table: "table",
    placeholder: "crop_free",
    qrcode: "qr_code",
    box: "crop_din",
  };
  return iconMap[type] || "help";
}

function createRenderState(container) {
  const elements = collectSidebarElements();
  return {
    container,
    slide: store.slides?.[store.currentSlideIndex] || null,
    elements,
    sortedElements: sortElementsForSidebar(elements),
    rankMap: computeZOrderRanks(elements),
    showLinkSelect: isInteractiveEditMode(),
    rerender: renderSlideElementsSidebar,
  };
}

function applySidebarCollapsedState(container, collapsed) {
  const sidebar =
    container.closest(".slide-right-sidebar") ||
    document.querySelector(".slide-right-sidebar");
  if (!sidebar) return;

  if (collapsed) {
    sidebar.classList.add("collapsed");
  } else {
    sidebar.classList.remove("collapsed");
  }

  // Update collapse button icon
  const btn = sidebar.querySelector(".sidebar-collapse-btn");
  if (btn) {
    const icon = btn.querySelector(".collapse-icon");
    if (!icon.classList.contains("material-symbols-outlined")) {
      icon.classList.add("material-symbols-outlined");
    }
    if (icon) {
      icon.textContent = collapsed ? "chevron_left" : "chevron_right";
    }
    btn.setAttribute("aria-pressed", collapsed ? "true" : "false");
  }
}

function getElementFallbackName(elData) {
  if (elData.type === "tiptap-textbox") return gettext("Textbox");
  if (elData.type === "iframe" && elData.isDynamic && elData.integrationName) {
    return elData.integrationName;
  }
  return elData.type;
}

function createElementRow(elData, state) {
  const summary = elementSummary(elData);
  const displayName = elData.name || getElementFallbackName(elData);
  const rank = state.rankMap[elData.id] || "-";
  const elementType =
    elData.type === "iframe" && elData.isDynamic
      ? "dynamic-element"
      : elData.type;
  const iconName = getElementTypeIcon(elementType);

  const row = document.createElement("div");
  row.className =
    "list-group-item px-2 py-0 d-flex flex-column border-0 border-bottom element-row";
  if (elData.isHidden === true) {
    row.classList.add("element-hidden");
  }
  row.dataset.elId = elData.id;

  row.innerHTML = `
    <div class="d-flex align-items-center gap-1 w-100" style="min-height:1.5rem;">
      <button class="btn btn-link p-0 visibility-toggle-btn element-row-icon-btn" type="button" title="${gettext(
        "Toggle visibility",
      )}" data-role="visibility-button">
        <span class="material-symbols-outlined element-row-icon">${elData.isHidden === true ? "visibility_off" : "visibility"}</span>
      </button>
      <div class="d-flex align-items-center gap-1 ms-auto" data-role="active-icons"></div>
      <span class="rank-badge text-muted" data-role="rank-badge"></span>
      <button class="btn btn-link p-0 details-toggle-btn element-row-icon-btn" type="button" title="${gettext(
        "Toggle details",
      )}" data-role="details-toggle">
        <span class="material-symbols-outlined element-row-icon">expand_more</span>
      </button>
    </div>
    <div class="d-flex align-items-center gap-1 ps-1 pb-1" style="min-height:1.25rem;">
      <i class="material-symbols-outlined element-row-type-icon">${iconName}</i>
      <label class="visually-hidden">${gettext("Name")}</label>
      <input class="form-control form-control-sm p-0 m-0 border-0 bg-transparent fw-semibold w-100 element-row-name" type="text" aria-label="${gettext(
        "Element name",
      )}" data-role="name-input" />
    </div>
    <div class="element-details collapse" data-role="element-details">
      <div class="text-muted small pb-1">
        <strong>${gettext("Type")}:</strong>
        <span data-role="summary-type"></span>
      </div>
      <div class="text-muted small pb-1">
        <strong>${gettext("Size")}:</strong>
        <span data-role="summary-size"></span>
      </div>
      <div class="text-muted small pb-1">
        <strong>${gettext("Position")}:</strong>
        <span data-role="summary-position"></span>
      </div>
    </div>
    ${
      state.showLinkSelect
        ? `<div class="text-muted small pb-1 link-row-inline" data-role="link-row">
          <strong>${gettext("Link")}:</strong>
          <select class="form-select form-select-sm" data-role="link-select"></select>
        </div>`
        : ""
    }
  `;

  const iconsContainer = row.querySelector('[data-role="active-icons"]');
  if (iconsContainer) {
    iconsContainer.innerHTML = buildActiveIconsHtml(elData);
  }

  const rankBadge = row.querySelector('[data-role="rank-badge"]');
  if (rankBadge) {
    rankBadge.textContent = String(rank);
  }

  const typeEl = row.querySelector('[data-role="summary-type"]');
  if (typeEl) typeEl.textContent = summary.type;

  const sizeEl = row.querySelector('[data-role="summary-size"]');
  if (sizeEl) sizeEl.textContent = summary.size;

  const posEl = row.querySelector('[data-role="summary-position"]');
  if (posEl) posEl.textContent = summary.pos;

  const nameInput = row.querySelector('[data-role="name-input"]');
  if (nameInput) nameInput.value = displayName;

  const linkSelect = row.querySelector('[data-role="link-select"]');
  if (state.showLinkSelect && linkSelect) {
    populateLinkSelect(linkSelect, elData);
  }

  attachElementInteractions({
    row,
    elData,
    state,
    nameInput,
    linkSelect,
  });

  return row;
}

function attachElementInteractions({
  row,
  elData,
  state,
  nameInput,
  linkSelect,
}) {
  if (!row) return;

  applyTemplateLockStyling(row, elData);

  if (store.selectedElementData?.id === elData.id) {
    row.classList.add("active");
  }

  setupRowSelection({ row, elData, state });
  setupVisibilityToggle({
    button: row.querySelector('[data-role="visibility-button"]'),
    elData,
    state,
  });
  setupInlineNameEditing({ input: nameInput, elData, state });
  setupLinkSelect({ select: linkSelect, elData });
  setupDetailsToggle({
    button: row.querySelector('[data-role="details-toggle"]'),
    detailsContainer: row.querySelector('[data-role="element-details"]'),
  });
}

function setupRowSelection({ row, elData, state }) {
  if (!row) return;
  registerListener(row, "click", () => {
    const domEl = document.getElementById(`el-${elData.id}`);
    if (!domEl) return;

    try {
      selectElement(domEl, elData, { ignoreSelectionBlock: true });
    } catch (err) {
      console.warn("selectElement failed, using fallback:", err);
      window.store = window.store || store;
      window.store.selectedElement = domEl;
      window.store.selectedElementData = elData;
    }

    state.rerender();
  });
}

function setupInlineNameEditing({ input, elData, state }) {
  if (!input) return;

  // Allow text selection by only stopping row-click propagation, not mousedown
  registerListener(input, "click", stopEventPropagation);
  // Removed mousedown stop to allow text selection and dragging

  const commit = () => {
    const newName = input.value.trim();
    elData.name = newName || getElementFallbackName(elData);
    state.rerender();
  };

  registerListener(input, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    } else if (event.key === "Escape") {
      input.value = elData.name || getElementFallbackName(elData);
      input.blur();
    }
  });

  registerListener(input, "blur", () => {
    try {
      commit();
    } catch (err) {
      console.warn("Failed to commit element name", err);
    }
  });
}

function setupPositionSizeInputs({
  positionX,
  positionY,
  sizeWidth,
  sizeHeight,
  elData,
}) {
  const hasGrid = typeof elData.gridX !== "undefined";
  const hasGridSize =
    typeof elData.gridWidth !== "undefined" ||
    typeof elData.gridHeight !== "undefined";

  const bindInput = (input, get, set) => {
    if (!input) return;
    registerListener(input, "click", stopEventPropagation);
    registerListener(input, "input", () => {
      if (isSettingsChangeLocked(elData)) return;
      set(parseFloat(input.value) || 0);
      safeUpdateSlideElement(elData);
    });
    registerListener(input, "keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        input.blur();
      } else if (event.key === "Escape") {
        input.value = get();
        input.blur();
      }
    });
    registerListener(input, "blur", () => {
      if (
        !guardSettingsChange(elData, () => {
          input.value = get();
        })
      )
        return;
      safePushCurrentSlideState();
    });
  };

  bindInput(
    positionX,
    () => (hasGrid ? (elData.gridX ?? 0) : (elData.x ?? 0)),
    (v) => {
      if (hasGrid) elData.gridX = v;
      else elData.x = v;
    },
  );
  bindInput(
    positionY,
    () => (hasGrid ? (elData.gridY ?? 0) : (elData.y ?? 0)),
    (v) => {
      if (hasGrid) elData.gridY = v;
      else elData.y = v;
    },
  );
  bindInput(
    sizeWidth,
    () => (hasGridSize ? (elData.gridWidth ?? 0) : (elData.width ?? 0)),
    (v) => {
      if (hasGridSize) elData.gridWidth = v;
      else elData.width = v;
    },
  );
  bindInput(
    sizeHeight,
    () => (hasGridSize ? (elData.gridHeight ?? 0) : (elData.height ?? 0)),
    (v) => {
      if (hasGridSize) elData.gridHeight = v;
      else elData.height = v;
    },
  );
}

function setupVisibilityToggle({ button, elData, state }) {
  if (!button) return;

  registerListener(button, "click", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    if (
      !guardSettingsChange(elData, () => {
        // Revert the visual state if change is blocked
        const icon = button.querySelector(".material-symbols-outlined");
        if (icon) {
          icon.textContent =
            elData.isHidden === true ? "visibility_off" : "visibility";
        }
      })
    ) {
      return;
    }

    // Toggle visibility state (handle undefined as false)
    elData.isHidden = !(elData.isHidden === true);

    // Update button icon and styling
    const icon = button.querySelector(".material-symbols-outlined");
    if (icon) {
      icon.textContent = elData.isHidden ? "visibility_off" : "visibility";
    }

    // Update button styling
    if (elData.isHidden === true) {
      button.classList.add("element-hidden");
    } else {
      button.classList.remove("element-hidden");
    }

    // Update button tooltip
    button.title =
      elData.isHidden === true
        ? gettext("Show element")
        : gettext("Hide element");

    // Update row styling
    const row = button.closest(".list-group-item");
    if (row) {
      if (elData.isHidden === true) {
        row.classList.add("element-hidden");
      } else {
        row.classList.remove("element-hidden");
      }
    }

    // Update the DOM element's visibility
    const domElement = document.getElementById(`el-${elData.id}`);
    if (domElement) {
      domElement.style.visibility =
        elData.isHidden === true ? "hidden" : "visible";
    }

    safeUpdateSlideElement(elData);
    state.rerender();
  });

  // Set initial state
  const icon = button.querySelector(".material-symbols-outlined");
  if (icon) {
    icon.textContent =
      elData.isHidden === true ? "visibility_off" : "visibility";
  }

  // Set initial button styling
  if (elData.isHidden === true) {
    button.classList.add("element-hidden");
  } else {
    button.classList.remove("element-hidden");
  }

  button.title =
    elData.isHidden === true
      ? gettext("Show element")
      : gettext("Hide element");
}

function setupPinToggle({ checkbox, elData, state }) {
  if (!checkbox) return;

  registerListener(checkbox, "click", stopEventPropagation);
  registerListener(checkbox, "change", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    if (
      !guardSettingsChange(elData, () => {
        checkbox.checked = !!elData.isPersistent;
      })
    ) {
      return;
    }

    elData.isPersistent = checkbox.checked;
    safeUpdateSlideElement(elData);
    state.rerender();
  });

  checkbox.checked = !!elData.isPersistent;
}

function setupLockToggle({ checkbox, elData, state }) {
  if (!checkbox) return;

  const panel = checkbox.closest("#element-settings-panel");
  const setPositionSizeDisabled = (disabled) => {
    if (!panel) return;
    ["position-x", "position-y", "size-width", "size-height"].forEach(
      (role) => {
        const input = panel.querySelector(`[data-role="${role}"]`);
        if (input) input.disabled = disabled;
      },
    );
  };

  registerListener(checkbox, "click", stopEventPropagation);
  registerListener(checkbox, "change", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    if (
      !guardSettingsChange(elData, () => {
        checkbox.checked = !!elData.isLocked;
      })
    ) {
      return;
    }

    elData.isLocked = checkbox.checked;
    setPositionSizeDisabled(elData.isLocked);
    safeUpdateSlideElement(elData);
    state.rerender();
  });

  checkbox.checked = !!elData.isLocked;
}

function setupBlockSelectToggle({ checkbox, elData, state }) {
  if (!checkbox) return;

  registerListener(checkbox, "click", stopEventPropagation);
  registerListener(checkbox, "change", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    if (
      !guardSettingsChange(elData, () => {
        checkbox.checked = !!elData.isSelectionBlocked;
      })
    ) {
      return;
    }

    const shouldBlock = checkbox.checked;
    elData.isSelectionBlocked = shouldBlock;

    if (
      shouldBlock &&
      store.selectedElementData &&
      store.selectedElementData.id === elData.id
    ) {
      window.selectedElementForUpdate = null;
      store.selectedElement = null;
      store.selectedElementData = null;
      document
        .querySelectorAll(".gradient-border-wrapper")
        .forEach((node) => node.remove());
    }

    safeUpdateSlideElement(elData);
    state.rerender();
  });

  checkbox.checked = !!elData.isSelectionBlocked;
}

function setupAlwaysOnTopToggle({ checkbox, elData, state }) {
  if (!checkbox) return;

  registerListener(checkbox, "click", stopEventPropagation);
  registerListener(checkbox, "change", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    if (
      !guardSettingsChange(elData, () => {
        checkbox.checked = !!elData.isAlwaysOnTop;
      })
    ) {
      return;
    }

    const shouldBeAlwaysOnTop = checkbox.checked;
    elData.isAlwaysOnTop = shouldBeAlwaysOnTop;
    adjustAlwaysOnTopZIndex(elData, state.elements, shouldBeAlwaysOnTop);
    safeUpdateSlideElement(elData);
    state.rerender();
  });

  checkbox.checked = !!elData.isAlwaysOnTop;
}

function recalculateAlwaysOnTopZIndices(elements) {
  if (!Array.isArray(elements)) return [];

  const alwaysOnTopElements = elements
    .map((element, index) => ({
      element,
      index,
      priority: getAlwaysOnTopPriority(element),
      currentZ: typeof element?.zIndex === "number" ? element.zIndex : 0,
    }))
    .filter(({ element }) => element?.isAlwaysOnTop)
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.currentZ !== b.currentZ) return a.currentZ - b.currentZ;
      return a.index - b.index;
    });

  const perPriorityOffsets = new Map();
  const changedElements = [];

  alwaysOnTopElements.forEach(({ element, priority }) => {
    const tier = Math.max(priority, 1);
    const base = ALWAYS_ON_TOP_BASE + ALWAYS_ON_TOP_PRIORITY_SPAN * (tier - 1);
    const offset = perPriorityOffsets.get(tier) || 0;
    perPriorityOffsets.set(tier, offset + 1);
    const newZIndex = base + offset + 1;

    if ((Number(element.zIndex) || 0) !== newZIndex) {
      element.zIndex = newZIndex;
      changedElements.push(element);
    }
  });

  return changedElements;
}

function adjustAlwaysOnTopZIndex(elData, elements, shouldBeAlwaysOnTop) {
  if (!shouldBeAlwaysOnTop) {
    try {
      elData.zIndex = getNewZIndex();
    } catch (err) {
      console.warn("getNewZIndex failed, defaulting to 1:", err);
      elData.zIndex = 1;
    }
  }

  const updatedElements = recalculateAlwaysOnTopZIndices(elements);
  updatedElements
    .filter((element) => element.id !== elData.id)
    .forEach((element) => {
      safeUpdateSlideElement(element);
    });
}

function setupTemplateLockToggle({ control, elData, state }) {
  if (!control) return;

  control.checked = !!elData.preventSettingsChanges;
  if (hasParentTemplateLock(elData)) {
    control.disabled = true;
  }

  registerListener(control, "click", stopEventPropagation);
  registerListener(control, "change", (event) => {
    event.stopPropagation();

    const parentLocked = hasParentTemplateLock(elData);

    if (parentLocked && !control.checked) {
      control.checked = true;
      safeShowToast(
        gettext(
          "Cannot unlock this element - it is locked by the parent global template",
        ),
        "Warning",
      );
      return;
    }

    safePushCurrentSlideState();
    elData.preventSettingsChanges = !!control.checked;
    if (isSuborgTemplatesMode()) {
      if (control.checked) {
        elData.lockedSettingsSubOrgTemplate = true;
      } else {
        delete elData.lockedSettingsSubOrgTemplate;
      }
    } else if (!control.checked && elData.lockedSettingsSubOrgTemplate) {
      delete elData.lockedSettingsSubOrgTemplate;
    }
    state.rerender();
  });
}

function setupChangeTypeSelect({ select, elData, state, popover }) {
  if (!select) return;
  populateElementTypeSelect(select, elData, state, popover);
}

function populateElementTypeSelect(select, elData, state, popover) {
  const availableTypes = getAvailableElementTypes();
  const currentType =
    elData.type === "iframe" && elData.isDynamic
      ? "dynamic-element"
      : elData.type;

  select.innerHTML = "";

  const currentTypeInfo = availableTypes.find(
    (typeInfo) => typeInfo.type === currentType,
  );
  if (currentTypeInfo) {
    const currentOption = document.createElement("option");
    currentOption.value = currentType;
    currentOption.textContent = `${currentTypeInfo.name} (current)`;
    currentOption.disabled = true;
    currentOption.selected = true;
    select.appendChild(currentOption);
  }

  availableTypes.forEach((typeInfo) => {
    if (typeInfo.type === currentType || typeInfo.type === "placeholder") {
      return;
    }

    const sourceType =
      elData.type === "iframe" && elData.isDynamic
        ? "dynamic-element"
        : elData.type;

    if (!isConversionSupported(sourceType, typeInfo.type)) return;

    const option = document.createElement("option");
    option.value = typeInfo.type;
    option.textContent = typeInfo.name;
    select.appendChild(option);
  });

  registerListener(select, "click", stopEventPropagation);
  registerListener(select, "change", (event) => {
    event.stopPropagation();
    const selectedType = select.value;
    if (!selectedType || selectedType === currentType) return;

    safePushCurrentSlideState();

    try {
      replaceElementWithType(elData, selectedType);
      hidePopover(popover, state);
      const typeInfo = availableTypes.find(
        (type) => type.type === selectedType,
      );
      safeShowToast(
        gettext("Element converted to") +
          " " +
          (typeInfo?.name || selectedType),
        "Success",
      );
      state.rerender();
    } catch (error) {
      console.error("Error converting element type:", error);
      safeShowToast(gettext("Failed to convert element type"), "Error");
      select.value = currentType;
    }
  });
}

function setupDeleteButton({ button, elData, state, popover }) {
  if (!button) return;

  registerListener(button, "click", (event) => {
    event.stopPropagation();

    if (isElementLocked(elData) && !isTemplateEditorMode()) {
      safeShowToast(gettext("Cannot delete locked element"), "Warning");
      return;
    }

    if (!confirm(gettext("Are you sure you want to delete this element?"))) {
      return;
    }

    safePushCurrentSlideState();
    removeElementFromSlides(elData);

    const domEl = document.getElementById(`el-${elData.id}`);
    if (domEl) {
      domEl.remove();
    }

    document.querySelector(".gradient-border-wrapper")?.remove();

    if (store.selectedElementData?.id === elData.id) {
      try {
        deselectElement();
      } catch (err) {
        console.warn("deselectElement failed, using fallback cleanup:", err);
        store.selectedElement = null;
        store.selectedElementData = null;
        document
          .querySelectorAll(".element-type-toolbar")
          .forEach((toolbar) => {
            if (toolbar.classList.contains("d-flex")) {
              toolbar.classList.replace("d-flex", "d-none");
            }
          });
      }
    }

    hidePopover(popover, state);
    state.rerender();
  });
}

function removeElementFromSlides(elData) {
  if (elData.isPersistent) {
    (store.slides || []).forEach((slide) => {
      if (!slide?.elements) return;
      slide.elements = slide.elements.filter(
        (element) => element.id !== elData.id,
      );
    });
  } else {
    const currentSlide = store.slides?.[store.currentSlideIndex];
    if (currentSlide?.elements) {
      currentSlide.elements = currentSlide.elements.filter(
        (element) => element.id !== elData.id,
      );
    }
  }
}

function setupLinkSelect({ select, elData }) {
  if (!select) return;

  registerListener(select, "click", stopEventPropagation);
  registerListener(select, "change", (event) => {
    event.stopPropagation();
    safePushCurrentSlideState();

    const selectedValue = select.value;
    if (selectedValue === "Open page by clicking ..") {
      delete elData.goToSlideIndex;
    } else {
      const chosenIndex = parseInt(selectedValue, 10);
      if (!Number.isNaN(chosenIndex)) {
        elData.goToSlideIndex = chosenIndex;
      }
    }
  });
}

function setupDetailsToggle({ button, detailsContainer }) {
  if (!button || !detailsContainer) return;

  // Set initial state based on global state
  if (globalExpandState) {
    detailsContainer.classList.remove("collapse");
    const icon = button.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = "expand_less";
    button.title = gettext("Hide details");
  } else {
    detailsContainer.classList.add("collapse");
    const icon = button.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = "expand_more";
    button.title = gettext("Show details");
  }

  registerListener(button, "click", (event) => {
    event.stopPropagation();

    const isCollapsed = detailsContainer.classList.contains("collapse");
    const icon = button.querySelector(".material-symbols-outlined");

    if (isCollapsed) {
      detailsContainer.classList.remove("collapse");
      if (icon) icon.textContent = "expand_less";
      button.title = gettext("Hide details");
    } else {
      detailsContainer.classList.add("collapse");
      if (icon) icon.textContent = "expand_more";
      button.title = gettext("Show details");
    }
  });
}

function populateLinkSelect(select, elData) {
  if (!select) return;

  select.innerHTML = "";

  const placeholderValue = "Open page by clicking ..";
  const placeholder = document.createElement("option");
  placeholder.value = placeholderValue;
  placeholder.textContent = gettext("Open page by clicking ..");
  select.appendChild(placeholder);

  (store.slides || []).forEach((slide, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `${index + 1}: ${slide.name}`;
    if (
      typeof elData.goToSlideIndex === "number" &&
      elData.goToSlideIndex === index
    ) {
      option.selected = true;
    }
    select.appendChild(option);
  });

  if (typeof elData.goToSlideIndex !== "number" && select.options.length) {
    select.selectedIndex = 0;
  }
}

function stopEventPropagation(event) {
  event.stopPropagation();
}

function hidePopover(popover, state) {
  if (!popover) return;
  popover.style.display = "none";
  if (state?.openPopovers) {
    state.openPopovers.delete(popover.id);
  }
}

/**
 * Runs all queued popover cleanup functions and clears the queue, then
 * resets the cleanup registry. Prevents duplicate listeners from accumulating
 * when the sidebar re-renders on a polling interval.
 */
function beginRenderLifecycle() {
  if (Array.isArray(window.__popoverCleanupFunctions)) {
    window.__popoverCleanupFunctions.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.warn("Popover cleanup error:", err);
      }
    });
  }
  window.__popoverCleanupFunctions = [];
}

/**
 * Registers a cleanup function to be executed when the next render lifecycle begins.
 * Cleanup functions are stored in a global queue and called by `beginRenderLifecycle()`.
 *
 * @param {Function} fn - The cleanup function to register.
 */
function registerCleanup(fn) {
  window.__popoverCleanupFunctions = window.__popoverCleanupFunctions || [];
  window.__popoverCleanupFunctions.push(fn);
}

function registerListener(target, eventName, handler, options) {
  if (!target) return;
  target.addEventListener(eventName, handler, options);
  registerCleanup(() => {
    try {
      target.removeEventListener(eventName, handler, options);
    } catch (err) {
      console.warn("Failed to remove event listener:", err);
    }
  });
}

function buildElementsMapForSortable(state) {
  const map = new Map();
  if (state.slide?.elements) {
    state.slide.elements.forEach((el) => map.set(el.id, el));
  }
  (store.slides || []).forEach((slide) => {
    (slide.elements || []).forEach((el) => {
      if (el.isPersistent) {
        map.set(el.id, el);
      }
    });
  });
  return map;
}

function initSortable(container, state) {
  if (window.__slideElementsSortable) {
    try {
      window.__slideElementsSortable.destroy();
    } catch (err) {
      console.warn("Failed to destroy sortable:", err);
    }
    window.__slideElementsSortable = null;
  }

  try {
    window.__slideElementsSortable = new Sortable(container, {
      animation: 150,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      dragClass: "sortable-drag",
      filter:
        '[data-role="expand-collapse-all"], input, button, select, textarea', // Prevent dragging when interacting with form elements or expand/collapse button
      preventOnFilter: false, // Allow default behavior on filtered elements
      onMove(evt) {
        const draggedId = parseInt(evt.dragged.dataset.elId, 10);
        const relatedId = parseInt(evt.related?.dataset?.elId, 10);

        if (Number.isNaN(draggedId) || Number.isNaN(relatedId)) {
          return true;
        }

        const elementsMap = buildElementsMapForSortable(state);
        const draggedEl = elementsMap.get(draggedId);
        const relatedEl = elementsMap.get(relatedId);

        if (!draggedEl || !relatedEl) return true;

        if (
          !draggedEl.isAlwaysOnTop &&
          relatedEl.isAlwaysOnTop &&
          !evt.willInsertAfter
        ) {
          return false;
        }

        return true;
      },
      onEnd() {
        const ids = Array.from(container.children)
          .map((child) => parseInt(child.dataset.elId, 10))
          .filter((id) => !Number.isNaN(id));

        if (!ids.length || !state.slide) return;

        safePushCurrentSlideState();

        const elementsMap = buildElementsMapForSortable(state);
        const changedElements = new Map();

        ids.forEach((id, index) => {
          const element = elementsMap.get(id);
          if (!element) return;

          const newZIndex = ids.length - index;
          if ((Number(element.zIndex) || 0) !== newZIndex) {
            element.zIndex = newZIndex;
            changedElements.set(element.id, element);
          }
        });

        const alwaysOnTopUpdates = recalculateAlwaysOnTopZIndices(
          state.elements,
        );
        alwaysOnTopUpdates.forEach((element) => {
          changedElements.set(element.id, element);
        });

        changedElements.forEach((element) => {
          const domEl = document.getElementById(`el-${element.id}`);
          if (domEl) {
            domEl.style.zIndex =
              element.zIndex != null ? String(element.zIndex) : "";
          }
          safeUpdateSlideElement(element);
        });

        setTimeout(() => {
          state.rerender();
        }, 150);
      },
    });
  } catch (err) {
    console.warn("Sortable init failed", err);
  }
}

function toggleAllDetails(expand) {
  globalExpandState = expand;
  const container = document.getElementById("slide-elements-list");
  if (!container) return;

  const detailsContainers = container.querySelectorAll(
    '[data-role="element-details"]',
  );
  const toggleButtons = container.querySelectorAll(
    '[data-role="details-toggle"]',
  );

  detailsContainers.forEach((detailsContainer) => {
    if (expand) {
      detailsContainer.classList.remove("collapse");
    } else {
      detailsContainer.classList.add("collapse");
    }
  });

  toggleButtons.forEach((button) => {
    const icon = button.querySelector(".material-symbols-outlined");
    if (expand) {
      if (icon) icon.textContent = "expand_less";
      button.title = gettext("Hide details");
    } else {
      if (icon) icon.textContent = "expand_more";
      button.title = gettext("Show details");
    }
  });
}

function createExpandCollapseButton() {
  const button = document.createElement("button");
  button.className =
    "btn btn-sm btn-outline-secondary w-100 mb-2 d-flex align-items-center justify-content-center gap-1 expand-collapse-all-btn";
  button.type = "button";
  button.dataset.role = "expand-collapse-all";

  const updateButtonText = () => {
    const icon = document.createElement("span");
    icon.className = "material-symbols-outlined";
    icon.style.fontSize = "16px";
    icon.textContent = globalExpandState ? "unfold_less" : "unfold_more";

    const text = document.createTextNode(
      globalExpandState ? gettext("Collapse All") : gettext("Expand All"),
    );

    button.innerHTML = "";
    button.appendChild(icon);
    button.appendChild(text);
  };

  updateButtonText();

  registerListener(button, "click", (event) => {
    event.stopPropagation();
    toggleAllDetails(!globalExpandState);
    updateButtonText();
  });

  return button;
}

function attachSidebarToggleHandler() {
  const btn = document.querySelector(
    ".slide-right-sidebar .sidebar-collapse-btn",
  );
  if (!btn) return;
  const sidebar = btn.closest(".slide-right-sidebar");
  if (!sidebar) return;
  // prevent double attaching
  if (btn.__osToggleAttached) return;
  btn.__osToggleAttached = true;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = sidebar.classList.toggle("collapsed");
    const container = document.getElementById("slide-elements-list");
    if (container) applySidebarCollapsedState(container, collapsed);
  });
}

function renderSlideElementsSidebar() {
  const container = document.getElementById("slide-elements-list");
  if (!container) return;

  beginRenderLifecycle();

  const state = createRenderState(container);

  if (!state.elements.length) {
    container.innerHTML = NO_ELEMENTS_HTML;
    renderElementSettingsSidebar();
    renderElementStyleSidebar();
    return;
  }

  container.innerHTML = "";

  // Add expand/collapse all button
  const expandCollapseButton = createExpandCollapseButton();
  container.appendChild(expandCollapseButton);

  state.sortedElements.forEach((elData) => {
    const row = createElementRow(elData, state);
    container.appendChild(row);
  });

  initSortable(container, state);
  renderElementSettingsSidebar();
  renderElementStyleSidebar();
}

document.addEventListener("os:slideChanged", () => {
  try {
    renderSlideElementsSidebar();
  } catch (err) {
    console.warn(
      "Failed to render slide elements sidebar on slide change",
      err,
    );
  }
});

function startSidebarPolling() {
  if (window.__slideElementsSidebarInterval) {
    clearInterval(window.__slideElementsSidebarInterval);
  }

  let lastSlidesStr = store.lastSlidesStr || JSON.stringify(store.slides || []);
  let lastSelectedElementId = store.selectedElementData
    ? store.selectedElementData.id
    : null;

  window.__slideElementsSidebarInterval = setInterval(() => {
    const currentSlidesStr = JSON.stringify(store.slides || []);
    const currentSelectedId = store.selectedElementData
      ? store.selectedElementData.id
      : null;

    if (currentSlidesStr !== lastSlidesStr) {
      lastSlidesStr = currentSlidesStr;
      store.lastSlidesStr = currentSlidesStr;
      renderSlideElementsSidebar();
    } else if (currentSelectedId !== lastSelectedElementId) {
      lastSelectedElementId = currentSelectedId;
      renderSlideElementsSidebar();
    }
  }, POLL_INTERVAL_MS);
}

export function initSlideElementsSidebar() {
  const container = document.getElementById("slide-elements-list");
  if (container) {
    const sidebar =
      container.closest(".slide-right-sidebar") ||
      document.querySelector(".slide-right-sidebar");
    const collapsed = sidebar?.classList.contains("collapsed") || false;
    applySidebarCollapsedState(container, collapsed);
  }

  renderSlideElementsSidebar();
  attachSidebarToggleHandler();
  startSidebarPolling();
}

// --- Element Settings Sidebar ---

function buildSettingsPanelHtml(elData) {
  const allowPinToggle = isEditMode();
  const showTemplateLockSetting =
    isTemplateEditorMode() || isSuborgTemplatesMode();

  const templateLockDescription =
    isSuborgTemplatesMode() && hasParentTemplateLock(elData)
      ? gettext(
          "This element's settings are locked by the parent global template and cannot be unlocked",
        )
      : gettext(
          "Prevent users from modifying this element's position, size, and other settings when using this template",
        );

  const hasGridPosition = typeof elData.gridX !== "undefined";
  const posX = hasGridPosition ? (elData.gridX ?? 0) : (elData.x ?? 0);
  const posY = hasGridPosition ? (elData.gridY ?? 0) : (elData.y ?? 0);
  const width =
    typeof elData.gridWidth !== "undefined"
      ? (elData.gridWidth ?? 0)
      : (elData.width ?? 0);
  const height =
    typeof elData.gridHeight !== "undefined"
      ? (elData.gridHeight ?? 0)
      : (elData.height ?? 0);

  return `
    <div class="setting-item mb-3">
      <label class="form-label fw-semibold">${gettext("Position & Size")}</label>
      <div class="row g-2">
        <div class="col-6">
          <label class="form-label small text-muted">${gettext("X Position")}</label>
          <input class="form-control form-control-sm" type="number" value="${posX}" data-role="position-x" ${elData.isLocked ? "disabled" : ""} />
        </div>
        <div class="col-6">
          <label class="form-label small text-muted">${gettext("Y Position")}</label>
          <input class="form-control form-control-sm" type="number" value="${posY}" data-role="position-y" ${elData.isLocked ? "disabled" : ""} />
        </div>
        <div class="col-6">
          <label class="form-label small text-muted">${gettext("Width")}</label>
          <input class="form-control form-control-sm" type="number" value="${width}" data-role="size-width" ${elData.isLocked ? "disabled" : ""} />
        </div>
        <div class="col-6">
          <label class="form-label small text-muted">${gettext("Height")}</label>
          <input class="form-control form-control-sm" type="number" value="${height}" data-role="size-height" ${elData.isLocked ? "disabled" : ""} />
        </div>
      </div>
    </div>
    <hr class="my-3">
    ${
      allowPinToggle
        ? `
    <div class="setting-item mb-3">
      <div class="d-flex align-items-start">
        <input type="checkbox" class="form-check-input me-2 mt-1" ${elData.isPersistent ? "checked" : ""} data-role="pin-checkbox" id="pin-checkbox">
        <div class="flex-grow-1">
          <label class="form-check-label fw-semibold d-flex align-items-center gap-1" for="pin-checkbox">
            <span class="material-symbols-outlined small-icon">push_pin</span>
            ${gettext("Pin element")}
          </label>
          <div class="text-muted small">${gettext("Element appears on all slides")}</div>
        </div>
      </div>
    </div>`
        : ""
    }
    <div class="setting-item mb-3">
      <div class="d-flex align-items-start">
        <input type="checkbox" class="form-check-input me-2 mt-1" ${elData.isLocked ? "checked" : ""} data-role="lock-checkbox" id="lock-checkbox">
        <div class="flex-grow-1">
          <label class="form-check-label fw-semibold d-flex align-items-center gap-1" for="lock-checkbox">
            <span class="material-symbols-outlined small-icon">lock</span>
            ${gettext("Lock position & size")}
          </label>
          <div class="text-muted small">${gettext("Prevent moving or resizing this element")}</div>
        </div>
      </div>
    </div>
    <div class="setting-item mb-3">
      <div class="d-flex align-items-start">
        <input type="checkbox" class="form-check-input me-2 mt-1" ${elData.isSelectionBlocked ? "checked" : ""} data-role="block-select-checkbox" id="block-select-checkbox">
        <div class="flex-grow-1">
          <label class="form-check-label fw-semibold d-flex align-items-center gap-1" for="block-select-checkbox">
            <span class="material-symbols-outlined small-icon">block</span>
            ${gettext("Block selection")}
          </label>
          <div class="text-muted small">${gettext("Element cannot be selected on the canvas")}</div>
        </div>
      </div>
    </div>
    <div class="setting-item mb-3">
      <div class="d-flex align-items-start">
        <input type="checkbox" class="form-check-input me-2 mt-1" ${elData.isAlwaysOnTop ? "checked" : ""} data-role="always-on-top-checkbox" id="always-on-top-checkbox">
        <div class="flex-grow-1">
          <label class="form-check-label fw-semibold d-flex align-items-center gap-1" for="always-on-top-checkbox">
            <span class="material-symbols-outlined small-icon">vertical_align_top</span>
            ${gettext("Always on top")}
          </label>
          <div class="text-muted small">${gettext("Element stays above all other elements")}</div>
        </div>
      </div>
    </div>
    ${
      showTemplateLockSetting
        ? `
    <hr class="my-3">
    <div class="setting-item template-lock-setting">
      <div class="d-flex align-items-start">
        <div class="form-check form-switch w-100">
          <input class="form-check-input" type="checkbox" role="switch" ${elData.preventSettingsChanges ? "checked" : ""} ${hasParentTemplateLock(elData) ? "disabled" : ""} data-role="force-settings-toggle" id="force-settings-toggle">
          <label class="form-check-label fw-semibold d-flex align-items-center gap-1" for="force-settings-toggle">
            <span class="material-symbols-outlined small-icon">lock_person</span>
            ${gettext("Block editing of element settings")}
          </label>
          <div class="text-muted small mt-1">${templateLockDescription}</div>
        </div>
      </div>
    </div>`
        : ""
    }
    <hr class="my-3">
    <div class="setting-item mb-3">
      <label class="form-label fw-semibold">${gettext("Change element type")}</label>
      <select class="form-select form-select-sm" data-role="change-element-type"></select>
    </div>
    <div class="setting-item">
      <button class="btn btn-danger btn-sm w-100 d-flex align-items-center justify-content-center gap-2" type="button" data-role="delete-button">
        <span class="material-symbols-outlined" style="font-size: 18px;">delete</span>
        ${gettext("Delete element")}
      </button>
    </div>
  `;
}

function renderElementSettingsSidebar() {
  const panel = document.getElementById("element-settings-panel");
  if (!panel) return;

  const elData = store.selectedElementData;
  const isFocused = panel.contains(document.activeElement);

  if (!elData) {
    if (!isFocused) {
      panel.innerHTML = `<div class="text-muted small py-2">${gettext("Select an element to view its settings")}</div>`;
    }
    return;
  }

  // Only rebuild HTML when not focused — preserves cursor position and input value mid-edit.
  // Always re-attach listeners because beginRenderLifecycle() clears them on every poll cycle.
  if (!isFocused) {
    panel.innerHTML = buildSettingsPanelHtml(elData);
  }

  const state = {
    slide: store.slides?.[store.currentSlideIndex] || null,
    elements: collectSidebarElements(),
    rerender: renderSlideElementsSidebar,
  };

  setupPositionSizeInputs({
    positionX: panel.querySelector('[data-role="position-x"]'),
    positionY: panel.querySelector('[data-role="position-y"]'),
    sizeWidth: panel.querySelector('[data-role="size-width"]'),
    sizeHeight: panel.querySelector('[data-role="size-height"]'),
    elData,
    state,
  });
  setupPinToggle({
    checkbox: panel.querySelector('[data-role="pin-checkbox"]'),
    elData,
    state,
  });
  setupLockToggle({
    checkbox: panel.querySelector('[data-role="lock-checkbox"]'),
    elData,
    state,
  });
  setupBlockSelectToggle({
    checkbox: panel.querySelector('[data-role="block-select-checkbox"]'),
    elData,
    state,
  });
  setupAlwaysOnTopToggle({
    checkbox: panel.querySelector('[data-role="always-on-top-checkbox"]'),
    elData,
    state,
  });
  setupTemplateLockToggle({
    control: panel.querySelector('[data-role="force-settings-toggle"]'),
    elData,
    state,
  });
  setupChangeTypeSelect({
    select: panel.querySelector('[data-role="change-element-type"]'),
    elData,
    state,
    popover: null,
  });
  setupDeleteButton({
    button: panel.querySelector('[data-role="delete-button"]'),
    elData,
    state,
    popover: null,
  });
}

function attachElementSettingsSidebarToggleHandler() {
  const sidebar = document.querySelector(".element-edit-sidebar");
  if (!sidebar) return;
  const btn = sidebar.querySelector(".sidebar-collapse-btn");
  if (!btn || btn.__osSettingsToggleAttached) return;
  btn.__osSettingsToggleAttached = true;

  const initIcon = (icon, collapsed) => {
    if (!icon) return;
    if (!icon.classList.contains("material-symbols-outlined")) {
      icon.classList.add("material-symbols-outlined");
    }
    icon.textContent = collapsed ? "chevron_left" : "chevron_right";
  };

  initIcon(
    btn.querySelector(".collapse-icon"),
    sidebar.classList.contains("collapsed"),
  );

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = sidebar.classList.toggle("collapsed");
    initIcon(btn.querySelector(".collapse-icon"), collapsed);
    btn.setAttribute("aria-pressed", collapsed ? "true" : "false");
  });
}

const ELEMENT_EDIT_SIDEBAR_MIN_WIDTH = 240;
const ELEMENT_EDIT_SIDEBAR_MAX_WIDTH = 450;
const ELEMENT_EDIT_SIDEBAR_SESSION_KEY = "os-element-edit-sidebar-width";

function initElementEditSidebarResize(sidebar) {
  if (!sidebar || sidebar.__resizeInitialized) return;
  sidebar.__resizeInitialized = true;

  const savedWidth = sessionStorage.getItem(ELEMENT_EDIT_SIDEBAR_SESSION_KEY);
  if (savedWidth) {
    const w = parseInt(savedWidth, 10);
    if (
      w >= ELEMENT_EDIT_SIDEBAR_MIN_WIDTH &&
      w <= ELEMENT_EDIT_SIDEBAR_MAX_WIDTH
    ) {
      sidebar.style.width = `${w}px`;
    }
  }

  const handle = document.createElement("div");
  handle.className = "sidebar-resize-handle";
  sidebar.insertBefore(handle, sidebar.firstChild);

  let startX = 0;
  let startWidth = 0;

  const onMouseMove = (e) => {
    if (sidebar.classList.contains("collapsed")) return;
    const dx = startX - e.clientX;
    const newWidth = Math.min(
      ELEMENT_EDIT_SIDEBAR_MAX_WIDTH,
      Math.max(ELEMENT_EDIT_SIDEBAR_MIN_WIDTH, startWidth + dx),
    );
    sidebar.style.width = `${newWidth}px`;
  };

  const onMouseUp = () => {
    handle.classList.remove("dragging");
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    const w = parseInt(sidebar.style.width, 10);
    if (w) {
      sessionStorage.setItem(ELEMENT_EDIT_SIDEBAR_SESSION_KEY, String(w));
    }
  };

  handle.addEventListener("mousedown", (e) => {
    if (sidebar.classList.contains("collapsed")) return;
    e.preventDefault();
    startX = e.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    handle.classList.add("dragging");
    document.body.style.userSelect = "none";
    document.body.style.cursor = "ew-resize";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  });
}

export function initElementSettingsSidebar() {
  renderElementSettingsSidebar();
  attachElementSettingsSidebarToggleHandler();
  const sidebar = document.querySelector(".element-edit-sidebar");
  initElementEditSidebarResize(sidebar);
}
