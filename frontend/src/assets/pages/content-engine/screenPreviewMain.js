// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Lean entry for the screen-preview route (?mode=screen-preview), used by the
// preview iframe embedded in the manage-displays edit modal. It renders what a
// display is currently playing, read-only.
//
// Like renderMain.js it deliberately does NOT import the editor — only what's
// needed to render slides. The difference from playerMain.js is that it
// authenticates the active-content fetch with the logged-in user's bearer token
// (no apiKey) and writes nothing to localStorage, so embedding it same-origin
// can't pollute the parent page's storage. The full editor lives in
// editorMain.js and is dispatched to from main.js for the editing modes.
//
// Keeping this path slim matters because every preview iframe is its own JS
// realm: it must parse + compile + execute its entry from scratch (the HTTP
// cache doesn't save that CPU cost). That per-realm cost is what made previews
// feel slow — markedly so in Firefox, which caches compiled bytecode across
// realms less aggressively than Chrome.

import "./style.scss";
import { translateHTML } from "../../utils/locales";
import { fetchTextFormattingSettings } from "../../utils/textFormattingSettings.js";
import { syncGridConfigWithCSS } from "./modules/config/gridConfig.js";
import { initScreenPreviewMode } from "./modules/core/renderSlide.js";
import { registerRenderHooks } from "./modules/core/renderHooks.js";
import { playSlideshow } from "./modules/core/slideshowPlayer.js";
// Side-effect import: registers every element renderer in the registry that
// renderSlide.js looks up. Without it, slides render with no element content.
import "./modules/elements/registerElementRenderers.js";

translateHTML();
syncGridConfigWithCSS();

// renderSlide calls into the player through this hook to auto-advance linear
// slideshows; the other interaction hooks (selection, drag/resize, slide
// selector, lock indicators) stay no-ops since there's no editor chrome here.
registerRenderHooks({ playSlideshow });

// Fonts are fetched inside initScreenPreviewMode (ensureFontsReady); text
// formatting defaults are needed before text elements render, so load them first.
await fetchTextFormattingSettings();

initScreenPreviewMode();
