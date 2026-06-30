// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Render hooks: a dependency-inversion seam for renderSlide.js.
 *
 * renderSlide.js is a low-level rendering module that needs to call into
 * higher-level interaction modules (element selection, drag/resize, the slide
 * selector UI, the slideshow player and lock indicators) while it builds the
 * DOM. Importing those modules directly created import cycles, because they all
 * import loadSlide/updateSlideElement back from renderSlide.js.
 *
 * Instead, renderSlide.js calls these hooks, and the interaction modules are
 * wired in once at startup via registerRenderHooks() (see main.js). The
 * defaults are no-ops so renderSlide stays safe if a hook is ever unregistered.
 */
export const renderHooks = {
  selectElement: () => {},
  deselectElement: () => {},
  hideElementToolbars: () => {},
  hideResizeHandles: () => {},
  makeDraggable: () => {},
  makeResizable: () => {},
  updateSlideSelector: () => {},
  playSlideshow: async () => {},
  stopPlayback: () => {},
  addLockIndicatorsToElements: () => {},
  updateSlideshowTitle: () => {},
};

/**
 * Register one or more interaction functions for renderSlide.js to call.
 * Call this once during editor startup, before the first slide is rendered.
 */
export function registerRenderHooks(hooks) {
  Object.assign(renderHooks, hooks);
}
