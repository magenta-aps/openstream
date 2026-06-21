// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import {
  selectElement,
  deselectElement,
  resetElementToolbarIndicators,
} from "./elementSelector.js";
import { cloneElementToCurrentSlide } from "./duplicateElement.js";
import { getElementEditorDisposer } from "../elements/elementRendererRegistry.js";
import {
  createContextMenuContainer,
  appendContextMenuOptions,
  showContextMenu,
} from "./contextMenuUtils.js";
import { showToast, queryParams } from "../../../../utils/utils.js";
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

// Check whether an event happened inside any open menu. Checks the event
// target (and optionally its composedPath), with an elementFromPoint
// fallback in case propagation was stopped.
function isEventInsideMenus(ev, menus, path = null) {
  for (const m of menus) {
    if ((path && path.includes(m)) || m.contains(ev.target)) return true;
  }
  // Fallback: check by coordinates
  if (
    typeof document !== "undefined" &&
    ev.clientX != null &&
    ev.clientY != null
  ) {
    try {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      for (const m of menus) {
        if (m.contains(el)) return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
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
  if (isEventInsideMenus(ev, menus)) return;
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
  if (isEventInsideMenus(ev, menus, path)) return;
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

  const menu = createContextMenuContainer(e);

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
  // In suborg_templates mode: don't allow deleting elements locked from the
  // parent template. The old `lockedFromParent` flag's producer was removed, so
  // that check silently always passed; use the canonical predicate instead — a
  // parent-locked element has preventSettingsChanges with no suborg-local lock
  // override (mirrors hasParentTemplateLock in slideElementsSidebar.js).
  const lockedFromParentTemplate =
    Boolean(dataObj?.preventSettingsChanges) &&
    dataObj?.lockedSettingsSubOrgTemplate == null;
  const canDelete =
    !isElementLocked(dataObj) ||
    queryParams.mode === "template_editor" ||
    (queryParams.mode === "suborg_templates" && !lockedFromParentTemplate);

  if (canDelete) {
    options.push({
      label: gettext("Delete Element"),
      action: () => {
        pushCurrentSlideState();
        // Remove from whichever slide holds the element; a pinned element lives
        // on its origin slide, not necessarily the current one.
        store.slides.forEach((slide) => {
          slide.elements = slide.elements.filter((el) => el.id !== dataObj.id);
        });

        // Remove the element from the DOM
        const elementToRemove = document.getElementById("el-" + dataObj.id);
        if (elementToRemove) {
          elementToRemove.remove();
        }

        // Destroy the element's editor instance (tiptap) so it isn't leaked.
        getElementEditorDisposer(dataObj.type)?.(dataObj.id);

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

        resetElementToolbarIndicators();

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
      cloneElementToCurrentSlide(dataObj);
      closeContextMenus();
    },
  });

  appendContextMenuOptions(menu, options);
  showContextMenu(menu, closeContextMenus);
}

function createPasteContextMenu(e) {
  e.preventDefault();
  // Close any other open context menus before creating a new one
  closeContextMenus();

  const menu = createContextMenuContainer(e);

  appendContextMenuOptions(menu, [
    {
      label: gettext("Paste Element"),
      action: () => {
        if (!window.copiedElementData) {
          showToast(gettext("No element has been copied."), "Warning");
          closeContextMenus();
          return;
        }
        cloneElementToCurrentSlide(window.copiedElementData);
        closeContextMenus();
      },
    },
  ]);

  showContextMenu(menu, closeContextMenus);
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
      // Persistent (and unpinned) elements render on the current slide but
      // their data lives on their origin slide, so search every slide — not
      // just the current one — or right-click is dead on a pinned element
      // viewed from another slide.
      const dataObj = store.slides
        .flatMap((slide) => slide.elements || [])
        .find((el) => el.id == elementId);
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
