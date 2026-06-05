// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { queryParams } from "../../../../utils/utils.js";
import {
  hideResizeHandles,
  removeGradientWrapper,
  resetElementToolbarIndicators,
} from "./elementSelector.js";

let deleteLock = false;

export function initDeleteElement() {
  document.addEventListener("keydown", handleDeleteKeydown);
}

/** Whether focus is in a text field, where Delete/Backspace should edit text. */
function isTypingTarget(activeElement) {
  return Boolean(
    activeElement &&
      (activeElement.tagName === "INPUT" || activeElement.isContentEditable),
  );
}

/** Remove the element from the store: from every slide if persistent, else the current slide. */
function removeElementFromStore(elementToDelete) {
  if (elementToDelete.isPersistent) {
    // For persistent elements, find and remove it from whichever slide it belongs to.
    store.slides.forEach((slide) => {
      slide.elements = slide.elements.filter(
        (el) => el.id !== elementToDelete.id,
      );
    });
  } else {
    // For non-persistent elements, just remove from the current slide
    store.slides[store.currentSlideIndex].elements = store.slides[
      store.currentSlideIndex
    ].elements.filter((el) => el.id !== elementToDelete.id);
  }
}

/** Tear down an element's gradient wrapper, resize handles, observer, and helpers. */
function cleanupElementNode(elementNode) {
  removeGradientWrapper(elementNode);

  if (typeof elementNode._cleanupResizeHandles === "function") {
    elementNode._cleanupResizeHandles();
    delete elementNode._cleanupResizeHandles;
  } else {
    if (elementNode._resizerObserver) {
      elementNode._resizerObserver.disconnect();
      delete elementNode._resizerObserver;
    }

    if (Array.isArray(elementNode._resizeHandles)) {
      elementNode._resizeHandles.forEach((handle) => {
        if (handle?.parentNode) {
          handle.parentNode.removeChild(handle);
        }
      });
      delete elementNode._resizeHandles;
    }

    if (elementNode._resizeHandle) {
      if (
        !elementNode._resizeHandles ||
        !elementNode._resizeHandles.includes(elementNode._resizeHandle)
      ) {
        elementNode._resizeHandle.remove();
      }
      delete elementNode._resizeHandle;
    }
  }

  if (elementNode._updateResizerPosition) {
    delete elementNode._updateResizerPosition;
  }
}

/** Clear the selection state and hide the element toolbars after a deletion. */
function clearSelectionAfterDelete() {
  hideResizeHandles();

  store.selectedElement = null;
  store.selectedElementData = null;
  document
    .querySelectorAll(".element-type-toolbar")
    .forEach((toolbar) => toolbar.classList.replace("d-flex", "d-none"));

  resetElementToolbarIndicators();
}

function handleDeleteKeydown(e) {
  if ((e.key !== "Delete" && e.key !== "Backspace") || !store.selectedElement) {
    return;
  }

  if (isTypingTarget(document.activeElement)) {
    return;
  }

  e.preventDefault();
  e.stopPropagation();

  if (deleteLock) {
    return;
  }
  deleteLock = true;
  setTimeout(() => {
    deleteLock = false;
  }, 300);

  if (store.currentSlideIndex <= -1) {
    return;
  }

  const elementNode = store.selectedElement;
  const elementToDelete = store.selectedElementData;

  // Check if the element is locked - if so, prevent deletion
  // Exception: Allow deletion in template editor mode
  if (
    isElementLocked(elementToDelete) &&
    queryParams.mode !== "template_editor"
  ) {
    return;
  }

  pushCurrentSlideState();

  removeElementFromStore(elementToDelete);

  if (elementNode) {
    cleanupElementNode(elementNode);
    elementNode.remove();
  }

  clearSelectionAfterDelete();
}
