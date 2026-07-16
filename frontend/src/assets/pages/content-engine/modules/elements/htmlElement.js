// Handles creation, editing and rendering of custom HTML elements that are "sandboxed"
// inside iframes. Uses a CodeMirror editor (if present) but gracefully falls back to a
// textarea if the editor bundle failed to load.

/*********************************
 *  DEPENDENCIES & UTILITIES     *
 *********************************/
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { queryParams } from "../../../../utils/utils.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
function debounce(fn, delay = 300) {
  let handle;
  return (...args) => {
    clearTimeout(handle);
    handle = setTimeout(() => fn.apply(null, args), delay);
  };
}

/*********************************
 *  CODE EDITOR LOADER           *
 *********************************/
// The editor (CodeMirror) lives in codeEditor.js and is pulled in lazily the first
// time the editor is opened, so the editor bundle never loads on the render path /
// preview iframes. Everything is bundled locally — no CDN, works offline.
function loadEditor() {
  return import("./codeEditor.js");
}

/*********************************
 *  MODULE‑LEVEL STATE           *
 *********************************/
let htmlEditor; // CodeMirror EditorView instance (or undefined)
let editorApi; // { getEditorValue, setEditorValue } from the lazily-loaded module
let fallbackTextarea; // <textarea> used when the editor bundle fails to load
let _currentElement = null; // currently selected html element data object
let _undoPushed = false; // true once undo state has been pushed for this editing session
let pendingElementData = null; // element waiting for the editor to finish loading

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
}, 1000);

/*********************************
 *  EDITOR CHANGE HANDLER        *
 *********************************/
function getCurrentContent() {
  if (htmlEditor && editorApi) return editorApi.getEditorValue(htmlEditor);
  return fallbackTextarea?.value ?? "";
}

// `_currentElement` may be a raw (non-reactive) object if it was captured
// before the store had a chance to wrap it in its persistence-tracking Proxy.
// Prefer the live store reference so writes always
// go through the Proxy that drives collab sync/persistence.
function resolveLiveElement() {
  if (store.selectedElementData?.id === _currentElement?.id) {
    return store.selectedElementData;
  }
  return _currentElement;
}

function onEditorChange() {
  if (!_currentElement) return;

  const content = getCurrentContent();

  if (!_undoPushed) {
    pushCurrentSlideState();
    _undoPushed = true;
  }

  resolveLiveElement().content = content;
  _updateCanvasIframe(_currentElement.id, content);
}

/*********************************
 *  ELEMENT SELECTION HANDLER    *
 *********************************/
function onElementSelected(element) {
  _currentElement = element;
  _undoPushed = false;
  pendingElementData = element;
  initEditor();
}

/*********************************
 *  EDITOR INITIALISATION        *
 *********************************/
function createEditor(editorModule) {
  const container = document.getElementById("htmlElementCode");
  if (!container) {
    setTimeout(() => createEditor(editorModule), 50);
    return;
  }

  const content = getElementContent(pendingElementData);

  // Editor already created — reuse the instance and just swap the content.
  if (htmlEditor && editorApi) {
    editorApi.setEditorValue(htmlEditor, content);
    return;
  }
  if (fallbackTextarea) {
    fallbackTextarea.value = content;
    return;
  }

  if (!editorModule) {
    // Fallback: use the container as a textarea
    const ta = document.createElement("textarea");
    ta.style.cssText =
      "width:100%;height:100%;font-family:monospace;font-size:12px;resize:none;border:none;";
    ta.value = content;
    container.appendChild(ta);
    ta.addEventListener("input", debounce(onEditorChange, 200));
    fallbackTextarea = ta;
    return;
  }

  editorApi = editorModule;
  htmlEditor = editorModule.createHtmlEditor({
    parent: container,
    doc: content,
    onChange: debounce(onEditorChange, 200),
  });
}

function initEditor() {
  if (htmlEditor && editorApi) {
    editorApi.setEditorValue(htmlEditor, getElementContent(pendingElementData));
    return;
  }
  if (fallbackTextarea) {
    fallbackTextarea.value = getElementContent(pendingElementData);
    return;
  }

  loadEditor()
    .then((m) => createEditor(m))
    .catch((err) => {
      console.error("Code editor failed to load:", err);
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
  // Preload the editor bundle so it is ready on first selection. This runs only
  // in the editor — initHtmlElement is never called on the render/player path —
  // so the editor chunk is never fetched inside preview iframes.
  loadEditor().catch(() => {});

  document.addEventListener("html-element-selected", (e) => {
    onElementSelected(e.detail);
  });
}

/**
 * Entry point for the "Add Element" menu: add a new HTML element to the slide.
 */
function handleAddHtml() {
  const defaultSize = getDefaultElementSize("medium");
  const centeredPos = getCenteredPosition(
    defaultSize.width,
    defaultSize.height,
  );
  const newElement = {
    id: store.newElementId(),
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

  // Re-read the pushed element back out of the store instead of reusing the
  // raw `newElement` reference: the push wraps it in the reactive Proxy that
  // drives collab sync/persistence, and edits must go through that Proxy.
  const pushedElement = store.slides[store.currentSlideIndex].elements.at(-1);
  const newDom = document.getElementById(`el-${newElement.id}`);
  if (newDom) selectElement(newDom, pushedElement);
  _undoPushed = true; // state already pushed above
}

/*********************************
 *  PUBLIC EXPORTS               *
 *********************************/
export { _renderHtmlElement, initHtmlElement, handleAddHtml };
