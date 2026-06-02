// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helper function for the render engine to the styling
export function _renderRotate(container, el) {
  container.style.rotate = `${el.rotation}deg `;
}
