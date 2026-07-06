export function _renderGrayscale(container, el) {
  if (typeof el.grayscale === "number" && el.grayscale > 0) {
    const prevFilter = container.style.getPropertyValue("filter") || "";
    const newFilter = prevFilter.replace(/grayscale\([^)]*\)/g, "").trim();
    container.style.setProperty(
      "filter",
      `${newFilter} grayscale(${el.grayscale}%)`.trim(),
      "important",
    );
  }
}
