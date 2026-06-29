// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Entry dispatcher for the content engine page (open-screen.hbs). The route
// serves several distinct modes off the same HTML; this file branches on the
// mode BEFORE importing anything heavy, so each mode only pays for the code it
// needs.
//
// In particular, ?mode=render (the preview iframes embedded in the editors)
// loads renderMain.js — a slim, render-only entry — instead of the full editor
// bundle. Because each iframe is its own JS realm that re-parses/compiles/
// executes its entry, keeping that entry small is what makes the previews fast
// (and fixes the Firefox-vs-Chrome gap). All editing modes load editorMain.js,
// which is the former main.js, behaviour-for-behaviour unchanged.
import { queryParams } from "../../utils/utils.js";

if (queryParams.mode === "render") {
  await import("./renderMain.js");
} else {
  await import("./editorMain.js");
}
