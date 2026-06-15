// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "../core/slideStore.js";
import { greatestCommonDivisor } from "../../../../utils/utils.js";

const gridState = {
  columns: 1920,
  rows: 1080,
};

const gridChangeListeners = new Set();

function notifyGridChange() {
  gridChangeListeners.forEach((listener) => {
    try {
      listener({
        columns: gridState.columns,
        rows: gridState.rows,
      });
    } catch (err) {
      console.warn("Grid listener failed", err);
    }
  });
}

export function updateSnapStepCSS() {
  const root = document.documentElement;
  if (!root) return;
  const { x, y } = getDragSnapSteps();
  root.style.setProperty("--snap-step-x", x + "px");
  root.style.setProperty("--snap-step-y", y + "px");

  // Cell size (pitch minus the gutter) so the overlay can draw a cell-end line
  // and reveal the spacing. Without a grid spec (e.g. pixel mode) cell == step.
  const spec = getGridSpec();
  root.style.setProperty("--grid-cell-x", (spec ? spec.x.cell : x) + "px");
  root.style.setProperty("--grid-cell-y", (spec ? spec.y.cell : y) + "px");

  // Align the grid overlay to the snap origin (the usable-area edge; gutters
  // sit only between cells) and expose the slide margin for the usable guide.
  const m = getSlideMargin();
  const origin = getSnapOrigin();
  root.style.setProperty("--snap-origin-x", origin.x + "px");
  root.style.setProperty("--snap-origin-y", origin.y + "px");
  root.style.setProperty("--slide-margin-top", m.top + "px");
  root.style.setProperty("--slide-margin-right", m.right + "px");
  root.style.setProperty("--slide-margin-bottom", m.bottom + "px");
  root.style.setProperty("--slide-margin-left", m.left + "px");

  const hasMargin = Boolean(m.top || m.right || m.bottom || m.left);
  // Grid lines only render while snapping is active; in Free mode the overlay
  // shows just the margin boundary.
  const snapActive = store.dragSnapSettings?.snapEnabled !== false;
  document.querySelectorAll(".grid-container").forEach((gc) => {
    gc.classList.toggle("has-slide-margin", hasMargin);
    gc.classList.toggle("snap-active", snapActive);
  });
}

/**
 * Whether the slide margin is enabled. When on, elements are kept inside the
 * margin in every snap mode (Free, Pixel Snap and Grid); when off the margin
 * has no effect. Toggled by the "Enable/Disable Margins" checkbox.
 */
export function isMarginEnforced() {
  return store.enforceMargin === true;
}

/**
 * The slide margin (px), sanitized and prevented from collapsing the usable
 * area to nothing. Returns zero margins when the margin is disabled, so the
 * grid, usable area and clamps all behave as if no margin were set.
 */
export function getSlideMargin() {
  if (!isMarginEnforced()) return { top: 0, right: 0, bottom: 0, left: 0 };
  const m = store.slideMargin || {};
  const side = (v) => Math.max(0, Math.round(Number(v)) || 0);
  let top = side(m.top);
  let right = side(m.right);
  let bottom = side(m.bottom);
  let left = side(m.left);

  const w = store.emulatedWidth || GRID_CONFIG.COLUMNS;
  const h = store.emulatedHeight || GRID_CONFIG.ROWS;
  if (left + right >= w) left = right = 0;
  if (top + bottom >= h) top = bottom = 0;

  return { top, right, bottom, left };
}

/**
 * The usable (margin-inset) area in slide coordinates: snapping origin,
 * far edges, and dimensions.
 */
export function getUsableArea() {
  const w = store.emulatedWidth || GRID_CONFIG.COLUMNS;
  const h = store.emulatedHeight || GRID_CONFIG.ROWS;
  const m = getSlideMargin();
  return {
    left: m.left,
    top: m.top,
    right: w - m.right,
    bottom: h - m.bottom,
    width: Math.max(1, w - m.left - m.right),
    height: Math.max(1, h - m.top - m.bottom),
  };
}

/**
 * Update the slide margin and refresh the grid overlay / snap steps. Accepts a
 * partial of { top, right, bottom, left }.
 */
export function setSlideMargin(partial = {}) {
  const current = store.slideMargin || { top: 0, right: 0, bottom: 0, left: 0 };
  const next = { ...current };
  for (const sideKey of ["top", "right", "bottom", "left"]) {
    if (Object.prototype.hasOwnProperty.call(partial, sideKey)) {
      next[sideKey] = Math.max(0, Math.round(Number(partial[sideKey])) || 0);
    }
  }
  store.slideMargin = next;
  updateSnapStepCSS();
  persistSlideSettings();
}

/**
 * Enable or disable enforcement of the slide margin and refresh the overlay.
 */
export function setMarginEnforced(enabled) {
  store.enforceMargin = Boolean(enabled);
  updateSnapStepCSS();
  persistSlideSettings();
}

// --- per-slide / per-template persistence of the slide settings -------------
// The grid/margin *values* are saved on each slide (and template) so they
// round-trip, but the selected snap *mode* (Free / Pixel Snap / Grid) is left
// out on purpose — it stays a session-level choice.

const clampPx = (v) => Math.max(0, Math.round(Number(v)) || 0);

/** The persistable slide settings read from the current editor state. */
function getSlideSettingsSnapshot() {
  const s = store.dragSnapSettings || {};
  const m = store.slideMargin || {};
  const min1 = (v) =>
    v == null ? null : Math.max(1, Math.round(Number(v)) || 1);
  // Persist the snap step only when the user actually set it (not auto-derived);
  // in Free mode the live `amount` is a temporary 1, so read the saved value.
  const enabled = s.snapEnabled !== false;
  const amount = s.isAuto
    ? null
    : min1(enabled ? s.amount : (s.savedAmount ?? s.amount));
  return {
    margin: {
      top: clampPx(m.top),
      right: clampPx(m.right),
      bottom: clampPx(m.bottom),
      left: clampPx(m.left),
    },
    marginEnabled: store.enforceMargin === true,
    amount,
    columns: min1(s.amountX),
    rows: min1(s.amountY),
    columnSpacing: clampPx(s.spacingX),
    rowSpacing: clampPx(s.spacingY),
  };
}

/**
 * Apply a slide's saved settings into the editor state. The snap mode
 * (snapEnabled / unit) is intentionally left untouched. Missing fields reset to
 * defaults so settings never leak between slides.
 */
export function applySlideSettings(settings) {
  ensureDefaultSnapSettings();
  const s = store.dragSnapSettings;
  const src = settings && typeof settings === "object" ? settings : {};
  const m = src.margin || {};

  store.slideMargin = {
    top: clampPx(m.top),
    right: clampPx(m.right),
    bottom: clampPx(m.bottom),
    left: clampPx(m.left),
  };

  // Older slides have no `marginEnabled` flag; treat a non-zero margin as
  // enabled so their existing behaviour is preserved.
  const hasMargin = Boolean(m.top || m.right || m.bottom || m.left);
  store.enforceMargin =
    src.marginEnabled != null ? Boolean(src.marginEnabled) : hasMargin;

  s.amountX =
    src.columns != null
      ? Math.max(1, Math.round(Number(src.columns)) || 1)
      : null;
  s.amountY =
    src.rows != null ? Math.max(1, Math.round(Number(src.rows)) || 1) : null;
  s.spacingX = clampPx(src.columnSpacing);
  s.spacingY = clampPx(src.rowSpacing);

  if (src.amount != null) {
    s.amount = Math.max(1, Math.round(Number(src.amount)) || 1);
    s.isAuto = false;
  } else {
    s.amount = getDefaultSnapAmount(
      store.emulatedWidth || GRID_CONFIG.COLUMNS,
      store.emulatedHeight || GRID_CONFIG.ROWS,
    );
    s.isAuto = true;
  }

  updateSnapStepCSS();
}

/** Save the current settings snapshot onto the active slide so it persists. */
export function persistSlideSettings() {
  const slide = store.slides?.[store.currentSlideIndex];
  if (!slide) return;
  slide.slideSettings = getSlideSettingsSnapshot();
}

/**
 * Grid configuration constants for the content engine
 * This is the single source of truth for grid dimensions
 */
export const GRID_CONFIG = {
  // Main grid dimensions with runtime getters
  get COLUMNS() {
    return gridState.columns;
  },
  get ROWS() {
    return gridState.rows;
  },

  // Derived values for convenience
  get TOTAL_CELLS() {
    return this.COLUMNS * this.ROWS;
  },

  setDimensions(columns, rows) {
    const nextColumns = Math.max(1, Math.round(Number(columns)) || 1);
    const nextRows = Math.max(1, Math.round(Number(rows)) || 1);
    const hasChanged =
      nextColumns !== gridState.columns || nextRows !== gridState.rows;
    gridState.columns = nextColumns;
    gridState.rows = nextRows;
    if (hasChanged) {
      updateSnapStepCSS();
      notifyGridChange();
    }
  },
};

/**
 * Updates snap step CSS custom properties on page load.
 */
export function syncGridConfigWithCSS() {
  updateSnapStepCSS();
}

function applyGridMode({ width, height }) {
  const normalizedWidth = Number(width);
  const normalizedHeight = Number(height);
  if (
    Number.isFinite(normalizedWidth) &&
    Number.isFinite(normalizedHeight) &&
    normalizedWidth > 0 &&
    normalizedHeight > 0
  ) {
    GRID_CONFIG.setDimensions(normalizedWidth, normalizedHeight);
  }
  ensureDefaultSnapSettings();
  updateSnapStepCSS();
}

function getGridSignature(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
) {
  return `${Math.round(columns)}x${Math.round(rows)}`;
}

export function getCommonDivisors(columns, rows) {
  const safeColumns = Math.max(1, Math.round(Number(columns)) || 1);
  const safeRows = Math.max(1, Math.round(Number(rows)) || 1);
  const gcd = greatestCommonDivisor(safeColumns, safeRows);
  const divisors = new Set();

  const limit = Math.floor(Math.sqrt(gcd));
  for (let i = 1; i <= limit; i += 1) {
    if (gcd % i === 0) {
      divisors.add(i);
      divisors.add(gcd / i);
    }
  }

  return Array.from(divisors).sort((a, b) => a - b);
}

/**
 * Calculate the default snap amount: the valid common divisor of the grid
 * dimensions closest to 20 (falling back to 1 when there are no divisors).
 */
export function getDefaultSnapAmount(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
) {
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

  return defaultSnap;
}

export function getDefaultSnapSettings(
  columns = GRID_CONFIG.COLUMNS,
  rows = GRID_CONFIG.ROWS,
  overrides = {},
) {
  // Calculate default snap amount (closest valid divisor to 20)
  const defaultSnap = getDefaultSnapAmount(columns, rows);

  return {
    unit: "cells",
    amount: defaultSnap,
    isAuto: true,
    snapEnabled: true,
    appliedGridSignature: getGridSignature(columns, rows),
    ...overrides,
  };
}

function ensureDefaultSnapSettings() {
  const defaults = getDefaultSnapSettings();

  if (!store.dragSnapSettings) {
    store.dragSnapSettings = { ...defaults };
    return;
  }

  const existing = store.dragSnapSettings;
  const isAuto = existing.isAuto !== false;
  if (!isAuto) {
    return;
  }

  if (existing.unit !== "cells") {
    existing.appliedGridSignature = defaults.appliedGridSignature;
    return;
  }

  if (
    existing.amount === defaults.amount &&
    existing.appliedGridSignature === defaults.appliedGridSignature
  ) {
    return;
  }

  store.dragSnapSettings = {
    ...existing,
    amount: defaults.amount,
    appliedGridSignature: defaults.appliedGridSignature,
    isAuto: true,
  };
}

export function syncGridToCurrentSlide() {
  applyGridMode({
    width: store.emulatedWidth,
    height: store.emulatedHeight,
  });
}

export function onGridDimensionsChange(callback) {
  if (typeof callback !== "function") {
    return () => {};
  }
  gridChangeListeners.add(callback);
  // Immediately notify so UI stays in sync on subscription
  callback({ columns: gridState.columns, rows: gridState.rows });
  return () => gridChangeListeners.delete(callback);
}

export function getDragSnapSteps() {
  ensureDefaultSnapSettings();
  const settings = store.dragSnapSettings || {
    unit: "cells",
    amount: 1,
    snapEnabled: true,
  };

  if (settings.snapEnabled === false) {
    return { x: 1, y: 1 };
  }

  const amount = Math.max(1, Math.round(Number(settings.amount)) || 1);

  if (settings.unit === "division") {
    // The pitch (column/row start spacing) already folds in the gutter, so
    // position snapping stays uniform; element sizes use snapSpanSize().
    const spec = getGridSpec();
    return { x: spec.x.pitch, y: spec.y.pitch };
  }

  return {
    x: amount,
    y: amount,
  };
}

/**
 * Per-axis grid geometry for division (Grid) mode: the cell count, the gutter
 * between cells, the cell size, and the pitch (cell + gutter = the uniform
 * start-to-start spacing). Returns null when not in grid mode.
 */
function getGridSpec() {
  ensureDefaultSnapSettings();
  const s = store.dragSnapSettings;
  if (!s || s.snapEnabled === false || s.unit !== "division") {
    return null;
  }
  const area = getUsableArea();
  const axis = (usable, count, gutter, origin) => {
    const n = Math.max(1, Math.round(Number(count)) || 1);
    if (n <= 1) {
      const cell = Math.max(1, usable);
      return { count: 1, gutter: 0, cell, pitch: cell, start: origin, origin };
    }
    // Gutters are injected only BETWEEN cells (never at the outer edges), so N
    // cells use N-1 gutters and the first/last cell sits flush against the
    // usable edge. Clamp the gutter so every cell stays at least 1px wide.
    const maxGutter = Math.max(0, Math.floor((usable - n) / (n - 1)));
    const g = Math.min(Math.max(0, Math.round(Number(gutter)) || 0), maxGutter);
    // Keep the pitch (and cell) as an exact fraction so the N cells tile the
    // usable area with no leftover: N*pitch - gutter == usable. Snap positions
    // and span sizes round the *cumulative* k*pitch (see snapSpanSize and the
    // drag/keyboard snap), so the last cell lands flush on the far edge instead
    // of a few px short — flooring here would leave up to N-1 px of edge slack.
    const pitch = (usable + g) / n;
    const cell = pitch - g;
    return {
      count: n,
      gutter: g,
      cell,
      pitch,
      start: origin,
      origin,
    };
  };
  // Fall back to the default grid count (matching the panel's `amountX || 4`),
  // NOT the pixel snap step — otherwise an unset slide renders e.g. a 20x20 grid.
  return {
    x: axis(area.width, s.amountX || 4, s.spacingX, area.left),
    y: axis(area.height, s.amountY || 4, s.spacingY, area.top),
  };
}

/**
 * The snapping origin (left/top of the first cell) per axis — the usable-area
 * edge. Gutters sit only between cells, so the first cell is flush to the edge.
 */
export function getSnapOrigin() {
  const spec = getGridSpec();
  if (!spec) {
    const area = getUsableArea();
    return { x: area.left, y: area.top };
  }
  return { x: spec.x.start, y: spec.y.start };
}

/** The effective (clamped) gutter px per axis; 0 outside grid mode. */
export function getSnapGutter() {
  const spec = getGridSpec();
  if (!spec) return { x: 0, y: 0 };
  return { x: spec.x.gutter, y: spec.y.gutter };
}

/**
 * Snap a size to a whole number of grid cells, leaving the gutter as gaps:
 * k cells span k*pitch - gutter px (so adjacent cell-sized elements have a
 * gutter-wide gap between them).
 */
export function snapSpanSize(value, pitch, gutter) {
  // Keep the (possibly fractional) pitch and round only the final cumulative
  // span so k cells span exactly round(k*pitch) - gutter px; a full N-cell span
  // then equals the usable width and sits flush against the far edge.
  const step = Math.max(1, Number(pitch) || 1);
  const gap = Math.max(0, Math.round(Number(gutter)) || 0);
  const cells = Math.max(1, Math.round((value + gap) / step) || 1);
  return Math.max(1, Math.round(cells * step) - gap);
}

/**
 * Get maximum position for an element with given width
 * @param {number} elementWidth - Width of the element in grid cells
 * @returns {number} Maximum X position (0-based)
 */
export function getMaxGridX(elementWidth) {
  return GRID_CONFIG.COLUMNS - elementWidth;
}

/**
 * Get maximum position for an element with given height
 * @param {number} elementHeight - Height of the element in grid cells
 * @returns {number} Maximum Y position (0-based)
 */
export function getMaxGridY(elementHeight) {
  return GRID_CONFIG.ROWS - elementHeight;
}

/**
 * Get centered position for an element
 * @param {number} width - Element width in grid cells
 * @param {number} height - Element height in grid cells
 * @returns {object} Centered position {x, y}
 */
export function getCenteredPosition(width, height) {
  return {
    x: Math.floor((GRID_CONFIG.COLUMNS - width) / 2),
    y: Math.floor((GRID_CONFIG.ROWS - height) / 2),
  };
}

/**
 * Get adaptive default size for elements based on current grid dimensions and aspect ratio
 * This ensures elements have appropriate sizes per aspect ratio configuration
 * @param {string} sizeType - Type of element size needed (e.g., 'medium', 'large', 'textbox', 'qrcode', 'table', 'embedWebsite')
 * @param {string} integrationType - Optional integration type for dynamic content (e.g., 'clock', 'newsfeed', 'kmd-foreningsportalen')
 * @returns {object} Object with width and height in grid cells
 */
export function getDefaultElementSize(
  sizeType = "medium",
  integrationType = null,
) {
  const cols = GRID_CONFIG.COLUMNS;
  const rows = GRID_CONFIG.ROWS;
  const gridSignature = `${cols}x${rows}`;

  // Define exact sizes for specific aspect ratios
  // Format: 'widthxheight': { elementType: { width, height, x?, y? } }
  const aspectRatioPresets = {
    // 16:9 Landscape (1920x1080)
    "1920x1080": {
      qrcode: { width: 144, height: 144, x: 1753, y: 913 },
      textbox: { width: 1056, height: 189, x: 10, y: 10 },
      medium: { width: 960, height: 540, x: null, y: null },
      table: { width: 1200, height: 1080, x: 0, y: 0 },
      mask: { width: 1536, height: 864, x: null, y: null },
      embedWebsite: { width: 960, height: 1080, x: 100, y: 0 },
      // Dynamic content integrations
      "integration-clock": { width: 960, height: 540, x: null, y: null },
      "integration-newsfeed": { width: 1200, height: 800, x: null, y: null },
      "integration-newsticker": { width: 1920, height: 200, x: 0, y: 880 },
      "integration-kmd": { width: 1200, height: 1080, x: null, y: null },
      "integration-speedadmin": {
        width: 1200,
        height: 1080,
        x: null,
        y: null,
      },
      "integration-dreambroker": { width: 1920, height: 1080, x: 0, y: 0 },
      "integration-drstreams": { width: 1920, height: 1080, x: 0, y: 0 },
      "integration-winkas": { width: 960, height: 540, x: null, y: null },
      "integration-ddf-events": {
        width: 1200,
        height: 800,
        x: null,
        y: null,
      },
      "integration-frontdesk": {
        width: 1200,
        height: 1080,
        x: null,
        y: null,
      },
    },
    // 9:16 Portrait (1080x1920)
    "1080x1920": {
      qrcode: { width: 240, height: 240, x: 793, y: 1633 },
      textbox: { width: 594, height: 336, x: 10, y: 10 },
      medium: { width: 540, height: 960, x: null, y: null },
      table: { width: 675, height: 1920, x: 0, y: 0 },
      mask: { width: 864, height: 864, x: null, y: null },
      embedWebsite: { width: 540, height: 1920, x: 100, y: 0 },
      // Dynamic content integrations
      "integration-clock": { width: 540, height: 960, x: null, y: null },
      "integration-newsfeed": { width: 675, height: 1400, x: null, y: null },
      "integration-newsticker": { width: 1080, height: 60, x: 0, y: 1860 },
      "integration-kmd": { width: 675, height: 1920, x: null, y: null },
      "integration-speedadmin": {
        width: 675,
        height: 1920,
        x: null,
        y: null,
      },
      "integration-dreambroker": { width: 1080, height: 1920, x: 0, y: 0 },
      "integration-drstreams": { width: 1080, height: 1920, x: 0, y: 0 },
      "integration-winkas": { width: 540, height: 960, x: null, y: null },
      "integration-ddf-events": {
        width: 675,
        height: 1400,
        x: null,
        y: null,
      },
      "integration-frontdesk": { width: 675, height: 1920, x: null, y: null },
    },
    // 4:3 Landscape (1024x768)
    "1024x768": {
      qrcode: { width: 150, height: 150, x: 850, y: 580 },
      textbox: { width: 563, height: 134, x: 10, y: 10 },
      medium: { width: 512, height: 384, x: null, y: null },
      table: { width: 640, height: 768, x: 0, y: 0 },
      mask: { width: 819, height: 614, x: null, y: null },
      embedWebsite: { width: 512, height: 768, x: 100, y: 0 },
      // Dynamic content integrations
      "integration-clock": { width: 512, height: 384, x: null, y: null },
      "integration-newsfeed": { width: 640, height: 576, x: null, y: null },
      "integration-newsticker": { width: 1024, height: 150, x: 0, y: 618 },
      "integration-kmd": { width: 640, height: 768, x: null, y: null },
      "integration-speedadmin": { width: 640, height: 768, x: null, y: null },
      "integration-dreambroker": { width: 1024, height: 768, x: 0, y: 0 },
      "integration-drstreams": { width: 1024, height: 768, x: 0, y: 0 },
      "integration-winkas": { width: 512, height: 384, x: null, y: null },
      "integration-ddf-events": { width: 640, height: 576, x: null, y: null },
      "integration-frontdesk": { width: 640, height: 768, x: null, y: null },
    },
    // 4:3 Portrait (768x1024)
    "768x1024": {
      qrcode: { width: 170, height: 170, x: 564, y: 820 },
      textbox: { width: 422, height: 179, x: 10, y: 10 },
      medium: { width: 384, height: 512, x: null, y: null },
      table: { width: 480, height: 1024, x: 0, y: 0 },
      mask: { width: 614, height: 614, x: null, y: null },
      embedWebsite: { width: 384, height: 1024, x: 100, y: 0 },
      // Dynamic content integrations
      "integration-clock": { width: 384, height: 512, x: null, y: null },
      "integration-newsfeed": { width: 480, height: 768, x: null, y: null },
      "integration-newsticker": { width: 768, height: 200, x: 0, y: 824 },
      "integration-kmd": { width: 480, height: 1024, x: null, y: null },
      "integration-speedadmin": {
        width: 480,
        height: 1024,
        x: null,
        y: null,
      },
      "integration-dreambroker": { width: 768, height: 1024, x: 0, y: 0 },
      "integration-drstreams": { width: 768, height: 1024, x: 0, y: 0 },
      "integration-winkas": { width: 384, height: 512, x: null, y: null },
      "integration-ddf-events": { width: 480, height: 768, x: null, y: null },
      "integration-frontdesk": { width: 480, height: 1024, x: null, y: null },
    },
  };

  // Get preset for current grid signature
  const presetForGrid = aspectRatioPresets[gridSignature];

  // Check for integration-specific preset first
  if (integrationType && presetForGrid) {
    const integrationKey = `integration-${integrationType}`;
    if (presetForGrid[integrationKey]) {
      return presetForGrid[integrationKey];
    }
  }

  // Fall back to regular size type
  if (presetForGrid && presetForGrid[sizeType]) {
    return presetForGrid[sizeType];
  }

  // Fallback: calculate proportionally if no exact preset exists
  // Use 1920x1080 as base and scale proportionally
  const basePresets = aspectRatioPresets["1920x1080"];
  if (basePresets && basePresets[sizeType]) {
    const base = basePresets[sizeType];
    const scaleX = cols / 1920;
    const scaleY = rows / 1080;

    return {
      width: Math.max(10, Math.round(base.width * scaleX)),
      height: Math.max(10, Math.round(base.height * scaleY)),
      x:
        base.x !== null && base.x !== undefined
          ? Math.round(base.x * scaleX)
          : null,
      y:
        base.y !== null && base.y !== undefined
          ? Math.round(base.y * scaleY)
          : null,
    };
  }

  // Ultimate fallback: use simple proportions
  return {
    width: Math.max(10, Math.round(cols * 0.5)),
    height: Math.max(10, Math.round(rows * 0.5)),
    x: null,
    y: null,
  };
}
