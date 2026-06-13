// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { loadSlide, scaleSlide } from "./renderSlide.js";
import { updateSlideSelector } from "./slideSelector.js";
import { store, syncIdCountersFromSlides } from "./slideStore.js";
import { setResolutionFromAspectRatio } from "./resolutionController.js";
import { showToast } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import * as bootstrap from "bootstrap";
import { initFilterCollapseIcons } from "../modals/unifiedModalHelpers.js";
import {
  fetchUnifiedTemplates,
  getSelectedUnifiedTemplate,
  setSelectedUnifiedTemplate,
  clearSelectedUnifiedTemplate,
  getFilteredTemplates,
  loadUnifiedTemplatePreview,
  initUnifiedTemplateBrowser,
} from "../modals/unifiedTemplateBrowser.js";

export function initAddSlide() {
  initUnifiedTemplateBrowser();

  const unifiedSlideModalEl = document.getElementById("unifiedSlideModal");

  if (unifiedSlideModalEl) {
    unifiedSlideModalEl.addEventListener("shown.bs.modal", async () => {
      initFilterCollapseIcons(unifiedSlideModalEl);

      const nameInput = document.getElementById("templateSlideName");
      if (nameInput) {
        nameInput.value = `${gettext("Slide")} ${store.slides.length + 1}`;
      }

      await fetchUnifiedTemplates();
      const tableBody = document.querySelector("#unifiedTemplateTable tbody");
      if (tableBody && tableBody.children.length > 0) {
        const firstRow = tableBody.children[0];
        firstRow.classList.add("table-active");
        setSelectedUnifiedTemplate(getFilteredTemplates()[0]);
        loadUnifiedTemplatePreview(getFilteredTemplates()[0]);
      }
    });

    unifiedSlideModalEl.addEventListener("hidden.bs.modal", () => {
      clearSelectedUnifiedTemplate();
      const activePreviewContainer =
        document.querySelector(".preview-column .preview-container") ||
        document.querySelector(".slide-canvas .preview-container");

      if (activePreviewContainer) {
        // Restore editor scaling after preview modal alters store.currentScale.
        scaleSlide(activePreviewContainer);
      }
    });
  }

  document
    .getElementById("unifiedSaveSlideBtn")
    .addEventListener("click", () => {
      // Ensure slide and element ID counters are up-to-date to prevent conflicts.
      syncIdCountersFromSlides();

      const selectedUnifiedTemplate = getSelectedUnifiedTemplate();
      if (!selectedUnifiedTemplate) {
        showToast(
          gettext("Please select a template from the list."),
          "Warning",
        );
        return;
      }
      const templateSlide = selectedUnifiedTemplate.slide_data;
      const newSlide = JSON.parse(JSON.stringify(templateSlide));
      newSlide.id = store.newSlideId();

      // Set resolution based on template's aspect ratio
      if (selectedUnifiedTemplate.aspect_ratio) {
        setResolutionFromAspectRatio(selectedUnifiedTemplate.aspect_ratio);
      }

      const manualName = document
        .getElementById("templateSlideName")
        .value.trim();
      const manualDuration = parseInt(
        document.getElementById("templateSlideDuration").value,
        10,
      );
      newSlide.name = manualName
        ? manualName
        : selectedUnifiedTemplate.name + gettext(" (From Template)");
      if (!isNaN(manualDuration) && manualDuration > 0) {
        newSlide.duration = manualDuration;
      }
      newSlide.undoStack = [];
      newSlide.redoStack = [];

      // When creating a slide from a template, ensure all elements have new unique IDs
      // and their `originSlideIndex` is updated to the new slide's index.
      // Also, reset persistence.
      const newSlideIndex = store.slides.length;
      if (newSlide.elements && Array.isArray(newSlide.elements)) {
        newSlide.elements.forEach((element) => {
          element.id = store.newElementId();
          element.originSlideIndex = newSlideIndex;
          element.isPersistent = false;
        });
      }

      // The slide's saved Slide Settings (margin/grid/spacing) ride along in the
      // copied template slide_data, so a slide built from a template inherits them.

      store.slides.push(newSlide);
      store.currentSlideIndex = store.slides.length - 1;
      updateSlideSelector();
      bootstrap.Modal.getInstance(
        document.getElementById("unifiedSlideModal"),
      ).hide();
      loadSlide(newSlide);

      // Ensure proper scaling after adding slide from template
      const previewContainer =
        document.querySelector(".preview-column .preview-container") ||
        document.querySelector(".slide-canvas .preview-container");
      if (previewContainer) {
        scaleSlide(previewContainer);
      }
    });

  document.querySelector("#addSlideBtn").addEventListener("click", function () {
    const unifiedModal = new bootstrap.Modal(
      document.getElementById("unifiedSlideModal"),
    );
    unifiedModal.show();
  });
}
