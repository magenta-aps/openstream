// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
// Removed import { openElementLinkModal } from "../modals/linkModal.js";
import { setupMuteButtons } from "../utils/mediaElementUtils.js";
import { acquireSelectionLock, releaseLock } from "./collab/collabLocks.js";
import {
  getElementToolbarSetup,
  getElementEditorFinalizer,
} from "../elements/elementRendererRegistry.js";

function updateTypeHeader(icon, label) {
  const iconEl = document.getElementById("element-type-header-icon");
  const labelEl = document.getElementById("element-type-header-label");
  if (iconEl) iconEl.textContent = icon;
  if (labelEl) labelEl.textContent = label;
  const emptyState = document.getElementById("element-type-empty-state");
  if (emptyState) emptyState.classList.toggle("d-none", icon !== "category");
}

// Helper function to safely access toolbar-general
function setToolbarGeneralVisibility(visibility) {
  const toolbarGeneral = document.querySelector(".toolbar-general");
  if (toolbarGeneral) {
    toolbarGeneral.style.visibility = visibility;
  }
}
import { pushCurrentSlideState } from "./undoRedo.js";
import { queryParams } from "../../../../utils/utils.js";
import { updatePersistButtonForSelectedElement } from "../element_formatting/persistElement.js";
import {
  updateLockButtonForSelectedElement,
  isElementLocked,
} from "../element_formatting/lockElement.js";
import { gettext } from "../../../../utils/locales.js";
import { showToast } from "../../../../utils/utils.js";
// Helper function to create a temporary wrapper element with gradient border
function getNumericZIndex(element) {
  if (!element) return 0;
  let computedZ = 0;

  try {
    const computedStyle = window.getComputedStyle(element);
    const parsed = parseInt(computedStyle.zIndex, 10);
    if (!isNaN(parsed)) {
      computedZ = parsed;
    }
  } catch (err) {
    console.warn(
      "Failed to read computed z-index (element may be detached):",
      err,
    );
  }

  if (computedZ === 0) {
    const inline = parseInt(element.style?.zIndex ?? "", 10);
    if (!isNaN(inline)) {
      computedZ = inline;
    }
  }

  return Number.isFinite(computedZ) ? computedZ : 0;
}

function attachRotateHandle(handle, element) {
  handle.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.style.cursor = "grabbing";

    pushCurrentSlideState();

    // Use getBoundingClientRect so the center is correct at any zoom/scale.
    // For a CSS-rotated element the geometric center of the bbox is always the
    // rotation origin, so this stays valid for the entire drag.
    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const startAngle =
      Math.atan2(e.clientY - centerY, e.clientX - centerX) * (180 / Math.PI);
    const startRotation =
      typeof store.selectedElementData?.rotation === "number"
        ? store.selectedElementData.rotation
        : 0;

    function onMove(ev) {
      const currentAngle =
        Math.atan2(ev.clientY - centerY, ev.clientX - centerX) *
        (180 / Math.PI);
      const delta = currentAngle - startAngle;
      const snapped = Math.round((startRotation + delta) / 5) * 5;
      const clamped = Math.max(-180, Math.min(180, snapped));

      element.style.rotate = `${clamped}deg`;
      if (store.selectedElementData) {
        store.selectedElementData.rotation = clamped;
      }

      // Keep the sidebar slider and number input in sync immediately.
      const panel = document.getElementById("element-style-panel");
      if (panel) {
        const rotateSlider = panel.querySelector('[data-role="rotate-slider"]');
        const rotateVal = panel.querySelector('[data-role="rotate-val"]');
        if (rotateSlider) rotateSlider.value = clamped;
        if (rotateVal) rotateVal.value = clamped;
      }
    }

    function onUp() {
      handle.style.cursor = "grab";
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
    }

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
  });
}

function createGradientWrapper(element) {
  // Remove any existing wrapper first
  removeGradientWrapper(element);

  const wrapper = document.createElement("div");
  wrapper.className = "gradient-border-wrapper";
  // Counter the preview zoom on the outline width so the selection outline keeps
  // a constant ~3px on-screen thickness and doesn't thin out when scaled down.
  wrapper.style.cssText = `
    position: absolute;
    pointer-events: none;
    outline-style: dashed;
    outline-color: yellow;
    outline-width: max(1px, calc(3px / var(--ce-preview-scale, 1)));
    border-radius: inherit;
  `;

  // Position the wrapper to match the element exactly
  updateWrapperPosition(element, wrapper);

  // Insert the wrapper into the same parent as the element
  element.parentNode.insertBefore(wrapper, element);

  // Store reference to wrapper on the element
  element._gradientWrapper = wrapper;

  // Add mutation observer to track position changes
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (
        mutation.type === "attributes" &&
        (mutation.attributeName === "style" ||
          mutation.attributeName === "class")
      ) {
        updateWrapperPosition(element, wrapper);
      }
    });
  });

  // Observe style and class attribute changes
  observer.observe(element, {
    attributes: true,
    attributeFilter: ["style", "class"],
  });

  // Store observer reference for cleanup
  element._gradientWrapperObserver = observer;

  // Watch for element removal to avoid leaving orphaned wrappers behind
  if (element.parentNode) {
    const parentObserver = new MutationObserver((mutations, obs) => {
      for (const mutation of mutations) {
        for (const removedNode of mutation.removedNodes) {
          if (removedNode === element) {
            removeGradientWrapper(element);
            obs.disconnect();
            return;
          }
        }
      }
    });

    parentObserver.observe(element.parentNode, { childList: true });
    element._gradientWrapperParentObserver = parentObserver;
  }

  // Also listen for drag events if the element is draggable
  const dragHandler = () => {
    requestAnimationFrame(() => updateWrapperPosition(element, wrapper));
  };

  element.addEventListener("drag", dragHandler);
  element.addEventListener("dragend", dragHandler);

  // Store drag handler for cleanup
  element._gradientWrapperDragHandler = dragHandler;

  // Add rotate handle above the wrapper (skip for locked elements).
  if (
    !store.selectedElementData ||
    !isElementLocked(store.selectedElementData)
  ) {
    // The rotate affordance (connector line + handle) lives in a group anchored
    // at the element's top-centre and counter-scaled against the preview zoom,
    // so the line length, gap and handle all keep a constant on-screen size and
    // the line stays attached to the element at any zoom. transform-origin is
    // the group's bottom-centre — the point that touches the element.
    const rotateGroup = document.createElement("div");
    rotateGroup.style.cssText = `
      position: absolute;
      left: 50%;
      margin-left: -11px;
      top: -46px;
      width: 22px;
      height: 46px;
      pointer-events: none;
      transform: scale(calc(1 / var(--ce-preview-scale, 1)));
      transform-origin: bottom center;
    `;

    const rotateLine = document.createElement("div");
    rotateLine.style.cssText = `
      position: absolute;
      left: 10px;
      top: 22px;
      width: 2px;
      height: 24px;
      background: #007bff;
      pointer-events: none;
    `;

    const rotateHandle = document.createElement("div");
    rotateHandle.className = "rotate-handle";
    rotateHandle.title = "Drag to rotate (5° steps)";
    rotateHandle.style.cssText = `
      position: absolute;
      left: 0;
      top: 0;
      width: 22px;
      height: 22px;
      background: #fff;
      border: 2px solid #007bff;
      border-radius: 50%;
      cursor: grab;
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
      box-shadow: 0 1px 4px rgba(0,0,0,0.2);
    `;
    rotateHandle.innerHTML = `<span class="material-symbols-outlined" style="font-size:14px;color:#007bff;line-height:1;pointer-events:none;">rotate_right</span>`;

    rotateGroup.appendChild(rotateLine);
    rotateGroup.appendChild(rotateHandle);
    wrapper.appendChild(rotateGroup);
    attachRotateHandle(rotateHandle, element);
  }

  return wrapper;
}

// Helper function to update wrapper position
function updateWrapperPosition(element, wrapper) {
  if (!element || !wrapper) return;

  wrapper.style.left = element.offsetLeft - 3 + "px";
  wrapper.style.top = element.offsetTop - 3 + "px";
  wrapper.style.width = element.offsetWidth + 6 + "px";
  wrapper.style.height = element.offsetHeight + 6 + "px";

  const elementZIndex = getNumericZIndex(element);
  wrapper.style.zIndex = String(elementZIndex + 1);
}

// Helper function to remove the temporary wrapper element
export function removeGradientWrapper(element) {
  if (element && element._gradientWrapper) {
    element._gradientWrapper.remove();
    delete element._gradientWrapper;
  }

  // Clean up observer
  if (element && element._gradientWrapperObserver) {
    element._gradientWrapperObserver.disconnect();
    delete element._gradientWrapperObserver;
  }

  if (element && element._gradientWrapperParentObserver) {
    element._gradientWrapperParentObserver.disconnect();
    delete element._gradientWrapperParentObserver;
  }

  // Clean up drag event listeners
  if (element && element._gradientWrapperDragHandler) {
    element.removeEventListener("drag", element._gradientWrapperDragHandler);
    element.removeEventListener("dragend", element._gradientWrapperDragHandler);
    delete element._gradientWrapperDragHandler;
  }
}

export function hideResizeHandles() {
  document.querySelectorAll(".resize-handle").forEach((handle) => {
    handle.style.display = "none";
  });

  document.querySelectorAll(".drag-indicator").forEach((indicator) => {
    indicator.style.display = "none";
  });
}

export function hideElementToolbars() {
  document.querySelectorAll(".element-type-toolbar").forEach((toolbar) => {
    toolbar.classList.remove("d-flex");
    toolbar.classList.add("d-none");
  });
  updateTypeHeader("category", gettext("Type"));
  setToolbarGeneralVisibility("hidden");
  document.querySelectorAll(".slide-element").forEach((element) => {
    element.style.outline = "none";
    // Remove any gradient wrappers when hiding toolbars
    removeGradientWrapper(element);
  });

  clearTableCellEditIndicators();
}

/**
 * Clear table cell edit indicators from all tables
 */
function clearTableCellEditIndicators() {
  document.querySelectorAll("table").forEach((table) => {
    const allCells = table.querySelectorAll("th, td");
    allCells.forEach((cell) => {
      cell.style.outline = "";
      cell.contentEditable = "false";
    });
  });
}

/**
 * Reset highlight borders on the element toolbar buttons and clear table
 * cell edit indicators (used when an element is deleted/deselected).
 */
export function resetElementToolbarIndicators() {
  const elementBgColorBtn = document.querySelector(
    '#selected-element-toolbar button[title="Background Color"]',
  );
  if (elementBgColorBtn) elementBgColorBtn.style.border = "";

  const borderBtn = document.querySelector(
    '#selected-element-toolbar button[title="Border"]',
  );
  if (borderBtn) borderBtn.style.border = "";

  clearTableCellEditIndicators();
}

// --- Attach one listener to the dropdown so we only do it once.
const linkDropdown = document.getElementById("elementLinkDropdown");
if (linkDropdown) {
  linkDropdown.addEventListener("change", (e) => {
    // If there's a selected element, store its new link
    if (store.selectedElementData) {
      pushCurrentSlideState(); // optionally track undo
      const chosenIndex = parseInt(e.target.value, 10);
      if (!isNaN(chosenIndex)) {
        store.selectedElementData.goToSlideIndex = chosenIndex;
      } else {
        // e.g. if user chooses “Open page by clicking ..” (empty value), remove the index
        delete store.selectedElementData.goToSlideIndex;
      }
    }
  });
}

/**
 * Finalize the previously selected tiptap editor unless the user is merely
 * re-selecting the same textbox while it still holds an active text selection
 * (in which case we keep their selection intact).
 *
 * @returns {boolean} Whether the tiptap finalize was deliberately skipped.
 */
function finalizePreviousTiptapSelection(
  el,
  dataObj,
  previousElement,
  previousData,
) {
  if (previousData?.type !== "tiptap-textbox") return false;

  const selection = window.getSelection();
  const hasActiveTextSelection =
    !!selection && !selection.isCollapsed && selection.toString().length > 0;
  const isReselectingSameTiptap = previousData?.id === dataObj?.id;
  const shouldSkipTiptapFinalize =
    hasActiveTextSelection && isReselectingSameTiptap && previousElement === el;

  if (!shouldSkipTiptapFinalize) {
    getElementEditorFinalizer(previousData.type)?.(previousData.id);
  }

  return shouldSkipTiptapFinalize;
}

/**
 * Respect the selection-block flag to make elements unselectable from the
 * canvas/sidebar, but allow selection from the layers panel
 * (ignoreSelectionBlock = true). Shows a toast when blocking.
 *
 * @returns {boolean} Whether selection should be aborted.
 */
function isSelectionBlocked(dataObj, ignoreSelectionBlock) {
  if (ignoreSelectionBlock || !dataObj || !dataObj.isSelectionBlocked) {
    return false;
  }

  try {
    showToast(gettext("Selection is blocked for this element"), "Info");
  } catch (err) {
    console.warn("Failed to show toast:", err);
  }
  return true;
}

/** Toggle visibility of the lock-element button for the selected element. */
function updateLockElementButtonVisibility(dataObj) {
  const lockElementBtn = document.getElementById("lock-element-btn");
  if (!lockElementBtn) return;

  if (!dataObj.isLocked && queryParams.mode !== "template_editor") {
    lockElementBtn.classList.add("d-none");
  } else {
    lockElementBtn.classList.remove("d-none");
  }
}

/**
 * Exit edit mode for any contentEditable elements other than the one being
 * selected, preserving the active tiptap selection when finalize was skipped.
 */
function exitOtherContentEditables(
  el,
  previousElement,
  shouldSkipTiptapFinalize,
) {
  const activeEditableElements = document.querySelectorAll(
    '[contenteditable="true"]',
  );
  activeEditableElements.forEach((editableEl) => {
    if (
      shouldSkipTiptapFinalize &&
      previousElement &&
      previousElement.contains(editableEl)
    ) {
      return;
    }
    // Only exit edit mode if the new element being selected is not the same as or within the editable element
    if (!editableEl.contains(el) && editableEl !== el) {
      editableEl.blur();
      editableEl.contentEditable = false;
    }
  });
}

/** Reveal the resizer/drag overlays for the selected element, unless locked. */
function showSelectionOverlays(el, dataObj) {
  const resizeHandles = Array.isArray(el._resizeHandles)
    ? el._resizeHandles
    : el._resizeHandle
      ? [el._resizeHandle]
      : Array.from(el.querySelectorAll(".resize-handle"));
  const dragIndicator = el._dragIndicator;
  const hasInteractiveOverlays = resizeHandles.length || dragIndicator;
  if (!hasInteractiveOverlays) return;

  if (el._updateResizerPosition) {
    el._updateResizerPosition();
  }

  const shouldShowControls = !isElementLocked(dataObj) && !dataObj.isHidden;
  resizeHandles.forEach((handle) => {
    handle.style.display = shouldShowControls ? "block" : "none";
  });
  if (dragIndicator) {
    dragIndicator.style.display = shouldShowControls ? "flex" : "none";
  }
}

export function selectElement(
  el,
  dataObj,
  { ignoreSelectionBlock = false } = {},
) {
  const previousSelectedElement = store.selectedElement;
  const previousSelectedData = store.selectedElementData;

  const shouldSkipTiptapFinalize = finalizePreviousTiptapSelection(
    el,
    dataObj,
    previousSelectedElement,
    previousSelectedData,
  );

  if (isSelectionBlocked(dataObj, ignoreSelectionBlock)) {
    return;
  }

  // Collab: block selecting an element another user is editing; otherwise take
  // the lock. No-op when collab is not active.
  if (!acquireSelectionLock(dataObj)) {
    return;
  }

  updateLockElementButtonVisibility(dataObj);

  exitOtherContentEditables(
    el,
    previousSelectedElement,
    shouldSkipTiptapFinalize,
  );

  hideResizeHandles();
  // Make these globally accessible
  window.selectedElementForUpdate = { element: dataObj, container: el };
  store.selectedElement = el;
  store.selectedElementData = dataObj;

  // Update persist button state for the selected element
  updatePersistButtonForSelectedElement();

  // Update lock button state for the selected element
  updateLockButtonForSelectedElement();

  showSelectionOverlays(el, dataObj);

  // Reflect the selected element's current formatting on the toolbar buttons.
  applyFormattingButtonBorders(el, dataObj);

  // Deselect previous text, etc.
  clearPreviousSelectionArtifacts(el);

  // ### Show relevant toolbars
  showElementToolbarForType(el, dataObj);

  // ### Setup the Link Dropdown (instead of the "Change Link" button):
  populateLinkDropdown(dataObj);
}

/** Reveal a toolbar by toggling its Bootstrap d-none/d-flex classes. */
function revealToolbar(selector) {
  document.querySelector(selector)?.classList.replace("d-none", "d-flex");
}

/** Apply the standard selection outline and gradient wrapper to an element. */
function applySelectionOutline(el) {
  el.style.outline = "3px dashed blue";
  createGradientWrapper(el);
}

/**
 * Per-type toolbar handlers. Each entry supplies the type-header icon/label and
 * an optional `setup(el, dataObj)` for revealing the type-specific toolbar and
 * wiring any extras. The shared sequence (hide toolbars, make general toolbar
 * visible, set header, apply outline) lives in showElementToolbarForType.
 */
const ELEMENT_TOOLBAR_HANDLERS = {
  image: {
    icon: "image",
    label: () => gettext("Image"),
    setup: (el, dataObj) => {
      revealToolbar(".image-toolbar");
      getElementToolbarSetup(dataObj.type)?.(dataObj);
    },
  },
  textbox: {
    icon: "text_fields",
    label: () => gettext("Text"),
  },
  "tiptap-textbox": {
    icon: "text_fields",
    label: () => gettext("Text"),
    setup: (el, dataObj) => {
      const tiptapToolbar = document.querySelector(".tiptap-toolbar");
      tiptapToolbar?.classList.replace("d-none", "d-flex");
      tiptapToolbar?.classList.remove("disabled");
      getElementToolbarSetup(dataObj.type)?.(dataObj);
    },
  },
  video: {
    icon: "videocam",
    label: () => gettext("Video"),
    setup: (el, dataObj) => {
      revealToolbar(".video-toolbar");
      setupMuteButtons();
      getElementToolbarSetup(dataObj.type)?.(dataObj);
    },
  },
  iframe: {
    icon: "extension",
    label: () => gettext("Integrations & Widgets"),
    setup: (el, dataObj) => {
      revealToolbar(".dynamic-content-toolbar");
      const changeDynamicBtn = document.getElementById(
        "change-dynamic-content-btn",
      );
      if (changeDynamicBtn) {
        changeDynamicBtn.textContent = dataObj.integrationName
          ? `${gettext("Change")} ${dataObj.integrationName} ${gettext("Settings")}`
          : gettext("Change Integrations & Widgets");
      }
    },
  },
  "embed-website": {
    icon: "language",
    label: () => gettext("Website"),
    setup: (el, dataObj) => {
      const changeWebsiteInput = document.getElementById(
        "change-website-input",
      );
      if (changeWebsiteInput) {
        changeWebsiteInput.value = dataObj.url || "";
      }
      revealToolbar(".website-toolbar");
      applyEmbedWebsiteAudioState(el, dataObj);
    },
  },
  shape: {
    icon: "interests",
    label: () => gettext("Shape"),
    setup: (el, dataObj) => {
      const shapeToolbar = document.querySelector(".shape-element-toolbar");
      if (shapeToolbar) {
        shapeToolbar.classList.replace("d-none", "d-flex");
        setupShapeToolbar(shapeToolbar, dataObj);
      }
    },
  },
  mask: {
    icon: "comedy_mask",
    label: () => gettext("Mask"),
    setup: (el, dataObj) => {
      revealToolbar(".mask-element-toolbar");
      getElementToolbarSetup(dataObj.type)?.(dataObj);
    },
  },
  box: {
    icon: "crop_din",
    label: () => gettext("Box"),
    setup: () => revealToolbar(".box-element-toolbar"),
  },
  html: {
    icon: "code",
    label: () => gettext("HTML"),
    setup: (el, dataObj) => {
      revealToolbar(".html-element-toolbar");
      document.dispatchEvent(
        new CustomEvent("html-element-selected", { detail: dataObj }),
      );
    },
  },
  table: {
    icon: "table",
    label: () => gettext("Table"),
    setup: (el, dataObj) => {
      const tableToolbar = document.getElementById("table-toolbar");
      if (tableToolbar) {
        tableToolbar.style.display = "flex";
        tableToolbar.classList.remove("d-none");
        tableToolbar.classList.add("d-flex");
        getElementToolbarSetup(dataObj.type)?.(dataObj);
      }
    },
  },
  placeholder: {
    icon: "crop_free",
    label: () => gettext("Placeholder"),
    setup: () => revealToolbar(".placeholder-toolbar"),
  },
  qrcode: {
    icon: "qr_code",
    label: () => gettext("QR Code"),
    setup: (el, dataObj) => {
      revealToolbar(".qrcode-toolbar");
      populateQrcodeToolbar(dataObj);
    },
  },
};

/**
 * Show and populate the toolbar that matches the selected element's type, and
 * apply the standard selection outline / gradient wrapper. Type-specific
 * behavior is declared in ELEMENT_TOOLBAR_HANDLERS.
 */
function showElementToolbarForType(el, dataObj) {
  const handler = ELEMENT_TOOLBAR_HANDLERS[dataObj.type];
  if (!handler) return;

  hideElementToolbars();
  setToolbarGeneralVisibility("visible");
  updateTypeHeader(handler.icon, handler.label());
  handler.setup?.(el, dataObj);
  // Skip the on-canvas outline/gradient chrome for hidden elements; it would
  // otherwise float over the invisible element (see showSelectionOverlays).
  if (!dataObj.isHidden) applySelectionOutline(el);
}

/**
 * Reflect the selected element's current formatting (background, border,
 * border-radius, box-shadow) on the corresponding toolbar buttons' borders.
 */
function applyFormattingButtonBorders(el, dataObj) {
  // ### Initialize values for the general element formatting
  const elementBgColorBtn = document.getElementById(
    "selected-element-background-color",
  );
  if (elementBgColorBtn) {
    if (el.style.backgroundColor) {
      elementBgColorBtn.style.border = "5px solid " + el.style.backgroundColor;
    } else {
      elementBgColorBtn.style.removeProperty("border");
    }
  }

  const borderBtn = document.getElementById("selected-element-border");
  if (borderBtn) {
    if (dataObj.border && typeof dataObj.border === "string") {
      let parts = dataObj.border.split(" ");
      borderBtn.style.border = "5px solid " + (parts[2] || "");
    } else {
      borderBtn.style.border = "";
    }
  }

  const borderRadiusBtn = document.getElementById(
    "selected-element-border-radius",
  );
  if (borderRadiusBtn) {
    if (dataObj.borderRadius) {
      borderRadiusBtn.style.border = "3px solid #007bff";
    } else {
      borderRadiusBtn.style.border = "";
    }
  }

  const boxShadowBtn = document.getElementById("selected-element-boxshadow");
  if (boxShadowBtn) {
    if (dataObj.boxShadowData) {
      boxShadowBtn.style.border = `3px solid ${dataObj.boxShadowData.color}`;
    } else if (dataObj.boxShadow) {
      // Legacy support
      boxShadowBtn.style.border = "5px solid " + dataObj.boxShadow;
    } else {
      boxShadowBtn.style.border = "";
    }
  }
}

/**
 * Clean up visual artifacts (contentEditable state, table cell indicators,
 * gradient wrapper, outline, text selection) left on the previously selected
 * element before the new one takes over.
 */
function clearPreviousSelectionArtifacts(el) {
  if (store.selectedElement && store.selectedElement !== el) {
    const prevTextEl = store.selectedElement.querySelector(".text-content");
    if (prevTextEl && prevTextEl.isContentEditable) {
      prevTextEl.contentEditable = "false";
      prevTextEl.blur();
    }

    // Clear table cell edit indicators if previous element was a table
    if (
      store.selectedElementData &&
      store.selectedElementData.type === "table"
    ) {
      const prevTable = store.selectedElement.querySelector("table");
      if (prevTable) {
        const allCells = prevTable.querySelectorAll("th, td");
        allCells.forEach((cell) => {
          cell.style.outline = "";
          cell.contentEditable = "false";
        });
      }
    }

    // Remove gradient wrapper from previously selected element
    removeGradientWrapper(store.selectedElement);

    store.selectedElement.style.outline = "none";
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
    }
  }
}

/**
 * Sync the shape toolbar controls (fill/outline colors, shape-type buttons,
 * fit mode, stroke width, and alignment radios) with the selected shape.
 */
function setupShapeToolbar(shapeToolbar, dataObj) {
  // --- Update fill button border to current fill.
  const fillBtn = shapeToolbar.querySelector(
    'button[title="Change Fill Color"]',
  );
  if (fillBtn) {
    fillBtn.style.border = `3px solid ${dataObj.fill}`;
  }

  // --- Update outline button border.
  const outlineBtn = shapeToolbar.querySelector(
    'button[title="Change Outline Color"]',
  );
  if (outlineBtn) {
    outlineBtn.style.border = `3px solid ${dataObj.stroke}`;
  }

  // --- Update shape type buttons active state.
  shapeToolbar.querySelectorAll(".shape-type-btn").forEach((btn) => {
    if (btn.title === dataObj.shape) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });

  // --- Update fit mode radio group.
  shapeToolbar
    .querySelectorAll('input[name="fitModeRadio"]')
    .forEach((radio) => {
      if (radio.value === dataObj.fitMode) {
        radio.checked = true;
        radio.parentElement.classList.add("active");
      } else {
        radio.checked = false;
        radio.parentElement.classList.remove("active");
      }
    });

  // --- Update stroke width input.
  // (Assuming you've added an <input type="range" class="stroke-width-input" ...> control.)
  const strokeWidthInput = shapeToolbar.querySelector(
    "input.stroke-width-input",
  );
  if (strokeWidthInput) {
    strokeWidthInput.value = dataObj.strokeWidth;
  }

  // --- Update horizontal alignment controls.
  shapeToolbar
    .querySelectorAll('input[name="hAlignRadio"]')
    .forEach((radio) => {
      if (radio.value === dataObj.alignment.h) {
        radio.checked = true;
        radio.parentElement.classList.add("active");
      } else {
        radio.checked = false;
        radio.parentElement.classList.remove("active");
      }
    });

  // --- Update vertical alignment controls.
  shapeToolbar
    .querySelectorAll('input[name="vAlignRadio"]')
    .forEach((radio) => {
      if (radio.value === dataObj.alignment.v) {
        radio.checked = true;
        radio.parentElement.classList.add("active");
      } else {
        radio.checked = false;
        radio.parentElement.classList.remove("active");
      }
    });
}

/**
 * Reflect the embed-website element's muted state on the volume radios and, if
 * present, apply it to the live webview immediately.
 */
function applyEmbedWebsiteAudioState(el, dataObj) {
  // Initialize website volume radio buttons to reflect element state
  try {
    const muted = typeof dataObj.muted !== "undefined" ? dataObj.muted : true;
    const radioButtons = document.querySelectorAll(
      'input[name="websiteVolume"]',
    );
    if (radioButtons && radioButtons.length) {
      radioButtons.forEach((radio) => {
        const shouldBeChecked = radio.value === (muted ? "true" : "false");
        radio.checked = shouldBeChecked;
        if (radio.parentElement) {
          radio.parentElement.classList.toggle("active", shouldBeChecked);
        }
      });
    }

    // If the element contains a webview, try to apply the muted state immediately
    const webviewEl = el.querySelector && el.querySelector("webview");
    if (webviewEl) {
      const shouldMute = queryParams.mode === "edit" || muted;
      if (typeof webviewEl.setAudioMuted === "function") {
        try {
          webviewEl.setAudioMuted(shouldMute);
        } catch {
          // ignore failures
        }
      } else {
        try {
          if (shouldMute) webviewEl.setAttribute("muted", "");
          else webviewEl.removeAttribute("muted");
        } catch {
          // ignore
        }
      }
    }
  } catch (err) {
    console.warn("Non-fatal: failed to set up element toolbar:", err);
  }
}

/**
 * Populate the QR code toolbar inputs (URL, colors, size, margin) from the
 * element data and run the element-specific toolbar setup.
 */
function populateQrcodeToolbar(dataObj) {
  // Update the toolbar inputs with current values
  const urlInput = document.getElementById("qrcode-url-input");
  const darkColorInput = document.getElementById("qrcode-dark-color");
  const lightColorInput = document.getElementById("qrcode-light-color");
  const sizeSelect = document.getElementById("qrcode-size-select");
  const marginSelect = document.getElementById("qrcode-margin-select");

  if (urlInput) urlInput.value = dataObj.content || "";
  if (darkColorInput)
    darkColorInput.value = dataObj.qrOptions?.color?.dark || "#000000";
  if (lightColorInput)
    lightColorInput.value = dataObj.qrOptions?.color?.light || "#ffffff";
  if (sizeSelect) sizeSelect.value = dataObj.qrOptions?.width || "300";
  if (marginSelect) marginSelect.value = dataObj.qrOptions?.margin || "2";

  // Also update the visible toolbar controls (button borders, dataset) via the element-specific setup
  try {
    getElementToolbarSetup(dataObj.type)?.(dataObj);
  } catch (err) {
    console.warn("Non-fatal: failed to set up QR code toolbar:", err);
  }
}

/**
 * Rebuild the "go to slide" link dropdown from the current slides and select
 * the element's configured target. The dropdown is kept hidden/disabled here.
 */
function populateLinkDropdown(dataObj) {
  if (linkDropdown) {
    // Clear existing options except “Open page by clicking ..”
    linkDropdown
      .querySelectorAll("option:not([value=''])")
      .forEach((opt) => opt.remove());

    // Populate with slides from store
    const noLinkOpt = document.createElement("option");
    noLinkOpt.value = "Open page by clicking .."; // numeric index
    noLinkOpt.textContent = gettext("Open page by clicking ..");
    linkDropdown.appendChild(noLinkOpt);

    store.slides.forEach((slide, index) => {
      const opt = document.createElement("option");
      opt.value = index; // numeric index
      opt.textContent = `${index + 1}: ${slide.name}`;
      linkDropdown.appendChild(opt);
    });

    // If the element has a goToSlideIndex, select it
    if (typeof dataObj.goToSlideIndex === "number") {
      linkDropdown.value = dataObj.goToSlideIndex;
    } else {
      // If Open page by clicking .., ensure “Open page by clicking ..” (empty) is selected
      linkDropdown.value = "Open page by clicking ..";
    }

    // Show/hide or enable/disable based on slideshowMode
    linkDropdown.style.display = "none";
    linkDropdown.disabled = true;
  }
}

export function deselectElement() {
  if (store.selectedElement || store.selectedElementData) {
    // Let the element's own editor finalize cleanly (tiptap: setEditable(false)
    // + commit content) rather than only force-clearing contentEditable on the
    // DOM below, which leaves the editor's internal editable state out of sync.
    // Mirrors the finalize the "select a different element" path already runs;
    // no-op when not editing or for element types without an editor.
    const previousData = store.selectedElementData;
    if (previousData) {
      getElementEditorFinalizer(previousData.type)?.(previousData.id);
    }

    // Exit edit mode for any currently contentEditable elements before deselecting
    const activeEditableElements = document.querySelectorAll(
      '[contenteditable="true"]',
    );
    activeEditableElements.forEach((editableEl) => {
      editableEl.blur();
      editableEl.contentEditable = false;
    });

    // Clear selection from store
    store.selectedElement = null;
    store.selectedElementData = null;
    window.selectedElementForUpdate = null;

    // Collab: release this client's element lock (no-op when collab off).
    releaseLock();

    // Hide resize handles and toolbars
    hideResizeHandles();
    hideElementToolbars();

    // Remove any gradient wrappers
    document
      .querySelectorAll(".gradient-border-wrapper")
      .forEach((node) => node.remove());
  }
}
