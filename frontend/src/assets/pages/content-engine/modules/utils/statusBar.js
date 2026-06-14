// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Status bar utility for showing information at the bottom of the content engine
 */

import {
  queryParams,
  selectedBranchID,
  token,
  showToast,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext, pgettext } from "../../../../utils/locales.js";
import {
  GRID_CONFIG,
  onGridDimensionsChange,
  getCommonDivisors,
  getDefaultSnapAmount,
  updateSnapStepCSS,
  setSlideMargin,
  persistSlideSettings,
} from "../config/gridConfig.js";
import { store } from "../core/slideStore.js";
import { createToggleButton, createDropdown } from "./domUtils.js";
import { attachSidebarToggleHandler } from "../core/sidebarUtils.js";
import { showColorPalette } from "./colorUtils.js";
import { displayMediaModal } from "../modals/mediaModal.js";
// Imported lazily-used: refreshSlideBackground is only called inside event
// handlers, so the renderSlide <-> statusBar import cycle resolves fine.
import { refreshSlideBackground } from "../core/renderSlide.js";

let statusBar = null;
let unsubscribeGridChange = null;
let snapControlsContainer = null;
let snapDropdownContainer = null;

// Slide background controls (colour + image), mounted at the top of the Slide
// Settings panel. Kept at module scope so syncBackgroundControls() can refresh
// them to the active slide's values when the user switches slides.
let bgColorSwatch = null;
let bgImageOptions = null;
let bgImagePreview = null;
let bgImageChooseBtn = null;
let bgFitSelect = null;
let bgRepeatSelect = null;
let bgPositionSelect = null;

// Defaults applied when a slide has an image but no explicit choice yet — match
// the fallbacks used when the canvas renders the background (see renderSlide).
const BG_DEFAULT_SIZE = "contain";
const BG_DEFAULT_REPEAT = "no-repeat";
const BG_DEFAULT_POSITION = "center";

const imageExtensionsList = ["png", "jpeg", "jpg", "svg", "webp", "gif"];

function getCurrentSlide() {
  return store.slides?.[store.currentSlideIndex] || null;
}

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

    createAutosaveStatus(leftSection);
    createSnapControls();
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

// Connection / autosave indicator. Lives in the status bar (moved down from the
// top menu to free up space there). The dot/text are updated live by
// collabStatus.js, which finds them by id, so it works wherever they're mounted.
function createAutosaveStatus(leftSection) {
  const container = document.createElement("div");
  container.id = "last-changed-container";
  container.className = "autosave-info d-flex align-items-center gap-1";
  container.innerHTML = `
    <span id="autosave-status-dot" class="autosave-status-dot bg-success"></span>
    <span id="autosave-status-text">${gettext("Connected")}</span>
    <span class="text-muted">·&nbsp;<span id="autosave-subtext">${gettext(
      "Autosave On",
    )}</span></span>`;
  leftSection.appendChild(container);
}

function createSnapControls() {
  if (
    queryParams.mode !== "edit" &&
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates"
  ) {
    return;
  }

  // The snap & grid controls live in the dedicated "Slide Settings" sidebar
  // panel (slide-wide settings), not the status bar — the bar was too cramped
  // to fit them when space was tight.
  const panel = document.getElementById("slide-settings-panel");
  if (!panel) {
    return;
  }

  // Slide background (colour + image) sits at the top of the panel — it's the
  // most prominent slide-wide setting.
  createBackgroundControls(panel);

  snapControlsContainer = document.createElement("div");
  snapControlsContainer.className = "snap-controls";

  // Snap mode: Free / Pixel Snap / Grid as radio buttons, each on its own line.
  const radioGroup = document.createElement("div");
  radioGroup.className = "snap-mode-radios";
  const modeOptions = [
    { value: "free", label: pgettext("unrestricted", "Free") },
    { value: "pixels", label: gettext("Pixel Snap") },
    { value: "grid", label: gettext("Grid") },
  ];
  modeOptions.forEach(({ value, label }) => {
    const row = document.createElement("label");
    row.className = "snap-mode-radio";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "snap-mode";
    input.value = value;
    input.className = "form-check-input snap-mode-radio-input";
    input.addEventListener("change", () => {
      if (input.checked) applySnapMode(value);
    });
    const text = document.createElement("span");
    text.textContent = label;
    row.appendChild(input);
    row.appendChild(text);
    radioGroup.appendChild(row);
  });
  snapControlsContainer.appendChild(radioGroup);

  // Amount controls for the active snapping mode (pixel step / grid divisions);
  // rebuilt by updateSnapAmountOptions, and empty in Free mode.
  snapDropdownContainer = document.createElement("div");
  snapDropdownContainer.className = "snap-dropdown-container";
  snapControlsContainer.appendChild(snapDropdownContainer);

  // Show grid lines checkbox
  const showGridLabel = document.createElement("label");
  showGridLabel.className = "snap-show-grid-label";

  const showGridCheckbox = document.createElement("input");
  showGridCheckbox.type = "checkbox";
  showGridCheckbox.className = "form-check-input snap-show-grid-checkbox";
  showGridCheckbox.checked = store.showGrid === true;
  showGridCheckbox.addEventListener("change", () => {
    store.showGrid = showGridCheckbox.checked;
    const gridContainer = document.querySelector(
      ".zoom-wrapper .grid-container",
    );
    if (gridContainer) {
      gridContainer.classList.toggle("show-grid", store.showGrid);
    }
  });

  const showGridText = document.createElement("span");
  showGridText.textContent = gettext("Show grid");

  showGridLabel.appendChild(showGridCheckbox);
  showGridLabel.appendChild(showGridText);

  // Grid line colour: dark lines (default) or white lines for dark backgrounds.
  const gridLineColorRow = createSelectRow(
    gettext("Grid lines"),
    [
      { value: "dark", label: gettext("Dark") },
      { value: "light", label: gettext("Light") },
    ],
    (value) => {
      store.gridLineColor = value;
      applyGridLineColor();
    },
  );
  gridLineColorRow.select.value = store.gridLineColor || "dark";
  gridLineColorRow.row.classList.add("snap-grid-line-color-row");

  panel.appendChild(snapControlsContainer);

  createMarginControls(panel);

  // "Show grid" and its line-colour option sit at the very bottom of the panel,
  // below the margin inputs.
  panel.appendChild(showGridLabel);
  panel.appendChild(gridLineColorRow.row);

  // Reveal the docked sidebar (hidden by default so it never shows in the
  // slideshow player) and wire its collapse handle like the other sidebars.
  const sidebar = panel.closest(".slide-settings-sidebar");
  if (sidebar) {
    sidebar.classList.remove("d-none");
    attachSidebarToggleHandler(".slide-settings-sidebar");
  }

  updateSnapAmountOptions();
  updateSnapControlsUI();
}

// Toggle white ("light") vs dark grid lines on the live grid overlay, per the
// store's gridLineColor preference.
function applyGridLineColor() {
  document.querySelectorAll(".grid-container").forEach((gc) => {
    gc.classList.toggle("grid-light", store.gridLineColor === "light");
  });
}

// Slide margin inputs (Top / Right / Bottom / Left), which inset the snap grid
// and usable area from the slide edges.
function createMarginControls(panel) {
  const wrap = document.createElement("div");
  wrap.className = "slide-margin-controls";

  const heading = document.createElement("small");
  heading.className = "snap-amount-label text-muted";
  heading.textContent = gettext("Slide margin (px)");
  wrap.appendChild(heading);

  const sides = [
    { key: "top", label: gettext("Top") },
    { key: "right", label: gettext("Right") },
    { key: "bottom", label: gettext("Bottom") },
    { key: "left", label: gettext("Left") },
  ];

  sides.forEach(({ key, label }) => {
    const row = document.createElement("div");
    row.className = "snap-grid-row";

    const rowLabel = document.createElement("span");
    rowLabel.className = "snap-grid-row-label";
    rowLabel.textContent = label;

    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.className = "snap-grid-input slide-margin-input";
    input.dataset.side = key;
    input.value = store.slideMargin?.[key] ?? 0;
    input.addEventListener("change", () => {
      const val = Math.max(0, Math.round(Number(input.value)) || 0);
      input.value = val;
      setSlideMargin({ [key]: val });
    });

    row.appendChild(rowLabel);
    row.appendChild(input);
    wrap.appendChild(row);
  });

  panel.appendChild(wrap);
}

// --- Slide background controls ------------------------------------------------
// The slide data model already carries backgroundColor / backgroundImage and the
// image's backgroundSize / backgroundRepeat / backgroundPosition (rendered by
// renderSlide and synced by the collab binding). These controls expose the
// classic editor settings for them: a colour swatch and an image picker with
// fit, repeat and position options.

/** A titled <select> row matching the panel's snap-grid-row layout. */
function createSelectRow(labelText, options, onChange) {
  const row = document.createElement("div");
  row.className = "snap-grid-row";

  const label = document.createElement("span");
  label.className = "snap-grid-row-label";
  label.textContent = labelText;

  const select = document.createElement("select");
  select.className = "snap-grid-input slide-bg-select";
  options.forEach(({ value, label: optLabel }) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = optLabel;
    select.appendChild(opt);
  });
  select.addEventListener("change", () => onChange(select.value));

  row.appendChild(label);
  row.appendChild(select);
  return { row, select };
}

function createBackgroundControls(panel) {
  const wrap = document.createElement("div");
  wrap.className = "slide-bg-controls";

  const heading = document.createElement("small");
  heading.className = "snap-amount-label text-muted";
  heading.textContent = gettext("Background");
  wrap.appendChild(heading);

  // --- Background colour: a swatch that opens the shared colour palette. ---
  const colorRow = document.createElement("div");
  colorRow.className = "snap-grid-row";

  const colorLabel = document.createElement("span");
  colorLabel.className = "snap-grid-row-label";
  colorLabel.textContent = gettext("Color");

  bgColorSwatch = document.createElement("button");
  bgColorSwatch.type = "button";
  bgColorSwatch.className = "slide-bg-color-swatch";
  bgColorSwatch.setAttribute("aria-label", gettext("Background color"));
  bgColorSwatch.addEventListener("click", () => {
    showColorPalette(
      bgColorSwatch,
      (color) => {
        const slide = getCurrentSlide();
        if (!slide) return;
        // A null colour (the palette's "Remove Color") clears back to the
        // transparent default.
        slide.backgroundColor = color || "transparent";
        updateBgColorSwatch(slide.backgroundColor);
        refreshSlideBackground(slide);
      },
      { allowRemove: true },
    );
  });

  colorRow.appendChild(colorLabel);
  colorRow.appendChild(bgColorSwatch);
  wrap.appendChild(colorRow);

  // --- Background image: picker button + per-image fit/repeat/position. ---
  bgImageChooseBtn = document.createElement("button");
  bgImageChooseBtn.type = "button";
  bgImageChooseBtn.className = "btn btn-sm btn-outline-primary w-100 mt-1";
  bgImageChooseBtn.addEventListener("click", () => {
    const slide = getCurrentSlide();
    if (!slide) {
      showToast(gettext("Please select a slide first!"), "Info");
      return;
    }
    displayMediaModal(
      1,
      (imageId) => {
        const target = getCurrentSlide();
        if (!target || !imageId) return;
        target.backgroundImage = imageId;
        // Seed sensible defaults the first time an image is added.
        if (!target.backgroundSize) target.backgroundSize = BG_DEFAULT_SIZE;
        if (!target.backgroundRepeat)
          target.backgroundRepeat = BG_DEFAULT_REPEAT;
        if (!target.backgroundPosition)
          target.backgroundPosition = BG_DEFAULT_POSITION;
        syncBackgroundControls();
        refreshSlideBackground(target);
      },
      { file_types: imageExtensionsList },
      gettext("Background Image"),
    );
  });
  wrap.appendChild(bgImageChooseBtn);

  // Options shown only while an image is set: a thumbnail and the fit / repeat /
  // position selects, plus a remove button.
  bgImageOptions = document.createElement("div");
  bgImageOptions.className = "slide-bg-image-options";

  bgImagePreview = document.createElement("div");
  bgImagePreview.className = "slide-bg-image-preview";
  bgImageOptions.appendChild(bgImagePreview);

  const fit = createSelectRow(
    gettext("Fit"),
    [
      { value: "contain", label: gettext("Contain") },
      { value: "cover", label: gettext("Cover") },
      { value: "100% 100%", label: gettext("Stretch") },
      { value: "auto", label: gettext("Original size") },
    ],
    (value) => updateBackgroundField("backgroundSize", value),
  );
  bgFitSelect = fit.select;
  bgImageOptions.appendChild(fit.row);

  const repeat = createSelectRow(
    gettext("Repeat"),
    [
      { value: "no-repeat", label: gettext("No repeat") },
      { value: "repeat", label: gettext("Tile") },
      { value: "repeat-x", label: gettext("Tile horizontally") },
      { value: "repeat-y", label: gettext("Tile vertically") },
    ],
    (value) => updateBackgroundField("backgroundRepeat", value),
  );
  bgRepeatSelect = repeat.select;
  bgImageOptions.appendChild(repeat.row);

  const position = createSelectRow(
    gettext("Position"),
    [
      { value: "center", label: gettext("Center") },
      { value: "top", label: gettext("Top") },
      { value: "bottom", label: gettext("Bottom") },
      { value: "left", label: gettext("Left") },
      { value: "right", label: gettext("Right") },
      { value: "top left", label: gettext("Top left") },
      { value: "top right", label: gettext("Top right") },
      { value: "bottom left", label: gettext("Bottom left") },
      { value: "bottom right", label: gettext("Bottom right") },
    ],
    (value) => updateBackgroundField("backgroundPosition", value),
  );
  bgPositionSelect = position.select;
  bgImageOptions.appendChild(position.row);

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "btn btn-sm btn-outline-danger w-100 mt-1";
  removeBtn.innerHTML = `<i class="material-symbols-outlined align-middle me-1">no_photography</i>${gettext(
    "Remove image",
  )}`;
  removeBtn.addEventListener("click", () => {
    const slide = getCurrentSlide();
    if (!slide) return;
    delete slide.backgroundImage;
    delete slide.backgroundSize;
    delete slide.backgroundRepeat;
    delete slide.backgroundPosition;
    syncBackgroundControls();
    refreshSlideBackground(slide);
  });
  bgImageOptions.appendChild(removeBtn);

  wrap.appendChild(bgImageOptions);
  panel.appendChild(wrap);

  syncBackgroundControls();
}

/** Write a background field on the active slide and re-render it live. */
function updateBackgroundField(field, value) {
  const slide = getCurrentSlide();
  if (!slide) return;
  slide[field] = value;
  refreshSlideBackground(slide);
}

/** Paint the colour swatch, using a checkerboard hint for transparent. */
function updateBgColorSwatch(color) {
  if (!bgColorSwatch) return;
  const isTransparent = !color || color === "transparent";
  bgColorSwatch.classList.toggle("is-transparent", isTransparent);
  bgColorSwatch.style.backgroundColor = isTransparent ? "" : color;
}

/**
 * Refresh the background controls from the active slide. Called when a slide
 * loads (via syncSlideSettingsControls) and after the user edits the image.
 */
function syncBackgroundControls() {
  if (!bgColorSwatch) return;
  const slide = getCurrentSlide();

  updateBgColorSwatch(slide?.backgroundColor);

  const hasImage = Boolean(slide?.backgroundImage);
  if (bgImageChooseBtn) {
    bgImageChooseBtn.innerHTML = `<i class="material-symbols-outlined align-middle me-1">photo_library</i>${
      hasImage ? gettext("Change image") : gettext("Add image")
    }`;
  }
  if (bgImageOptions) {
    bgImageOptions.classList.toggle("d-none", !hasImage);
  }

  if (hasImage) {
    loadBgImagePreview(slide.backgroundImage);
    if (bgFitSelect)
      bgFitSelect.value = slide.backgroundSize || BG_DEFAULT_SIZE;
    if (bgRepeatSelect)
      bgRepeatSelect.value = slide.backgroundRepeat || BG_DEFAULT_REPEAT;
    if (bgPositionSelect)
      bgPositionSelect.value = slide.backgroundPosition || BG_DEFAULT_POSITION;
  }
}

/** Fetch a file token and show the chosen image as the picker thumbnail. */
function loadBgImagePreview(imageId) {
  if (!bgImagePreview) return;
  bgImagePreview.style.backgroundImage = "";
  fetch(
    `${BASE_URL}/api/documents/file-token/${imageId}/?branch_id=${selectedBranchID}&id=${queryParams.displayWebsiteId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
    .then((r) => r.json())
    .then((data) => {
      if (data?.file_url && getCurrentSlide()?.backgroundImage === imageId) {
        bgImagePreview.style.backgroundImage = `url(${data.file_url})`;
      }
    })
    .catch((err) => console.error("Failed to load background preview:", err));
}

/**
 * Rebuilds the amount controls inside `snapDropdownContainer` for the active
 * snap mode: a pixel-step dropdown for Pixel Snap, or X/Y division inputs for
 * Grid. Free mode shows no amount controls.
 *
 * @param {number} [columns] - Number of grid columns; defaults to `GRID_CONFIG.COLUMNS`.
 * @param {number} [rows] - Number of grid rows; defaults to `GRID_CONFIG.ROWS`.
 * @param {object} [settings] - Current snap settings; defaults to `getCurrentSnapSettings()`.
 */
function updateSnapAmountOptions(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
  settings = getCurrentSnapSettings(),
) {
  if (!snapDropdownContainer) {
    return;
  }

  snapDropdownContainer.innerHTML = "";

  // Free mode has no amount to configure.
  if (settings.snapEnabled === false) {
    return;
  }

  const label = document.createElement("small");
  label.className = "snap-amount-label text-muted";

  if (settings.unit === "division") {
    // Grid: column/row counts plus the gutter (spacing) between cells, each on
    // its own titled line.
    const makeGridRow = (titleText, initialValue, onCommit, min = 1) => {
      const row = document.createElement("div");
      row.className = "snap-grid-row";

      const rowLabel = document.createElement("span");
      rowLabel.className = "snap-grid-row-label";
      rowLabel.textContent = titleText;

      const input = document.createElement("input");
      input.type = "number";
      input.className = "snap-grid-input";
      input.value = initialValue;
      input.min = String(min);
      input.addEventListener("change", () => {
        const val = Math.max(min, Math.round(Number(input.value)) || min);
        input.value = val;
        onCommit(val);
      });

      row.appendChild(rowLabel);
      row.appendChild(input);
      return row;
    };

    label.textContent = gettext("Grid divisions");
    snapDropdownContainer.appendChild(label);

    const countGroup = document.createElement("div");
    countGroup.className = "snap-amount-group snap-grid-inputs";
    countGroup.appendChild(
      makeGridRow(gettext("Columns"), settings.amountX || 4, (val) =>
        setSnapSettings({ unit: "division", amountX: val }),
      ),
    );
    countGroup.appendChild(
      makeGridRow(gettext("Rows"), settings.amountY || 4, (val) =>
        setSnapSettings({ unit: "division", amountY: val }),
      ),
    );
    snapDropdownContainer.appendChild(countGroup);

    const spacingLabel = document.createElement("small");
    spacingLabel.className = "snap-amount-label text-muted";
    spacingLabel.textContent = gettext("Cell spacing (px)");
    snapDropdownContainer.appendChild(spacingLabel);

    const spacingGroup = document.createElement("div");
    spacingGroup.className = "snap-amount-group snap-grid-inputs";
    spacingGroup.appendChild(
      makeGridRow(
        gettext("Columns"),
        settings.spacingX || 0,
        (val) => setSnapSettings({ unit: "division", spacingX: val }),
        0,
      ),
    );
    spacingGroup.appendChild(
      makeGridRow(
        gettext("Rows"),
        settings.spacingY || 0,
        (val) => setSnapSettings({ unit: "division", spacingY: val }),
        0,
      ),
    );
    snapDropdownContainer.appendChild(spacingGroup);
  } else {
    // Pixel Snap: snap-step dropdown over the common grid divisors. The dropdown
    // shows its first option, so put the current amount first.
    label.textContent = gettext("Snap step (cells)");
    snapDropdownContainer.appendChild(label);

    let optionValues = getCommonDivisors(columns, rows);
    if (!optionValues.length) optionValues = [1];
    if (optionValues.includes(settings.amount)) {
      optionValues = [
        settings.amount,
        ...optionValues.filter((v) => v !== settings.amount),
      ];
    }

    const dropdown = createDropdown({
      classNames: ["snap-amount-group"],
      options: optionValues.map((val) => ({
        name: val.toString(),
        value: val.toString(),
      })),
      onUpdate: (_name, value) => {
        setSnapSettings({ unit: "cells", amount: sanitizeSnapAmount(value) });
      },
      position: { row: "top", column: "center" },
    });

    snapDropdownContainer.appendChild(dropdown.element);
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

// Current snap mode derived from the store: "free", "pixels", or "grid".
function getSnapMode() {
  const s = store.dragSnapSettings;
  if (!s || s.snapEnabled === false) return "free";
  return s.unit === "division" ? "grid" : "pixels";
}

// Apply one of the three snap modes chosen via the radio buttons. Switching to
// Free preserves the active snap settings so returning to a snapping mode
// restores them (getCurrentSnapSettings reads these saved values).
function applySnapMode(mode) {
  if (!store.dragSnapSettings) {
    getCurrentSnapSettings();
  }
  const s = store.dragSnapSettings;
  const wasFree = s.snapEnabled === false;

  if (mode === "free") {
    if (!wasFree) {
      s.savedUnit = s.unit;
      s.savedAmount = s.amount;
      s.savedAmountX = s.amountX;
      s.savedAmountY = s.amountY;
    }
    s.snapEnabled = false;
    s.unit = "cells";
    s.amount = 1;
    updateSnapStepCSS();
    updateSnapAmountOptions();
    updateSnapControlsUI();
    return;
  }

  // Enabling a snapping mode — restore saved settings when coming from Free.
  if (wasFree) {
    s.snapEnabled = true;
    if (s.savedUnit) s.unit = s.savedUnit;
    if (s.savedAmount) s.amount = s.savedAmount;
    if (s.savedAmountX) s.amountX = s.savedAmountX;
    if (s.savedAmountY) s.amountY = s.savedAmountY;
  }

  // setSnapSettings normalizes amounts and refreshes the amount controls + UI.
  setSnapSettings({ unit: mode === "grid" ? "division" : "cells" });
}

function getCurrentSnapSettings() {
  const columns = GRID_CONFIG.COLUMNS;
  const rows = GRID_CONFIG.ROWS;

  // Calculate default snap amount (closest valid divisor to 20)
  const defaultSnap = getDefaultSnapAmount(columns, rows);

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
      amountX:
        store.dragSnapSettings.savedAmountX || store.dragSnapSettings.amountX,
      amountY:
        store.dragSnapSettings.savedAmountY || store.dragSnapSettings.amountY,
      spacingX: store.dragSnapSettings.spacingX || 0,
      spacingY: store.dragSnapSettings.spacingY || 0,
      snapEnabled: false,
    };
  }

  return {
    unit: store.dragSnapSettings.unit || defaults.unit,
    amount: sanitizeSnapAmount(store.dragSnapSettings.amount),
    amountX: store.dragSnapSettings.amountX,
    amountY: store.dragSnapSettings.amountY,
    spacingX: store.dragSnapSettings.spacingX || 0,
    spacingY: store.dragSnapSettings.spacingY || 0,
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
      : current.amountX || targetDefault;
    next.amountX = sanitizeSnapAmount(rawX);

    const rawY = Object.prototype.hasOwnProperty.call(partial, "amountY")
      ? partial.amountY
      : current.amountY || targetDefault;
    next.amountY = sanitizeSnapAmount(rawY);

    const sanitizeSpacing = (v) => Math.max(0, Math.round(Number(v)) || 0);
    next.spacingX = sanitizeSpacing(
      Object.prototype.hasOwnProperty.call(partial, "spacingX")
        ? partial.spacingX
        : current.spacingX,
    );
    next.spacingY = sanitizeSpacing(
      Object.prototype.hasOwnProperty.call(partial, "spacingY")
        ? partial.spacingY
        : current.spacingY,
    );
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
  // Save the (mode-independent) values onto the current slide / template.
  persistSlideSettings();
}

/**
 * Refresh every Slide Settings panel control from the current store state.
 * Called after a slide loads so the inputs reflect that slide's saved values.
 */
export function syncSlideSettingsControls() {
  document.querySelectorAll(".slide-margin-input").forEach((input) => {
    const side = input.dataset.side;
    if (side) input.value = store.slideMargin?.[side] ?? 0;
  });
  updateSnapAmountOptions();
  updateSnapControlsUI();
  syncBackgroundControls();
}

export function updateSnapControlsUI() {
  if (!snapControlsContainer) {
    return;
  }

  const mode = getSnapMode();

  // Reflect the active mode on the radio buttons.
  snapControlsContainer
    .querySelectorAll(".snap-mode-radio-input")
    .forEach((input) => {
      input.checked = input.value === mode;
    });

  // "Show grid" works in every mode — in Free it just shows the margins — so it
  // is never disabled or cleared based on the snap mode.
}

/**
 * Show the status bar with optional animation
 */
function showStatusBar() {
  const bar = createStatusBar();
  bar.classList.add("show");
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

  // Zoom input container (initially hidden, positioned first)
  const zoomSliderContainer = document.createElement("div");
  zoomSliderContainer.className = "zoom-slider-container";
  zoomSliderContainer.style.display = "none";
  zoomSliderContainer.classList.add("align-items-center", "gap-1");

  const zoomSlider = document.createElement("input");
  zoomSlider.type = "number";
  zoomSlider.min = "25";
  zoomSlider.max = "400";
  zoomSlider.value = "100";
  zoomSlider.className = "form-control form-control-sm text-center";
  zoomSlider.style.width = "60px";

  const zoomLabel = document.createElement("span");
  zoomLabel.textContent = "%";
  zoomLabel.className = "text-muted";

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

  const applyZoomInput = () => {
    const parsed = parseInt(zoomSlider.value);
    if (!Number.isFinite(parsed)) return;
    currentZoomLevel = Math.max(25, Math.min(400, parsed));
    zoomSlider.value = currentZoomLevel.toString();
    if (currentZoomMode === "zoom") {
      notifyZoomChange("zoom", currentZoomLevel);
    }
  };

  zoomSlider.addEventListener("change", applyZoomInput);

  zoomSlider.addEventListener("wheel", (e) => {
    e.preventDefault();
    const step = 10;
    const delta = e.deltaY > 0 ? -step : step;
    currentZoomLevel = Math.max(25, Math.min(400, currentZoomLevel + delta));
    zoomSlider.value = currentZoomLevel.toString();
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

const ZOOM_BTN_ACTIVE_STYLE = `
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

const ZOOM_BTN_INACTIVE_STYLE = `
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

/** Apply active/inactive button styles to the two zoom-mode toggle buttons. */
function applyZoomButtonStyles(activeBtn, inactiveBtn) {
  if (activeBtn) activeBtn.style.cssText = ZOOM_BTN_ACTIVE_STYLE;
  if (inactiveBtn) inactiveBtn.style.cssText = ZOOM_BTN_INACTIVE_STYLE;
}

/** Show or hide the zoom slider and update its displayed value. */
function applyZoomSliderState(sliderContainer, slider, mode, level) {
  if (!sliderContainer) return;
  if (mode === "fit") {
    sliderContainer.style.display = "none";
  } else {
    sliderContainer.style.display = "flex";
    if (slider) slider.value = level.toString();
  }
}

/** Reflect the new zoom mode on all status-bar DOM elements. */
function applyZoomUI(mode, level) {
  const statusBarElement = document.querySelector(".content-engine-status-bar");
  if (!statusBarElement) return;

  const zoomBtn = statusBarElement.querySelector(".zoom-mode-btn:first-child");
  const fitBtn = statusBarElement.querySelector(".zoom-mode-btn:last-child");
  const sliderContainer = statusBarElement.querySelector(
    ".zoom-slider-container",
  );
  const slider = sliderContainer?.querySelector('input[type="number"]');

  if (mode === "fit") {
    applyZoomButtonStyles(fitBtn, zoomBtn);
  } else {
    applyZoomButtonStyles(zoomBtn, fitBtn);
  }

  applyZoomSliderState(sliderContainer, slider, mode, level);
}

/**
 * Set zoom mode and level programmatically
 */
export function setZoom(mode, level = 100) {
  currentZoomMode = mode;
  currentZoomLevel = level;

  applyZoomUI(mode, level);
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
