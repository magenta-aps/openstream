// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Helper to enter/exit player mode (fullscreen preview + hide editor chrome).
 * This centralizes the logic so slideshow and interactive modes share behavior.
 */
import { store } from "./slideStore.js";

/** Hide the navbar, sidebar, and top panel; return the elements that were hidden. */
function hideEditorChrome() {
  const navbar = document.querySelector("#navigation");
  const leftSidebar = document.querySelector(".sidebar");
  const topPanel = document.querySelector(".top-panel");

  const hiddenEls = [];
  if (navbar && !navbar.classList.contains("d-none")) {
    navbar.classList.add("d-none");
    hiddenEls.push(navbar);
  }
  if (leftSidebar && !leftSidebar.classList.contains("d-none")) {
    leftSidebar.classList.add("d-none");
    hiddenEls.push(leftSidebar);
  }
  if (topPanel && !topPanel.classList.contains("d-none")) {
    topPanel.classList.add("d-none");
    hiddenEls.push(topPanel);
  }
  return hiddenEls;
}

/**
 * Force an element to the emulated slide dimensions using inline !important so
 * it overrides any player-mode stylesheet rules that force 100% sizing. No-op
 * if the element is missing or the emulated size is unknown.
 */
function applyEmulatedSize(element) {
  if (
    !element ||
    typeof store === "undefined" ||
    !store.emulatedWidth ||
    !store.emulatedHeight
  ) {
    return;
  }
  element.style.setProperty("width", store.emulatedWidth + "px", "important");
  element.style.setProperty("height", store.emulatedHeight + "px", "important");
}

/**
 * Make the preview container fill the viewport (without resizing its children
 * to 100vw/vh) and pin the inner wrappers to the emulated slide size, so the
 * centralized scaling logic in `scaleSlide` keeps working.
 */
function applyPlayerModeLayout(
  previewContainer,
  previewSlide,
  zoomWrapper,
  gridContainer,
) {
  // Use inset positioning so the container fills the viewport without
  // forcing its internal children to resize to 100vw/100vh.
  Object.assign(previewContainer.style, {
    position: "fixed",
    inset: "0",
    // keep overflow hidden so fit-scaling centers correctly
    overflow: "hidden",
    // slightly lower than info box (which uses 1001) so controls remain clickable
    zIndex: "1000",
  });

  // Ensure preview slide keeps its own positioning rules (reset if needed)
  if (previewSlide) {
    previewSlide.style.position = previewSlide.style.position || "absolute";
    previewSlide.style.transformOrigin =
      previewSlide.style.transformOrigin || "center";
    applyEmulatedSize(previewSlide);
  }
  applyEmulatedSize(zoomWrapper);
  applyEmulatedSize(gridContainer);
}

/** Hide common overlay elements (slide counter / countdown) if present. */
function hideOverlayElements() {
  const slideCounter = document.getElementById("slideCounter");
  const countdownEl = document.getElementById("countdown");
  if (slideCounter) slideCounter.style.display = "none";
  if (countdownEl) countdownEl.style.display = "none";
}

export function enterPlayerMode(previewContainer) {
  try {
    // Idempotent: a persistent render-preview iframe re-enters player mode on
    // every content switch. Without this guard the second entry would capture
    // the already-player-mode inline styles as "original", so a later exit would
    // restore to the wrong (player-mode) styles. Already in player mode → no-op.
    if (store?.playerModeState) {
      return store.playerModeState;
    }

    document.body.classList.add("player-mode");

    const hiddenEls = hideEditorChrome();

    // Capture inline styles for preview container and inner preview elements
    const previewSlide = previewContainer
      ? previewContainer.querySelector(".preview-slide")
      : null;
    const zoomWrapper = previewContainer
      ? previewContainer.querySelector(".zoom-wrapper")
      : null;
    const gridContainer = zoomWrapper
      ? zoomWrapper.querySelector(".grid-container")
      : null;

    const originalStyles = previewContainer
      ? {
          previewContainerCss: previewContainer.style.cssText,
          previewSlideCss: previewSlide ? previewSlide.style.cssText : null,
          zoomWrapperCss: zoomWrapper ? zoomWrapper.style.cssText : null,
          gridContainerCss: gridContainer ? gridContainer.style.cssText : null,
        }
      : null;

    if (previewContainer) {
      applyPlayerModeLayout(
        previewContainer,
        previewSlide,
        zoomWrapper,
        gridContainer,
      );
    }

    hideOverlayElements();

    const state = { previewContainer, originalStyles, hiddenEls };
    // store state centrally
    if (store) store.playerModeState = state;
    return state;
  } catch (e) {
    console.warn("enterPlayerMode failed:", e);
    return null;
  }
}

/**
 * Re-apply the emulated slide size to the player-mode preview elements using
 * the CURRENT store dimensions. The persistent render-preview iframe stays in
 * player mode across content switches (enterPlayerMode is idempotent), so when
 * it switches to content of a different resolution the size captured at first
 * entry would be stale — the centered scaling (translate(-50%,-50%)) depends on
 * the preview slide's own size, so refresh it. No-op if not in player mode.
 */
export function refreshPlayerModeSize() {
  const previewContainer = store?.playerModeState?.previewContainer;
  if (!previewContainer) return;
  const previewSlide = previewContainer.querySelector(".preview-slide");
  const zoomWrapper = previewContainer.querySelector(".zoom-wrapper");
  const gridContainer = zoomWrapper?.querySelector(".grid-container");
  applyEmulatedSize(previewSlide);
  applyEmulatedSize(zoomWrapper);
  applyEmulatedSize(gridContainer);
}

export function exitPlayerMode() {
  try {
    const state = store?.playerModeState;
    document.body.classList.remove("player-mode");

    if (!state) return;

    const { previewContainer, originalStyles, hiddenEls } = state;
    if (previewContainer && originalStyles) {
      // Restore the preview container's entire inline cssText
      if (originalStyles.previewContainerCss !== undefined) {
        previewContainer.style.cssText = originalStyles.previewContainerCss;
      }
      const previewSlide = previewContainer.querySelector(".preview-slide");
      const zoomWrapper = previewContainer.querySelector(".zoom-wrapper");
      const gridContainer = zoomWrapper?.querySelector(".grid-container");

      if (previewSlide && originalStyles.previewSlideCss !== null) {
        previewSlide.style.cssText =
          originalStyles.previewSlideCss || previewSlide.style.cssText;
      }
      if (zoomWrapper && originalStyles.zoomWrapperCss !== null) {
        zoomWrapper.style.cssText =
          originalStyles.zoomWrapperCss || zoomWrapper.style.cssText;
      }
      if (gridContainer && originalStyles.gridContainerCss !== null) {
        gridContainer.style.cssText =
          originalStyles.gridContainerCss || gridContainer.style.cssText;
      }
    }

    if (Array.isArray(hiddenEls)) {
      hiddenEls.forEach((el) => {
        el.classList.remove("d-none");
      });
    }

    // Restore overlay elements display
    const slideCounter = document.getElementById("slideCounter");
    const countdownEl = document.getElementById("countdown");
    if (slideCounter) slideCounter.style.display = "";
    if (countdownEl) countdownEl.style.display = "";

    // Clear stored state
    store.playerModeState = null;
  } catch (e) {
    console.warn("exitPlayerMode failed:", e);
  }
}
