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

/** Whether two boxes overlap on the vertical axis (share a horizontal band). */
function overlapsV(a, b) {
  return a.top < b.bottom && b.top < a.bottom;
}
/** Whether two boxes overlap on the horizontal axis (share a vertical band). */
function overlapsH(a, b) {
  return a.left < b.right && b.left < a.right;
}

/**
 * The boundary edges that flank `box` on one axis — the values its two gaps are
 * measured against. On each side this is the inner edge of the closest element
 * sharing a band with the box, or, when there's no such element, the slide wall
 * on that side. Returns the lower (left/top) and upper (right/bottom) edge
 * positions, or null on a side with neither.
 */
function sideNeighbours(box, targets, axis) {
  const slide = targets.find((t) => t.isSlide);
  let lower = null; // left (x) or top (y) boundary value
  let upper = null; // right (x) or bottom (y) boundary value

  targets.forEach((t) => {
    if (t.isSlide) return;
    if (axis === "x") {
      if (!overlapsV(box, t)) return;
      if (t.right <= box.left + NEAR) {
        if (lower === null || t.right > lower) lower = t.right;
      } else if (t.left >= box.right - NEAR) {
        if (upper === null || t.left < upper) upper = t.left;
      }
    } else {
      if (!overlapsH(box, t)) return;
      if (t.bottom <= box.top + NEAR) {
        if (lower === null || t.bottom > lower) lower = t.bottom;
      } else if (t.top >= box.bottom - NEAR) {
        if (upper === null || t.top < upper) upper = t.top;
      }
    }
  });

  // Fall back to the slide wall on whichever side has no element neighbour, so
  // an element can be evenly spaced between an element and a wall, or centred
  // between the two walls.
  if (slide) {
    if (axis === "x") {
      if (lower === null) lower = slide.left;
      if (upper === null) upper = slide.right;
    } else {
      if (lower === null) lower = slide.top;
      if (upper === null) upper = slide.bottom;
    }
  }

  return { lower, upper };
}

/**
 * Equal-spacing ("distribute / centre between") snap on one axis: if `box` has a
 * boundary on each side (element or slide wall), find the offset that makes the
 * gap to the left equal the gap to the right (i.e. centres the box in the space
 * between them). Returns the smallest such offset within `threshold`, or null.
 */
function spacingSnap(box, targets, axis, threshold) {
  const { lower, upper } = sideNeighbours(box, targets, axis);
  if (lower === null || upper === null) return null;

  const size = axis === "x" ? box.right - box.left : box.bottom - box.top;
  if (upper - lower <= size) return null; // box wouldn't fit between

  const centre = (lower + upper) / 2;
  const delta = centre - (axis === "x" ? box.cx : box.cy);
  if (Math.abs(delta) > threshold) return null;
  return { ad: Math.abs(delta), delta };
}

/**
 * Build the spacing markers to draw when `box` is evenly spaced between its two
 * boundaries on `axis` — two measurement segments (with end caps) showing the
 * equal gap on each side. Returns [] when the gaps aren't (within NEAR) equal.
 */
function buildSpacingGuides(box, targets, axis) {
  const { lower, upper } = sideNeighbours(box, targets, axis);
  if (lower === null || upper === null) return [];

  if (axis === "x") {
    const leftGap = box.left - lower;
    const rightGap = upper - box.right;
    if (leftGap <= NEAR || rightGap <= NEAR) return [];
    if (Math.abs(leftGap - rightGap) > NEAR) return [];
    const y = box.cy;
    return [
      { type: "space-h", pos: y, a: lower, b: box.left },
      { type: "space-h", pos: y, a: box.right, b: upper },
    ];
  }

  const topGap = box.top - lower;
  const botGap = upper - box.bottom;
  if (topGap <= NEAR || botGap <= NEAR) return [];
  if (Math.abs(topGap - botGap) > NEAR) return [];
  const x = box.cx;
  return [
    { type: "space-v", pos: x, a: lower, b: box.top },
    { type: "space-v", pos: x, a: box.bottom, b: upper },
  ];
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
  // Keep the line ~2 screen-pixels thick regardless of the preview zoom, matching
  // the grid overlay (max(1px, 2px / scale)). A 1px line anti-aliases to a barely
  // visible hairline once the slide is scaled down to fit, so 2px is the floor.
  const scale = store.currentScale || 1;
  const thickness = Math.max(1, 2 / scale);
  // End-cap length for spacing markers, ~9 screen pixels at any zoom.
  const cap = 9 / scale;

  guides.forEach((g) => {
    if (g.type === "v" || g.type === "h") {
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
      return;
    }

    // Equal-spacing marker: a measurement segment with a tick at each end.
    const a = Math.min(g.a, g.b);
    const b = Math.max(g.a, g.b);
    const line = document.createElement("div");
    line.className = `alignment-guide alignment-guide--${g.type}`;
    if (g.type === "space-h") {
      line.style.left = a + "px";
      line.style.top = g.pos + "px";
      line.style.width = b - a + "px";
      line.style.height = thickness + "px";
    } else {
      line.style.top = a + "px";
      line.style.left = g.pos + "px";
      line.style.height = b - a + "px";
      line.style.width = thickness + "px";
    }
    layer.appendChild(line);

    [a, b].forEach((end) => {
      const tick = document.createElement("div");
      tick.className = "alignment-guide alignment-guide--space-cap";
      if (g.type === "space-h") {
        tick.style.left = end + "px";
        tick.style.top = g.pos + "px";
        tick.style.width = thickness + "px";
        tick.style.height = cap + "px";
      } else {
        tick.style.top = end + "px";
        tick.style.left = g.pos + "px";
        tick.style.height = thickness + "px";
        tick.style.width = cap + "px";
      }
      layer.appendChild(tick);
    });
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

  // The proposed box, used for equal-spacing (centre-between) detection.
  const proposed = {
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    cx: x + width / 2,
    cy: y + height / 2,
  };

  if (considerX) {
    const movingVals = [x, x + width / 2, x + width];
    const targetVals = [];
    targets.forEach((t) => targetVals.push(t.left, t.cx, t.right));
    const edge = bestSnap(movingVals, targetVals, threshold);
    const space = spacingSnap(proposed, targets, "x", threshold);
    // Prefer whichever pull is stronger (closest) when both are in range.
    const best = !edge
      ? space
      : !space
        ? edge
        : space.ad < edge.ad
          ? space
          : edge;
    if (best) snappedX = x + best.delta;
  }

  if (considerY) {
    const movingVals = [y, y + height / 2, y + height];
    const targetVals = [];
    targets.forEach((t) => targetVals.push(t.top, t.cy, t.bottom));
    const edge = bestSnap(movingVals, targetVals, threshold);
    const space = spacingSnap(proposed, targets, "y", threshold);
    const best = !edge
      ? space
      : !space
        ? edge
        : space.ad < edge.ad
          ? space
          : edge;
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

  // Equal-spacing markers: drawn whenever the box ends up evenly spaced between
  // its two boundaries on an axis — elements and/or the slide walls (whether
  // reached via spacing-snap or by chance).
  if (considerX) guides.push(...buildSpacingGuides(movingRect, targets, "x"));
  if (considerY) guides.push(...buildSpacingGuides(movingRect, targets, "y"));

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
