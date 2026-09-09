// Helper function for the render engine to the styling
export function _renderOpacity(container, el) {
  container.style.setProperty("opacity", el.opacity, "important");
}
