// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Status bar utility for showing information at the bottom of the content engine
 */

import { queryParams } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import {
  GRID_CONFIG,
  onGridDimensionsChange,
  getCommonDivisors,
  updateSnapStepCSS,
} from "../config/gridConfig.js";
import { store } from "../core/slideStore.js";
import { createToggleButton, createCoherentDropdown, createDropdown } from "./domUtils.js";

let statusBar = null;
let unsubscribeGridChange = null;
let snapControlsContainer = null;
let snapDropdownContainer = null;
let snapModeToggle = null;
let gridYDropdown = null;

// Snap unit tracking – must match the initial UI default ("Pixels" → "cells")
let activeSnapUnit = "cells";

// Zoom state
let currentZoomMode = "fit"; // 'fit' or 'zoom'
let currentZoomLevel = 100; // percentage
let zoomChangeCallbacks = [];

/**
 * Register a callback to be called when zoom changes
 */
export function onZoomChange(callback) {
  zoomChangeCallbacks.push(callback);
}

/**
 * Notify all callbacks about zoom change
 */
function notifyZoomChange(mode, level) {
  zoomChangeCallbacks.forEach((callback) => {
    callback(mode, level);
  });
}

/**
 * Create or get the status bar element
 */
function createStatusBar() {
  if (!statusBar) {
    statusBar = document.createElement("div");
    statusBar.className = "content-engine-status-bar";

    ensureGridSizeSubscription();

    const leftSection = document.createElement("div");
    leftSection.className = "status-bar-left";

    const rightSection = document.createElement("div");
    rightSection.className = "status-bar-right";

    createSnapControls(leftSection);
    createZoomControls(rightSection);

    statusBar.appendChild(leftSection);
    statusBar.appendChild(rightSection);
  }

  // Ensure preview area is wrapped so the status bar can sit below it
  const slideCanvas = document.querySelector(".slide-canvas");
  if (slideCanvas) {
    // Look for an existing preview-column wrapper
    let previewColumn = slideCanvas.querySelector(".preview-column");
    const previewContainer = slideCanvas.querySelector(".preview-container");

    if (!previewColumn) {
      // Create a column wrapper that stacks the preview and status bar
      previewColumn = document.createElement("div");
      previewColumn.className = "preview-column";
      // Move preview-container into the new column if present
      if (previewContainer) {
        slideCanvas.insertBefore(previewColumn, previewContainer);
        previewColumn.appendChild(previewContainer);
      } else {
        slideCanvas.appendChild(previewColumn);
      }
    }

    // Append status bar to the preview column so it fills the width
    if (previewColumn && !previewColumn.contains(statusBar)) {
      previewColumn.appendChild(statusBar);
    }
  } else {
    // Fallback: append directly to body
    if (document.body && !document.body.contains(statusBar)) {
      document.body.appendChild(statusBar);
    }
  }

  return statusBar;
}

function ensureGridSizeSubscription() {
  if (unsubscribeGridChange) {
    return;
  }
  unsubscribeGridChange = onGridDimensionsChange(({ columns, rows }) => {
    updateSnapAmountOptions(columns, rows);
    updateSnapControlsUI();
  });
}

function createSnapControls(rightSection) {
  if (
    queryParams.mode !== "edit" &&
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates"
  ) {
    return;
  }

  snapControlsContainer = document.createElement("div");
  snapControlsContainer.className = "snap-controls";

  const snapLabel = document.createElement("span");
  snapLabel.textContent = `${gettext("Snap to")}:`;
  snapLabel.classList.add("fw-semibold", "text-dark-gray");

  // Snap toggle button (on/off)
  const snapToggle = createToggleButton(
    {
      label: gettext("Free movement"),
      fn: () => {
        toggleSnapEnabled();
        if (snapModeToggle) snapModeToggle.setDisabledState(true);
        if (gridYDropdown) gridYDropdown.setDisabledState(true);
        snapLabel.classList.add("text-dark-gray");
      },
    },
    {
      label: gettext("Snapping"),
      fn: () => {
        toggleSnapEnabled();
        if (snapModeToggle) snapModeToggle.setDisabledState(false);
        if (gridYDropdown) gridYDropdown.setDisabledState(false);
        snapLabel.classList.remove("text-dark-gray");
      },
    },
  );

  snapDropdownContainer = document.createElement("div");
  snapDropdownContainer.className = "snap-dropdown-container";

  snapControlsContainer.appendChild(snapToggle.container);

  const snapOptionsContainer = document.createElement("div");
  snapOptionsContainer.classList.add("snap-options-container");
  snapOptionsContainer.appendChild(snapLabel);
  snapOptionsContainer.appendChild(snapDropdownContainer);
  snapControlsContainer.appendChild(snapOptionsContainer);

  // Show grid lines checkbox
  const showGridLabel = document.createElement("label");
  showGridLabel.className = "snap-show-grid-label";

  const showGridCheckbox = document.createElement("input");
  showGridCheckbox.type = "checkbox";
  showGridCheckbox.className = "snap-show-grid-checkbox";
  showGridCheckbox.checked = store.showGrid === true;
  showGridCheckbox.addEventListener("change", () => {
    store.showGrid = showGridCheckbox.checked;
    const gridContainer = document.querySelector(".zoom-wrapper .grid-container");
    if (gridContainer) {
      gridContainer.classList.toggle("show-grid", store.showGrid);
    }
  });

  showGridLabel.appendChild(showGridCheckbox);
  showGridLabel.appendChild(document.createTextNode(gettext("Show grid")));
  snapControlsContainer.appendChild(showGridLabel);

  rightSection.appendChild(snapControlsContainer);
  updateSnapAmountOptions();
  updateSnapControlsUI();
}

function updateSnapAmountOptions(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
  settings = getCurrentSnapSettings(),
) {
  if (!snapDropdownContainer) {
    return;
  }

  const isDivision = settings.unit === "division";
  const isDisabled = settings.snapEnabled === false;

  // Reorder Toggle Options so active mode appears first (shown as selected)
  const pixelsOption = { name: gettext("Pixels"), value: "pixels" };
  const gridOption = { name: gettext("Grid"), value: "grid" };
  const toggleOptions = isDivision
    ? [gridOption, pixelsOption]
    : [pixelsOption, gridOption];

  // Clear container
  snapDropdownContainer.innerHTML = "";
  gridYDropdown = null;

  if (isDivision) {
    // Grid mode: [Pixels/Grid toggle] [X input] [Y input] as one pill
    const amountX = settings.amountX || 4;
    const amountY = settings.amountY || 4;

    const coherentContainer = document.createElement("div");
    coherentContainer.className = "os-dropdown-coherent";

    const modeDropdown = createDropdown({
      options: toggleOptions,
      onUpdate: (_name, value) => {
        if (value === "grid") {
          activeSnapUnit = "division";
          setSnapSettings({ unit: "division" });
        } else {
          activeSnapUnit = "cells";
          setSnapSettings({ unit: "cells" });
        }
      },
      position: { row: "top", column: "center" },
      isDisabled,
    });

    const makeGridInput = (initialValue, onCommit) => {
      const input = document.createElement("input");
      input.type = "number";
      input.className = "snap-grid-input";
      input.value = initialValue;
      input.min = "1";
      input.disabled = isDisabled;
      input.addEventListener("change", () => {
        const val = sanitizeSnapAmount(input.value);
        input.value = val;
        onCommit(val);
      });
      return input;
    };

    const xInput = makeGridInput(amountX, (val) =>
      setSnapSettings({ unit: "division", amountX: val }),
    );
    const yInput = makeGridInput(amountY, (val) =>
      setSnapSettings({ unit: "division", amountY: val }),
    );

    const axisSeparator = document.createElement("span");
    axisSeparator.className = "snap-grid-axis-separator material-symbols-outlined";
    axisSeparator.textContent = "close";

    coherentContainer.appendChild(modeDropdown.element);
    coherentContainer.appendChild(xInput);
    coherentContainer.appendChild(axisSeparator);
    coherentContainer.appendChild(yInput);

    snapModeToggle = {
      container: coherentContainer,
      setDisabledState: (disabled) => {
        modeDropdown.setDisabledState(disabled);
        xInput.disabled = disabled;
        yInput.disabled = disabled;
      },
    };

    snapDropdownContainer.appendChild(coherentContainer);
  } else {
    // Pixels mode: [Pixels/Grid toggle] [amount dropdown]
    let optionValues = getCommonDivisors(columns, rows);
    if (!optionValues.length) optionValues = [1];

    const dropdownOptions = optionValues.map((val) => ({
      name: val.toString(),
      value: val.toString(),
      default: val === settings.amount,
    }));

    snapModeToggle = createCoherentDropdown(
      {
        type: "reg",
        options: toggleOptions,
        onUpdate: (_name, value) => {
          if (value === "grid") {
            activeSnapUnit = "division";
            setSnapSettings({ unit: "division" });
          } else {
            activeSnapUnit = "cells";
            setSnapSettings({ unit: "cells" });
          }
        },
        position: { row: "top", column: "center" },
      },
      {
        type: "alt",
        displayMode: "reg",
        options: dropdownOptions,
        onUpdate: (_name, value) => {
          const sanitizedValue = sanitizeSnapAmount(value);
          setSnapSettings({ unit: "cells", amount: sanitizedValue });
        },
        position: { row: "top", column: "center" },
      },
      isDisabled,
    );

    snapDropdownContainer.appendChild(snapModeToggle.container);
  }
}

function normalizeSnapAmount(
  unit,
  amount,
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
) {
  const sanitized = sanitizeSnapAmount(amount);

  if (unit === "cells") {
    const divisors = getCommonDivisors(columns, rows);
    if (!divisors.length) {
      return 1;
    }
    return divisors.includes(sanitized) ? sanitized : divisors[0];
  }

  if (unit === "division") {
    const divisors = getCommonDivisors(columns, rows);
    if (!divisors.length) {
      return sanitized;
    }
    if (divisors.includes(sanitized)) {
      return sanitized;
    }
    return divisors.reduce((closest, value) => {
      if (Math.abs(value - sanitized) < Math.abs(closest - sanitized)) {
        return value;
      }
      return closest;
    }, divisors[0]);
  }

  return sanitized;
}

function getGridSignature(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
) {
  return `${Math.round(columns)}x${Math.round(rows)}`;
}


function sanitizeSnapAmount(value) {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return parsed;
}

function toggleSnapEnabled() {
  if (!store.dragSnapSettings) {
    getCurrentSnapSettings();
  }

  const wasEnabled = store.dragSnapSettings.snapEnabled !== false;

  if (wasEnabled) {
    // Turning snap OFF - save current settings and set to 1 cell
    store.dragSnapSettings.savedUnit = store.dragSnapSettings.unit;
    store.dragSnapSettings.savedAmount = store.dragSnapSettings.amount;
    store.dragSnapSettings.savedAmountX = store.dragSnapSettings.amountX;
    store.dragSnapSettings.savedAmountY = store.dragSnapSettings.amountY;
    store.dragSnapSettings.snapEnabled = false;
    store.dragSnapSettings.unit = "cells";
    store.dragSnapSettings.amount = 1;
  } else {
    // Turning snap ON - restore previous settings
    store.dragSnapSettings.snapEnabled = true;
    if (store.dragSnapSettings.savedUnit) {
      store.dragSnapSettings.unit = store.dragSnapSettings.savedUnit;
    }
    if (store.dragSnapSettings.savedAmount) {
      store.dragSnapSettings.amount = store.dragSnapSettings.savedAmount;
    }
    if (store.dragSnapSettings.savedAmountX) {
      store.dragSnapSettings.amountX = store.dragSnapSettings.savedAmountX;
    }
    if (store.dragSnapSettings.savedAmountY) {
      store.dragSnapSettings.amountY = store.dragSnapSettings.savedAmountY;
    }
  }

  updateSnapStepCSS();
  updateSnapControlsUI();
}

function getCurrentSnapSettings() {
  const columns = GRID_CONFIG.COLUMNS;
  const rows = GRID_CONFIG.ROWS;

  // Calculate default snap amount (closest valid divisor to 20)
  const targetDefault = 20;
  const divisors = getCommonDivisors(columns, rows);
  let defaultSnap = 1;
  if (divisors.length > 0) {
    defaultSnap = divisors.reduce((prev, curr) => {
      return Math.abs(curr - targetDefault) < Math.abs(prev - targetDefault)
        ? curr
        : prev;
    });
  }

  const defaults = { unit: "cells", amount: defaultSnap, snapEnabled: true };
  const signature = getGridSignature(columns, rows);

  if (!store.dragSnapSettings) {
    store.dragSnapSettings = {
      unit: defaults.unit,
      amount: defaultSnap,
      isAuto: true,
      snapEnabled: true,
      appliedGridSignature: signature,
    };
  } else if (
    store.dragSnapSettings.unit === "cells" &&
    store.dragSnapSettings.isAuto !== false &&
    store.dragSnapSettings.appliedGridSignature !== signature
  ) {
    store.dragSnapSettings = {
      ...store.dragSnapSettings,
      amount: defaultSnap,
      isAuto: true,
      appliedGridSignature: signature,
    };
  }

  if (store.dragSnapSettings.snapEnabled === false) {
    const fallbackUnit =
      store.dragSnapSettings.savedUnit ||
      store.dragSnapSettings.unit ||
      defaults.unit;
    const fallbackAmount =
      store.dragSnapSettings.savedAmount ||
      store.dragSnapSettings.amount ||
      defaults.amount;
    return {
      unit: fallbackUnit,
      amount: sanitizeSnapAmount(fallbackAmount),
      amountX: store.dragSnapSettings.savedAmountX || store.dragSnapSettings.amountX,
      amountY: store.dragSnapSettings.savedAmountY || store.dragSnapSettings.amountY,
      snapEnabled: false,
    };
  }

  return {
    unit: store.dragSnapSettings.unit || defaults.unit,
    amount: sanitizeSnapAmount(store.dragSnapSettings.amount),
    amountX: store.dragSnapSettings.amountX,
    amountY: store.dragSnapSettings.amountY,
    snapEnabled: true,
  };
}

function setSnapSettings(partial = {}) {
  const current = getCurrentSnapSettings();
  const next = {
    ...current,
    ...partial,
  };

  if (next.unit === "cells") {
    const rawAmount = Object.prototype.hasOwnProperty.call(partial, "amount")
      ? partial.amount
      : current.amount;
    next.amount = normalizeSnapAmount(next.unit, rawAmount);
  }

  if (next.unit === "division") {
    const targetDefault = 4;
    const rawX = Object.prototype.hasOwnProperty.call(partial, "amountX")
      ? partial.amountX
      : (current.amountX || targetDefault);
    next.amountX = sanitizeSnapAmount(rawX);

    const rawY = Object.prototype.hasOwnProperty.call(partial, "amountY")
      ? partial.amountY
      : (current.amountY || targetDefault);
    next.amountY = sanitizeSnapAmount(rawY);
  }

  next.isAuto = false;
  next.appliedGridSignature = getGridSignature();

  // Preserve snapEnabled state and saved values
  if (store.dragSnapSettings) {
    next.snapEnabled = store.dragSnapSettings.snapEnabled;
    next.savedUnit = store.dragSnapSettings.savedUnit;
    next.savedAmount = store.dragSnapSettings.savedAmount;
    next.savedAmountX = store.dragSnapSettings.savedAmountX;
    next.savedAmountY = store.dragSnapSettings.savedAmountY;
  }

  store.dragSnapSettings = next;

  updateSnapStepCSS();
  updateSnapAmountOptions(GRID_CONFIG.COLUMNS, GRID_CONFIG.ROWS, next);
  updateSnapControlsUI();
}

export function updateSnapControlsUI() {
  if (!snapControlsContainer) {
    return;
  }

  const snapEnabled = store.dragSnapSettings?.snapEnabled !== false;

  // Update toggle button appearance
  const toggleButton = snapControlsContainer.querySelector(
    ".snap-toggle-button",
  );
  const toggleIcon = toggleButton?.querySelector(".material-symbols-outlined");
  if (toggleButton) {
    toggleButton.style.background = snapEnabled
      ? "var(--bs-primary)"
      : "var(--bs-darker-gray)";
    toggleButton.title = snapEnabled
      ? gettext("Snap: On")
      : gettext("Snap: Off");
    if (toggleIcon) {
      toggleIcon.textContent = snapEnabled ? "grid_on" : "grid_off";
    }
  }

  // Disable/enable other controls based on snap state
  const modeToggle = snapControlsContainer.querySelector(".snap-mode-toggle");
  const amountGroup = snapControlsContainer.querySelector(".snap-amount-group");

  if (modeToggle) {
    modeToggle.style.opacity = snapEnabled ? "1" : "0.5";
    modeToggle.style.pointerEvents = snapEnabled ? "" : "none";
  }
  if (amountGroup) {
    amountGroup.style.opacity = snapEnabled ? "1" : "0.5";
    amountGroup.style.pointerEvents = snapEnabled ? "" : "none";
  }

  if (gridYDropdown) {
    gridYDropdown.setDisabledState(!snapEnabled);
  }

  const showGridLabel = snapControlsContainer.querySelector(".snap-show-grid-label");
  const showGridCheckbox = snapControlsContainer.querySelector(".snap-show-grid-checkbox");
  if (showGridLabel) {
    showGridLabel.style.opacity = snapEnabled ? "1" : "0.5";
    showGridLabel.style.pointerEvents = snapEnabled ? "" : "none";
  }
  if (!snapEnabled && showGridCheckbox?.checked) {
    showGridCheckbox.checked = false;
    store.showGrid = false;
    const gridContainer = document.querySelector(".zoom-wrapper .grid-container");
    if (gridContainer) gridContainer.classList.remove("show-grid");
  }
}

/**
 * Show the status bar with optional animation
 */
export function showStatusBar() {
  const bar = createStatusBar();
  bar.classList.add("show");
}

/**
 * Hide the status bar
 */
export function hideStatusBar() {
  if (statusBar) {
    statusBar.classList.remove("show");
  }
}

/**
 * Add content to the right section of the status bar
 * @param {HTMLElement} element - Element to add to the right section
 */
export function addToRightSection(element) {
  createStatusBar();
  const rightSection = statusBar.querySelector(".status-bar-right");
  if (rightSection) {
    rightSection.appendChild(element);
  }
}

/**
 * Create zoom controls for the status bar
 */
function createZoomControls(rightSection) {
  // Only show zoom controls in edit modes
  if (
    queryParams.mode !== "edit" &&
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates"
  ) {
    return;
  }

  // Create main container to keep layout stable
  const zoomControlsContainer = document.createElement("div");
  zoomControlsContainer.className = "zoom-controls-container";
  zoomControlsContainer.style.cssText = `
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--bs-darkest-gray);
    font-size: 11px;
    user-select: none;
  `;

  // Zoom slider container (initially hidden, positioned first)
  const zoomSliderContainer = document.createElement("div");
  zoomSliderContainer.className = "zoom-slider-container";
  zoomSliderContainer.style.cssText = `
    display: none;
    align-items: center;
    gap: 6px;
    color: var(--bs-darkest-gray);
    font-size: 11px;
    min-width: 120px;
  `;

  const zoomSlider = document.createElement("input");
  zoomSlider.type = "range";
  zoomSlider.min = "25";
  zoomSlider.max = "400";
  zoomSlider.value = "100";
  zoomSlider.style.cssText = `
    width: 70px;
    height: 4px;
    background: var(--bs-dark-gray);
    outline: none;
    border-radius: 2px;
    cursor: pointer;
  `;

  const zoomLabel = document.createElement("span");
  zoomLabel.textContent = "100%";
  zoomLabel.style.cssText = `
    min-width: 35px;
    text-align: center;
    font-weight: 500;
    color: var(--bs-darkest-gray);
    padding: 2px 6px;
    border-radius: 3px;
  `;

  // Zoom mode toggle buttons
  /** @type {(zoomMode: "fit" | "zoom", display: string, fn: (element: HTMLElement), notify: {mode: "fit" | "zoom",level: number })} */
  const zoomSwitcher = (zoomMode, display, fn, notify) =>
    function () {
      if (currentZoomMode !== zoomMode) {
        currentZoomMode = zoomMode;

        const rightContainer = document.getElementById(
          "right-content-container",
        );
        if (rightContainer) {
          fn(rightContainer);
        }

        zoomSliderContainer.style.display = display;
        notifyZoomChange(notify.mode, notify.level);
      }
    };
  const zoomModeToggle = createToggleButton(
    {
      label: "Fit",
      fn: zoomSwitcher(
        "fit",
        "none",
        (element) => element.classList.remove("resize-for-zoom"),
        {
          mode: "fit",
          level: 100,
        },
      ),
    },
    {
      label: "Zoom",
      fn: zoomSwitcher(
        "zoom",
        "flex",
        (element) => element.classList.add("resize-for-zoom"),
        { mode: "zoom", level: currentZoomLevel },
      ),
    },
    true,
    true,
  );

  zoomSlider.addEventListener("input", (e) => {
    currentZoomLevel = parseInt(e.target.value);
    zoomLabel.textContent = currentZoomLevel + "%";
    if (currentZoomMode === "zoom") {
      notifyZoomChange("zoom", currentZoomLevel);
    }
  });

  // Add mouse wheel support for the zoom slider
  zoomSlider.addEventListener("wheel", (e) => {
    e.preventDefault(); // Prevent page scrolling

    const step = 10; // 10% increments
    const delta = e.deltaY > 0 ? -step : step; // Invert for natural scrolling
    const newValue = Math.max(25, Math.min(400, currentZoomLevel + delta));

    currentZoomLevel = newValue;
    zoomSlider.value = newValue.toString();
    zoomLabel.textContent = newValue + "%";

    if (currentZoomMode === "zoom") {
      notifyZoomChange("zoom", currentZoomLevel);
    }
  });

  // Add elements to containers - slider first, then buttons
  zoomSliderContainer.appendChild(zoomSlider);
  zoomSliderContainer.appendChild(zoomLabel);

  // Add to main container in order: slider, then toggle buttons
  zoomControlsContainer.appendChild(zoomSliderContainer);
  zoomControlsContainer.appendChild(zoomModeToggle.container);

  rightSection.appendChild(zoomControlsContainer);
}

/**
 * Get current zoom mode and level
 */
export function getCurrentZoom() {
  return {
    mode: currentZoomMode,
    level: currentZoomLevel,
  };
}

/**
 * Set zoom mode and level programmatically
 */
export function setZoom(mode, level = 100) {
  currentZoomMode = mode;
  currentZoomLevel = level;

  // Update UI
  const statusBarElement = document.querySelector(".content-engine-status-bar");
  if (statusBarElement) {
    const zoomBtn = statusBarElement.querySelector(
      ".zoom-mode-btn:first-child",
    );
    const fitBtn = statusBarElement.querySelector(".zoom-mode-btn:last-child");
    const slider = statusBarElement.querySelector('input[type="range"]');
    const label = statusBarElement.querySelector(".zoom-slider-container span");
    const sliderContainer = statusBarElement.querySelector(
      ".zoom-slider-container",
    );

    if (mode === "fit") {
      if (fitBtn) {
        fitBtn.style.cssText = `
          background: var(--bs-light-gray);
          border: none;
          color: var(--bs-darkest-gray);
          padding: 5px 10px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
          box-shadow: 0 1px 3px rgba(54,56,57,0.2);
        `;
      }
      if (zoomBtn) {
        zoomBtn.style.cssText = `
          background: transparent;
          border: none;
          color: var(--bs-darker-gray);
          padding: 5px 10px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        `;
      }
      if (sliderContainer) {
        sliderContainer.style.display = "none";
      }
    } else {
      if (zoomBtn) {
        zoomBtn.style.cssText = `
          background: var(--bs-light-gray);
          border: none;
          color: var(--bs-darkest-gray);
          padding: 5px 10px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
          box-shadow: 0 1px 3px rgba(54,56,57,0.2);
        `;
      }
      if (fitBtn) {
        fitBtn.style.cssText = `
          background: transparent;
          border: none;
          color: var(--bs-darker-gray);
          padding: 5px 10px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        `;
      }
      if (sliderContainer) {
        sliderContainer.style.display = "flex";
      }
      if (slider) {
        slider.value = level.toString();
      }
      if (label) {
        label.textContent = level + "%";
      }
    }
  }

  notifyZoomChange(mode, level);
}

/**
 * Initialize the status bar (call this when the content engine loads)
 */
export function initStatusBar() {
  if (queryParams.mode !== "slideshow-player") {
    createStatusBar();
    // Auto-show the status bar when initialized
    setTimeout(() => showStatusBar(), 100);
  }
}



