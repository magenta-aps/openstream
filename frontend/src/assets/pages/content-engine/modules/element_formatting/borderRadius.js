// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

export function applyBorderRadiusToElement(element, radius, corners) {
  if (corners.all) {
    element.style.borderRadius = `${radius}px`;
  } else {
    element.style.borderTopLeftRadius = corners.topLeft ? `${radius}px` : "0";
    element.style.borderTopRightRadius = corners.topRight ? `${radius}px` : "0";
    element.style.borderBottomRightRadius = corners.bottomRight
      ? `${radius}px`
      : "0";
    element.style.borderBottomLeftRadius = corners.bottomLeft
      ? `${radius}px`
      : "0";
  }
}

// Helper function for the render engine
export function _renderBorderRadius(container, el) {
  if (el.borderRadius && el.borderRadiusCorners) {
    applyBorderRadiusToElement(
      container,
      el.borderRadius,
      el.borderRadiusCorners,
    );
  } else if (el.rounded) {
    // Legacy support for old "rounded" property (Bootstrap rounded class)
    container.classList.add("rounded");
  }
}
