import { afterEach, describe, expect, it, vi } from "vitest";

// The tests never fetch the org's fonts, so stand in for that list: the
// sanitizer keeps a pasted font only when fontExists knows it.
const ORG_FONTS = ["Open Sans", "Roboto"];
vi.mock(
  "../../../../../src/assets/pages/content-engine/modules/utils/fontUtils.js",
  async (importOriginal) => ({
    ...(await importOriginal()),
    fontExists: (name) => ORG_FONTS.includes(name),
  }),
);

import {
  _renderTiptapTextbox,
  disposeEditorForElement,
} from "../../../../../src/assets/pages/content-engine/modules/elements/tiptapTextbox.js";
import { stripEmojiFallback } from "../../../../../src/assets/pages/content-engine/modules/utils/fontUtils.js";

// These drive the real editor through ProseMirror's own paste pipeline
// (view.pasteHTML runs transformPastedHTML, parseHTML and the
// DefaultFormattingExtension's appendTransaction), so they exercise the same
// path a Ctrl+V does rather than the sanitizer in isolation.

let nextId = 1;
const rendered = [];

function renderTextbox(elementData) {
  const el = { id: nextId++, ...elementData };
  const container = document.createElement("div");
  document.body.appendChild(container);
  _renderTiptapTextbox(el, container, false);
  rendered.push({ el, container });
  // TipTap stores the instance on its view's DOM node.
  return container.querySelector(".ProseMirror").editor;
}

afterEach(() => {
  for (const { el, container } of rendered.splice(0)) {
    disposeEditorForElement(el.id, false);
    container.remove();
  }
});

// jsdom has no ClipboardEvent; any Event satisfies the handlePaste contract.
function paste(editor, html) {
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  editor.view.pasteHTML(html, new Event("paste"));
}

// The textStyle fontFamily on every text node containing `needle`.
function fontsOf(editor, needle) {
  const fonts = [];
  editor.state.doc.descendants((node) => {
    if (node.isText && node.text.includes(needle)) {
      const mark = node.marks.find((m) => m.type.name === "textStyle");
      fonts.push(mark?.attrs.fontFamily ?? null);
    }
  });
  return fonts;
}

// Every text node as [text, textStyle fontFamily]. ProseMirror merges adjacent
// text with identical marks, so this also shows where runs did or didn't merge.
function textRuns(editor) {
  const runs = [];
  editor.state.doc.descendants((node) => {
    if (node.isText) {
      const mark = node.marks.find((m) => m.type.name === "textStyle");
      runs.push([node.text, mark?.attrs.fontFamily ?? null]);
    }
  });
  return runs;
}

const WORD_HTML =
  '<p><span style="font-family: Calibri, sans-serif; color: red">pasted</span></p>';

describe("pasting foreign HTML into a tiptap textbox", () => {
  it("replaces the source's font with the element's own font", () => {
    const editor = renderTextbox({ fontFamily: "Open Sans", text: "<p>x</p>" });
    paste(editor, WORD_HTML);
    expect(fontsOf(editor, "pasted")).toEqual(["Open Sans"]);
  });

  // stripEmojiFallback returning null is not enough on its own: the stock
  // FontFamily extension also registers a global textStyle fontFamily attribute
  // whose parseHTML is the raw element.style.fontFamily (its configure()
  // parseHTML/renderHTML options are ignored). TipTap skips null parse results,
  // so that global parser's "" wins and blocks the backfill.
  it("backfills the element's font when the pasted span has a style but no font", () => {
    const editor = renderTextbox({ fontFamily: "Open Sans", text: "<p>x</p>" });
    paste(editor, '<p><span style="color: red">pasted</span></p>');
    expect(fontsOf(editor, "pasted")).toEqual(["Open Sans"]);
  });

  // An unquoted font-family must be a valid CSS identifier. Assigning one that
  // is not (leading digit, a dot, ...) to element.style.fontFamily is silently
  // ignored, which leaves the source's font in place.
  it.each(["3Dumb", "Foo.Bar"])(
    "replaces the source's font when the element font is %j",
    (fontFamily) => {
      const editor = renderTextbox({ fontFamily, text: "<p>x</p>" });
      paste(editor, WORD_HTML);
      expect(fontsOf(editor, "pasted")).toEqual([fontFamily]);
    },
  );
});

describe("copy-pasting within the editor", () => {
  // ProseMirror's own clipboard HTML also passes through transformPastedHTML.
  // A run the user explicitly set to another font must keep it.
  it("keeps a font the user set on a run", () => {
    const editor = renderTextbox({
      fontFamily: "Open Sans",
      text: '<p>plain <span style="font-family: &quot;Roboto&quot;">styled</span></p>',
    });
    expect(fontsOf(editor, "styled")).toEqual(["Roboto"]);

    let from = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === "styled") from = pos;
    });
    const slice = editor.state.doc.slice(from, from + "styled".length);
    const { dom } = editor.view.serializeForClipboard(slice);

    paste(editor, dom.innerHTML);

    // The pasted copy keeps Roboto, so it merges with the original run.
    expect(textRuns(editor)).toEqual([
      ["plain ", "Open Sans"],
      ["styledstyled", "Roboto"],
    ]);
  });
});

// data-pm-slice only says the HTML came from *some* ProseMirror editor, so it
// must not exempt a slice's fonts from the org-font check.
describe("foreign fonts inside ProseMirror slices", () => {
  // Another ProseMirror/TipTap editor's clipboard HTML also carries
  // data-pm-slice.
  it("replaces a foreign font pasted from another ProseMirror editor", () => {
    const editor = renderTextbox({
      fontFamily: "Open Sans",
      text: "<p>x</p>",
    });
    paste(
      editor,
      '<p data-pm-slice="1 1 []"><span style="font-family: Calibri">pasted</span></p>',
    );
    expect(fontsOf(editor, "pasted")).toEqual(["Open Sans"]);
  });

  // A run saved with a foreign font before the sanitizer existed is a genuine
  // internal slice when copied, but its font is still not the org's.
  it("replaces a foreign font already saved in the editor when copied", () => {
    const editor = renderTextbox({
      fontFamily: "Open Sans",
      text: '<p>plain <span style="font-family: Calibri">legacy</span></p>',
    });
    expect(fontsOf(editor, "legacy")).toEqual(["Calibri"]);

    let from = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === "legacy") from = pos;
    });
    const slice = editor.state.doc.slice(from, from + "legacy".length);
    const { dom } = editor.view.serializeForClipboard(slice);

    const target = renderTextbox({
      fontFamily: "Open Sans",
      text: "<p>x</p>",
    });
    paste(target, dom.innerHTML);

    expect(fontsOf(target, "legacy")).toEqual(["Open Sans"]);
  });
});

describe("stripEmojiFallback", () => {
  it("returns null, not an empty string, for an element with no font-family", () => {
    expect(stripEmojiFallback("")).toBeNull();
  });
});
