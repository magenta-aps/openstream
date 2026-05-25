// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
// Handles creation, editing and rendering of custom HTML elements that are "sandboxed"
// inside iframes. Uses Monaco (if present) but gracefully falls back to a textarea
// if Monaco failed to load.

/*********************************
 *  DEPENDENCIES & UTILITIES     *
 *********************************/
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { queryParams, showToast } from "../../../../utils/utils.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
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

function debounce(fn, delay = 300) {
  let handle;
  return (...args) => {
    clearTimeout(handle);
    handle = setTimeout(() => fn.apply(null, args), delay);
  };
}

/*********************************
 *  MONACO LOADER (singleton)    *
 *********************************/
let _monacoPromise = null;
function loadMonaco() {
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

/*********************************
 *  MODULE‑LEVEL STATE           *
 *********************************/
let htmlEditor; // Monaco IEditor instance (or undefined)
let _currentElement = null; // currently selected html element data object
let _undoPushed = false; // true once undo state has been pushed for this editing session
let pendingElementData = null; // element waiting for Monaco to finish loading

/*********************************
 *  DEFAULT CONTENT              *
 *********************************/
const DEFAULT_CONTENT = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    .example {
      padding: 20px;
      background-color: #f0f0f0;
      border-radius: 8px;
      font-family: Arial, sans-serif;
    }
    h2 { color: #0078d7; }
  </style>
</head>
<body>
<div class="example">
  <h2>Hello World</h2>
  <p>This is an example HTML element.</p>
</div>
<script>
// Add your JavaScript here
</script>
</body>
</html>`;

/*********************************
 *  MIGRATION HELPER             *
 *********************************/
// Old elements stored html/css/js separately. Use the already-computed `content`
// field (always present from initial save), falling back to manual assembly only
// if content is somehow missing.
function getElementContent(elementData) {
  if (!elementData) return DEFAULT_CONTENT;
  if (elementData.content) return elementData.content;
  const css = elementData.css ? `<style>\n${elementData.css}\n</style>` : "";
  const js = elementData.js ? `<script>\n${elementData.js}\n</script>` : "";
  return `<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="UTF-8">\n  ${css}\n</head>\n<body>\n${elementData.html || ""}\n${js}\n</body>\n</html>`;
}

/*********************************
 *  LIVE CANVAS UPDATE           *
 *********************************/
const _updateCanvasIframe = debounce((elementId, content) => {
  const dom = document.getElementById(`el-${elementId}`);
  dom?.querySelector("iframe")?.setAttribute("srcdoc", content);
}, 200);

/*********************************
 *  EDITOR CHANGE HANDLER        *
 *********************************/
function onEditorChange() {
  if (!_currentElement) return;

  const content = htmlEditor
    ? htmlEditor.getValue()
    : (document.getElementById("htmlElementCode")?.value ?? "");

  if (!_undoPushed) {
    pushCurrentSlideState();
    _undoPushed = true;
  }

  _currentElement.content = content;
  _updateCanvasIframe(_currentElement.id, content);
}

/*********************************
 *  ELEMENT SELECTION HANDLER    *
 *********************************/
function onElementSelected(element) {
  _currentElement = element;
  _undoPushed = false;
  pendingElementData = element;
  initMonacoEditor();
}

/*********************************
 *  EDITOR INITIALISATION        *
 *********************************/
function createEditor(monacoInstance) {
  const container = document.getElementById("htmlElementCode");
  if (!container) {
    setTimeout(() => createEditor(monacoInstance), 50);
    return;
  }

  if (htmlEditor) {
    htmlEditor.setValue(getElementContent(pendingElementData));
    requestAnimationFrame(() => htmlEditor.layout());
    return;
  }

  if (!monacoInstance) {
    // Fallback: use the container as a textarea
    const ta = document.createElement("textarea");
    ta.style.cssText =
      "width:100%;height:100%;font-family:monospace;font-size:12px;resize:none;border:none;";
    ta.value = getElementContent(pendingElementData);
    container.appendChild(ta);
    ta.addEventListener("input", debounce(onEditorChange, 200));
    return;
  }

  htmlEditor = monacoInstance.editor.create(container, {
    theme: "vs-light",
    automaticLayout: true,
    language: "html",
    minimap: { enabled: false },
    fontSize: 12,
    wordWrap: "on",
  });

  htmlEditor.setValue(getElementContent(pendingElementData));
  htmlEditor.onDidChangeModelContent(debounce(onEditorChange, 200));
}

function initMonacoEditor() {
  if (htmlEditor) {
    htmlEditor.setValue(getElementContent(pendingElementData));
    requestAnimationFrame(() => htmlEditor.layout());
    return;
  }

  loadMonaco()
    .then((m) => createEditor(m))
    .catch((err) => {
      console.error("Monaco failed to load:", err);
      createEditor(undefined);
    });
}

/*********************************
 *  TOOLBAR & RENDERING          *
 *********************************/
function _renderHtmlElement(el, container) {
  container.style.overflow = "hidden";

  const content = getElementContent(el);

  const iframe = document.createElement("iframe");
  Object.assign(iframe.style, {
    width: "100%",
    height: "100%",
    border: "none",
  });
  iframe.srcdoc = content;
  if (queryParams.mode === "edit") iframe.style.pointerEvents = "none";

  const overlay = document.createElement("div");
  Object.assign(overlay.style, {
    position: "absolute",
    inset: 0,
    background: "transparent",
    zIndex: 1,
  });

  container.prepend(iframe, overlay);
}

function initHtmlElement() {
  document.addEventListener("html-element-selected", (e) => {
    onElementSelected(e.detail);
  });

  const option = document.querySelector('[data-type="html-element"]');
  option?.addEventListener("click", () => {
    if (store.currentSlideIndex === -1) {
      showToast("Please select a slide first!", "Info");
      return;
    }

    const defaultSize = getDefaultElementSize("medium");
    const centeredPos = getCenteredPosition(
      defaultSize.width,
      defaultSize.height,
    );
    const newElement = {
      id: store.elementIdCounter++,
      type: "html",
      content: DEFAULT_CONTENT,
      gridX: defaultSize.x ?? centeredPos.x,
      gridY: defaultSize.y ?? centeredPos.y,
      gridWidth: defaultSize.width,
      gridHeight: defaultSize.height,
      zIndex: getNewZIndex(),
      originSlideIndex: store.currentSlideIndex,
      isLocked: false,
      isHidden: false,
    };

    pushCurrentSlideState();
    store.slides[store.currentSlideIndex].elements.push(newElement);
    loadSlide(store.slides[store.currentSlideIndex]);

    const newDom = document.getElementById(`el-${newElement.id}`);
    if (newDom) selectElement(newDom, newElement);
    _undoPushed = true; // state already pushed above
  });
}

/*********************************
 *  DOMContentLoaded bootstrap   *
 *********************************/
document.addEventListener("DOMContentLoaded", () => {
  // Preload Monaco so the editor is ready on first selection
  loadMonaco().catch(() => {});
});

/*********************************
 *  PUBLIC EXPORTS               *
 *********************************/
export { _renderHtmlElement, initHtmlElement };
