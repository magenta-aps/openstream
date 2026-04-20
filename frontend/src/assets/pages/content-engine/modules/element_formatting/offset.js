// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helper function for the render engine to the styling
export function _renderOffset(container, el) {
  container.style.position = "relative";
  if (el.left) {
    container.style.left = el.left;
  }
  if (el.top) {
    container.style.top = el.top;
  }
}
