// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * iframeElement.js
 ************************************************************/
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { showFrontendSlideTypeModal } from "../slideTypes/frontendSlideTypeModal.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { slideTypeRegistry } from "../slideTypes/slideTypeRegistry.js";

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

    const newId = store.elementIdCounter++;

    // Determine integration type from integrationName for sizing
    let integrationType = null;
    if (newElementOverrides.integrationName) {
      const integrationMap = {
        Clock: "clock",
        "Newsfeed with Image": "newsfeed",
        Newsticker: "newsticker",
        "KMD - Foreningsportalen": "kmd",
        SpeedAdmin: "speedadmin",
        Dreambroker: "dreambroker",
        "DR Streams": "drstreams",
        Winkas: "winkas",
        "DDF Events API": "ddf-events",
        "Frontdesk/LTK Borgerservice": "frontdesk",
      };
      integrationType = integrationMap[newElementOverrides.integrationName];
    }

    const defaultSize = getDefaultElementSize("medium", integrationType);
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

    const newElDom = document.getElementById("el-" + newId);
    if (newElDom) {
      selectElement(newElDom, newElement);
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
    .then(() => slideTypeRegistry.generateSlide(el.slideTypeId, el.config))
    .then((url) => (iframe.src = url))
    .catch((err) => console.error("Failed to generate slide URL:", err));
}

/**
 * Entry point for the "Add Element" menu: open the Integrations & Widgets modal
 * to add a new dynamic element.
 */
export function handleAddDynamicElement() {
  window.selectedElementForUpdate = null;
  // Use frontend modal instead of API-based modal
  showFrontendSlideTypeModal();
}

export function initIframe() {
  document
    .getElementById("change-dynamic-content-btn")
    .addEventListener("click", () => {
      store.dynamicContentUpdateMode = true;
      window.selectedElementForUpdate = store.selectedElement; // Set this for addIframe
      const elementToUpdate = store.selectedElementData;

      // Pass the element to the frontend modal function to load its settings
      if (elementToUpdate?.isDynamic && elementToUpdate?.slideTypeId) {
        showFrontendSlideTypeModal(elementToUpdate);
      } else {
        // Fallback for older elements or if data is missing
        showFrontendSlideTypeModal();
      }
    });
}
