// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { definePersistedProperty } from "./persistedStateObserver.js";
import { COLLAB_ENABLED } from "../../../../utils/constants.js";

export const store = {
  slides: [],
  lastSlidesStr: JSON.stringify([]),

  currentSlideIndex: -1,
  lastSlideIndex: null,
  slideIdCounter: 1,
  elementIdCounter: 1,
  editorMode: null,
  globalTemplateContext: false,

  slideshowPlayerMetaData: {},

  selectedElement: null,
  selectedElementData: null,

  dynamicContentUpdateMode: false,
  dynamicContentUpdateElement: null,

  emulatedWidth: null,
  emulatedHeight: null,
  currentScale: 1,
  showGrid: false,
  dragSnapSettings: {
    unit: "cells", // "cells" or "pixels"
    amount: 1, // snap amount for uniform / pixel mode
    amountX: null, // snap amount for X-axis in grid (cells) mode
    amountY: null, // snap amount for Y-axis in grid (cells) mode
    snapEnabled: false,
    // Saved values restored when switching back from free mode
    savedUnit: null,
    savedAmount: null,
    savedAmountX: null,
    savedAmountY: null,
    // Grid auto-apply tracking
    isAuto: true, // true if grid size was set automatically
    appliedGridSignature: null, // signature of last auto-applied grid config
  },

  selectedVideoId: null,
  selectedImgId: null,

  slideshowMode: null,

  currentTemplateSlideIndex: null,
  // UI flags
  showElementIndicators: true,
  // Player-mode runtime state (set when entering fullscreen/player mode)
  playerModeState: null,
  // Resolver for slideshow exit when info box is not used
  resolveSlideshowExit: null,
};

/**
 * Ensure slide and element ID counters are ahead of every existing ID
 * to prevent conflicts when new slides/elements are created.
 */
export function syncIdCountersFromSlides() {
  let maxSlideId = 0;
  let maxElementId = 0;
  store.slides.forEach((slide) => {
    if (slide.id > maxSlideId) {
      maxSlideId = slide.id;
    }
    if (slide.elements && Array.isArray(slide.elements)) {
      slide.elements.forEach((element) => {
        if (element.id > maxElementId) {
          maxElementId = element.id;
        }
      });
    }
  });
  store.slideIdCounter = Math.max(store.slideIdCounter || 1, maxSlideId + 1);
  store.elementIdCounter = Math.max(
    store.elementIdCounter || 1,
    maxElementId + 1,
  );
}

definePersistedProperty(store, "slides");
definePersistedProperty(store, "emulatedWidth");
definePersistedProperty(store, "emulatedHeight");

// Collision-free id generation. In collab mode each client must mint ids that
// can't clash with another client's concurrent inserts, so use UUIDs; outside
// collab keep the simple incrementing counters (numeric ids, unchanged).
store.newElementId = () =>
  COLLAB_ENABLED ? crypto.randomUUID() : store.elementIdCounter++;
store.newSlideId = () =>
  COLLAB_ENABLED ? crypto.randomUUID() : store.slideIdCounter++;

let _selectedElement = null;

Object.defineProperty(store, "selectedElement", {
  get() {
    return _selectedElement;
  },
  set(value) {
    if (value === null && _selectedElement) {
      const element = _selectedElement;

      if (element._gradientWrapper) {
        element._gradientWrapper.remove();
        delete element._gradientWrapper;
      }

      if (element._gradientWrapperObserver) {
        element._gradientWrapperObserver.disconnect();
        delete element._gradientWrapperObserver;
      }

      if (element._gradientWrapperParentObserver) {
        element._gradientWrapperParentObserver.disconnect();
        delete element._gradientWrapperParentObserver;
      }

      if (element._gradientWrapperDragHandler) {
        element.removeEventListener(
          "drag",
          element._gradientWrapperDragHandler,
        );
        element.removeEventListener(
          "dragend",
          element._gradientWrapperDragHandler,
        );
        delete element._gradientWrapperDragHandler;
      }
    }

    _selectedElement = value;
  },
  enumerable: true,
  configurable: true,
});

let _selectedElementData = null;

Object.defineProperty(store, "selectedElementData", {
  get() {
    return _selectedElementData;
  },
  set(value) {
    // We import observeValue to ensure the selected element
    // is reactive the second it is picked up by the editor.
    import("./persistedStateObserver.js").then((m) => {
      _selectedElementData = m.observeValue(value);
    });

    // Fallback for immediate assignment if observer is already loaded
    // (Or better, just import observeValue at the top of this file)
    _selectedElementData = value;
  },
  enumerable: true,
  configurable: true,
});
