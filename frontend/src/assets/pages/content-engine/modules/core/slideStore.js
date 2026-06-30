// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { definePersistedProperty } from "./persistedStateObserver.js";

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
  // Grid line colour for the "Show grid" overlay: "dark" or "light". A viewing
  // preference (like showGrid), not persisted per slide.
  gridLineColor: "dark",
  // "Smart guides": red alignment guides + snapping to other elements/slide
  // edges while dragging/resizing. An editor-wide session preference (like
  // showGrid), toggled from the status bar; not persisted per slide.
  smartGuidesEnabled: true,
  dragSnapSettings: {
    unit: "cells", // "cells" or "pixels"
    amount: 1, // snap amount for uniform / pixel mode
    amountX: null, // number of columns in grid (division) mode
    amountY: null, // number of rows in grid (division) mode
    spacingX: 0, // gutter (px) between columns in grid mode
    spacingY: 0, // gutter (px) between rows in grid mode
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
  // Slide margin (px, in slide coordinate space). Insets the snap grid / usable
  // area from the slide edges, e.g. a 3x5 grid with 10px space to all sides.
  slideMargin: { top: 0, right: 0, bottom: 0, left: 0 },
  // Whether the slide margin is enforced; when off the margin has no effect.
  // Toggled by the "Enable/Disable Margins" checkbox, persisted per slide.
  enforceMargin: false,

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
  // Bumped by stopPlayback() every time the standalone render route switches
  // (or stops) what it's showing. A single persistent preview <iframe> renders
  // many slideshows over its lifetime; a running playSlideshow loop captures the
  // generation it started under and bails the moment this moves past it, so
  // switching content can't stack overlapping loops fighting over the DOM.
  playbackGeneration: 0,
  // The countdown setInterval id for the current slide, tracked so stopPlayback()
  // can clear it when a switch interrupts a slide mid-countdown.
  countdownInterval: null,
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

// Collision-free id generation: every client mints UUIDs so concurrent
// inserts from different collaborators can't clash. (Pre-collab content still
// carries numeric ids; the id counters above remain only to tolerate reading
// such data.)
//
// crypto.randomUUID is restricted to secure contexts, so it's undefined when
// the editor is served over plain HTTP from a non-localhost host (e.g. a LAN
// IP — a setup constants.js explicitly supports). Fall back to a getRandomValues
// (also non-secure-safe) RFC-4122 v4 builder so element/slide creation works
// everywhere, with a last-resort Math.random path if even that is unavailable.
function uuidv4() {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10
    const h = [...b].map((x) => x.toString(16).padStart(2, "0"));
    return `${h[0]}${h[1]}${h[2]}${h[3]}-${h[4]}${h[5]}-${h[6]}${h[7]}-${h[8]}${h[9]}-${h[10]}${h[11]}${h[12]}${h[13]}${h[14]}${h[15]}`;
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

store.newElementId = () => uuidv4();
store.newSlideId = () => uuidv4();

// Publish the current preview scale as a CSS custom property so chrome that
// must keep a constant on-screen size (resize handles, drag indicator) can
// counter-scale itself with transform: scale(1 / --ce-preview-scale).
let _currentScale = 1;
Object.defineProperty(store, "currentScale", {
  get() {
    return _currentScale;
  },
  set(value) {
    _currentScale = value;
    if (typeof document !== "undefined" && document.documentElement) {
      const s = Number(value);
      document.documentElement.style.setProperty(
        "--ce-preview-scale",
        Number.isFinite(s) && s > 0 ? String(s) : "1",
      );
    }
  },
  enumerable: true,
  configurable: true,
});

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
