// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Old offset values were stored as percentages of the element's own grid area dimensions.
// Bake them into gridX/gridY and remove the legacy fields so the element is fully
// migrated to the grid-based positioning system on first render.
export function _renderOffset(container, el) {
  el.gridX += ((parseFloat(el.left) || 0) / 100) * el.gridWidth;
  el.gridY += ((parseFloat(el.top) || 0) / 100) * el.gridHeight;
  delete el.left;
  delete el.top;
  container.style.left = el.gridX + "px";
  container.style.top = el.gridY + "px";
}
