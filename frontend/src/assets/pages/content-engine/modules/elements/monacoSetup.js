// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Monaco editor bootstrap, isolated in its own module so the (large) monaco
// chunk and its language workers are only pulled in when the HTML element
// editor is actually opened. Importing this module has the side effect of
// wiring MonacoEnvironment + loader.config, so it must only be imported lazily
// (via dynamic import from htmlElement.js) — never statically from a module on
// the render path, which would drag monaco into every preview iframe.
import loader from "@monaco-editor/loader";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === "css" || label === "scss" || label === "less")
      return new cssWorker();
    if (label === "html" || label === "handlebars" || label === "razor")
      return new htmlWorker();
    if (label === "typescript" || label === "javascript") return new tsWorker();
    return new editorWorker();
  },
};

loader.config({ monaco });

let _monacoPromise = null;

/** Initialize Monaco once and reuse the same instance thereafter. */
export function loadMonaco() {
  if (_monacoPromise) return _monacoPromise;
  _monacoPromise = loader
    .init()
    .then((m) => m)
    .catch((err) => {
      console.error("Monaco failed to load:", err);
      return undefined;
    });
  return _monacoPromise;
}
