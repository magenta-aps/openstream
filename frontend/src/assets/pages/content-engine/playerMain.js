// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Lean entry for the on-prem display player (?mode=slideshow-player), reached
// from connect-screen / manage-displays. Like renderMain.js it renders content
// read-only and deliberately leaves out the editor (sidebars, modals, undo/
// redo, drag/resize, tiptap/monaco editing, etc.). It differs from renderMain
// only in driving the live screen player — fetching active content, the SSE
// live-reload and display scaling — all of which live inside
// initSlideshowPlayerMode().
//
// This matters more here than for previews: the player runs continuously on
// signage hardware that is often low-powered, so a ~0.9 MB entry instead of the
// full ~2.4 MB editor bundle cuts boot time and memory. The editor's per-mode
// init (initCommonEditorFeatures, sidebars, status bar, zoom controller, ...)
// is intentionally absent — the slideshow-player branch never called any of it;
// it only ran the shared top-level setup replicated below plus the player.

import "./style.scss";
import { translateHTML } from "../../utils/locales";
import {
  updateNavbarUsername,
  updateNavbarBranchName,
  makeActiveInNav,
  initSignOutButton,
  initOrgUrlRouting,
} from "../../utils/utils.js";
import { fetchTextFormattingSettings } from "../../utils/textFormattingSettings.js";
import { syncGridConfigWithCSS } from "./modules/config/gridConfig.js";
import {
  initSlideshowPlayerMode,
  scaleAllSlides,
} from "./modules/core/renderSlide.js";
import { registerRenderHooks } from "./modules/core/renderHooks.js";
import { playSlideshow } from "./modules/core/slideshowPlayer.js";
// Side-effect import: registers every element renderer (incl. iframe slide
// types) that renderSlide.js looks up. Without it, slides render empty.
import "./modules/elements/registerElementRenderers.js";

// Text formatting defaults must be loaded before any text renders; fonts are
// fetched inside initSlideshowPlayerMode (ensureFontsReady).
await fetchTextFormattingSettings();

translateHTML();
updateNavbarUsername();
updateNavbarBranchName();
syncGridConfigWithCSS();

// renderSlide drives playback through this hook; the editor-only hooks
// (selection, drag/resize, slide selector, lock indicators) stay no-ops since
// the display has no editor chrome to update.
registerRenderHooks({ playSlideshow });

const sideNavLink = document.querySelector('a[href="/manage-content/"]');
if (sideNavLink) sideNavLink.classList.add("active");

// Re-fit slides whenever the stage resizes (e.g. display orientation change).
const container =
  document.querySelector(".preview-column .preview-container") ||
  document.querySelector(".preview-container");
if (container) {
  new ResizeObserver(() => scaleAllSlides()).observe(container);
}

initSignOutButton();
makeActiveInNav("");
initOrgUrlRouting();

initSlideshowPlayerMode();
