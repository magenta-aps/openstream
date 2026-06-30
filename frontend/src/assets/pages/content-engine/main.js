// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Entry dispatcher for the content engine page (open-screen.hbs). The route
// serves several distinct modes off the same HTML; this file branches on the
// mode BEFORE importing anything heavy, so each mode only pays for the code it
// needs.
//
// The read-only modes get slim, editor-free entries instead of the full
// bundle:
//   ?mode=render           -> renderMain.js (preview iframes in the editors)
//   ?mode=slideshow-player -> playerMain.js (on-prem display player)
// Because a render iframe is its own JS realm that must re-parse/compile/
// execute its entry, keeping it small is what makes previews fast (and fixes
// the Firefox-vs-Chrome gap); the player benefits at boot/memory on low-power
// signage hardware. All editing modes load editorMain.js, which is the former
// main.js, behaviour-for-behaviour unchanged.
import { queryParams } from "../../utils/utils.js";

if (queryParams.mode === "render") {
  await import("./renderMain.js");
} else if (queryParams.mode === "slideshow-player") {
  await import("./playerMain.js");
} else if (queryParams.mode === "screen-preview") {
  await import("./screenPreviewMain.js");
} else {
  await import("./editorMain.js");
}
