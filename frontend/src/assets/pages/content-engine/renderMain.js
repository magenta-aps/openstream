// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Lean entry for the standalone render route (?mode=render), used by the
// preview iframes on the overview pages (manage-content / manage-templates),
// the version-history preview popover, and any direct render-route embed. It
// deliberately does NOT import the editor (sidebars, modals, undo/redo,
// drag/resize, tiptap/monaco editing, etc.) — only what's needed to render
// slides read-only. The full editor lives in editorMain.js and is dispatched to
// from main.js for the editing modes.
//
// Keeping this path slim matters because each preview iframe is its own JS
// realm: it must parse + compile + execute its entry from scratch (the HTTP
// cache doesn't save that CPU cost). That bootstrap is what made previews feel
// slow — markedly so in Firefox, which caches compiled bytecode across realms
// less aggressively than Chrome. With ?mode=render&service=1 the iframe is
// booted ONCE and then re-rendered via postMessage (mountPersistentRenderPreview
// in utils/renderPreview.js), so switching the previewed content no longer
// repays that bootstrap.

import "./style.scss";
import { translateHTML } from "../../utils/locales";
import { fetchTextFormattingSettings } from "../../utils/textFormattingSettings.js";
import { syncGridConfigWithCSS } from "./modules/config/gridConfig.js";
import { initRenderMode } from "./modules/core/renderSlide.js";
import { registerRenderHooks } from "./modules/core/renderHooks.js";
import { playSlideshow, stopPlayback } from "./modules/core/slideshowPlayer.js";
// Side-effect import: registers every element renderer in the registry that
// renderSlide.js looks up. Without it, slides render with no element content.
import "./modules/elements/registerElementRenderers.js";

translateHTML();
syncGridConfigWithCSS();

// renderSlide calls into the player through this hook to auto-advance linear
// slideshows; the other interaction hooks (selection, drag/resize, slide
// selector, lock indicators) stay no-ops since there's no editor chrome here.
// stopPlayback lets renderSlide.js halt the current preview before switching to
// new content (service mode) without importing the player directly (cycle).
registerRenderHooks({ playSlideshow, stopPlayback });

// Fonts are fetched inside initRenderMode (ensureFontsReady); text formatting
// defaults are needed before text elements render, so load them first.
await fetchTextFormattingSettings();

initRenderMode();
