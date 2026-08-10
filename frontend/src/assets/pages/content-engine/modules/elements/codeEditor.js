// CodeMirror 6 bootstrap for the HTML-element editor, isolated in its own module
// so the editor bundle is only pulled in when the HTML element editor is actually
// opened. It must only be imported lazily (via dynamic import from htmlElement.js)
// — never statically from a module on the render path, which would drag the editor
// into every preview iframe.
//
// Everything here is bundled locally (no web workers, no CDN), so the editor works
// fully offline / on-prem.
import { EditorView, basicSetup } from "codemirror";
import { html } from "@codemirror/lang-html";

/**
 * Create a CodeMirror HTML editor mounted into `parent`.
 *
 * @param {Object}   opts
 * @param {Element}  opts.parent    Container element to mount the editor into.
 * @param {string}   opts.doc       Initial document content.
 * @param {Function} opts.onChange  Called (debounced by the caller) whenever the
 *                                   document changes due to user input.
 * @returns {EditorView}
 */
export function createHtmlEditor({ parent, doc, onChange }) {
  return new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      html(),
      EditorView.lineWrapping,
      EditorView.theme({
        "&": { height: "100%", fontSize: "12px" },
        ".cm-scroller": { overflow: "auto", fontFamily: "monospace" },
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange();
      }),
    ],
  });
}

/** Read the full document text from a CodeMirror view. */
export function getEditorValue(view) {
  return view.state.doc.toString();
}

/**
 * Replace the entire document of a CodeMirror view. Used when switching between
 * HTML elements so the same editor instance is reused.
 */
export function setEditorValue(view, value) {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: value },
  });
}
