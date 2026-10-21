/**
 * Rotation of maps on the display (WAYFINDING_SPEC.md §4, §7.2).
 *
 * A screen marker's rotation is the direction its viewer faces, relative to
 * its own map image. A map's rotation offset is how far (clockwise) its image
 * must be turned to line up with the reference map, so a direction d in map
 * M's image is d + offset(M) in the reference frame. The viewer faces
 * pov.rotation + offset(povMap) in the reference frame, which is
 * pov.rotation + offset(povMap) - offset(M) in M's image; turning M back by
 * that much makes the viewer's real-world facing direction point up on every
 * floor.
 */

/** Degrees to rotate `map` (clockwise) on a display standing at `pov`. */
export function viewRotation(pov, povMap, map) {
  if (!pov) return 0;
  const angle =
    -(pov.rotation || 0) - (povMap?.rotation || 0) + (map?.rotation || 0);
  return ((angle % 360) + 360) % 360;
}

/** Rotate point (x, y) by `degrees` clockwise around (cx, cy). */
export function rotatePoint(x, y, cx, cy, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** Bounding box of points: [minX, minY, maxX, maxY]. */
export function bounds(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}
