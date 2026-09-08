/************************************************************
 * iframeElement.js
 ************************************************************/
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { slideTypeRegistry } from "../slideTypes/slideTypeRegistry.js";
import { resolveTheme } from "../utils/orgThemes.js";

/**
 * Slide type id -> the `integration-*` sizing preset in gridConfig.js. A type
 * with no entry uses the generic medium size.
 */
const SIZE_PRESET_BY_SLIDE_TYPE = {
  1: "ddf-events",
  3: "newsfeed",
  4: "dreambroker",
  5: "newsticker",
  7: "clock",
  8: "drstreams",
  9: "kmd",
  10: "frontdesk",
  11: "winkas",
};

export function addIframe(newElementOverrides = {}) {
  if (window.selectedElementForUpdate) {
    pushCurrentSlideState();

    const element = store.selectedElementData;
    if (newElementOverrides.config) {
      element.config = newElementOverrides.config;
      element.integrationName = newElementOverrides?.integrationName;
    }
    if (newElementOverrides.slideTypeId) {
      element.slideTypeId = newElementOverrides.slideTypeId;
    }

    const iframe = window.selectedElementForUpdate.querySelector("iframe");
    if (iframe && element.slideTypeId != null) {
      slideTypeRegistry
        .initialize()
        .then(() =>
          slideTypeRegistry.generateSlide(element.slideTypeId, element.config),
        )
        .then((url) => (iframe.src = url))
        .catch((err) => console.error("Failed to update slide URL:", err));
    }

    store.dynamicContentUpdateMode = false;
    window.selectedElementForUpdate = null;
  } else {
    if (store.currentSlideIndex < 0) {
      console.warn(
        "No currentSlideIndex selected. Cannot create an iframe element.",
      );
      return;
    }
    pushCurrentSlideState();

    const newId = store.newElementId();

    // Sizing preset, keyed by the slide type's numeric id. It used to be keyed
    // by the display name, which is translated and was written differently in
    // each slide type — "Dreambroker Video" never matched "Dreambroker", so
    // those integrations silently fell back to the generic medium size.
    const defaultSize = getDefaultElementSize(
      "medium",
      SIZE_PRESET_BY_SLIDE_TYPE[newElementOverrides.slideTypeId] ?? null,
    );
    const centeredPos = getCenteredPosition(
      defaultSize.width,
      defaultSize.height,
    );

    const newElement = {
      id: newId,
      type: "iframe",
      gridX: newElementOverrides.gridX ?? defaultSize.x ?? centeredPos.x,
      gridY: newElementOverrides.gridY ?? defaultSize.y ?? centeredPos.y,
      gridWidth: newElementOverrides.gridWidth ?? defaultSize.width,
      gridHeight: newElementOverrides.gridHeight ?? defaultSize.height,
      backgroundColor: newElementOverrides.backgroundColor ?? "transparent",
      zIndex: getNewZIndex(),
      isDynamic: true,
      originSlideIndex: store.currentSlideIndex,
      slideTypeId: newElementOverrides.slideTypeId,
      config: newElementOverrides.config,
      integrationName: newElementOverrides.integrationName,
    };

    store.slides[store.currentSlideIndex].elements.push(newElement);
    loadSlide(store.slides[store.currentSlideIndex]);

    // Re-read the pushed element back out of the store instead of reusing
    // the raw `newElement` reference: the push wraps it in the reactive
    // Proxy that drives collab sync/persistence, and edits must go through
    // that Proxy.
    const pushedElement = store.slides[store.currentSlideIndex].elements.at(-1);
    const newElDom = document.getElementById("el-" + newId);
    if (newElDom) {
      selectElement(newElDom, pushedElement);
    }
  }

  // Note: Modal closing is handled by the respective modal components
}

// Helper function used by the rendering engine in renderSlide.js
export function _renderIframe(el, container) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "none";
  iframe.style.pointerEvents = "none";
  container.appendChild(iframe);

  slideTypeRegistry
    .initialize()
    .then(() =>
      slideTypeRegistry.generateSlide(
        el.slideTypeId,
        withResolvedTheme(el.config),
      ),
    )
    .then((url) => (iframe.src = url))
    .catch((err) => console.error("Failed to generate slide URL:", err));
}

/**
 * The config to render with, once the organisation's theme policy has had its
 * say.
 *
 * Applied here rather than when the slide is saved, so that turning on "only
 * the organisation's own themes" restyles the content that already exists
 * instead of only what is made afterwards — and so that turning it off again
 * puts every one of those slides back on the theme it still has saved. The
 * stored config is never rewritten.
 */
function withResolvedTheme(config) {
  if (!config?.theme) return config;

  const theme = resolveTheme(config.theme);

  return theme === config.theme ? config : { ...config, theme };
}
