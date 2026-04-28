// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helper function for the render engine to apply the styling
export function _renderMirror(container, el) {
  if (el.mirror) {
    const scaleX = el.mirror.horizontal ? -1 : 1;
    const scaleY = el.mirror.vertical ? -1 : 1;

    // Get existing transform from container
    let existingTransform = container.style.transform || "";

    // Remove any existing scale transforms
    existingTransform = existingTransform
      .replace(/scale[XY]?\([^)]*\)/g, "")
      .trim();

    // Add new scale transform
    const newScale = `scale(${scaleX}, ${scaleY})`;

    if (existingTransform) {
      container.style.transform = `${existingTransform} ${newScale}`;
    } else {
      container.style.transform = newScale;
    }
  }
}
