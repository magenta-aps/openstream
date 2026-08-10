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
    id: store.newElementId(),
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

  // Re-read the pushed element back out of the store instead of reusing the
  // raw `newBox` reference: the push wraps it in the reactive Proxy that
  // drives collab sync/persistence, and edits must go through that Proxy.
  const pushedBox = store.slides[store.currentSlideIndex].elements.at(-1);
  selectElement(document.getElementById("el-" + newBox.id), pushedBox);
}

/**
 * Render helper used by renderSlide.js
 */
export function _renderBox() {}

/**
 * Entry point for the "Add Element" menu: add a new box element to the slide.
 */
export function handleAddBox() {
  // Clear any pending selection-for-update
  window.selectedElementForUpdate = null;
  addBoxElement();
}
