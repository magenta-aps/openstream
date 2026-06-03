// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Shared helpers for building custom context menus.
 */

/**
 * Create a positioned, styled context menu container at the event location.
 */
export function createContextMenuContainer(e, { borderRadius = null } = {}) {
  const menu = document.createElement("div");
  menu.className = "custom-context-menu";
  menu.style.position = "absolute";
  menu.style.top = e.clientY + "px";
  menu.style.left = e.clientX + "px";
  menu.style.backgroundColor = "#fff";
  menu.style.border = "1px solid #ccc";
  menu.style.boxShadow = "0 2px 6px rgba(0,0,0,0.2)";
  menu.style.zIndex = "10000";
  menu.style.padding = "5px";
  menu.style.minWidth = "120px";
  if (borderRadius) {
    menu.style.borderRadius = borderRadius;
  }
  return menu;
}

/**
 * Append menu options ({ label, icon?, action }) to the menu as styled items.
 */
export function appendContextMenuOptions(
  menu,
  options,
  { hoverColor = "#eee" } = {},
) {
  options.forEach((opt) => {
    const item = document.createElement("div");
    item.style.padding = "8px 12px";
    item.style.cursor = "pointer";
    item.style.display = "flex";
    item.style.alignItems = "center";
    item.style.gap = "8px";

    // Add icon if specified
    if (opt.icon) {
      const icon = document.createElement("i");
      icon.className = "material-symbols-outlined";
      icon.style.fontSize = "16px";
      icon.textContent = opt.icon;
      item.appendChild(icon);
    }

    const text = document.createElement("span");
    text.textContent = opt.label;
    item.appendChild(text);

    item.addEventListener("mouseenter", () => {
      item.style.backgroundColor = hoverColor;
    });
    item.addEventListener("mouseleave", () => {
      item.style.backgroundColor = "#fff";
    });
    item.addEventListener("click", opt.action);
    menu.appendChild(item);
  });
}

/**
 * Append the menu to the document and close it (via `close`) on the next
 * click outside of it.
 */
export function showContextMenu(menu, close) {
  document.body.appendChild(menu);

  setTimeout(() => {
    function removeMenu(ev) {
      if (!menu.contains(ev.target)) {
        close();
        document.removeEventListener("click", removeMenu);
      }
    }

    document.addEventListener("click", removeMenu);
  }, 0);
}
