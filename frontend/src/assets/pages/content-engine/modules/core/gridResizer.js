// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { selectElement } from "./elementSelector.js";
import { getDragSnapSteps } from "../config/gridConfig.js";

/**
 * Convert a pointer event into grid coordinates relative to the element's
 * parent, accounting for the current preview scale.
 */
function getPointerGridPosition(e, el) {
  const containerRect = el.parentElement.getBoundingClientRect();

  const mouseX = Math.floor(
    (e.clientX - containerRect.left) / store.currentScale,
  );
  const mouseY = Math.floor(
    (e.clientY - containerRect.top) / store.currentScale,
  );
  return { mouseX, mouseY };
}

/**
 * Persist the element's current inline geometry back onto its data object.
 */
function commitGridGeometry(el, dataObj) {
  dataObj.gridX = parseInt(el.style.left) || 0;
  dataObj.gridY = parseInt(el.style.top) || 0;
  dataObj.gridWidth = parseInt(el.style.width) || dataObj.gridWidth;
  dataObj.gridHeight = parseInt(el.style.height) || dataObj.gridHeight;
}

export function makeDraggable(el, dataObj) {
  let initialOffsetX, initialOffsetY;
  let startX, startY;
  let hasDragged = false; // flag to track if movement has occurred

  function dragMouseDown(e) {
    if (e.target.classList.contains("resize-handle")) return;

    // Prevent dragging if element is locked
    if (isElementLocked(dataObj)) {
      e.preventDefault();
      return;
    }

    e.preventDefault();
    startX = e.clientX;
    startY = e.clientY;
    const { mouseX, mouseY } = getPointerGridPosition(e, el);
    const currentLeft = parseInt(el.style.left) || 0;
    const currentTop = parseInt(el.style.top) || 0;
    initialOffsetX = mouseX - currentLeft;
    initialOffsetY = mouseY - currentTop;
    hasDragged = false;
    document.addEventListener("mousemove", elementDrag);
    document.addEventListener("mouseup", stopElementDrag);
  }

  function elementDrag(e) {
    if (e.ctrlKey) return;
    if (!hasDragged) {
      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;
      const threshold = 2;
      if (Math.abs(deltaX) > threshold || Math.abs(deltaY) > threshold) {
        pushCurrentSlideState();
        hasDragged = true;
      }
    }
    const { mouseX, mouseY } = getPointerGridPosition(e, el);
    let newX = mouseX - initialOffsetX;
    let newY = mouseY - initialOffsetY;

    let currentWidth = parseInt(el.style.width) || dataObj.gridWidth;
    let currentHeight = parseInt(el.style.height) || dataObj.gridHeight;

    const { x: snapX, y: snapY } = getDragSnapSteps();

    // Auto-snap size to nearest snap step so misaligned elements align on first drag
    if (snapX > 1) {
      const snappedWidth = Math.max(
        snapX,
        Math.min(Math.round(currentWidth / snapX) * snapX, store.emulatedWidth),
      );
      if (snappedWidth !== currentWidth) {
        currentWidth = snappedWidth;
        el.style.width = snappedWidth + "px";
      }
    }
    if (snapY > 1) {
      const snappedHeight = Math.max(
        snapY,
        Math.min(
          Math.round(currentHeight / snapY) * snapY,
          store.emulatedHeight,
        ),
      );
      if (snappedHeight !== currentHeight) {
        currentHeight = snappedHeight;
        el.style.height = snappedHeight + "px";
      }
    }

    const maxX = store.emulatedWidth - currentWidth;
    const maxY = store.emulatedHeight - currentHeight;

    if (snapX > 1) {
      newX = Math.max(0, Math.min(Math.round(newX / snapX) * snapX, maxX));
    }
    if (snapY > 1) {
      newY = Math.max(0, Math.min(Math.round(newY / snapY) * snapY, maxY));
    }

    el.style.left = newX + "px";
    el.style.top = newY + "px";

    // Update resize handle position if it exists
    if (el._updateResizerPosition) {
      el._updateResizerPosition();
    }
  }

  function stopElementDrag() {
    document.removeEventListener("mousemove", elementDrag);
    document.removeEventListener("mouseup", stopElementDrag);

    // Final position update for resize handle
    if (el._updateResizerPosition) {
      el._updateResizerPosition();
    }

    if (hasDragged) {
      commitGridGeometry(el, dataObj);

      requestAnimationFrame(() => {
        if (document.body.contains(el)) {
          selectElement(el, dataObj);
        }
      });
    }
  }

  el.addEventListener("mousedown", dragMouseDown);

  if (el._dragIndicator) {
    el._dragIndicator.addEventListener("mousedown", dragMouseDown);
    el._dragIndicator.addEventListener("click", (event) => {
      event.stopPropagation();
      el.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX: event.clientX,
          clientY: event.clientY,
        }),
      );
    });
  }
}

export function makeResizable(el, dataObj, options = {}) {
  const handles = Array.isArray(el._resizeHandles)
    ? el._resizeHandles
    : el._resizeHandle
      ? [el._resizeHandle]
      : Array.from(el.querySelectorAll(".resize-handle"));

  if (!handles.length) return;

  let animationFrameId = null;
  let startX,
    startY,
    startWidth,
    startHeight,
    startLeft,
    startTop,
    startRight,
    startBottom,
    activeDirection;
  let hasResized = false;

  const getCurrentLeft = () => {
    const parsed = parseInt(el.style.left, 10);
    return Number.isFinite(parsed) ? parsed : dataObj.gridX || 0;
  };

  const getCurrentTop = () => {
    const parsed = parseInt(el.style.top, 10);
    return Number.isFinite(parsed) ? parsed : dataObj.gridY || 0;
  };

  const getCurrentWidth = () => {
    const parsed = parseInt(el.style.width, 10);
    return Number.isFinite(parsed) ? parsed : dataObj.gridWidth || 1;
  };

  const getCurrentHeight = () => {
    const parsed = parseInt(el.style.height, 10);
    return Number.isFinite(parsed) ? parsed : dataObj.gridHeight || 1;
  };

  function initResize(e, direction) {
    // Prevent resizing if element is locked
    if (isElementLocked(dataObj)) {
      e.preventDefault();
      return;
    }

    e.stopPropagation();
    e.preventDefault();
    startX = e.clientX;
    startY = e.clientY;
    startWidth = getCurrentWidth();
    startHeight = getCurrentHeight();
    startLeft = getCurrentLeft();
    startTop = getCurrentTop();
    startRight = startLeft + startWidth;
    startBottom = startTop + startHeight;
    activeDirection = direction || "se";
    hasResized = false;
    document.addEventListener("mousemove", resizeElement);
    document.addEventListener("mouseup", stopResize);
  }

  // Resize by the pointer delta along the active edge(s) and clamp to the
  // canvas. `snapping` enables the keep-inside-canvas clamps.
  function computeRawResize(deltaX, deltaY, snapping, minHeight) {
    let newLeft = startLeft;
    let newTop = startTop;
    let newWidth = startWidth;
    let newHeight = startHeight;

    if (activeDirection.includes("e")) {
      newWidth = Math.max(1, startWidth + deltaX);
      if (snapping && newLeft + newWidth > store.emulatedWidth) {
        newWidth = store.emulatedWidth - newLeft;
      }
    }

    if (activeDirection.includes("s")) {
      newHeight = Math.max(minHeight, startHeight + deltaY);
      if (snapping && newTop + newHeight > store.emulatedHeight) {
        newHeight = store.emulatedHeight - newTop;
      }
    }

    if (activeDirection.includes("w")) {
      newLeft = snapping
        ? Math.max(0, Math.min(startLeft + deltaX, startRight - 1))
        : Math.min(startLeft + deltaX, startRight - 1);
      newWidth = startRight - newLeft;
    }

    if (activeDirection.includes("n")) {
      newTop = snapping
        ? Math.max(0, Math.min(startTop + deltaY, startBottom - minHeight))
        : Math.min(startTop + deltaY, startBottom - minHeight);
      newHeight = startBottom - newTop;
    }

    if (snapping) {
      newWidth = Math.max(1, Math.min(newWidth, store.emulatedWidth));
      newHeight = Math.max(
        minHeight,
        Math.min(newHeight, store.emulatedHeight),
      );
      if (newLeft + newWidth > store.emulatedWidth)
        newLeft = store.emulatedWidth - newWidth;
      if (newTop + newHeight > store.emulatedHeight)
        newTop = store.emulatedHeight - newHeight;
    } else {
      newWidth = Math.max(1, newWidth);
      newHeight = Math.max(minHeight, newHeight);
    }

    return { newLeft, newTop, newWidth, newHeight };
  }

  // Round the resized geometry to whole grid steps when grid snapping is on,
  // anchoring to the opposite edge for west/north resizes.
  function applySnapStepResize(geom, snapX, snapY) {
    let { newLeft, newTop, newWidth, newHeight } = geom;

    const adjustWidth = snapX > 1 && activeDirection.match(/[ew]/);
    const adjustHeight = snapY > 1 && activeDirection.match(/[ns]/);

    if (adjustWidth) {
      const snappedWidth = Math.max(
        snapX,
        Math.round(newWidth / snapX) * snapX,
      );
      if (activeDirection.includes("w")) {
        newWidth = Math.min(snappedWidth, store.emulatedWidth);
        newLeft = Math.max(0, startRight - newWidth);
      } else {
        newWidth = Math.min(snappedWidth, store.emulatedWidth - newLeft);
      }
    }

    if (adjustHeight) {
      const snappedHeight = Math.max(
        snapY,
        Math.round(newHeight / snapY) * snapY,
      );
      if (activeDirection.includes("n")) {
        newHeight = Math.min(snappedHeight, store.emulatedHeight);
        newTop = Math.max(0, startBottom - newHeight);
      } else {
        newHeight = Math.min(snappedHeight, store.emulatedHeight - newTop);
      }
    }

    return { newLeft, newTop, newWidth, newHeight };
  }

  // Compute the element's new geometry for the given pointer delta.
  function computeResizedGeometry(deltaX, deltaY) {
    const { x: snapX, y: snapY } = getDragSnapSteps();
    const snapping = snapX > 1 || snapY > 1;

    // If the element defines a getMinHeight function, use it; otherwise default to 1
    const minHeight =
      typeof options.getMinHeight === "function" ? options.getMinHeight() : 1;

    const rawGeom = computeRawResize(deltaX, deltaY, snapping, minHeight);
    return applySnapStepResize(rawGeom, snapX, snapY);
  }

  function resizeElement(e) {
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }
    animationFrameId = requestAnimationFrame(() => {
      const deltaX = Math.trunc((e.clientX - startX) / store.currentScale);
      const deltaY = Math.trunc((e.clientY - startY) / store.currentScale);

      const { newLeft, newTop, newWidth, newHeight } = computeResizedGeometry(
        deltaX,
        deltaY,
      );

      const didChange =
        newLeft !== getCurrentLeft() ||
        newTop !== getCurrentTop() ||
        newWidth !== getCurrentWidth() ||
        newHeight !== getCurrentHeight();

      if (!hasResized && didChange) {
        pushCurrentSlideState();
        hasResized = true;
      }

      if (!didChange) return;

      el.style.left = newLeft + "px";
      el.style.top = newTop + "px";
      el.style.width = newWidth + "px";
      el.style.height = newHeight + "px";

      if (el._updateResizerPosition) {
        el._updateResizerPosition();
      }
    });
  }

  function stopResize() {
    cancelAnimationFrame(animationFrameId);
    document.removeEventListener("mousemove", resizeElement);
    document.removeEventListener("mouseup", stopResize);

    if (hasResized) {
      commitGridGeometry(el, dataObj);
    }

    if (el._updateResizerPosition) {
      el._updateResizerPosition();
    }
  }

  handles.forEach((handle) => {
    const direction = handle.dataset?.resizeDirection || "se";
    handle.addEventListener("mousedown", (event) => {
      initResize(event, direction);
    });
  });
}
