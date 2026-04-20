// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

export function _renderBlur(container, el) {
  if (typeof el.blur === "number" && el.blur > 0) {
    const prevFilter = container.style.getPropertyValue("filter") || "";
    const newFilter = prevFilter.replace(/blur\([^)]*\)/g, "").trim();
    container.style.setProperty(
      "filter",
      `${newFilter} blur(${el.blur}px)`.trim(),
      "important",
    );
  }
}
