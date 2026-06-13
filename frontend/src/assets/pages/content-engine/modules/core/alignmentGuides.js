// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";

// "Smart guides": while an element is dragged, its edges and centre are compared
// against the other elements (and the slide bounds) on the same axis. When a
// pair lines up within SNAP_SCREEN_PX on-screen pixels the element is nudged
// into exact alignment and a guide line is drawn spanning the involved boxes —
// the behaviour found in Figma / PowerPoint / Sketch.

// Snap distance, measured in on-screen pixels so it feels consistent at any
// zoom; converted to slide coordinates via the current preview scale.
const SNAP_SCREEN_PX = 6;
// Tolerance (slide px) for deciding a box edge/centre sits on a guide line.
const NEAR = 0.5;

/** Build an axis-aligned box (in slide coordinates) from an element node. */
function rectFromNode(node) {
  const left = parseFloat(node.style.left) || 0;
  const top = parseFloat(node.style.top) || 0;
  const width = parseFloat(node.style.width) || 0;
  const height = parseFloat(node.style.height) || 0;
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    cx: left + width / 2,
    cy: top + height / 2,
  };
}

/**
 * Snapshot the boxes the dragged element can align to: every other (visible)
 * slide element plus the slide itself (its edges and dead centre). Captured
 * once at drag start since these don't move while one element is dragged.
 */
export function collectAlignmentTargets(movingEl) {
  const parent = movingEl.parentElement;
  const targets = [];
  if (parent) {
    parent.querySelectorAll(".slide-element").forEach((node) => {
      if (node === movingEl) return;
      if (node.style.visibility === "hidden") return;
      targets.push(rectFromNode(node));
    });
  }

  const w = store.emulatedWidth || 0;
  const h = store.emulatedHeight || 0;
  if (w && h) {
    targets.push({
      left: 0,
      top: 0,
      width: w,
      height: h,
      right: w,
      bottom: h,
      cx: w / 2,
      cy: h / 2,
      isSlide: true,
    });
  }

  return targets;
}

/** The target value closest to a single moving value within threshold, or
 *  null when nothing is close enough. */
function bestSnapValue(movingVal, targetVals, threshold) {
  let best = null;
  for (const tv of targetVals) {
    const ad = Math.abs(tv - movingVal);
    if (ad <= threshold && (!best || ad < best.ad)) {
      best = { ad, value: tv };
    }
  }
  return best ? best.value : null;
}

/** The smallest in-threshold alignment between any moving anchor and target. */
function bestSnap(movingVals, targetVals, threshold) {
  let best = null;
  for (const tv of targetVals) {
    for (const mv of movingVals) {
      const delta = tv - mv;
      const ad = Math.abs(delta);
      if (ad <= threshold && (!best || ad < best.ad)) {
        best = { ad, delta };
      }
    }
  }
  return best;
}

/** Vertical guide at x = `value`, spanning the dragged box and every target
 *  whose left/centre/right sits on it. */
function buildVertical(value, movingRect, targets) {
  let start = movingRect.top;
  let end = movingRect.bottom;
  targets.forEach((t) => {
    if (
      Math.abs(t.left - value) <= NEAR ||
      Math.abs(t.cx - value) <= NEAR ||
      Math.abs(t.right - value) <= NEAR
    ) {
      start = Math.min(start, t.top);
      end = Math.max(end, t.bottom);
    }
  });
  return { type: "v", pos: value, start, end };
}

/** Horizontal guide at y = `value`, spanning the involved boxes. */
function buildHorizontal(value, movingRect, targets) {
  let start = movingRect.left;
  let end = movingRect.right;
  targets.forEach((t) => {
    if (
      Math.abs(t.top - value) <= NEAR ||
      Math.abs(t.cy - value) <= NEAR ||
      Math.abs(t.bottom - value) <= NEAR
    ) {
      start = Math.min(start, t.left);
      end = Math.max(end, t.right);
    }
  });
  return { type: "h", pos: value, start, end };
}

function getGuideLayer(parent) {
  let layer = parent.querySelector(":scope > .alignment-guides-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "alignment-guides-layer";
    parent.appendChild(layer);
  }
  return layer;
}

/** Remove any drawn guide lines from `parent` (the grid container). */
export function clearAlignmentGuides(parent) {
  if (!parent) return;
  const layer = parent.querySelector(":scope > .alignment-guides-layer");
  if (layer) layer.remove();
}

function renderGuides(parent, guides) {
  const layer = getGuideLayer(parent);
  layer.innerHTML = "";
  // Keep the line ~1 screen-pixel thick regardless of the preview zoom.
  const scale = store.currentScale || 1;
  const thickness = Math.max(1, 1 / scale);

  guides.forEach((g) => {
    const line = document.createElement("div");
    line.className = `alignment-guide alignment-guide--${g.type}`;
    if (g.type === "v") {
      line.style.left = g.pos + "px";
      line.style.top = g.start + "px";
      line.style.height = g.end - g.start + "px";
      line.style.width = thickness + "px";
    } else {
      line.style.top = g.pos + "px";
      line.style.left = g.start + "px";
      line.style.width = g.end - g.start + "px";
      line.style.height = thickness + "px";
    }
    layer.appendChild(line);
  });
}

/**
 * Snap a proposed drag position to nearby element/slide edges and centres, and
 * draw the matching guide lines. Snapping is applied per axis only where the
 * grid isn't already snapping that axis (snapX/snapY <= 1), so it complements
 * grid mode and works fully in Free mode.
 *
 * @returns {{x:number, y:number}} the (possibly) adjusted position.
 */
export function snapToElements({
  el,
  x,
  y,
  width,
  height,
  snapX,
  snapY,
  disabled,
  targets,
}) {
  const parent = el.parentElement;
  clearAlignmentGuides(parent);

  if (disabled || !parent || !targets || !targets.length) {
    return { x, y };
  }

  const scale = store.currentScale || 1;
  const threshold = SNAP_SCREEN_PX / scale;

  const considerX = !(snapX > 1);
  const considerY = !(snapY > 1);

  let snappedX = x;
  let snappedY = y;

  if (considerX) {
    const movingVals = [x, x + width / 2, x + width];
    const targetVals = [];
    targets.forEach((t) => targetVals.push(t.left, t.cx, t.right));
    const best = bestSnap(movingVals, targetVals, threshold);
    if (best) snappedX = x + best.delta;
  }

  if (considerY) {
    const movingVals = [y, y + height / 2, y + height];
    const targetVals = [];
    targets.forEach((t) => targetVals.push(t.top, t.cy, t.bottom));
    const best = bestSnap(movingVals, targetVals, threshold);
    if (best) snappedY = y + best.delta;
  }

  // Emit a guide for every target line the snapped box now sits exactly on.
  const movingRect = {
    left: snappedX,
    top: snappedY,
    right: snappedX + width,
    bottom: snappedY + height,
    cx: snappedX + width / 2,
    cy: snappedY + height / 2,
  };

  const guides = [];

  if (considerX) {
    const movingX = [movingRect.left, movingRect.cx, movingRect.right];
    const seen = new Set();
    targets.forEach((t) => {
      [t.left, t.cx, t.right].forEach((tv) => {
        if (!movingX.some((mv) => Math.abs(mv - tv) <= NEAR)) return;
        const key = Math.round(tv);
        if (seen.has(key)) return;
        seen.add(key);
        guides.push(buildVertical(tv, movingRect, targets));
      });
    });
  }

  if (considerY) {
    const movingY = [movingRect.top, movingRect.cy, movingRect.bottom];
    const seen = new Set();
    targets.forEach((t) => {
      [t.top, t.cy, t.bottom].forEach((tv) => {
        if (!movingY.some((mv) => Math.abs(mv - tv) <= NEAR)) return;
        const key = Math.round(tv);
        if (seen.has(key)) return;
        seen.add(key);
        guides.push(buildHorizontal(tv, movingRect, targets));
      });
    });
  }

  if (guides.length) renderGuides(parent, guides);

  return { x: snappedX, y: snappedY };
}

/**
 * Snap the edge(s) being resized to nearby element/slide edges and centres,
 * keeping the opposite (anchored) edge fixed, and draw the matching guides.
 * `direction` is the resize handle direction (a subset of "nsew"). Snapping is
 * applied per axis only where the grid isn't already snapping that axis.
 *
 * @returns {{left:number, top:number, width:number, height:number}}
 */
export function snapResizeToElements({
  el,
  left,
  top,
  width,
  height,
  direction,
  snapX,
  snapY,
  minHeight,
  disabled,
  targets,
}) {
  const parent = el.parentElement;
  clearAlignmentGuides(parent);

  if (disabled || !parent || !targets || !targets.length) {
    return { left, top, width, height };
  }

  const scale = store.currentScale || 1;
  const threshold = SNAP_SCREEN_PX / scale;
  const considerX = !(snapX > 1);
  const considerY = !(snapY > 1);
  const minH = minHeight || 1;

  const right = left + width;
  const bottom = top + height;

  const xVals = [];
  const yVals = [];
  targets.forEach((t) => {
    xVals.push(t.left, t.cx, t.right);
    yVals.push(t.top, t.cy, t.bottom);
  });

  let nLeft = left;
  let nTop = top;
  let nWidth = width;
  let nHeight = height;

  // Track the snapped moving edges so only those draw a guide line.
  const guideX = [];
  const guideY = [];

  if (considerX && direction.includes("e")) {
    const v = bestSnapValue(right, xVals, threshold);
    if (v != null && v - nLeft >= 1) {
      nWidth = v - nLeft;
      guideX.push(v);
    }
  }
  if (considerX && direction.includes("w")) {
    const v = bestSnapValue(left, xVals, threshold);
    if (v != null && right - v >= 1) {
      nLeft = v;
      nWidth = right - v;
      guideX.push(v);
    }
  }
  if (considerY && direction.includes("s")) {
    const v = bestSnapValue(bottom, yVals, threshold);
    if (v != null && v - nTop >= minH) {
      nHeight = v - nTop;
      guideY.push(v);
    }
  }
  if (considerY && direction.includes("n")) {
    const v = bestSnapValue(top, yVals, threshold);
    if (v != null && bottom - v >= minH) {
      nTop = v;
      nHeight = bottom - v;
      guideY.push(v);
    }
  }

  const movingRect = {
    left: nLeft,
    top: nTop,
    right: nLeft + nWidth,
    bottom: nTop + nHeight,
    cx: nLeft + nWidth / 2,
    cy: nTop + nHeight / 2,
  };

  const guides = [];
  guideX.forEach((v) => guides.push(buildVertical(v, movingRect, targets)));
  guideY.forEach((v) => guides.push(buildHorizontal(v, movingRect, targets)));
  if (guides.length) renderGuides(parent, guides);

  return { left: nLeft, top: nTop, width: nWidth, height: nHeight };
}
