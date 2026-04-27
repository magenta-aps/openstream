// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";

/**
 * The Box element is a simple generic box with no content.
 * Default appearance: black background, transparent border.
 */
function addBoxElement() {
  if (store.currentSlideIndex === -1) return;
  pushCurrentSlideState();

  const defaultSize = getDefaultElementSize("medium");
  const centeredPos = getCenteredPosition(
    defaultSize.width,
    defaultSize.height,
  );
  const newBox = {
    id: store.elementIdCounter++,
    type: "box",
    gridX: defaultSize.x ?? centeredPos.x,
    gridY: defaultSize.y ?? centeredPos.y,
    gridWidth: defaultSize.width,
    gridHeight: defaultSize.height,
    backgroundColor: "#000000",
    zIndex: getNewZIndex(),
    originSlideIndex: store.currentSlideIndex,
    isLocked: false,
    isHidden: false,
  };

  store.slides[store.currentSlideIndex].elements.push(newBox);
  loadSlide(store.slides[store.currentSlideIndex]);
  selectElement(document.getElementById("el-" + newBox.id), newBox);
}

/**
 * Render helper used by renderSlide.js
 */
export function _renderBox() {}

export function initBoxElement() {
  const btn = document.querySelector('[data-type="box"]');
  if (btn) {
    btn.addEventListener("click", () => {
      if (store.currentSlideIndex === -1) {
        // can't add without slide
        return;
      }
      // Clear any pending selection-for-update
      window.selectedElementForUpdate = null;
      addBoxElement();
    });
  }
}
