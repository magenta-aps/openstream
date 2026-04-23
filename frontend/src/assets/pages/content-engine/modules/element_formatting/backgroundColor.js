// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { hexToRGBA } from "../utils/colorUtils.js";

// Helper function for the render engine to the styling
export function _renderBackgroundColor(container, el) {
  if (typeof el.backgroundOpacity === "number") {
    container.style.backgroundColor = hexToRGBA(
      el.backgroundColor,
      el.backgroundOpacity,
    );
  } else {
    container.style.backgroundColor = el.backgroundColor;
  }
}
