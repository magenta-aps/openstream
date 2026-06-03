// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Restore the separate html, css and js fields of an HTML element from its
 * combined `content` field. Older elements stored the three fields separately;
 * the renderer prefers `content` but legacy code paths still read the split
 * fields.
 */
export function splitHtmlElementContent(element) {
  if (element.type !== "html" || !element.content) return;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(element.content, "text/html");
    element.html = doc.body.innerHTML.trim();
    const styleEl = doc.querySelector("style");
    element.css = styleEl ? styleEl.textContent : "";
    const scriptEl = doc.querySelector("script");
    element.js = scriptEl ? scriptEl.textContent : "";
  } catch (e) {
    console.error("Failed to parse HTML element content", e);
    element.html = element.html || "";
    element.css = element.css || "";
    element.js = element.js || "";
  }
}
