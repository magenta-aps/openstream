// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import {
  getDragSnapSteps,
  getUsableArea,
  getSnapOrigin,
  getSnapGutter,
  snapSpanSize,
  isMarginEnforced,
} from "../config/gridConfig.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { showToast } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";

// Keyboard shortcuts: arrow keys to move selected element, Shift+arrow to resize.

function getNextSnappedValue(current, direction, step, origin = 0) {
  if (direction === 0) return current;
  const pitch = Number(step) || 1;
  if (pitch <= 1) {
    return current + direction;
  }

  // Snap relative to the grid origin (the margin-inset edge), not absolute 0.
  // The pitch may be fractional, so step by whole cell indices and round the
  // cumulative index*pitch — this tiles the usable area exactly so the last
  // cell lands flush on the far edge instead of a few px short.
  const idx = (current - origin) / pitch;
  const nextIndex =
    direction > 0 ? Math.floor(idx + 1e-6) + 1 : Math.ceil(idx - 1e-6) - 1;
  return origin + Math.round(nextIndex * pitch);
}

/** Whether the event target is a text field where arrow keys should pass through. */
function isEditingTextTarget(target) {
  return Boolean(
    target &&
      target.matches &&
      target.matches("input, textarea, [contenteditable]"),
  );
}

/** Toast the user that the selected element is locked (non-fatal if it fails). */
function notifyElementLocked() {
  try {
    showToast(gettext("This element is locked"), "Info");
  } catch (err) {
    console.warn("Failed to show toast:", err);
  }
}

/** Read the element's current grid geometry, falling back to inline pixel styles. */
function getCurrentGeometry(selData, selEl) {
  return {
    x:
      typeof selData.gridX === "number"
        ? selData.gridX
        : parseInt(selEl.style.left, 10) || 0,
    y:
      typeof selData.gridY === "number"
        ? selData.gridY
        : parseInt(selEl.style.top, 10) || 0,
    width:
      typeof selData.gridWidth === "number"
        ? selData.gridWidth
        : parseInt(selEl.style.width, 10) || 1,
    height:
      typeof selData.gridHeight === "number"
        ? selData.gridHeight
        : parseInt(selEl.style.height, 10) || 1,
  };
}

/** Shift+arrow: grow/shrink the element by one snap step, clamped to the canvas. */
function resizeSelectedElement(key, selData, selEl, geom, snapX, snapY) {
  const widthStep = snapX > 1 ? Math.max(1, Math.round(snapX)) : 1;
  const heightStep = snapY > 1 ? Math.max(1, Math.round(snapY)) : 1;

  let newW = geom.width;
  let newH = geom.height;

  if (key === "ArrowRight") newW = geom.width + widthStep;
  if (key === "ArrowLeft") newW = Math.max(1, geom.width - widthStep);
  if (key === "ArrowDown") newH = geom.height + heightStep;
  if (key === "ArrowUp") newH = Math.max(1, geom.height - heightStep);

  // In grid mode, land on a whole cell span so the gutter stays as a gap.
  const { x: gutterX, y: gutterY } = getSnapGutter();
  if (snapX > 1) newW = snapSpanSize(newW, snapX, gutterX);
  if (snapY > 1) newH = snapSpanSize(newH, snapY, gutterY);

  // Constrain size so element doesn't overflow canvas
  newW = Math.min(newW, store.emulatedWidth - geom.x);
  newH = Math.min(newH, store.emulatedHeight - geom.y);

  selData.gridWidth = newW;
  selData.gridHeight = newH;
  selEl.style.width = newW + "px";
  selEl.style.height = newH + "px";

  // Update resize handle if present
  if (selEl._updateResizerPosition) selEl._updateResizerPosition();
}

/** Arrow: move the element by one snap step, constrained within the grid. */
function moveSelectedElement(key, selData, selEl, geom, snapX, snapY) {
  const deltaX = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  const deltaY = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;

  let newX = geom.x;
  let newY = geom.y;

  const area = getUsableArea();
  const origin = getSnapOrigin();

  if (deltaX !== 0) {
    newX = getNextSnappedValue(geom.x, deltaX, snapX, snapX > 1 ? origin.x : 0);
  }
  if (deltaY !== 0) {
    newY = getNextSnappedValue(geom.y, deltaY, snapY, snapY > 1 ? origin.y : 0);
  }

  // Constrain to the usable (margin-inset) area when snapping or when the margin
  // is enforced, otherwise to the full canvas — matching how dragging behaves.
  const marginClamp = isMarginEnforced();
  const clampX = snapX > 1 || marginClamp;
  const clampY = snapY > 1 || marginClamp;
  const minX = clampX ? origin.x : 0;
  const minY = clampY ? origin.y : 0;
  const maxX = (clampX ? area.right : store.emulatedWidth) - geom.width;
  const maxY = (clampY ? area.bottom : store.emulatedHeight) - geom.height;
  newX = Math.max(minX, Math.min(newX, Math.max(minX, maxX)));
  newY = Math.max(minY, Math.min(newY, Math.max(minY, maxY)));

  selData.gridX = newX;
  selData.gridY = newY;
  selEl.style.left = newX + "px";
  selEl.style.top = newY + "px";

  // Update resizer
  if (selEl._updateResizerPosition) selEl._updateResizerPosition();
}

document.addEventListener("keydown", (e) => {
  // Ignore when editing text or in input controls
  if (isEditingTextTarget(e.target)) return;

  const selData = store.selectedElementData;
  const selEl = store.selectedElement;
  if (!selData || !selEl) return;

  // Only act on arrow keys
  if (!e.key || !e.key.startsWith("Arrow")) return;

  // Respect locking
  if (isElementLocked(selData)) {
    notifyElementLocked();
    return;
  }

  // Push undo snapshot once at start of continuous key press
  if (!e.repeat) pushCurrentSlideState();

  const geom = getCurrentGeometry(selData, selEl);
  const { x: snapX, y: snapY } = getDragSnapSteps();

  if (e.shiftKey) {
    resizeSelectedElement(e.key, selData, selEl, geom, snapX, snapY);
  } else {
    moveSelectedElement(e.key, selData, selEl, geom, snapX, snapY);
  }

  e.preventDefault();
});
