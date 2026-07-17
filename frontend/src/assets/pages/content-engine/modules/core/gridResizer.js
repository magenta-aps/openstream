import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { selectElement } from "./elementSelector.js";
import {
  getDragSnapSteps,
  getUsableArea,
  getSnapOrigin,
  getSnapGutter,
  snapSpanSize,
  isMarginEnforced,
} from "../config/gridConfig.js";
import {
  collectAlignmentTargets,
  snapToElements,
  snapResizeToElements,
  clearAlignmentGuides,
} from "./alignmentGuides.js";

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
  // Snapshot of the boxes this element can align to, captured once per drag
  // (the other elements don't move while this one is dragged).
  let alignTargets = [];

  function dragMouseDown(e) {
    if (e.target.classList.contains("resize-handle")) return;

    // Prevent dragging if element is locked
    if (isElementLocked(dataObj)) {
      e.preventDefault();
      return;
    }

    e.preventDefault();
    alignTargets = collectAlignmentTargets(el);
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
    const { x: gutterX, y: gutterY } = getSnapGutter();

    // Auto-snap size to whole cell spans so misaligned elements align on first
    // drag (leaving the gutter as a gap between adjacent cells).
    if (snapX > 1) {
      const snappedWidth = Math.min(
        snapSpanSize(currentWidth, snapX, gutterX),
        store.emulatedWidth,
      );
      if (snappedWidth !== currentWidth) {
        currentWidth = snappedWidth;
        el.style.width = snappedWidth + "px";
      }
    }
    if (snapY > 1) {
      const snappedHeight = Math.min(
        snapSpanSize(currentHeight, snapY, gutterY),
        store.emulatedHeight,
      );
      if (snappedHeight !== currentHeight) {
        currentHeight = snappedHeight;
        el.style.height = snappedHeight + "px";
      }
    }

    // Snap to the grid origin (margin inset + centred half-gutter) and keep the
    // element within the usable area on each snapped axis.
    const area = getUsableArea();
    const origin = getSnapOrigin();

    if (snapX > 1) {
      // Round the cumulative cell index * pitch (pitch may be fractional) so
      // boundaries tile the usable area exactly and the far-edge clamp lands on
      // a real grid line — otherwise leftover slack lets the element wiggle.
      const kx = Math.round((newX - origin.x) / snapX);
      newX = origin.x + Math.round(kx * snapX);
      const maxX = Math.max(origin.x, area.right - currentWidth);
      newX = Math.max(origin.x, Math.min(newX, maxX));
    }
    if (snapY > 1) {
      const ky = Math.round((newY - origin.y) / snapY);
      newY = origin.y + Math.round(ky * snapY);
      const maxY = Math.max(origin.y, area.bottom - currentHeight);
      newY = Math.max(origin.y, Math.min(newY, maxY));
    }

    // Smart-guide snapping to other elements / slide edges. Applies per axis
    // only where grid snapping isn't already active; hold Alt to bypass.
    const aligned = snapToElements({
      el,
      x: newX,
      y: newY,
      width: currentWidth,
      height: currentHeight,
      snapX,
      snapY,
      disabled: e.altKey || store.smartGuidesEnabled === false,
      targets: alignTargets,
    });
    newX = aligned.x;
    newY = aligned.y;

    // When the margin is enforced, keep the element inside it (the usable area)
    // regardless of snap mode — applied last so guides can't nudge it out.
    if (isMarginEnforced()) {
      const maxX = Math.max(area.left, area.right - currentWidth);
      const maxY = Math.max(area.top, area.bottom - currentHeight);
      newX = Math.max(area.left, Math.min(newX, maxX));
      newY = Math.max(area.top, Math.min(newY, maxY));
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

    clearAlignmentGuides(el.parentElement);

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

/**
 * Collect the resize handle elements attached to `el` using the same priority
 * order that makeResizable has always used.
 */
function collectResizeHandles(el) {
  if (Array.isArray(el._resizeHandles)) return el._resizeHandles;
  if (el._resizeHandle) return [el._resizeHandle];
  return Array.from(el.querySelectorAll(".resize-handle"));
}

/**
 * Return getters for the element's current inline geometry, falling back to
 * the dataObj values when the inline style is absent.
 */
function makeGeometryGetters(el, dataObj) {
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

  return { getCurrentLeft, getCurrentTop, getCurrentWidth, getCurrentHeight };
}

/**
 * Build the three mouse-event handlers (initResize / resizeElement / stopResize)
 * that share the mutable drag-state object `ds`.  Returns them as a plain
 * object so makeResizable can bind them to the handles.
 */
function makeResizeHandlers(el, dataObj, options, ds) {
  const { getCurrentLeft, getCurrentTop, getCurrentWidth, getCurrentHeight } =
    makeGeometryGetters(el, dataObj);

  function initResize(e, direction) {
    // Prevent resizing if element is locked
    if (isElementLocked(dataObj)) {
      e.preventDefault();
      return;
    }

    e.stopPropagation();
    e.preventDefault();
    ds.startX = e.clientX;
    ds.startY = e.clientY;
    ds.startWidth = getCurrentWidth();
    ds.startHeight = getCurrentHeight();
    ds.startLeft = getCurrentLeft();
    ds.startTop = getCurrentTop();
    ds.startRight = ds.startLeft + ds.startWidth;
    ds.startBottom = ds.startTop + ds.startHeight;
    ds.activeDirection = direction || "se";
    ds.hasResized = false;
    // Snapshot alignment targets once per resize gesture.
    ds.alignTargets = collectAlignmentTargets(el);
    document.addEventListener("mousemove", resizeElement);
    document.addEventListener("mouseup", stopResize);
  }

  // Resize by the pointer delta along the active edge(s) and clamp to the
  // bounds. `snapping` enables the keep-inside-bounds clamps; when the margin is
  // enforced the bounds are the slide margin (usable area) rather than the canvas.
  function computeRawResize(deltaX, deltaY, snapping, minHeight) {
    const margin = isMarginEnforced();
    const area = getUsableArea();
    const minX = margin ? area.left : 0;
    const minY = margin ? area.top : 0;
    const maxX = margin ? area.right : store.emulatedWidth;
    const maxY = margin ? area.bottom : store.emulatedHeight;
    const clamp = snapping || margin;

    let newLeft = ds.startLeft;
    let newTop = ds.startTop;
    let newWidth = ds.startWidth;
    let newHeight = ds.startHeight;

    if (ds.activeDirection.includes("e")) {
      newWidth = Math.max(1, ds.startWidth + deltaX);
      if (clamp && newLeft + newWidth > maxX) {
        newWidth = maxX - newLeft;
      }
    }

    if (ds.activeDirection.includes("s")) {
      newHeight = Math.max(minHeight, ds.startHeight + deltaY);
      if (clamp && newTop + newHeight > maxY) {
        newHeight = maxY - newTop;
      }
    }

    if (ds.activeDirection.includes("w")) {
      newLeft = clamp
        ? Math.max(minX, Math.min(ds.startLeft + deltaX, ds.startRight - 1))
        : Math.min(ds.startLeft + deltaX, ds.startRight - 1);
      newWidth = ds.startRight - newLeft;
    }

    if (ds.activeDirection.includes("n")) {
      newTop = clamp
        ? Math.max(
            minY,
            Math.min(ds.startTop + deltaY, ds.startBottom - minHeight),
          )
        : Math.min(ds.startTop + deltaY, ds.startBottom - minHeight);
      newHeight = ds.startBottom - newTop;
    }

    if (clamp) {
      newWidth = Math.max(1, Math.min(newWidth, maxX - minX));
      newHeight = Math.max(minHeight, Math.min(newHeight, maxY - minY));
      if (newLeft + newWidth > maxX) newLeft = maxX - newWidth;
      if (newTop + newHeight > maxY) newTop = maxY - newHeight;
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
    const { x: gutterX, y: gutterY } = getSnapGutter();

    const adjustWidth = snapX > 1 && ds.activeDirection.match(/[ew]/);
    const adjustHeight = snapY > 1 && ds.activeDirection.match(/[ns]/);

    if (adjustWidth) {
      // Snap to whole cell spans so the element fills N cells (and their
      // interior gutters), leaving gaps to neighbours.
      const snappedWidth = snapSpanSize(newWidth, snapX, gutterX);
      if (ds.activeDirection.includes("w")) {
        newWidth = Math.min(snappedWidth, store.emulatedWidth);
        newLeft = Math.max(0, ds.startRight - newWidth);
      } else {
        newWidth = Math.min(snappedWidth, store.emulatedWidth - newLeft);
      }
    }

    if (adjustHeight) {
      const snappedHeight = snapSpanSize(newHeight, snapY, gutterY);
      if (ds.activeDirection.includes("n")) {
        newHeight = Math.min(snappedHeight, store.emulatedHeight);
        newTop = Math.max(0, ds.startBottom - newHeight);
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
    if (ds.animationFrameId) {
      cancelAnimationFrame(ds.animationFrameId);
    }
    ds.animationFrameId = requestAnimationFrame(() => {
      const deltaX = Math.trunc((e.clientX - ds.startX) / store.currentScale);
      const deltaY = Math.trunc((e.clientY - ds.startY) / store.currentScale);

      const rawGeom = computeResizedGeometry(deltaX, deltaY);

      // Smart-guide snapping of the moving edge(s) to other elements / slide
      // edges; applies per axis where grid snapping isn't active. Alt bypasses.
      const { x: snapX, y: snapY } = getDragSnapSteps();
      const minHeight =
        typeof options.getMinHeight === "function" ? options.getMinHeight() : 1;
      const snapped = snapResizeToElements({
        el,
        left: rawGeom.newLeft,
        top: rawGeom.newTop,
        width: rawGeom.newWidth,
        height: rawGeom.newHeight,
        direction: ds.activeDirection,
        snapX,
        snapY,
        minHeight,
        disabled: e.altKey || store.smartGuidesEnabled === false,
        targets: ds.alignTargets,
      });
      const newLeft = snapped.left;
      const newTop = snapped.top;
      const newWidth = snapped.width;
      const newHeight = snapped.height;

      const didChange =
        newLeft !== getCurrentLeft() ||
        newTop !== getCurrentTop() ||
        newWidth !== getCurrentWidth() ||
        newHeight !== getCurrentHeight();

      if (!ds.hasResized && didChange) {
        pushCurrentSlideState();
        ds.hasResized = true;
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
    cancelAnimationFrame(ds.animationFrameId);
    document.removeEventListener("mousemove", resizeElement);
    document.removeEventListener("mouseup", stopResize);

    clearAlignmentGuides(el.parentElement);

    if (ds.hasResized) {
      commitGridGeometry(el, dataObj);

      // A resize ending with the pointer past the (snapped) element edge fires a
      // stray click on the grid container's empty space right after mouseup
      // (the click's target is the nearest common ancestor of the mousedown and
      // mouseup targets), which the empty-space handler treats as a deselect.
      // Re-affirm selection on the next frame, same as stopElementDrag does.
      requestAnimationFrame(() => {
        if (document.body.contains(el)) {
          selectElement(el, dataObj);
        }
      });
    }

    if (el._updateResizerPosition) {
      el._updateResizerPosition();
    }
  }

  return { initResize };
}

export function makeResizable(el, dataObj, options = {}) {
  const handles = collectResizeHandles(el);
  if (!handles.length) return;

  // Mutable drag state shared across all resize handlers for this element.
  const ds = {
    animationFrameId: null,
    startX: 0,
    startY: 0,
    startWidth: 0,
    startHeight: 0,
    startLeft: 0,
    startTop: 0,
    startRight: 0,
    startBottom: 0,
    activeDirection: "se",
    hasResized: false,
    alignTargets: [],
  };

  const { initResize } = makeResizeHandlers(el, dataObj, options, ds);

  handles.forEach((handle) => {
    const direction = handle.dataset?.resizeDirection || "se";
    handle.addEventListener("mousedown", (event) => {
      initResize(event, direction);
    });
  });
}
