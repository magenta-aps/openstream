// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { queryParams } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import { showToast } from "../../../../utils/utils.js";

export function initLockElement() {
  const lockButton = document.getElementById("lock-element-btn");
  if (lockButton) {
    // Show/hide and allow toggling depending on selection; handler toggles lock in any mode
    lockButton.addEventListener("click", () => {
      if (store.selectedElementData) {
        toggleElementLock();
      }
    });
  }
}

function toggleElementLock() {
  if (!store.selectedElementData) return;
  // Prevent toggling when template enforces settings and we're outside template editor
  if (
    queryParams.mode !== "template_editor" &&
    store.selectedElementData.preventSettingsChanges
  ) {
    try {
      showToast(
        gettext("This element's settings are enforced by the template."),
        "Info",
      );
    } catch (err) {
      console.warn("Failed to show toast:", err);
    }
    return;
  }

  pushCurrentSlideState();

  const isLocked = store.selectedElementData.isLocked;
  store.selectedElementData.isLocked = !isLocked;
  const nowLocked = store.selectedElementData.isLocked;

  // Update visual feedback
  const lockButton = document.getElementById("lock-element-btn");
  updateLockButtonState(lockButton, nowLocked);

  // Update element class for styling (keep for hover effect)
  if (store.selectedElement) {
    store.selectedElement.classList.toggle("is-locked", nowLocked);

    const resizeHandles = Array.isArray(store.selectedElement._resizeHandles)
      ? store.selectedElement._resizeHandles
      : store.selectedElement._resizeHandle
        ? [store.selectedElement._resizeHandle]
        : Array.from(
            store.selectedElement.querySelectorAll(".resize-handle"),
          );
    resizeHandles.forEach((handle) => {
      handle.style.display = nowLocked ? "none" : "block";
    });
  }
}

function updateLockButtonState(button, isLocked) {
  if (!button) return;

  const icon = button.querySelector(".material-symbols-outlined");
  if (isLocked) {
    button.classList.remove("btn-secondary");
    button.classList.add("btn-primary");
    icon.textContent = "lock";
    button.setAttribute(
      "data-bs-title",
      gettext("Unlock element movement and resizing"),
    );
  } else {
    button.classList.remove("btn-primary");
    button.classList.add("btn-secondary");
    icon.textContent = "lock_open";
    button.setAttribute(
      "data-bs-title",
      gettext(
        "Lock element to prevent movement and resizing when template is used",
      ),
    );
  }
}


export function updateLockButtonForSelectedElement() {
  const lockButton = document.getElementById("lock-element-btn");
  if (!lockButton) return;
  if (store.selectedElementData) {
    const isLocked = store.selectedElementData.isLocked || false;
    updateLockButtonState(lockButton, isLocked);
    lockButton.style.display = "flex";
    // Make interactive in any mode; if you want non-interactive in non-template mode,
    // we can change this to pointerEvents = 'none' when queryParams.mode !== 'template_editor'
    lockButton.style.pointerEvents = "auto";
    lockButton.style.opacity = "1";
  } else {
    lockButton.style.display = "none";
  }
}

export function isElementLocked(elementData) {
  return elementData && elementData.isLocked === true;
}

// Function to add lock indicators to all locked elements when rendering
export function addLockIndicatorsToElements() {
  // Lock indicators removed - toolbar indication is sufficient
  return;
}
