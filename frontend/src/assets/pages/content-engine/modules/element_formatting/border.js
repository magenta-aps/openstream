// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

export function applyBorderToElement(element, thickness, color, sides) {
  if (!thickness) {
    element.style.border = "";
    element.style.borderTop = "";
    element.style.borderRight = "";
    element.style.borderBottom = "";
    element.style.borderLeft = "";
    return;
  }

  const borderValue = `${thickness}px solid ${color}`;

  // Clear any existing shorthand border
  element.style.border = "";

  // Apply to individual sides
  element.style.borderTop = sides.top ? borderValue : "";
  element.style.borderRight = sides.right ? borderValue : "";
  element.style.borderBottom = sides.bottom ? borderValue : "";
  element.style.borderLeft = sides.left ? borderValue : "";
}

// Helper function for the render engine to the styling
export function _renderBorder(container, el) {
  if (el.borderData) {
    applyBorderToElement(
      container,
      el.borderData.thickness,
      el.borderData.color,
      el.borderData.sides,
    );
  } else if (el.border && typeof el.border === "string") {
    // Legacy support for old border format
    container.style.border = el.border;
  }
}
