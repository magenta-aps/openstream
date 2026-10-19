import { Editor, Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyle, FontSize, LineHeight } from "@tiptap/extension-text-style";
import FontFamily from "@tiptap/extension-font-family";
import Color from "@tiptap/extension-color";
import TextAlign from "@tiptap/extension-text-align";
import Underline from "@tiptap/extension-underline";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { queryParams } from "../../../../utils/utils.js";
import { showColorPalette } from "../utils/colorUtils.js";
import {
  getAvailableFonts,
  getDefaultFont,
  getDefaultFonts,
  getFontDisplayLabel,
  getMaxFontSizeFromHtml,
  stripEmojiFallback,
  withEmojiFallback,
} from "../utils/fontUtils.js";
import { gettext } from "../../../../utils/locales.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { getDefaultElementSize } from "../config/gridConfig.js";
import {
  getTextFormattingSettings,
  isTextFormattingFeatureEnabled,
  TEXT_FORMATTING_FEATURES,
} from "../../../../utils/textFormattingSettings.js";

// Font sizes and line heights are now directly mapped from dropdown values
// The dropdown values correspond to the actual CSS values (px for font size, unitless for line height)

const PREDEFINED_FONT_SIZES = [
  10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68,
  72, 80, 88, 96, 104, 112, 120, 128, 144, 160, 176, 192, 208, 224, 240, 256,
  272, 288, 304, 320, 336, 352, 368, 384, 400, 416, 432, 448, 464, 480, 496,
  512,
];

const DEFAULT_FONT_SIZE_KEY = "40"; // Default font size in pixels (matches toolbar default)
const DEFAULT_LINE_HEIGHT_KEY = "1.2";
const DEFAULT_TEXT_COLOR = "#000000";

function getFontSizeCssValue(key) {
  // The key is the dropdown value (pixel size), just append 'px' to convert it to a CSS value
  return key ? `${key}px` : `${DEFAULT_FONT_SIZE_KEY}px`;
}

function getLineHeightCssValue(key) {
  // The key is the dropdown value, which directly corresponds to the CSS line-height value
  return key || DEFAULT_LINE_HEIGHT_KEY;
}

function resetEditorSelection(editor) {
  if (!editor) return;
  const { state, view } = editor;
  if (!state || !view) return;

  const docSize = state.doc.content.size;
  const hasContent = docSize > 0;
  const rawPos = state.selection.from;
  const targetPos = hasContent ? Math.max(1, Math.min(rawPos, docSize)) : 0;

  const selectionUnchanged =
    state.selection.from === targetPos && state.selection.to === targetPos;
  const hasStoredMarks = Array.isArray(state.storedMarks)
    ? state.storedMarks.length > 0
    : false;

  if (selectionUnchanged && !hasStoredMarks) {
    return;
  }

  const selection = TextSelection.create(state.doc, targetPos);
  const tr = state.tr.setSelection(selection).setStoredMarks([]);
  tr.setMeta("addToHistory", false);
  view.dispatch(tr);
}

const tiptapToolbar = document.querySelector(".tiptap-toolbar");
const fontFamilySelect = document.querySelector(".tiptap-font-family-select");
const fontSizeInput = document.querySelector(".tiptap-font-size-input");
const fontSizeDecreaseBtn = document.getElementById(
  "tiptapFontSizeDecreaseBtn",
);
const fontSizeIncreaseBtn = document.getElementById(
  "tiptapFontSizeIncreaseBtn",
);
const lineHeightSelect = document.querySelector(".tiptap-line-height-select");
const textColorBtn = document.getElementById("tiptapTextColorBtn");
const boldBtn = document.getElementById("tiptapBoldBtn");
const italicBtn = document.getElementById("tiptapItalicBtn");
const underlineBtn = document.getElementById("tiptapUnderlineBtn");
const alignLeftBtn = document.getElementById("tiptapAlignTextLeftBtn");
const alignCenterBtn = document.getElementById("tiptapAlignTextCenterBtn");
const alignRightBtn = document.getElementById("tiptapAlignTextRightBtn");
const alignTopBtn = document.getElementById("tiptapAlignTopBtn");
const alignMiddleBtn = document.getElementById("tiptapAlignMiddleBtn");
const alignBottomBtn = document.getElementById("tiptapAlignBottomBtn");
const basicFormattingGroup = document.getElementById(
  "tiptapBasicFormattingGroup",
);
const basicFormattingSeparator = document.getElementById(
  "tiptapBasicFormattingSeparator",
);

const DEFAULT_TEXT_HTML = `<p>${gettext("Double click to edit text")}</p>`;
const tiptapEditors = new Map();

function getToolbarButtonWrapper(buttonEl) {
  if (!buttonEl) {
    return null;
  }
  return (
    buttonEl.closest('[data-bs-toggle="tooltip"]') ||
    buttonEl.parentElement ||
    buttonEl
  );
}

function setToolbarButtonVisibility(buttonEl, isVisible) {
  const wrapper = getToolbarButtonWrapper(buttonEl);
  if (wrapper) {
    wrapper.classList.toggle("d-none", !isVisible);
  }
  if (buttonEl) {
    buttonEl.disabled = !isVisible;
  }
}

function applyToolbarFeatureVisibility() {
  const settings = getTextFormattingSettings();
  const boldEnabled = !!settings[TEXT_FORMATTING_FEATURES.BOLD];
  const italicEnabled = !!settings[TEXT_FORMATTING_FEATURES.ITALIC];
  const underlineEnabled = !!settings[TEXT_FORMATTING_FEATURES.UNDERLINE];

  setToolbarButtonVisibility(boldBtn, boldEnabled);
  setToolbarButtonVisibility(italicBtn, italicEnabled);
  setToolbarButtonVisibility(underlineBtn, underlineEnabled);

  const hasBasicFormatting = boldEnabled || italicEnabled || underlineEnabled;
  if (basicFormattingGroup) {
    basicFormattingGroup.classList.toggle("d-none", !hasBasicFormatting);
  }
  if (basicFormattingSeparator) {
    basicFormattingSeparator.classList.toggle("d-none", !hasBasicFormatting);
  }
}

const DefaultFormattingExtension = Extension.create({
  name: "defaultFormatting",

  addProseMirrorPlugins() {
    const elementData = this.options.elementData;

    return [
      new Plugin({
        key: new PluginKey("defaultFormatting"),
        appendTransaction(transactions, oldState, newState) {
          // Only process if there was actual content change
          const docChanged = transactions.some((tr) => tr.docChanged);
          if (!docChanged) return null;

          let tr = newState.tr;
          let modified = false;

          // Build default text style attributes
          const schema = newState.schema;
          const fontFamily = elementData?.fontFamily || getDefaultFont();
          const fontSize = getFontSizeCssValue(elementData?.fontSize);
          const lineHeight = getLineHeightCssValue(elementData?.lineHeight);
          const color = elementData?.textColor || DEFAULT_TEXT_COLOR;

          const defaultAttrs = {};
          if (fontFamily) defaultAttrs.fontFamily = fontFamily;
          if (fontSize) defaultAttrs.fontSize = fontSize;
          if (lineHeight) defaultAttrs.lineHeight = lineHeight;
          if (color) defaultAttrs.color = color;

          if (Object.keys(defaultAttrs).length === 0) return null;

          // Traverse the document and apply default formatting to text without styling
          newState.doc.descendants((node, pos) => {
            if (node.isText) {
              const textStyleMark = node.marks.find(
                (m) => m.type.name === "textStyle",
              );
              const existingAttrs = textStyleMark?.attrs || {};

              // Check which default attributes are missing
              const missingAttrs = {};
              Object.keys(defaultAttrs).forEach((key) => {
                // "" counts as missing too: the stock FontFamily extension's
                // global parseHTML returns element.style.fontFamily as-is,
                // which is "" for a styled span without a font-family.
                if (existingAttrs[key] == null || existingAttrs[key] === "") {
                  missingAttrs[key] = defaultAttrs[key];
                }
              });

              if (Object.keys(missingAttrs).length > 0) {
                // Merge with existing attributes
                const mergedAttrs = { ...existingAttrs, ...missingAttrs };
                const newMark = schema.marks.textStyle.create(mergedAttrs);

                // Remove old textStyle mark if it exists and add the new one
                const from = pos;
                const to = pos + node.nodeSize;

                if (textStyleMark) {
                  tr = tr.removeMark(from, to, textStyleMark);
                }
                tr = tr.addMark(from, to, newMark);
                modified = true;
              }
            }
          });

          return modified ? tr : null;
        },
      }),
    ];
  },
});

function getTiptapExtensions(elementData) {
  return [
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      code: false,
      codeBlock: false,
      dropcursor: false,
      gapcursor: false,
      hardBreak: true,
      heading: false,
      undoRedo: true,
      horizontalRule: false,
      listItem: false,
      listKeymap: false,
      link: false,
      orderedList: false,
      strike: false,
      trailingNode: false,
      underline: false,
      paragraph: {
        preserveWhitespace: "full",
      },
    }),
    TextStyle.extend({
      addAttributes() {
        return {
          ...this.parent?.(),
          fontFamily: {
            default: null,
            // stripEmojiFallback, not a bare quote-strip: renderHTML below
            // appends the bundled emoji family, and this attribute must stay a
            // bare family NAME — it feeds the toolbar dropdown and
            // store.selectedElementData.fontFamily.
            parseHTML: (element) =>
              stripEmojiFallback(element.style.fontFamily),
            renderHTML: (attributes) => {
              if (!attributes.fontFamily) {
                return {};
              }
              // Always quote font family names to handle names starting with numbers
              const quotedFamily = `"${attributes.fontFamily.replace(/['"]/g, "")}"`;
              return {
                // The chosen family alone has no emoji coverage, and a signage
                // device may have none either, so append the bundled one.
                style: `font-family: ${withEmojiFallback(quotedFamily)}`,
              };
            },
          },
        };
      },
    }),
    FontSize,
    LineHeight,
    Color.configure({
      types: ["textStyle"],
    }),
    FontFamily.configure({
      parseHTML: (element) => {
        return {
          // See the TextStyle extension above: strip the appended emoji
          // fallback so the attribute stays a bare family name.
          fontFamily: stripEmojiFallback(element.style.fontFamily),
        };
      },
      renderHTML: (attributes) => {
        if (!attributes.fontFamily) {
          return {};
        }
        // Always quote font family names to handle names starting with numbers
        // or containing special characters
        const quotedFamily = `"${attributes.fontFamily.replace(/['"]/g, "")}"`;
        return {
          style: `font-family: ${withEmojiFallback(quotedFamily)}`,
        };
      },
    }),
    Underline,
    TextAlign.configure({
      types: ["paragraph"],
    }),
    DefaultFormattingExtension.configure({
      elementData,
    }),
  ];
}

function getActiveEditor() {
  if (store.selectedElementData?.type !== "tiptap-textbox") return null;
  return tiptapEditors.get(store.selectedElementData.id) || null;
}

function getEditorDom(editor) {
  if (!editor) return null;
  return editor.view?.dom || editor.options.element || null;
}

function findElementDataById(elementId) {
  return store.slides
    ?.flatMap((slide) => slide.elements || [])
    .find((el) => el.id === elementId);
}

function selectionCoversWholeDoc(editor) {
  if (!editor) return false;
  const { selection, doc } = editor.state;
  if (selection instanceof AllSelection) return true;
  if (selection.empty) return false;
  const { from, to, $from, $to } = selection;
  const docSize = doc.content.size;
  const docNodeSize = doc.nodeSize;
  if (from === 0 && to === docNodeSize) return true;
  if (from === 1 && to === docSize + 1) return true;
  if ($from.pos === 0 && $to.pos === docSize) return true;
  if ($from.pos === 0 && $to.pos === docNodeSize) return true;
  return false;
}

function shouldApplyDefaultFormatting(editor) {
  if (!editor) return true;
  if (!editor.isEditable) return true;
  return selectionCoversWholeDoc(editor);
}

function runEditorCommand(editor, applyToWholeDoc, commandBuilder) {
  if (!editor) return false;
  const wasEditable = editor.isEditable;
  if (!wasEditable) {
    editor.setEditable(true, false);
  }

  let chain = editor.chain().focus();
  if (applyToWholeDoc) {
    chain = chain.selectAll();
  }

  const executed = commandBuilder(chain).run();

  if (!wasEditable) {
    resetEditorSelection(editor);
    editor.setEditable(false, false);
    const dom = getEditorDom(editor);
    if (dom && typeof dom.blur === "function") {
      dom.blur();
    }
  }

  return executed;
}

export function disposeEditorForElement(elementId, preserveContent = true) {
  const existing = tiptapEditors.get(elementId);
  if (!existing) return;

  // A read-only instance's HTML is Tiptap/ProseMirror's own re-serialization
  // of stored content, not something the user produced — capturing it would
  // write that back into elementData with no local edit behind it.
  if (preserveContent && existing.isEditable) {
    const html = existing.getHTML();
    const elementData = findElementDataById(elementId);
    if (elementData) {
      elementData.tiptapContent = html;
      elementData.text = html;
    }
  }

  existing.destroy();
  tiptapEditors.delete(elementId);
}

function isDefaultElementContent(elementData) {
  if (!elementData) return false;
  const rawContent = elementData.tiptapContent || elementData.text;
  if (!rawContent) return true;
  return rawContent.trim() === DEFAULT_TEXT_HTML.trim();
}

function applyInitialTextFormatting(editor, elementData) {
  if (!editor || !elementData) return;
  if (!isDefaultElementContent(elementData)) return;

  const applyToWholeDoc = true;

  const fontFamily = elementData.fontFamily || getDefaultFont();
  if (fontFamily) {
    runEditorCommand(editor, applyToWholeDoc, (chain) =>
      chain.setFontFamily(fontFamily),
    );
  }

  const fontSizeKey = elementData.fontSize || DEFAULT_FONT_SIZE_KEY;
  const fontSizeValue = getFontSizeCssValue(fontSizeKey);
  runEditorCommand(editor, applyToWholeDoc, (chain) =>
    chain.setFontSize(fontSizeValue),
  );

  const lineHeightKey = elementData.lineHeight || DEFAULT_LINE_HEIGHT_KEY;
  const lineHeightValue = getLineHeightCssValue(lineHeightKey);
  runEditorCommand(editor, applyToWholeDoc, (chain) =>
    chain.setLineHeight(lineHeightValue),
  );

  const textColor = elementData.textColor || DEFAULT_TEXT_COLOR;
  if (textColor) {
    runEditorCommand(editor, applyToWholeDoc, (chain) =>
      chain.setColor(textColor),
    );
  }

  updateToolbarFromEditor(editor);
}

function populateFontDropdown() {
  if (fontFamilySelect) {
    fontFamilySelect.innerHTML = "";

    const activeSlide =
      store.currentSlideIndex > -1
        ? store.slides[store.currentSlideIndex]
        : null;
    const availableFonts = getAvailableFonts({ slide: activeSlide });
    const defaultFonts = getDefaultFonts();
    const usingFallbackFonts = defaultFonts.length > 0;

    defaultFonts.forEach((fontName) => {
      const option = document.createElement("option");
      option.value = fontName;
      option.textContent = fontName;
      option.style.fontFamily = fontName;
      option.title = fontName;
      fontFamilySelect.appendChild(option);
    });

    availableFonts.forEach((font) => {
      if (!font?.name) return;
      const option = document.createElement("option");
      option.value = font.family;
      option.textContent = getFontDisplayLabel(font) || font.name;
      option.style.fontFamily = `"${font.family}"`;
      option.title = font.name;
      fontFamilySelect.appendChild(option);
    });

    if (availableFonts.length > 0 && !usingFallbackFonts) {
      // intentional
    }
  }

  // Populate font size dropdown
  const fontSizeDropdownMenu = document.querySelector(
    ".tiptap-font-size-dropdown-menu",
  );
  if (fontSizeDropdownMenu) {
    fontSizeDropdownMenu.innerHTML = "";
    PREDEFINED_FONT_SIZES.forEach((size) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.classList.add("dropdown-item", "text-center");
      a.href = "#";
      a.dataset.value = size;
      a.textContent = size;

      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (fontSizeInput) {
          fontSizeInput.value = size;
          fontSizeInput.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });

      li.appendChild(a);
      fontSizeDropdownMenu.appendChild(li);
    });
  }
}

function applyGlyphOverflowPadding(wrapper, html, elementData) {
  const fallback =
    parseFloat(elementData?.fontSize) || parseFloat(DEFAULT_FONT_SIZE_KEY);
  const maxSize = getMaxFontSizeFromHtml(html, fallback);
  if (maxSize > 0) {
    const padding = Math.round(maxSize * 0.2);
    wrapper.style.paddingTop = `${padding}px`;
  } else {
    wrapper.style.removeProperty("padding-top");
  }
}

function applyContainerStyles(elementData, wrapper) {
  if (!wrapper || !elementData) return;

  if (elementData.textAlign) {
    wrapper.style.textAlign = elementData.textAlign;
  } else {
    wrapper.style.removeProperty("text-align");
  }

  // flex + column are required so that margin: auto on .ProseMirror works for vertical alignment (middle/bottom)
  wrapper.style.display = "flex";
  wrapper.style.flexDirection = "column";

  const vAlign = elementData.verticalAlign || "top";

  const editorDom = wrapper.querySelector(".ProseMirror");
  if (editorDom) {
    if (vAlign === "middle") {
      editorDom.style.marginTop = "auto";
      editorDom.style.marginBottom = "auto";
    } else if (vAlign === "bottom") {
      editorDom.style.marginTop = "auto";
      editorDom.style.removeProperty("margin-bottom");
    } else {
      editorDom.style.removeProperty("margin-top");
      editorDom.style.removeProperty("margin-bottom");
    }
  }
}

function updateColorButton(color) {
  if (!textColorBtn) return;
  const icon = textColorBtn.querySelector(".material-symbols-outlined");
  textColorBtn.style.removeProperty("border-bottom");
  if (!icon) return;
  if (color) {
    icon.style.color = color;
  } else {
    icon.style.removeProperty("color");
  }
}

function updateFontSizeStepperState(activeValue) {
  if (!fontSizeDecreaseBtn || !fontSizeIncreaseBtn || !fontSizeInput) return;

  const currentVal = parseInt(activeValue, 10);
  if (isNaN(currentVal)) return;

  fontSizeDecreaseBtn.disabled = currentVal <= 1;
  fontSizeIncreaseBtn.disabled = currentVal >= 1000;
}

function updateAlignmentButtons(targetAlign) {
  if (!targetAlign) targetAlign = "left";
  alignLeftBtn?.classList.toggle("active", targetAlign === "left");
  alignCenterBtn?.classList.toggle("active", targetAlign === "center");
  alignRightBtn?.classList.toggle("active", targetAlign === "right");
}

function updateVerticalAlignmentButtons(targetAlign) {
  if (!targetAlign) targetAlign = "top";
  alignTopBtn?.classList.toggle("active", targetAlign === "top");
  alignMiddleBtn?.classList.toggle("active", targetAlign === "middle");
  alignBottomBtn?.classList.toggle("active", targetAlign === "bottom");
}

function syncToolbarFromData() {
  const data = store.selectedElementData;
  if (!data || data.type !== "tiptap-textbox") return;

  if (fontFamilySelect) {
    fontFamilySelect.value = data.fontFamily || getDefaultFont();
  }
  if (fontSizeInput) {
    fontSizeInput.value = data.fontSize || DEFAULT_FONT_SIZE_KEY;
    updateFontSizeStepperState(fontSizeInput.value);
  }
  if (lineHeightSelect) {
    lineHeightSelect.value = data.lineHeight || DEFAULT_LINE_HEIGHT_KEY;
  }
  updateAlignmentButtons(data.textAlign || "left");
  updateVerticalAlignmentButtons(data.verticalAlign || "top");
  updateColorButton(data.textColor);
}

// Toggle a formatting button's active state to match the editor, or clear it
// when the formatting feature is disabled.
function syncFeatureToggleButton(button, feature, editor, mark) {
  if (isTextFormattingFeatureEnabled(feature)) {
    button?.classList.toggle("active", editor.isActive(mark));
  } else {
    button?.classList.remove("active");
  }
}

function syncFontFamilyControl(attrs) {
  if (!fontFamilySelect) return;
  fontFamilySelect.value =
    attrs.fontFamily?.replace?.(/"/g, "") ||
    store.selectedElementData?.fontFamily ||
    getDefaultFont();
}

function syncFontSizeControl(attrs) {
  if (!fontSizeInput) return;
  const sizeValue = attrs.fontSize;
  if (sizeValue) {
    // Extract the numeric value from the CSS value (e.g., "40px" -> "40")
    fontSizeInput.value = sizeValue.replace("px", "");
  } else if (store.selectedElementData?.fontSize) {
    fontSizeInput.value = store.selectedElementData.fontSize;
  } else {
    fontSizeInput.value = DEFAULT_FONT_SIZE_KEY;
  }
  updateFontSizeStepperState(fontSizeInput.value);
}

function syncLineHeightControl(attrs) {
  if (!lineHeightSelect) return;
  const lineHeightValue =
    attrs.lineHeight || store.selectedElementData?.lineHeight;
  lineHeightSelect.value = lineHeightValue
    ? String(lineHeightValue)
    : DEFAULT_LINE_HEIGHT_KEY;
}

function resolveEditorTextAlign(editor) {
  if (editor.isActive({ textAlign: "center" })) return "center";
  if (editor.isActive({ textAlign: "right" })) return "right";
  return "left";
}

function updateToolbarFromEditor(editor) {
  if (!editor) return;

  syncFeatureToggleButton(
    boldBtn,
    TEXT_FORMATTING_FEATURES.BOLD,
    editor,
    "bold",
  );
  syncFeatureToggleButton(
    italicBtn,
    TEXT_FORMATTING_FEATURES.ITALIC,
    editor,
    "italic",
  );
  syncFeatureToggleButton(
    underlineBtn,
    TEXT_FORMATTING_FEATURES.UNDERLINE,
    editor,
    "underline",
  );

  const attrs = editor.getAttributes("textStyle") || {};
  syncFontFamilyControl(attrs);
  syncFontSizeControl(attrs);
  syncLineHeightControl(attrs);

  const resolvedColor =
    attrs.color || store.selectedElementData?.textColor || DEFAULT_TEXT_COLOR;
  updateColorButton(resolvedColor);

  updateAlignmentButtons(resolveEditorTextAlign(editor));
  updateVerticalAlignmentButtons(
    store.selectedElementData?.verticalAlign || "top",
  );
}

export function updateTiptapToolbarState() {
  const editor = getActiveEditor();
  if (editor) {
    updateToolbarFromEditor(editor);
    return;
  }
  syncToolbarFromData();
}

function handleFontFamilyChange(e) {
  const value = e.target.value;
  const editor = getActiveEditor();
  const applyDefaults = shouldApplyDefaultFormatting(editor);

  pushCurrentSlideState();

  if (!editor) {
    if (store.selectedElementData) {
      store.selectedElementData.fontFamily = value;
    }
    return;
  }

  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.setFontFamily(value),
  );

  if (!executed) return;

  if (applyDefaults && store.selectedElementData) {
    store.selectedElementData.fontFamily = value;
  }

  updateToolbarFromEditor(editor);
}

function stepFontSize(step) {
  if (!fontSizeInput) return;

  let currentVal = parseInt(fontSizeInput.value, 10);
  if (isNaN(currentVal)) currentVal = parseInt(DEFAULT_FONT_SIZE_KEY, 10);

  let nextVal;

  if (step > 0) {
    // Increasing
    const nextPredefined = PREDEFINED_FONT_SIZES.find((s) => s > currentVal);
    if (nextPredefined) {
      nextVal = nextPredefined;
    } else {
      nextVal = currentVal + 1;
    }
  } else {
    // Decreasing
    // Find largest predefined strictly less than currentVal
    const prevPredefined = [...PREDEFINED_FONT_SIZES]
      .reverse()
      .find((s) => s < currentVal);
    if (prevPredefined) {
      nextVal = prevPredefined;
    } else {
      nextVal = Math.max(1, currentVal - 1);
    }
  }

  if (nextVal !== currentVal) {
    fontSizeInput.value = nextVal;
    fontSizeInput.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function handleFontSizeDecreaseClick(e) {
  e.preventDefault();
  stepFontSize(-1);
}

function handleFontSizeIncreaseClick(e) {
  e.preventDefault();
  stepFontSize(1);
}

function handleFontSizeChange(e) {
  const key = e.target.value;
  const editor = getActiveEditor();
  const applyDefaults = shouldApplyDefaultFormatting(editor);
  const cssValue = getFontSizeCssValue(key);

  pushCurrentSlideState();

  if (!editor) {
    if (store.selectedElementData) {
      store.selectedElementData.fontSize = key;
    }
    updateFontSizeStepperState(key);
    return;
  }

  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.setFontSize(cssValue),
  );

  if (!executed) return;

  if (applyDefaults && store.selectedElementData) {
    store.selectedElementData.fontSize = key;
  }

  updateToolbarFromEditor(editor);
  updateFontSizeStepperState(key);
}

function handleLineHeightChange(e) {
  const key = e.target.value;
  const editor = getActiveEditor();
  const applyDefaults = shouldApplyDefaultFormatting(editor);
  const value = getLineHeightCssValue(key);

  pushCurrentSlideState();

  if (!editor) {
    if (store.selectedElementData) {
      store.selectedElementData.lineHeight = key;
    }
    return;
  }

  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.setLineHeight(value),
  );

  if (!executed) return;

  if (applyDefaults && store.selectedElementData) {
    store.selectedElementData.lineHeight = key;
  }

  updateToolbarFromEditor(editor);
}

function handleBoldClick() {
  if (!isTextFormattingFeatureEnabled(TEXT_FORMATTING_FEATURES.BOLD)) {
    return;
  }
  pushCurrentSlideState();
  const editor = getActiveEditor();

  if (!editor) return;

  const applyDefaults = shouldApplyDefaultFormatting(editor);
  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.toggleBold(),
  );

  if (!executed) return;

  updateToolbarFromEditor(editor);
}

function handleItalicClick() {
  if (!isTextFormattingFeatureEnabled(TEXT_FORMATTING_FEATURES.ITALIC)) {
    return;
  }
  pushCurrentSlideState();
  const editor = getActiveEditor();

  if (!editor) return;

  const applyDefaults = shouldApplyDefaultFormatting(editor);
  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.toggleItalic(),
  );

  if (!executed) return;

  updateToolbarFromEditor(editor);
}

function handleUnderlineClick() {
  if (!isTextFormattingFeatureEnabled(TEXT_FORMATTING_FEATURES.UNDERLINE)) {
    return;
  }
  pushCurrentSlideState();
  const editor = getActiveEditor();

  if (!editor) return;

  const applyDefaults = shouldApplyDefaultFormatting(editor);
  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.toggleUnderline(),
  );

  if (!executed) return;

  updateToolbarFromEditor(editor);
}

function setTextAlignment(targetAlign) {
  const editor = getActiveEditor();
  const applyDefaults = shouldApplyDefaultFormatting(editor);

  pushCurrentSlideState();

  if (!editor) {
    if (store.selectedElementData) {
      store.selectedElementData.textAlign = targetAlign;
    }
    updateAlignmentButtons(targetAlign);
    return;
  }

  const executed = runEditorCommand(editor, applyDefaults, (chain) =>
    chain.setTextAlign(targetAlign),
  );

  if (!executed) return;

  if (applyDefaults && store.selectedElementData) {
    store.selectedElementData.textAlign = targetAlign;
  }

  const wrapper = editor.options.element;
  if (wrapper && applyDefaults) {
    applyContainerStyles(store.selectedElementData, wrapper);
  }

  updateToolbarFromEditor(editor);
}

function handleAlignLeft() {
  setTextAlignment("left");
}

function handleAlignCenter() {
  setTextAlignment("center");
}

function handleAlignRight() {
  setTextAlignment("right");
}

function setVerticalAlignment(targetAlign) {
  if (store.selectedElementData) {
    pushCurrentSlideState();
    store.selectedElementData.verticalAlign = targetAlign;

    updateVerticalAlignmentButtons(targetAlign);

    const editor = getActiveEditor();
    if (editor) {
      const wrapper = editor.options.element;
      if (wrapper) {
        applyContainerStyles(store.selectedElementData, wrapper);
      }
    }
  }
}

function handleAlignTop() {
  setVerticalAlignment("top");
}

function handleAlignMiddle() {
  setVerticalAlignment("middle");
}

function handleAlignBottom() {
  setVerticalAlignment("bottom");
}

function handleTextColorPickerClick() {
  if (!store.selectedElementData) return;

  showColorPalette(
    textColorBtn,
    (chosenColor) => {
      if (!chosenColor) return;
      const editor = getActiveEditor();
      const applyDefaults = shouldApplyDefaultFormatting(editor);

      pushCurrentSlideState();

      if (!editor) {
        store.selectedElementData.textColor = chosenColor;
        updateColorButton(chosenColor);
        return;
      }

      const executed = runEditorCommand(editor, applyDefaults, (chain) =>
        chain.setColor(chosenColor),
      );

      if (!executed) return;

      if (applyDefaults && store.selectedElementData) {
        store.selectedElementData.textColor = chosenColor;
      }

      updateToolbarFromEditor(editor);
      updateColorButton(chosenColor);
    },
    { allowRemove: false },
  );
}

function handleToolbarMousedown(e) {
  // Allow interaction with inputs, selects, buttons, and dropdown items
  if (
    !e.target.closest("button") &&
    !e.target.closest("select") &&
    !e.target.closest("input") &&
    !e.target.closest(".dropdown-item")
  ) {
    e.preventDefault();
  }
}

/**
 * Pasted HTML (from Word, Google Docs, a webpage, ...) carries its own
 * inline font-family, and TipTap's default paste handling keeps it. That
 * name then becomes the mark's real fontFamily via the parseHTML overrides
 * below — the pasted text renders in whatever font the source declared,
 * available on this machine or not, instead of one of the org's own fonts.
 * Swapping it here, for the element's own chosen font (the same one the
 * toolbar's font-family select shows and applies via setFontFamily), makes
 * pasted text behave like text typed directly into this element.
 *
 * OBS: An exception is ProseMirror's own internal slice representation,
 * which is used for copy/paste within the editor itself — that must be left
 * alone, or a font the user chose for a run would be replaced.
 *
 * KNOWN GAP: data-pm-slice does not prove the slice came from *this* editor,
 * nor that its fonts are the org's own, so two cases slip through:
 *  1. Every ProseMirror/TipTap editor writes data-pm-slice on copy. One that
 *     lets users set a font (another TipTap app with FontFamily, another
 *     OpenStream site) passes its foreign fonts straight through.
 *  2. Text pasted before this sanitizer existed may already carry a foreign
 *     font (e.g. "Calibri" from Word) in its saved mark. Copying it within or
 *     between textboxes carries that font along unchanged.
 * Restricting internal slices to known fonts (fontUtils' fontExists, which
 * would need exporting, plus the getDefaultFonts fallback) would close both.
 * See the it.fails tests in tiptapTextboxPaste.test.js.
 */
function createPastedFontFamilySanitizer(elementData) {
  return function sanitizePastedFontFamily(html) {
    const correctFont = elementData?.fontFamily || getDefaultFont();
    const doc = new DOMParser().parseFromString(html, "text/html");

    if (doc.querySelector("[data-pm-slice]")) return html; // Don't modify the font-family if it's a ProseMirror slice (internal copy/paste)

    doc.querySelectorAll("[style]").forEach((element) => {
      if (element.style.fontFamily) {
        element.style.fontFamily = `"${correctFont.replace(/['"]/g, "")}"`;
      }
    });
    return doc.body.innerHTML;
  };
}

function createEditorForElement(elementData, wrapper) {
  const editor = new Editor({
    element: wrapper,
    extensions: getTiptapExtensions(elementData),
    content: elementData.tiptapContent || elementData.text || DEFAULT_TEXT_HTML,
    editable: false,
    autofocus: false,
    parseOptions: {
      preserveWhitespace: "full",
    },
    editorProps: {
      transformPastedHTML: createPastedFontFamilySanitizer(elementData),
      handleKeyDown: (view, event) => {
        // Intercept Ctrl+A to create a proper content-only selection
        if ((event.ctrlKey || event.metaKey) && event.key === "a") {
          event.preventDefault();
          const { state } = view;
          const { doc } = state;
          const docSize = doc.content.size;

          // Select from position 1 to docSize (content only, excluding boundaries)
          if (docSize > 0) {
            const selection = TextSelection.create(doc, 1, docSize);
            const tr = state.tr.setSelection(selection);
            view.dispatch(tr);
          }
          return true; // Prevent default handler
        }

        // Handle Tab key to insert tab character instead of changing focus
        if (event.key === "Tab") {
          event.preventDefault();
          const { state } = view;
          const { selection } = state;

          // Insert tab character
          const tr = state.tr.insertText("\t", selection.from, selection.to);
          view.dispatch(tr);
          return true;
        }

        return false; // Allow other keys to proceed normally
      },
    },
  });

  editor.on("update", () => {
    // A read-only (editable: false) instance is rendering remote/stored
    // content, not producing it — Tiptap/ProseMirror's own HTML parse/
    // normalize pass can still fire this event, and writing that
    // re-serialized HTML back into elementData would broadcast it as a
    // "local edit" and echo-loop with other clients doing the same. Only the
    // instance the user is actually typing into should feed the store.
    if (!editor.isEditable) return;

    const html = editor.getHTML();
    elementData.tiptapContent = html;
    elementData.text = html;
    applyGlyphOverflowPadding(wrapper, html, elementData);
    updateToolbarFromEditor(editor);
  });

  editor.on("selectionUpdate", () => {
    updateToolbarFromEditor(editor);
  });

  editor.on("focus", () => {
    updateToolbarFromEditor(editor);
  });

  editor.on("transaction", () => {
    // Same reasoning as the "update" guard above: fires for every dispatched
    // transaction, including selection-only ones (see resetEditorSelection),
    // so it must not write back on a read-only instance either.
    if (!editor.isEditable) return;

    const html = editor.getHTML();
    elementData.tiptapContent = html;
    elementData.text = html;
  });

  const handleEscape = (event) => {
    if (event.key !== "Escape") return;
    if (!editor.isEditable) return;
    event.preventDefault();
    event.stopPropagation();
    finalizeEditorForElement(elementData.id);
  };

  wrapper.addEventListener("keydown", handleEscape);
  editor.on("destroy", () => {
    wrapper.removeEventListener("keydown", handleEscape);
  });

  tiptapEditors.set(elementData.id, editor);
  applyInitialTextFormatting(editor, elementData);
  applyContainerStyles(elementData, wrapper);
  applyGlyphOverflowPadding(
    wrapper,
    elementData.tiptapContent || elementData.text || DEFAULT_TEXT_HTML,
    elementData,
  );
  updateToolbarFromEditor(editor);
  return editor;
}

function enterEditMode(elementData) {
  if (!elementData) return;
  const editor = tiptapEditors.get(elementData.id);
  if (!editor) return;

  if (editor.isEditable) {
    editor.chain().focus().run();
    return;
  }

  pushCurrentSlideState();
  editor.setEditable(true, false);

  let lastSavedContent = elementData.tiptapContent || elementData.text || "";

  // Define the checker
  const checkChangesInElementData = () => {
    // Safety check: is the editor still there?
    if (!editor || editor.isDestroyed) {
      stopTracking();
      return;
    }

    const currentContent = editor.getHTML();

    if (lastSavedContent !== currentContent) {
      const newContent = currentContent;
      elementData.tiptapContent = lastSavedContent;
      pushCurrentSlideState();

      elementData.tiptapContent = newContent;
      elementData.text = newContent;
      lastSavedContent = newContent;
    }
  };

  const intervalId = setInterval(checkChangesInElementData, 1500);

  const stopTracking = () => {
    clearInterval(intervalId);
    editor.off("blur", stopTracking); // Clean up the listener itself
  };

  // Attach the cleanup to the editor's blur event
  editor.on("blur", stopTracking);

  editor.chain().focus("end").run();

  // Hide the drag indicator so it doesn't sit on top of the text being edited.
  if (store.selectedElement?._dragIndicator) {
    store.selectedElement._dragIndicator.style.display = "none";
  }
}

export function finalizeEditorForElement(elementId) {
  const editor = tiptapEditors.get(elementId);
  if (!editor || !editor.isEditable) return;

  const html = editor.getHTML();
  const data = findElementDataById(elementId);
  if (data) {
    data.tiptapContent = html;
    data.text = html;
  }

  resetEditorSelection(editor);
  editor.setEditable(false, false);

  // Restore the drag indicator now that text editing has ended.
  if (store.selectedElement?._dragIndicator) {
    store.selectedElement._dragIndicator.style.display = "";
  }

  const dom = getEditorDom(editor);
  if (dom && typeof dom.blur === "function") {
    dom.blur();
  }

  const wrapper = editor.options.element;
  if (wrapper && data) {
    applyContainerStyles(data, wrapper);
  }
}

export function addTiptapTextboxToSlide() {
  pushCurrentSlideState();
  const defaultFontSizeKey = DEFAULT_FONT_SIZE_KEY;
  const defaultFontFamily = getDefaultFont();
  const defaultSize = getDefaultElementSize("textbox");

  const newTextbox = {
    id: store.newElementId(),
    type: "tiptap-textbox",
    tiptapContent: DEFAULT_TEXT_HTML,
    text: DEFAULT_TEXT_HTML,
    gridX: defaultSize.x ?? 10,
    gridY: defaultSize.y ?? 10,
    gridWidth: defaultSize.width,
    gridHeight: defaultSize.height,
    border: false,
    backgroundColor: "transparent",
    fontFamily: defaultFontFamily,
    fontSize: defaultFontSizeKey,
    lineHeight: DEFAULT_LINE_HEIGHT_KEY,
    textColor: DEFAULT_TEXT_COLOR,
    textAlign: "left",
    verticalAlign: "top",
    zIndex: getNewZIndex(),
    originSlideIndex: store.currentSlideIndex,
    isLocked: false,
    isHidden: false,
  };

  store.slides[store.currentSlideIndex].elements.push(newTextbox);
  loadSlide(store.slides[store.currentSlideIndex]);

  // Re-read the pushed element back out of the store instead of reusing the
  // raw `newTextbox` reference: the push wraps it in the reactive Proxy that
  // drives collab sync/persistence, and edits must go through that Proxy.
  const pushedTextbox = store.slides[store.currentSlideIndex].elements.at(-1);
  const newElDom = document.getElementById(`el-${newTextbox.id}`);
  if (newElDom) {
    selectElement(newElDom, pushedTextbox);
  }
}

export function initTiptapTextbox() {
  applyToolbarFeatureVisibility();
  populateFontDropdown();

  document.addEventListener(
    "content-engine:fonts-changed",
    populateFontDropdown,
  );
  document.addEventListener(
    "content-engine:active-slide-changed",
    populateFontDropdown,
  );

  fontFamilySelect?.addEventListener("change", handleFontFamilyChange);
  fontSizeDecreaseBtn?.addEventListener("click", handleFontSizeDecreaseClick);
  fontSizeIncreaseBtn?.addEventListener("click", handleFontSizeIncreaseClick);
  fontSizeInput?.addEventListener("change", handleFontSizeChange);
  lineHeightSelect?.addEventListener("change", handleLineHeightChange);

  boldBtn?.addEventListener("click", handleBoldClick);
  italicBtn?.addEventListener("click", handleItalicClick);
  underlineBtn?.addEventListener("click", handleUnderlineClick);

  alignLeftBtn?.addEventListener("click", handleAlignLeft);
  alignCenterBtn?.addEventListener("click", handleAlignCenter);
  alignRightBtn?.addEventListener("click", handleAlignRight);

  alignTopBtn?.addEventListener("click", handleAlignTop);
  alignMiddleBtn?.addEventListener("click", handleAlignMiddle);
  alignBottomBtn?.addEventListener("click", handleAlignBottom);

  textColorBtn?.addEventListener("click", handleTextColorPickerClick);

  tiptapToolbar?.addEventListener("mousedown", handleToolbarMousedown);

  if (fontSizeInput) {
    updateFontSizeStepperState(fontSizeInput.value);
  }
}

export function _renderTiptapTextbox(el, container, isInteractivePlayback) {
  finalizeEditorForElement(el.id);
  // Re-render rebuilds the editor from `el` (element data), which is the source
  // of truth and is kept current by the editor's live "update" handler. Do NOT
  // preserve the disposed editor's content here: on a re-render driven by a
  // remote (collab) change, the stale editor still holds the OLD text and
  // preserving it would clobber the freshly-applied remote content.
  disposeEditorForElement(el.id, false);

  const textWrapper = document.createElement("div");
  textWrapper.classList.add("text-content", "tiptap-text-content");
  textWrapper.setAttribute("spellcheck", "false");
  textWrapper.setAttribute("autocorrect", "off");
  textWrapper.setAttribute("autocapitalize", "off");
  textWrapper.dataset.elementId = String(el.id);

  container.appendChild(textWrapper);

  const editor = createEditorForElement(el, textWrapper);

  const isEditableContext =
    !isInteractivePlayback &&
    (queryParams.mode === "edit" ||
      queryParams.mode === "template_editor" ||
      queryParams.mode === "suborg_templates");

  if (isEditableContext) {
    textWrapper.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      enterEditMode(el);
    });

    textWrapper.addEventListener("mousedown", (event) => {
      if (editor.isEditable) {
        event.stopPropagation();
        // Clicks in the wrapper's padding area don't naturally focus the editor — handle it manually
        if (!event.target.closest(".ProseMirror")) {
          event.preventDefault();
          editor.chain().focus("end").run();
        }
      }
    });
  }
}
