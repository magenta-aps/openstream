// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import {
  getResolutionForAspectRatio,
  findAspectRatioValueByDimensions,
} from "../../../../utils/availableAspectRatios.js";
import { syncGridToCurrentSlide } from "../config/gridConfig.js";

/**
 * Get the aspect ratio value matching the current emulated resolution
 */
export function getCurrentAspectRatio() {
  if (!store.emulatedWidth || !store.emulatedHeight) {
    return null;
  }

  return findAspectRatioValueByDimensions(
    store.emulatedWidth,
    store.emulatedHeight,
  );
}

/**
 * Set the resolution based on aspect ratio and update resolution modal.
 * Pass `syncGrid: true` to also sync the grid config to the current slide
 * (used by the template editors).
 */
export function setResolutionFromAspectRatio(
  aspectRatio,
  { syncGrid = false } = {},
) {
  const { width, height } = getResolutionForAspectRatio(aspectRatio);
  store.emulatedWidth = width;
  store.emulatedHeight = height;

  // Update resolution modal to show the correct active option
  updateResolutionModalSelection(width, height);

  // Update the aspect ratio display in the UI
  updateAspectRatioDisplay();

  // Trigger zoom adjustment to fit the new aspect ratio
  // (dynamic imports to avoid circular dependencies)
  setTimeout(async () => {
    const { scaleAllSlides } = await import("./renderSlide.js");
    const { updateAllSlidesZoom } = await import("../utils/zoomController.js");
    scaleAllSlides();
    updateAllSlidesZoom();
  }, 50);

  if (syncGrid) {
    syncGridToCurrentSlide();
  }
}

/**
 * Update the resolution modal to show the correct active selection
 */
export function updateResolutionModalSelection(width, height) {
  const options = document.querySelectorAll(".resolution-option");
  options.forEach((option) => {
    const optionWidth = parseInt(option.getAttribute("data-width"), 10);
    const optionHeight = parseInt(option.getAttribute("data-height"), 10);

    if (optionWidth === width && optionHeight === height) {
      option.classList.add("active");
    } else {
      option.classList.remove("active");
    }
  });
}

/**
 * Update the aspect ratio display in the UI
 */
export function updateAspectRatioDisplay() {
  const currentAspectRatio = getCurrentAspectRatio();
  const aspectRatioElement = document.getElementById("aspect-ratio");
  const aspectRatioValueElement = document.getElementById("aspect-ratio-value");

  if (aspectRatioElement) {
    aspectRatioElement.innerText = currentAspectRatio;
  }
  if (aspectRatioValueElement) {
    aspectRatioValueElement.innerText = currentAspectRatio;
  }
}
