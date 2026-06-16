// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { showToast } from "../../../../utils/utils.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { loadSlide } from "./renderSlide.js";
import { selectElement } from "./elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { getMaxGridX, getMaxGridY } from "../config/gridConfig.js";
import { gettext } from "../../../../utils/locales.js";

/**
 * Clone an element's data onto the current slide, slightly offset, and select
 * the new element. Every clone path — toolbar/Ctrl+D duplicate, right-click
 * "Duplicate Element", and Ctrl+V / "Paste Element" — goes through here, so the
 * copy is consistently raised to a fresh top-most z-index with its visibility
 * flag initialized. `transform` lets callers further adjust the cloned element
 * before it is added to the slide.
 */
export function cloneElementToCurrentSlide(sourceData, transform = null) {
  pushCurrentSlideState();

  const newElement = JSON.parse(JSON.stringify(sourceData));
  newElement.id = store.newElementId();
  // Slightly offset the cloned element
  newElement.gridX = Math.min(
    newElement.gridX + 1,
    getMaxGridX(newElement.gridWidth),
  );
  newElement.gridY = Math.min(
    newElement.gridY + 1,
    getMaxGridY(newElement.gridHeight),
  );
  // Set the origin slide for the cloned element to the current slide
  newElement.originSlideIndex = store.currentSlideIndex;
  // Reset persistence for the cloned element
  newElement.isPersistent = false;
  // Reset lock state for the cloned element
  newElement.isLocked = false;
  // Initialize visibility state if not present
  if (newElement.isHidden === undefined) {
    newElement.isHidden = false;
  }
  // Raise the copy to the top, considering all persistent elements
  newElement.zIndex = getNewZIndex();

  if (transform) {
    transform(newElement);
  }

  store.slides[store.currentSlideIndex].elements.push(newElement);

  loadSlide(store.slides[store.currentSlideIndex]);

  const newElementDom = document.getElementById("el-" + newElement.id);
  if (newElementDom) {
    selectElement(newElementDom, newElement);
  }
  return newElement;
}

function duplicateElement() {
  if (!store.selectedElementData) {
    showToast(gettext("Please select an element to duplicate."), "Warning");
    return;
  }

  cloneElementToCurrentSlide(store.selectedElementData);
}

export function initDuplicateElement() {
  const duplicateBtn = document.querySelector(
    'button[title="Duplicate Element"]',
  );
  if (duplicateBtn) {
    duplicateBtn.addEventListener("click", duplicateElement);
  }

  document.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable)
    ) {
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        duplicateElement();
      } else if (e.key === "c" || e.key === "C") {
        if (store.selectedElementData) {
          // Keep the element-copy buffer in sync exactly as before.
          window.copiedElementData = JSON.parse(
            JSON.stringify(store.selectedElementData),
          );
          // Only swallow the keystroke (blocking the browser's native copy)
          // when there's no text selection to copy; otherwise let the browser
          // copy the selected text too (e.g. the slide title).
          const hasTextSelection =
            (window.getSelection?.()?.toString() || "").length > 0;
          if (!hasTextSelection) {
            e.preventDefault();
          }
        }
        // With no element selected we no longer preventDefault, so native text
        // copy works again.
      } else if (e.key === "v" || e.key === "V") {
        e.preventDefault();
        if (window.copiedElementData) {
          cloneElementToCurrentSlide(window.copiedElementData);
        }
      }
    }
  });
}
