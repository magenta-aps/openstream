// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Builds the `{ id, position }` update list from the current DOM row order of a
 * sortable table body. Positions are 1-based and follow the visual order.
 */
export function buildReorderUpdates(tableBody) {
  const rows = Array.from(tableBody.querySelectorAll("tr"));
  return rows.map((row, index) => ({
    id: row.dataset.id,
    position: index + 1,
  }));
}

/**
 * Applies a list of `{ id, position }` updates to a list of items, returning a
 * new array (in update order) with the matching items' positions set. Items not
 * present in `updates` are dropped.
 */
export function applyReorderUpdates(items, updates) {
  const itemsById = new Map(
    items.map((item) => [String(item.id), { ...item }]),
  );
  return updates
    .map(({ id, position }) => {
      const item = itemsById.get(String(id));
      if (!item) return null;
      item.position = position;
      return item;
    })
    .filter(Boolean);
}
