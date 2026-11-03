import {
  addPlaceholderToSlide,
  createElementTypeModal,
} from "../elements/placeholderElement.js";
import { getAvailableElementTypes } from "../utils/elementTypeConverter.js";
import { queryParams, showToast } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import { store } from "./slideStore.js";
import { addTiptapTextboxToSlide } from "../elements/tiptapTextbox.js";
import { handleAddImage } from "../elements/imageElement.js";
import { handleAddVideo } from "../elements/videoElement.js";
import { handleAddTable } from "../elements/tableElement.js";
import { addShapeElement } from "../elements/shapeElement.js";
import { handleAddMask } from "../elements/maskElement.js";
import { handleAddBox } from "../elements/boxElement.js";
import { handleAddHtml } from "../elements/htmlElement.js";
import { handleAddEmbedWebsite } from "../elements/embedWebsiteElement.js";
import { handleAddIframeEmbed } from "../elements/iframeEmbedElement.js";
import { handleAddDynamicElement } from "../slideTypes/frontendSlideTypeModal.js";
import { handleAddQRCode } from "../elements/qrcodeElement.js";
import { handleAddWayfinding } from "../elements/wayfindingElement.js";

// Maps the element types from getAvailableElementTypes() to the add-handler
// exported by the corresponding element module.
const ADD_HANDLERS = {
  "tiptap-textbox": addTiptapTextboxToSlide,
  image: handleAddImage,
  video: handleAddVideo,
  table: handleAddTable,
  shape: addShapeElement,
  mask: handleAddMask,
  box: handleAddBox,
  html: handleAddHtml,
  "embed-website": handleAddEmbedWebsite,
  "iframe-embed": handleAddIframeEmbed,
  "dynamic-element": handleAddDynamicElement,
  qrcode: handleAddQRCode,
  wayfinding: handleAddWayfinding,
  placeholder: addPlaceholderToSlide,
};

// Runs the add-handler for a given element type, guarding once that a slide is
// selected and funnelling sync throws and async rejections through one catch.
function triggerAddElement(type) {
  const handler = ADD_HANDLERS[type];
  if (!handler) {
    console.warn(`No add-element handler found for type "${type}"`);
    return;
  }
  // Every element type is added to the current slide, so guard once here
  // instead of in each add-handler.
  if (store.currentSlideIndex === -1) {
    showToast(gettext("Please select a slide first!"), "Info");
    return;
  }
  Promise.resolve()
    .then(handler)
    .catch((err) => {
      console.error(`Add-element handler for type "${type}" failed:`, err);
      showToast(gettext("Failed to select element type"), "Error");
    });
}

export function initAddElementMenu() {
  const btn = document.getElementById("add-element-btn");
  if (!btn) return;

  // Wire the icon-only quick-add buttons for the most common element types.
  document
    .querySelectorAll("#add-elements-container [data-element-type]")
    .forEach((quickBtn) => {
      quickBtn.addEventListener("click", () => {
        triggerAddElement(quickBtn.dataset.elementType);
      });
    });

  btn.addEventListener("click", () => {
    // Only offer types that have a registered add-handler, so a drift between
    // getAvailableElementTypes() and ADD_HANDLERS surfaces here instead of as
    // a dead menu entry.
    const types = getAvailableElementTypes().filter((typeInfo) => {
      if (!ADD_HANDLERS[typeInfo.type]) {
        console.warn(
          `No add-element handler found for type "${typeInfo.type}"`,
        );
        return false;
      }
      return true;
    });
    if (
      queryParams.mode === "template_editor" ||
      queryParams.mode === "suborg_templates"
    ) {
      types.push({
        type: "placeholder",
        name: gettext("Placeholder"),
        icon: "crop_free",
      });
    }

    createElementTypeModal({
      types,
      onSelect: (typeInfo) => triggerAddElement(typeInfo.type),
    });
  });
}
