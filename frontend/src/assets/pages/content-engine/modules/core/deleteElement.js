// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { isElementLocked } from "../element_formatting/lockElement.js";
import { queryParams, shouldBlockDelete } from "../../../../utils/utils.js";
import {
  hideResizeHandles,
  removeGradientWrapper,
  resetElementToolbarIndicators,
} from "./elementSelector.js";
import { releaseLock } from "./collab/collabLocks.js";
import { getElementEditorDisposer } from "../elements/elementRendererRegistry.js";

let deleteLock = false;

export function initDeleteElement() {
  document.addEventListener("keydown", handleDeleteKeydown);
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

  // Collab: drop this client's lock on the just-deleted element. The delete
  // path clears selection directly (not via deselectElement), so without this
  // the lock would survive in awareness and re-attach to the element if it is
  // restored by undo — leaving it shown as locked to other users. No-op when
  // collab is off.
  releaseLock();

  document
    .querySelectorAll(".element-type-toolbar")
    .forEach((toolbar) => toolbar.classList.replace("d-flex", "d-none"));

  resetElementToolbarIndicators();
}

function handleDeleteKeydown(e) {
  if ((e.key !== "Delete" && e.key !== "Backspace") || !store.selectedElement) {
    return;
  }

  // Only yield to fields where Delete/Backspace edit text; a focused slider,
  // checkbox or button doesn't use Delete, so let it remove the element.
  if (shouldBlockDelete(document.activeElement)) {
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

  // Destroy the element's editor instance (tiptap) so it isn't leaked.
  getElementEditorDisposer(elementToDelete.type)?.(elementToDelete.id);

  clearSelectionAfterDelete();
}
