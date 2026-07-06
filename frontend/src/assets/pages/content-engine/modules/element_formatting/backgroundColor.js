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
