// Registers all element renderers in the element renderer registry.
// This module is imported for its side effects by the content engine's
// main.js. Keeping the registration here (instead of in renderSlide.js)
// avoids circular dependencies between renderSlide.js and the element
// modules.
import {
  registerElementRenderer,
  registerElementToolbarSetup,
  registerElementEditorFinalizer,
  registerElementEditorDisposer,
} from "./elementRendererRegistry.js";
import { _renderBox } from "./boxElement.js";
import { _renderEmbedWebsite } from "./embedWebsiteElement.js";
import { _renderHtmlElement } from "./htmlElement.js";
import { _renderIframe } from "./iframeElement.js";
import {
  _renderIframeEmbed,
  setupIframeEmbedToolbar,
} from "./iframeEmbedElement.js";
import { _renderImage, setupImageToolbarState } from "./imageElement.js";
import { _renderMask, setupMaskToolbar } from "./maskElement.js";
import { _renderPlaceholder } from "./placeholderElement.js";
import { _renderQRCode, setupQRCodeToolbar } from "./qrcodeElement.js";
import { _renderShape } from "./shapeElement.js";
import { _renderTable, setupTableToolbar } from "./tableElement.js";
import {
  _renderTiptapTextbox,
  updateTiptapToolbarState,
  finalizeEditorForElement,
  disposeEditorForElement,
} from "./tiptapTextbox.js";
import { _renderVideo, setupVideoAlignmentState } from "./videoElement.js";
import {
  _renderWayfinding,
  setupWayfindingToolbar,
} from "./wayfindingElement.js";

registerElementRenderer("tiptap-textbox", _renderTiptapTextbox);
registerElementRenderer("embed-website", _renderEmbedWebsite);
registerElementRenderer("image", _renderImage);
registerElementRenderer("iframe", _renderIframe);
registerElementRenderer("iframe-embed", _renderIframeEmbed);
registerElementRenderer("video", _renderVideo);
registerElementRenderer("shape", _renderShape);
registerElementRenderer("mask", _renderMask);
registerElementRenderer("box", _renderBox);
registerElementRenderer("html", _renderHtmlElement);
registerElementRenderer("table", _renderTable);
registerElementRenderer("placeholder", _renderPlaceholder);
registerElementRenderer("qrcode", _renderQRCode);
registerElementRenderer("wayfinding", _renderWayfinding);

registerElementToolbarSetup("image", setupImageToolbarState);
registerElementToolbarSetup("tiptap-textbox", updateTiptapToolbarState);
registerElementToolbarSetup("video", setupVideoAlignmentState);
registerElementToolbarSetup("mask", setupMaskToolbar);
registerElementToolbarSetup("table", setupTableToolbar);
registerElementToolbarSetup("qrcode", setupQRCodeToolbar);
registerElementToolbarSetup("iframe-embed", setupIframeEmbedToolbar);
registerElementToolbarSetup("wayfinding", setupWayfindingToolbar);

registerElementEditorFinalizer("tiptap-textbox", finalizeEditorForElement);
registerElementEditorDisposer("tiptap-textbox", disposeEditorForElement);
