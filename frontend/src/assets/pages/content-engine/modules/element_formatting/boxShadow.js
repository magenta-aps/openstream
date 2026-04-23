// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

function applyBoxShadow(element, shadowData) {
  const shadow = `${shadowData.horizontalOffset}px ${shadowData.verticalOffset}px ${shadowData.blurRadius}px ${shadowData.spreadRadius}px ${shadowData.color}`;
  element.style.boxShadow = shadow;
}

// Helper function for the render engine to the styling
export function _renderBoxShadow(container, el) {
  if (el.boxShadowData) {
    applyBoxShadow(container, el.boxShadowData);
  } else if (el.boxShadow) {
    // Legacy support for old box shadow format
    container.style.boxShadow = `0px 4px 8px 0px ${el.boxShadow}`;
  }
}
