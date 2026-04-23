// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { getDragSnapSteps, GridUtils } from "../config/gridConfig.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { showToast } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";

// Keyboard shortcuts: arrow keys to move selected element, Shift+arrow to resize.

function getNextSnappedValue(current, direction, step) {
  if (direction === 0) return current;
  const normalizedStep = Math.max(1, Math.round(Number(step)) || 1);
  if (normalizedStep <= 1) {
    return current + direction;
  }

  if (direction > 0) {
    const nextIndex = Math.ceil((current + 1) / normalizedStep);
    return nextIndex * normalizedStep;
  }

  const prevIndex = Math.floor((current - 1) / normalizedStep);
  return prevIndex * normalizedStep;
}

document.addEventListener("keydown", (e) => {
  // Ignore when editing text or in input controls
  if (
    e.target &&
    e.target.matches &&
    e.target.matches("input, textarea, [contenteditable]")
  )
    return;

  const selData = store.selectedElementData;
  const selEl = store.selectedElement;
  if (!selData || !selEl) return;

  // Only act on arrow keys
  if (!e.key || !e.key.startsWith("Arrow")) return;

  // Respect locking
  if (isElementLocked(selData)) {
    try {
      showToast(gettext("This element is locked"), "Info");
    } catch (err) {
      console.warn("Failed to show toast:", err);
    }
    return;
  }

  // Push undo snapshot once at start of continuous key press
  if (!e.repeat) pushCurrentSlideState();

  const currentX =
    typeof selData.gridX === "number"
      ? selData.gridX
      : parseInt(selEl.style.left, 10) || 0;
  const currentY =
    typeof selData.gridY === "number"
      ? selData.gridY
      : parseInt(selEl.style.top, 10) || 0;
  const currentWidth =
    typeof selData.gridWidth === "number"
      ? selData.gridWidth
      : parseInt(selEl.style.width, 10) || 1;
  const currentHeight =
    typeof selData.gridHeight === "number"
      ? selData.gridHeight
      : parseInt(selEl.style.height, 10) || 1;

  let newX = currentX;
  let newY = currentY;
  let newW = currentWidth;
  let newH = currentHeight;

  const key = e.key; // ArrowLeft, ArrowRight, ArrowUp, ArrowDown
  const { x: snapX, y: snapY } = getDragSnapSteps();

  if (e.shiftKey) {
    const widthStep = snapX > 1 ? Math.max(1, Math.round(snapX)) : 1;
    const heightStep = snapY > 1 ? Math.max(1, Math.round(snapY)) : 1;

    // Resize
    if (key === "ArrowRight") newW = currentWidth + widthStep;
    if (key === "ArrowLeft") newW = Math.max(1, currentWidth - widthStep);
    if (key === "ArrowDown") newH = currentHeight + heightStep;
    if (key === "ArrowUp") newH = Math.max(1, currentHeight - heightStep);

    // Constrain size so element doesn't overflow canvas
    newW = Math.min(newW, store.emulatedWidth - newX);
    newH = Math.min(newH, store.emulatedHeight - newY);

    // Apply
    selData.gridWidth = newW;
    selData.gridHeight = newH;
    selEl.style.width = newW + "px";
    selEl.style.height = newH + "px";

    // Update resize handle if present
    if (selEl._updateResizerPosition) selEl._updateResizerPosition();

    e.preventDefault();
    return;
  }

  // Move
  const deltaX = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  const deltaY = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;

  if (deltaX !== 0) {
    newX = getNextSnappedValue(currentX, deltaX, snapX);
  }
  if (deltaY !== 0) {
    newY = getNextSnappedValue(currentY, deltaY, snapY);
  }

  // Constrain within grid
  const constrained = GridUtils.constrainPosition(
    newX,
    newY,
    currentWidth,
    currentHeight,
  );
  newX = constrained.x;
  newY = constrained.y;

  // Apply
  selData.gridX = newX;
  selData.gridY = newY;
  selEl.style.left = newX + "px";
  selEl.style.top = newY + "px";

  // Update resizer
  if (selEl._updateResizerPosition) selEl._updateResizerPosition();

  e.preventDefault();
});
