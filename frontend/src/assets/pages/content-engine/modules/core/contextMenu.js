// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { loadSlide } from "./renderSlide.js";
import { selectElement, deselectElement } from "./elementSelector.js";
import { showToast, queryParams } from "../../../../utils/utils.js";
import { GridUtils } from "../config/gridConfig.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { gettext } from "../../../../utils/locales.js";

// Helper to close existing context menus/submenus.
// options: { except: Element } - an element to keep open (typically a parent menu)
function closeContextMenus(options = {}) {
  const { except } = options;
  document
    .querySelectorAll(".custom-context-menu, .element-type-submenu")
    .forEach((el) => {
      if (
        except &&
        (el === except || el.contains(except) || except.contains(el))
      )
        return;
      if (el && el.parentElement) el.remove();
    });
  // remove backdrop if present
  const back = document.getElementById("context-menu-backdrop");
  if (back && back.parentElement) back.parentElement.removeChild(back);
}

// Global capture-phase click handler ensures clicks outside menus close them
let _globalContextClickHandlerAdded = false;
function _globalContextClickHandler(ev) {
  // Ignore right-clicks (contextmenu) — only handle primary clicks
  if (ev.button === 2) return;
  const menus = document.querySelectorAll(
    ".custom-context-menu, .element-type-submenu",
  );
  if (!menus || menus.length === 0) return;
  // If click is inside any open menu, do nothing
  for (const m of menus) {
    if (m.contains(ev.target)) return;
  }
  // Fallback: check by coordinates in case propagation was stopped
  if (
    typeof document !== "undefined" &&
    ev.clientX != null &&
    ev.clientY != null
  ) {
    try {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      for (const m of menus) {
        if (m.contains(el)) return;
      }
    } catch {
      // ignore
    }
  }
  // Otherwise close all menus
  closeContextMenus();
}

// Use pointerdown with composedPath to better detect clicks even when
// elements call stopPropagation — we defer the close by a microtask so
// other event handlers can run first (ensures we don't close menus that
// open in the same event cycle).
let _globalPointerDownHandlerAdded = false;
function _globalPointerDownHandler(ev) {
  // Ignore right-clicks
  if (ev.button === 2) return;
  const path = ev.composedPath ? ev.composedPath() : ev.path || [];
  const menus = document.querySelectorAll(
    ".custom-context-menu, .element-type-submenu",
  );
  if (!menus || menus.length === 0) return;
  for (const m of menus) {
    if (path.includes(m) || m.contains(ev.target)) return;
  }
  // Fallback: check by coordinates in case composedPath doesn't include target
  if (
    typeof document !== "undefined" &&
    ev.clientX != null &&
    ev.clientY != null
  ) {
    try {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      for (const m of menus) {
        if (m.contains(el)) return;
      }
    } catch {
      // ignore
    }
  }
  // Defer closing to allow other click handlers to run first
  setTimeout(() => closeContextMenus(), 0);
}

// Register global handlers at module load so they run before other handlers
if (typeof document !== "undefined") {
  if (!_globalContextClickHandlerAdded) {
    document.addEventListener("click", _globalContextClickHandler, true);
    _globalContextClickHandlerAdded = true; // eslint-disable-line no-useless-assignment
  }
  if (!_globalPointerDownHandlerAdded) {
    document.addEventListener("pointerdown", _globalPointerDownHandler, true);
    _globalPointerDownHandlerAdded = true; // eslint-disable-line no-useless-assignment
  }
}

// Extra fallback: attach window-level capture handlers for mousedown/touchstart
// to catch interactions that may not surface as pointerdown in some environments
if (typeof window !== "undefined") {
  const _windowHandler = (ev) => {
    try {
      const menus = document.querySelectorAll(
        ".custom-context-menu, .element-type-submenu",
      );
      if (!menus || menus.length === 0) return;
      for (const m of menus) {
        if (m.contains(ev.target)) return;
      }
      closeContextMenus();
    } catch {
      // ignore
    }
  };
  window.addEventListener("mousedown", _windowHandler, true);
  window.addEventListener("touchstart", _windowHandler, true);
}

function createElementContextMenu(e, element, dataObj) {
  e.preventDefault();
  // Close any other open context menus before creating a new one
  closeContextMenus();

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

  const options = [
    {
      label: gettext("Copy Element"),
      action: () => {
        window.copiedElementData = JSON.parse(JSON.stringify(dataObj));
        closeContextMenus();
      },
    },
  ];

  // Only add Delete Element option if the element is not locked
  // Exception: Always show in template editor mode
  // In suborg_templates mode: don't allow deleting elements locked from parent template
  const canDelete =
    !isElementLocked(dataObj) ||
    queryParams.mode === "template_editor" ||
    (queryParams.mode === "suborg_templates" && !dataObj.lockedFromParent);

  if (canDelete) {
    options.push({
      label: gettext("Delete Element"),
      action: () => {
        pushCurrentSlideState();
        store.slides[store.currentSlideIndex].elements = store.slides[
          store.currentSlideIndex
        ].elements.filter((el) => el.id !== dataObj.id);

        // Remove the element from the DOM
        const elementToRemove = document.getElementById("el-" + dataObj.id);
        if (elementToRemove) {
          elementToRemove.remove();
        }

        try {
          deselectElement();
        } catch (err) {
          console.warn(
            "Failed to deselect element during context menu cleanup:",
            err,
          );
          store.selectedElement = null;
          store.selectedElementData = null;
          document
            .querySelectorAll(".element-type-toolbar")
            .forEach((toolbar) =>
              toolbar.classList.replace("d-flex", "d-none"),
            );
          document
            .querySelectorAll(".gradient-border-wrapper")
            .forEach((n) => n.remove());
          document.querySelectorAll(".resize-handle").forEach((h) => {
            h.style.display = "none";
          });
        }

        const elementBgColorBtn = document.querySelector(
          '#selected-element-toolbar button[title="Background Color"]',
        );
        if (elementBgColorBtn) elementBgColorBtn.style.border = "";

        const borderBtn = document.querySelector(
          '#selected-element-toolbar button[title="Border"]',
        );
        if (borderBtn) borderBtn.style.border = "";

        // Clear table cell edit indicators from all tables
        document.querySelectorAll("table").forEach((table) => {
          const allCells = table.querySelectorAll("th, td");
          allCells.forEach((cell) => {
            cell.style.outline = "";

            cell.contentEditable = "false";
          });
        });

        // No need to call loadSlide here as the element is directly removed
        // and store is updated. If loadSlide is essential for other reasons,
        // ensure it doesn't re-add the deleted element.
        // loadSlide(store.slides[store.currentSlideIndex]);
        closeContextMenus();
      },
    });
  }

  // Add Duplicate Element option (always available)
  options.push({
    label: gettext("Duplicate Element"),
    action: () => {
      pushCurrentSlideState();
      const newElement = JSON.parse(JSON.stringify(dataObj));
      newElement.id = store.elementIdCounter++;
      // Slightly offset the duplicated element
      newElement.gridX = Math.min(
        newElement.gridX + 1,
        GridUtils.getMaxGridX(newElement.gridWidth),
      );
      newElement.gridY = Math.min(
        newElement.gridY + 1,
        GridUtils.getMaxGridY(newElement.gridHeight),
      );
      // Set the origin slide for the duplicated element to the current slide
      newElement.originSlideIndex = store.currentSlideIndex;
      // Reset persistence for the duplicated element
      newElement.isPersistent = false;
      // Reset lock state for the duplicated element
      newElement.isLocked = false;
      store.slides[store.currentSlideIndex].elements.push(newElement);
      loadSlide(store.slides[store.currentSlideIndex]);
      const newElementDom = document.getElementById("el-" + newElement.id);
      if (newElementDom) {
        selectElement(newElementDom, newElement);
      }
      closeContextMenus();
    },
  });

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
      item.style.backgroundColor = "#eee";
    });
    item.addEventListener("mouseleave", () => {
      item.style.backgroundColor = "#fff";
    });
    item.addEventListener("click", opt.action);
    menu.appendChild(item);
  });

  document.body.appendChild(menu);

  setTimeout(() => {
    function removeMenu(ev) {
      if (!menu.contains(ev.target)) {
        closeContextMenus();
        document.removeEventListener("click", removeMenu);
      }
    }

    document.addEventListener("click", removeMenu);
  }, 0);
}

function createPasteContextMenu(e) {
  e.preventDefault();
  // Close any other open context menus before creating a new one
  closeContextMenus();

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

  const pasteOption = document.createElement("div");
  pasteOption.textContent = gettext("Paste Element");
  pasteOption.style.padding = "5px 10px";
  pasteOption.style.cursor = "pointer";
  pasteOption.addEventListener("mouseenter", () => {
    pasteOption.style.backgroundColor = "#eee";
  });
  pasteOption.addEventListener("mouseleave", () => {
    pasteOption.style.backgroundColor = "#fff";
  });
  pasteOption.addEventListener("click", () => {
    if (!window.copiedElementData) {
      showToast(gettext("No element has been copied."), "Warning");
      closeContextMenus();
      return;
    }
    pushCurrentSlideState();
    const newElement = JSON.parse(JSON.stringify(window.copiedElementData));
    newElement.id = store.elementIdCounter++;
    newElement.gridX = Math.min(
      newElement.gridX + 1,
      GridUtils.getMaxGridX(newElement.gridWidth),
    );
    newElement.gridY = Math.min(
      newElement.gridY + 1,
      GridUtils.getMaxGridY(newElement.gridHeight),
    );
    newElement.originSlideIndex = store.currentSlideIndex;
    newElement.isPersistent = false;
    newElement.isLocked = false;
    store.slides[store.currentSlideIndex].elements.push(newElement);
    loadSlide(store.slides[store.currentSlideIndex]);
    const newElementDom = document.getElementById("el-" + newElement.id);
    if (newElementDom) {
      selectElement(newElementDom, newElement);
    }
    closeContextMenus();
  });
  menu.appendChild(pasteOption);

  document.body.appendChild(menu);

  setTimeout(() => {
    function removeMenu(ev) {
      if (!menu.contains(ev.target)) {
        closeContextMenus();
        document.removeEventListener("click", removeMenu);
      }
    }

    document.addEventListener("click", removeMenu);
  }, 0);
}

export function initContextMenu() {
  const previewContainer = document.querySelector(".preview-container");
  if (!previewContainer) return;

  // initContextMenu only wires the preview container listener; global handlers
  // are registered at module load.

  previewContainer.addEventListener("contextmenu", (e) => {
    e.preventDefault();

    let target = e.target;
    while (target && !target.classList.contains("slide-element")) {
      target = target.parentElement;
    }
    if (target && target.classList.contains("slide-element")) {
      const elementId = target.id.replace("el-", "");
      const dataObj = store.slides[store.currentSlideIndex].elements.find(
        (el) => el.id == elementId,
      );
      if (dataObj) {
        selectElement(target, dataObj);
        createElementContextMenu(e, target, dataObj);
      }
    } else {
      if (window.copiedElementData) {
        createPasteContextMenu(e);
      }
    }
  });

  // Also add a capture-phase pointerdown on the preview container itself so
  // clicks on slide elements (which might stop propagation) still trigger
  // menu closing. Register only once.
  if (!previewContainer.__contextMenuPointerRegistered) {
    previewContainer.addEventListener(
      "pointerdown",
      (ev) => {
        // If the pointerdown target is inside a menu, ignore
        const menus = document.querySelectorAll(
          ".custom-context-menu, .element-type-submenu",
        );
        for (const m of menus) {
          if (m.contains(ev.target)) return;
        }
        // otherwise close menus
        closeContextMenus();
      },
      true,
    );
    previewContainer.__contextMenuPointerRegistered = true;
  }
}
