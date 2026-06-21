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
let _popoutWindow = null; // reference to the popped-out editor window
let _broadcastChannel = null; // BroadcastChannel for popout sync
let _ignoreEditorChange = false; // suppress the change handler for a programmatic setValue (popout sync)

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
 *  POPOUT EDITOR                *
 *********************************/
function popoutHtmlEditor() {
  if (!_currentElement) return;

  const channelName = `html-editor-${_currentElement.id}`;

  if (_popoutWindow && !_popoutWindow.closed) {
    _popoutWindow.focus();
    return;
  }

  _popoutWindow = window.open(
    "",
    `html-editor-popup-${_currentElement.id}`,
    "width=1200,height=800,scrollbars=yes,resizable=yes",
  );

  if (!_popoutWindow) {
    showToast(
      "Pop-up was blocked. Please allow pop-ups for this site.",
      "Warning",
    );
    return;
  }

  // Escape '<' so the HTML parser doesn't terminate the inline <script> block early
  const escapedContent = JSON.stringify(
    getElementContent(_currentElement),
  ).replace(/</g, "\\u003c");

  _popoutWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>HTML Editor</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { display: flex; flex-direction: column; height: 100vh; background: #1e1e1e; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    #header { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; background: #2d2d2d; color: #ccc; font-size: 12px; border-bottom: 1px solid #444; }
    #header-title { color: #fff; font-weight: 500; }
    #status { color: #888; font-size: 11px; }
    #editor-wrap { position: relative; flex: 1; display: flex; flex-direction: column; }
    #editor { flex: 1; }
    #deselected-overlay {
      display: none; position: absolute; inset: 0;
      background: rgba(20, 20, 20, 0.93);
      align-items: center; justify-content: center;
      z-index: 10; color: #666; font-size: 14px; text-align: center; gap: 12px; flex-direction: column;
    }
    #deselected-overlay.visible { display: flex; }
    #deselected-overlay .icon { font-size: 36px; opacity: 0.35; letter-spacing: -2px; }
  </style>
</head>
<body>
  <div id="header">
    <span id="header-title">HTML Editor</span>
    <span id="status">Loading editor…</span>
  </div>
  <div id="editor-wrap">
    <div id="editor"></div>
    <div id="deselected-overlay">
      <div class="icon">&lt;/&gt;</div>
      <div>Select an HTML element to use the pop-out editor.</div>
    </div>
  </div>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs/loader.min.js"></script>
  <script>
    var CHANNEL_NAME = ${JSON.stringify(channelName)};
    var INITIAL_CONTENT = ${escapedContent};
    var channel = new BroadcastChannel(CHANNEL_NAME);
    var editor;
    var ignoreChange = false;

    require.config({ paths: { vs: 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs' } });
    require(['vs/editor/editor.main'], function () {
      editor = monaco.editor.create(document.getElementById('editor'), {
        value: INITIAL_CONTENT,
        language: 'html',
        theme: 'vs-dark',
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 13,
        wordWrap: 'on',
      });
      document.getElementById('status').textContent = 'Connected';
      var debounceTimer;
      editor.onDidChangeModelContent(function () {
        if (ignoreChange) { ignoreChange = false; return; }
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          channel.postMessage({ type: 'content-changed', content: editor.getValue() });
          document.getElementById('status').textContent = 'Synced';
        }, 300);
      });
    });

    channel.onmessage = function (event) {
      if (event.data.type === 'content-update' && editor) {
        document.getElementById('deselected-overlay').classList.remove('visible');
        ignoreChange = true;
        var pos = editor.getPosition();
        editor.setValue(event.data.content);
        if (pos) editor.setPosition(pos);
        document.getElementById('status').textContent = 'Synced';
      }
      if (event.data.type === 'deselected') {
        document.getElementById('deselected-overlay').classList.add('visible');
        document.getElementById('status').textContent = 'No HTML element selected';
      }
      if (event.data.type === 'close') window.close();
    };

    window.addEventListener('beforeunload', function () {
      channel.postMessage({ type: 'popout-closed' });
      channel.close();
    });
  </script>
</body>
</html>`);
  _popoutWindow.document.close();

  if (_broadcastChannel) _broadcastChannel.close();
  _broadcastChannel = new BroadcastChannel(channelName);
  _broadcastChannel.onmessage = (event) => {
    if (event.data.type === "content-changed") {
      if (htmlEditor) {
        const pos = htmlEditor.getPosition();
        // The pop-out is the source of truth here, so apply its content to the
        // (hidden) toolbar editor without re-running onEditorChange — otherwise
        // we'd echo a stale content-update back and clobber the user's
        // in-flight typing in the pop-out.
        _ignoreEditorChange = true;
        htmlEditor.setValue(event.data.content);
        if (pos) htmlEditor.setPosition(pos);
      }
      if (_currentElement) {
        _currentElement.content = event.data.content;
        _updateCanvasIframe(_currentElement.id, event.data.content);
      }
    }
    if (event.data.type === "popout-closed") {
      _broadcastChannel?.close();
      _broadcastChannel = null;
      _popoutWindow = null;
    }
  };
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
  _broadcastChannel?.postMessage({ type: "content-update", content });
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

  const debouncedEditorChange = debounce(onEditorChange, 200);
  htmlEditor.onDidChangeModelContent(() => {
    // Skip changes we applied ourselves to sync the pop-out (see the
    // content-changed handler). Mirrors the pop-out editor's own ignoreChange
    // guard; setValue fires this synchronously, so the flag is consumed here.
    if (_ignoreEditorChange) {
      _ignoreEditorChange = false;
      return;
    }
    debouncedEditorChange();
  });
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

function setupPopoutObserver() {
  const toolbar = document.querySelector(".html-element-toolbar");
  if (!toolbar) {
    setTimeout(setupPopoutObserver, 100);
    return;
  }

  new MutationObserver(() => {
    if (!_popoutWindow || _popoutWindow.closed || !_broadcastChannel) return;
    if (!toolbar.classList.contains("d-none")) return;

    const selectedType = store.selectedElementData?.type;
    if (selectedType && selectedType !== "html") {
      // A different element type is now active
      _broadcastChannel.postMessage({ type: "deselected" });
    } else if (!selectedType) {
      // Nothing selected — show placeholder only if element was deleted
      const stillExists = store.slides.some((slide) =>
        slide.elements?.some((el) => el.id === _currentElement?.id),
      );
      if (!stillExists) {
        _broadcastChannel.postMessage({ type: "deselected" });
      }
    }
  }).observe(toolbar, { attributes: true, attributeFilter: ["class"] });
}

function initHtmlElement() {
  document.addEventListener("html-element-selected", (e) => {
    // If pop-out is open, update its content and restore the editor view
    if (_popoutWindow && !_popoutWindow.closed && _broadcastChannel) {
      _broadcastChannel.postMessage({
        type: "content-update",
        content: getElementContent(e.detail),
      });
    }
    onElementSelected(e.detail);
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest("#htmlEditorPopoutBtn")) popoutHtmlEditor();
  });

  setupPopoutObserver();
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

  const newDom = document.getElementById(`el-${newElement.id}`);
  if (newDom) selectElement(newDom, newElement);
  _undoPushed = true; // state already pushed above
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
export { _renderHtmlElement, initHtmlElement, handleAddHtml };
