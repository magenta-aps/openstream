// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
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
import { handleAddDynamicElement } from "../slideTypes/frontendSlideTypeModal.js";
import { handleAddQRCode } from "../elements/qrcodeElement.js";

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
  "dynamic-element": handleAddDynamicElement,
  qrcode: handleAddQRCode,
  placeholder: addPlaceholderToSlide,
};

export function initAddElementMenu() {
  const btn = document.getElementById("add-element-btn");
  if (!btn) return;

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
      onSelect: (typeInfo) => {
        // Every element type is added to the current slide, so guard once
        // here instead of in each add-handler.
        if (store.currentSlideIndex === -1) {
          showToast(gettext("Please select a slide first!"), "Info");
          return;
        }
        // The filter above guarantees a handler exists for every offered
        // type. Routing the call through .then() also converts synchronous
        // throws into rejections, so one catch covers both.
        Promise.resolve()
          .then(ADD_HANDLERS[typeInfo.type])
          .catch((err) => {
            console.error(
              `Add-element handler for type "${typeInfo.type}" failed:`,
              err,
            );
            showToast(gettext("Failed to select element type"), "Error");
          });
      },
    });
  });
}
