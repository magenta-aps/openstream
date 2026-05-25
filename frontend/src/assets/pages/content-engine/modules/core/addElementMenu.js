// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { createElementTypeModal } from "../elements/placeholderElement.js";
import { getAvailableElementTypes } from "../utils/elementTypeConverter.js";
import { queryParams } from "../../../../utils/utils.js";

const TYPE_TO_DATA_TYPE = {
  shape: "shapes",
  html: "html-element",
};

function dataTypeForElementType(type) {
  return TYPE_TO_DATA_TYPE[type] || type;
}

export function initAddElementMenu() {
  const btn = document.getElementById("add-element-btn");
  if (!btn) return;

  btn.addEventListener("click", () => {
    const types = getAvailableElementTypes();
    if (
      queryParams.mode === "template_editor" ||
      queryParams.mode === "suborg_templates"
    ) {
      types.push({
        type: "placeholder",
        name: "Placeholder",
        icon: "crop_free",
      });
    }

    createElementTypeModal({
      types,
      onSelect: (typeInfo) => {
        const dataType = dataTypeForElementType(typeInfo.type);
        const target = document.querySelector(`[data-type="${dataType}"]`);
        if (target) {
          target.click();
        } else {
          console.warn(
            `No add-element handler found for data-type="${dataType}"`,
          );
        }
      },
    });
  });
}
