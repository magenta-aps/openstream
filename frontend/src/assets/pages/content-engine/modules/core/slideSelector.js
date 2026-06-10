// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import Sortable from "sortablejs";
import { store, syncIdCountersFromSlides } from "./slideStore.js";
import { loadSlide } from "./renderSlide.js";
import { setResolutionFromAspectRatio } from "./resolutionController.js";
import { isSlideActive } from "./slideActivation.js";
import {
  createContextMenuContainer,
  appendContextMenuOptions,
  showContextMenu,
} from "./contextMenuUtils.js";
import * as bootstrap from "bootstrap";
import {
  hideElementToolbars,
  hideResizeHandles,
  removeGradientWrapper,
} from "./elementSelector.js";
import { showConfirmModal } from "../modals/confirmModal.js";
import {
  openSaveAsTemplateModal,
  openEditTemplateMetadataModal,
} from "../modals/templatesModal.js";
import { openActivationModal } from "../modals/activationModal.js";
import {
  queryParams,
  showToast,
  parentOrgID,
  autoHyphenate,
} from "../../../../utils/utils.js"; // Removed token
import {
  deleteTemplateOnBackend,
  duplicateTemplateOnBackend,
  initTemplateEditor,
} from "./templateDataManager.js"; // Removed fetchAllOrgTemplatesAndPopulateStore, added initTemplateEditor
import { gettext } from "../../../../utils/locales.js";
import {
  applyTemplateFilters,
  hasActiveTemplateFilters,
  isTemplateFilteringEnabled,
  resetTemplateFilters,
} from "./templateFilterControls.js";
import {
  isTemplateListMode,
  navigateToTemplate,
} from "./templateEditorNavigation.js";

let slideSortable; // Declare a variable to store the Sortable instance

// Add function to create slide context menu
function createSlideContextMenu(e, slideIndex) {
  e.preventDefault();

  const menu = createContextMenuContainer(e, { borderRadius: "4px" });

  // Different labels based on editor mode
  const isTemplateEditor =
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates";
  const duplicateLabel = isTemplateEditor
    ? gettext("Duplicate Template")
    : gettext("Duplicate Slide");
  const deleteLabel = isTemplateEditor
    ? gettext("Delete Template")
    : gettext("Delete Slide");
  const confirmMessage = isTemplateEditor
    ? gettext("Are you sure you want to delete this template?")
    : gettext("Are you sure you want to delete this slide?");

  const options = [
    {
      label: duplicateLabel,
      icon: "content_copy",
      action: () => {
        duplicateSlide(slideIndex);
        menu.remove();
      },
    },
    {
      label: deleteLabel,
      icon: "delete",
      action: () => {
        showConfirmModal(confirmMessage, () => {
          deleteSlide(slideIndex);
        });
        menu.remove();
      },
    },
  ];

  appendContextMenuOptions(menu, options, { hoverColor: "#f8f9fa" });
  showContextMenu(menu, () => menu.remove());
}

/** Inject the one-time aspect-ratio CSS used by template slide rows. */
function ensureAspectRatioStyles() {
  if (document.querySelector("#aspect-ratio-styles")) {
    return;
  }
  const styleElement = document.createElement("style");
  styleElement.id = "aspect-ratio-styles";
  styleElement.textContent = `
        .aspect-ratios {
          font-size: 0.8rem;
          opacity: 0.8;
          text-overflow: ellipsis;
          max-width: 100%;
        }
      `;
  document.head.appendChild(styleElement);
}

/** Build the slide-name cell: name, optional aspect-ratio/badges, and inline rename. */
function buildSlideNameDiv(slide) {
  const slideNameDiv = document.createElement("div");
  slideNameDiv.classList.add("slide-name");
  const slideNameStrong = document.createElement("span");
  slideNameStrong.innerHTML = autoHyphenate(slide.name);
  slideNameDiv.appendChild(slideNameStrong);

  // Add aspect ratio display for templates
  const isTemplateMode =
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates";
  if (isTemplateMode && slide.aspect_ratio) {
    const aspectRatioDiv = document.createElement("div");
    aspectRatioDiv.classList.add(
      "aspect-ratios",
      "small",
      "text-muted",
      "mt-1",
    );
    aspectRatioDiv.innerHTML = `<i class="material-symbols-outlined" style="font-size: 12px; vertical-align: middle;">aspect_ratio</i> ${slide.aspect_ratio}`;
    slideNameDiv.appendChild(aspectRatioDiv);
  }

  // Add indicator for suborg-specific templates
  if (queryParams.mode === "suborg_templates" && slide.isSuborgTemplate) {
    const suborgBadge = document.createElement("span");
    suborgBadge.classList.add("badge", "bg-info", "ms-2", "small");
    suborgBadge.textContent = "SubOrg";
    suborgBadge.style.fontSize = "10px";
    slideNameDiv.appendChild(suborgBadge);
  } else if (
    queryParams.mode === "suborg_templates" &&
    slide.isGlobalTemplate
  ) {
    const globalBadge = document.createElement("span");
    globalBadge.classList.add("badge", "bg-secondary", "ms-2", "small");
    globalBadge.textContent = "Global";
    globalBadge.style.fontSize = "10px";
    slideNameDiv.appendChild(globalBadge);
  }

  // In the template list, clicking the name opens the template (row
  // navigation); renaming happens in the single-template editor or via the
  // template details modal.
  if (isTemplateListMode() && slide.templateId) {
    return slideNameDiv;
  }

  slideNameDiv.addEventListener("click", () => {
    if (slideNameDiv.querySelector("input")) return;

    const currentName = slide.name;
    const input = document.createElement("input");
    input.type = "text";
    input.value = currentName;
    input.style.width = "100%";
    slideNameDiv.innerHTML = "";
    slideNameDiv.appendChild(input);
    input.focus();
    input.select(); // Select all text for easy editing

    // Stop propagation on input to prevent slide selection
    input.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        const newName = input.value.trim();
        if (newName) {
          slide.name = newName;
          updateSlideSelector();
        } else {
          alert(gettext("Please enter a valid slide name."));
        }
      }
    });
    input.addEventListener("blur", function () {
      const newName = input.value.trim();
      if (newName) {
        slide.name = newName;
      }
      updateSlideSelector();
    });
  });

  return slideNameDiv;
}

/** Build the duration cell (tooltip-wrapped) with inline numeric edit. */
function buildSlideDurationWrapper(slide) {
  const slideDurationDiv = document.createElement("div");
  slideDurationDiv.classList.add(
    "slide-duration",
    "pe-2",
    "d-flex",
    "align-items-center",
  );

  // Create outer tooltip wrapper for duration
  const durationTooltipWrapper = document.createElement("div");
  durationTooltipWrapper.setAttribute("data-bs-toggle", "tooltip");
  durationTooltipWrapper.setAttribute(
    "data-bs-title",
    gettext("Angiv varighed for slide i sekunder"),
  );

  slideDurationDiv.innerHTML = `<i class="material-symbols-outlined" style="color: var(--secondary);">timer</i>&nbsp;${slide.duration}s`;
  durationTooltipWrapper.appendChild(slideDurationDiv);

  slideDurationDiv.addEventListener("click", () => {
    if (slideDurationDiv.querySelector("input")) return;

    // Force hide tooltip when editing starts
    const tooltipInstance = bootstrap.Tooltip.getInstance(
      durationTooltipWrapper,
    );
    if (tooltipInstance) {
      tooltipInstance.hide();
      tooltipInstance.disable(); // Also disable it to prevent it from showing again
    }

    const input = document.createElement("input");
    input.type = "number";
    input.min = "1";
    input.value = slide.duration;
    input.style.width = "60px";
    slideDurationDiv.innerHTML = "";

    slideDurationDiv.appendChild(input);
    input.focus();
    input.select(); // Select all text for easy editing

    // Stop propagation on input to prevent slide selection
    input.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    // Re-enable tooltip when editing is done
    const finishEditing = () => {
      if (tooltipInstance) {
        tooltipInstance.enable();
      }
    };

    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        const newDuration = parseInt(input.value, 10);
        if (newDuration > 0) {
          slide.duration = newDuration;
          finishEditing();
          updateSlideSelector();
        } else {
          alert(gettext("Please enter a valid duration."));
        }
      }
    });
    input.addEventListener("blur", function () {
      const newDuration = parseInt(input.value, 10);
      if (newDuration > 0) {
        slide.duration = newDuration;
      }
      finishEditing();
      updateSlideSelector();
    });
  });

  return durationTooltipWrapper;
}

/** Build the per-slide action buttons (activation calendar, template edit/delete). */
function buildSlideActionButtons(slide, storeIndex, generalIndicatorClass) {
  const slideDetailsButtons = document.createElement("div");
  slideDetailsButtons.className = "d-flex justify-content-between";

  // Create outer tooltip wrapper for calendar button
  const calendarTooltipWrapper = document.createElement("div");
  calendarTooltipWrapper.setAttribute("data-bs-toggle", "tooltip");
  calendarTooltipWrapper.setAttribute(
    "data-bs-title",
    gettext("Advanced Slide Planning"),
  );

  const calendarButton = document.createElement("button");
  calendarButton.classList.add(
    "btn",
    generalIndicatorClass, // Use the determined class
    "btn-sm",
    "me-2",
    "btn-secondary",
  );
  calendarButton.innerHTML = `<i class="material-symbols-outlined" style="vertical-align:middle; color: var(--secondary);">edit_calendar</i>`;

  calendarTooltipWrapper.appendChild(calendarButton);

  calendarButton.addEventListener("click", () => {
    openActivationModal(storeIndex);
  });

  if (
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates" &&
    store.slideshowMode !== "interactive"
  ) {
    slideDetailsButtons.appendChild(calendarTooltipWrapper);
  }
  const saveAsTemplateBtn = document.createElement("button");
  saveAsTemplateBtn.classList.add("btn", "btn-primary", "btn-sm", "me-2");

  saveAsTemplateBtn.innerHTML =
    '<i class="material-symbols-outlined" style="vertical-align:middle;">share</i>';
  saveAsTemplateBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openSaveAsTemplateModal(storeIndex);
  });

  if (
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates"
  ) {
    saveAsTemplateBtn.innerHTML =
      '<i class="material-symbols-outlined" style="vertical-align:middle;">content_copy</i>';
    saveAsTemplateBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openSaveAsTemplateModal(storeIndex);
    });
  }

  //slideDetailsButtons.appendChild(saveAsTemplateBtn);

  // Removed duplicate and delete buttons from here

  if (
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates"
  ) {
    // Only show edit button for suborg templates in suborg_templates mode, or all templates in template_editor mode
    const canEdit =
      queryParams.mode === "template_editor" ||
      (queryParams.mode === "suborg_templates" && slide.isSuborgTemplate);

    if (canEdit) {
      const editTemplateMetadataBtn = document.createElement("button");
      editTemplateMetadataBtn.classList.add(
        "btn",
        "btn-outline-info",
        "btn-sm",
        "me-2",
      );
      editTemplateMetadataBtn.innerHTML =
        '<i class="material-symbols-outlined" style="vertical-align:middle;">edit_note</i>';
      editTemplateMetadataBtn.title = gettext("Edit Template Details");
      editTemplateMetadataBtn.addEventListener("click", () => {
        openEditTemplateMetadataModal(storeIndex);
      });
      slideDetailsButtons.appendChild(editTemplateMetadataBtn);
    }

    // Only show delete button for templates that can be deleted
    const canDelete =
      queryParams.mode === "template_editor" ||
      (queryParams.mode === "suborg_templates" && slide.isSuborgTemplate);

    if (canDelete) {
      const deleteTemplateBtn = document.createElement("button");
      deleteTemplateBtn.classList.add(
        "btn",
        "btn-outline-danger",
        "btn-sm",
        "me-2",
      );
      deleteTemplateBtn.innerHTML =
        '<i class="material-symbols-outlined" style="vertical-align:middle;">delete</i>';
      deleteTemplateBtn.addEventListener("click", async (e) => {
        // Added event arg e
        e.stopPropagation(); // Prevent slide selection
        const currentSlide = store.slides[storeIndex];
        if (!currentSlide || !currentSlide.templateId) {
          showToast(
            gettext("Error: Cannot delete template. Template ID is missing."),
            "Error",
          );
          return;
        }

        showConfirmModal(
          gettext("Are you sure you want to delete this template?"),
          async () => {
            const success = await deleteTemplateOnBackend(
              currentSlide.templateId,
            );
            if (success) {
              if (store.slides.length === 0) {
                document.querySelector(".preview-slide").innerHTML = "";
              }
              // fetchAllOrgTemplatesAndPopulateStore will be called by deleteTemplateOnBackend if successful
              // No need to call it again here explicitly unless deleteTemplateOnBackend changes
              showToast(
                gettext("Template deleted and list refreshed."),
                "Success",
              );
            }
          },
        );
      });
      slideDetailsButtons.appendChild(deleteTemplateBtn); // Moved this line
    }
  }

  return slideDetailsButtons;
}

/** Wire the slide row's click-to-navigate behavior (with interactive-mode debounce). */
function attachSlideNavigation(slideItem, slide, storeIndex) {
  slideItem.addEventListener("click", (e) => {
    // Template list (T2): each row opens its template's own editor URL.
    // Clicks on the row's action buttons (and inline edit inputs) stay local.
    if (isTemplateListMode() && slide.templateId) {
      if (e.target.closest("button, input")) {
        return;
      }
      navigateToTemplate(slide.templateId);
      return;
    }

    // Don't reload the slide if it's the active slide
    if (store.currentSlideIndex === storeIndex) {
      return;
    }

    // If we're in interactive slideshow preview, prevent changing pages
    // more often than once every 2 seconds to avoid rendering bugs.
    if (
      store.slideshowMode === "interactive" &&
      queryParams.mode === "slideshowPlayer"
    ) {
      try {
        const now = Date.now();
        if (
          window.__os_lastInteractivePageChangeAt &&
          now - window.__os_lastInteractivePageChangeAt < 1000
        ) {
          // Gentle feedback to the user
          try {
            showToast(gettext("Please wait before changing page."), "Info");
          } catch {
            // intentional
          }
          return;
        }
        window.__os_lastInteractivePageChangeAt = now;
      } catch {
        // ignore debounce errors and allow navigation
      }
    }
    // Only deselect elements if we're changing to a different slide
    if (store.currentSlideIndex !== storeIndex) {
      // Deselect any currently selected elements
      hideElementToolbars();
      hideResizeHandles();
      removeGradientWrapper(store.selectedElement);
      store.selectedElement = null;
      store.selectedElementData = null;
      window.selectedElementForUpdate = null;
    }

    // Track the previous slide index before switching
    store.lastSlideIndex = store.currentSlideIndex;
    store.currentSlideIndex = storeIndex;

    // For template mode, set resolution based on template's aspect ratio
    if (
      (store.editorMode === "template_editor" ||
        store.editorMode === "suborg_templates") &&
      slide.aspect_ratio
    ) {
      setResolutionFromAspectRatio(slide.aspect_ratio);
    }

    loadSlide(slide, undefined, undefined, true);

    updateSlideSelector();
  });
}

export function updateSlideSelector() {
  const slideSelector = document.querySelector(".slide-selector");
  if (!slideSelector) {
    return;
  }
  slideSelector.innerHTML = "";

  const templateFilterMode = isTemplateFilteringEnabled();
  let slidesToRender = store.slides.map((slide, index) => ({ slide, index }));

  if (templateFilterMode) {
    slidesToRender = applyTemplateFilters(slidesToRender);
  }

  if (slidesToRender.length === 0) {
    renderEmptyTemplateState(slideSelector, templateFilterMode);
    destroySortableInstance();
    return;
  }

  slidesToRender.forEach(({ slide, index: storeIndex }, renderIndex) => {
    const slideItem = document.createElement("div");
    slideItem.classList.add("slide-item");
    slideItem.dataset.index = storeIndex;

    let generalIndicatorClass; // For the button
    if (slide.activationEnabled) {
      generalIndicatorClass = "btn-success"; // Base color when feature is ON

      // Use the exact same logic as the slideshow player
      if (!isSlideActive(slide)) {
        slideItem.classList.add("inactive-slide"); // Add class for styling inactive slides
        generalIndicatorClass = "btn-secondary"; // Grey out button if inactive NOW
      }
    } else {
      generalIndicatorClass = "btn-secondary"; // Default when feature is OFF
    }

    if (storeIndex === store.currentSlideIndex) {
      slideItem.classList.add("active");
    }

    const slideNumber = document.createElement("div");
    slideNumber.classList.add("slide-number");
    slideNumber.textContent = renderIndex + 1;

    const slidePreview = document.createElement("div");
    slidePreview.classList.add("slide-preview");

    const previewBox = document.createElement("div");
    previewBox.classList.add("preview-box");
    previewBox.style.border = "1px solid #303331";
    previewBox.style.marginBottom = "4px";

    ensureAspectRatioStyles();

    const slideDetails = document.createElement("div");
    slideDetails.classList.add(
      "slide-details",
      "d-flex",
      "align-items-center",
      "justify-content-between",
    );

    const slideNameDiv = buildSlideNameDiv(slide);

    const durationTooltipWrapper = buildSlideDurationWrapper(slide);

    const slideDetailsButtons = buildSlideActionButtons(
      slide,
      storeIndex,
      generalIndicatorClass,
    );

    slideDetails.appendChild(slideNameDiv);

    if (
      queryParams.mode !== "template_editor" &&
      queryParams.mode !== "suborg_templates" &&
      store.slideshowMode !== "interactive"
    ) {
      slideDetails.appendChild(durationTooltipWrapper); // Changed from slideDurationDiv to durationTooltipWrapper
    }

    if (store.slideshowMode === "interactive") {
      document.getElementById("add-slide-btn").innerText = gettext("Add Page");
      document
        .getElementById("playBtn")
        .setAttribute("data-bs-title", gettext("Preview Interactive Content"));
    }

    slideDetails.appendChild(slideDetailsButtons);

    slidePreview.appendChild(slideDetails);

    slideItem.appendChild(slideNumber);
    slideItem.appendChild(slidePreview);

    // Debounce timestamp to prevent rapid page changes in interactive preview
    // (module-level so multiple handlers in this file share the same timer)
    if (typeof window.__os_lastInteractivePageChangeAt === "undefined") {
      window.__os_lastInteractivePageChangeAt = 0;
    }

    attachSlideNavigation(slideItem, slide, storeIndex);

    // Add context menu event listener
    slideItem.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      createSlideContextMenu(e, storeIndex);
    });

    slideSelector.appendChild(slideItem);
  });

  if (!templateFilterMode) {
    if (slideSortable) {
      slideSortable.destroy();
    }

    slideSortable = new Sortable(slideSelector, {
      animation: 150, // Animation speed in ms
      ghostClass: "sortable-ghost", // Class name for the drop placeholder
      chosenClass: "sortable-chosen", // Class name for the chosen item
      dragClass: "sortable-drag", // Class name for the dragged item
      handle: ".slide-item", // Drag handle selector within list items
      filter: "input, button, select, textarea", // Prevent dragging when interacting with form elements
      preventOnFilter: false, // Allow default behavior on filtered elements
      onEnd: function (evt) {
        // Update the store when drag ends
        const fromIndex = evt.oldIndex;
        const toIndex = evt.newIndex;

        if (fromIndex !== toIndex) {
          reorderSlides(fromIndex, toIndex);
        }
      },
    });

    // Update slide numbers after reordering
    updateSlideNumbers();
  } else {
    destroySortableInstance();
  }

  // Initialize tooltips for newly created elements
  setTimeout(() => {
    const tooltipTriggerList = slideSelector.querySelectorAll(
      '[data-bs-toggle="tooltip"]',
    );
    [...tooltipTriggerList].forEach((tooltipTriggerEl) => {
      // Dispose existing tooltip if it exists to avoid duplicates
      const existingTooltip = bootstrap.Tooltip.getInstance(tooltipTriggerEl);
      if (existingTooltip) {
        existingTooltip.dispose();
      }

      // Check if this is a duration tooltip to set placement to top
      const isDurationTooltip =
        tooltipTriggerEl.querySelector(".slide-duration");
      const tooltipOptions = isDurationTooltip ? { placement: "top" } : {};

      // Create new tooltip
      new bootstrap.Tooltip(tooltipTriggerEl, tooltipOptions);
    });
  }, 100);
  // Notify other modules that the selected slide may have changed so they can update (e.g. elements list)
  try {
    document.dispatchEvent(
      new CustomEvent("os:slideChanged", {
        detail: { currentSlideIndex: store.currentSlideIndex },
      }),
    );
  } catch (err) {
    // ignore if dispatch fails for any reason
    console.warn("Failed to dispatch os:slideChanged", err);
  }
}

function renderEmptyTemplateState(container, templateFilterMode) {
  const wrapper = document.createElement("div");
  wrapper.className = "template-filter-empty";

  if (templateFilterMode && store.slides.length > 0) {
    const message = document.createElement("p");
    message.className = "mb-2";
    message.textContent = gettext("No templates match your filters.");
    wrapper.appendChild(message);

    if (hasActiveTemplateFilters()) {
      const resetButton = document.createElement("button");
      resetButton.type = "button";
      resetButton.className = "btn btn-sm btn-outline-secondary";
      resetButton.textContent = gettext("Clear filters");
      resetButton.addEventListener("click", () => {
        resetTemplateFilters();
      });
      wrapper.appendChild(resetButton);
    }
  } else {
    wrapper.textContent = gettext("No slides available.");
  }

  container.appendChild(wrapper);
}

function destroySortableInstance() {
  if (slideSortable) {
    slideSortable.destroy();
    slideSortable = null;
  }
}

// Add a helper function to update slide numbers
function updateSlideNumbers() {
  const slideItems = document.querySelectorAll(".slide-item");
  slideItems.forEach((item, index) => {
    const slideNumber = item.querySelector(".slide-number");
    if (slideNumber) {
      slideNumber.textContent = index + 1;
    }
    item.dataset.index = index;
  });
}

document.addEventListener("os:templateFiltersChanged", () => {
  updateSlideSelector();
});

function reorderSlides(fromIndex, toIndex) {
  const movedSlide = store.slides.splice(fromIndex, 1)[0];
  store.slides.splice(toIndex, 0, movedSlide);

  if (store.currentSlideIndex === fromIndex) {
    store.currentSlideIndex = toIndex;
  } else if (
    store.currentSlideIndex > fromIndex &&
    store.currentSlideIndex <= toIndex
  ) {
    store.currentSlideIndex--;
  } else if (
    store.currentSlideIndex < fromIndex &&
    store.currentSlideIndex >= toIndex
  ) {
    store.currentSlideIndex++;
  }

  // Only update the active state and slide numbers, no need to rebuild the entire list
  const slideItems = document.querySelectorAll(".slide-item");
  slideItems.forEach((item, index) => {
    if (index === store.currentSlideIndex) {
      item.classList.add("active");
    } else {
      item.classList.remove("active");
    }
  });

  updateSlideNumbers();
}

function duplicateSlide(slideIndex) {
  // If in template editor mode, use the backend API
  if (
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates"
  ) {
    const currentSlide = store.slides[slideIndex];
    if (!currentSlide || !currentSlide.templateId) {
      showToast(
        gettext("Error: Cannot duplicate template. Template ID is missing."),
        "Error",
      );
      return;
    }
    duplicateTemplateOnBackend(currentSlide.templateId);
    return;
  }

  // Original logic for regular slides
  const originalSlide = store.slides[slideIndex];
  const newSlide = JSON.parse(JSON.stringify(originalSlide));

  // Ensure slide and element ID counters are up-to-date
  syncIdCountersFromSlides();

  newSlide.id = store.newSlideId();
  newSlide.name = gettext("Copy of ") + originalSlide.name;
  newSlide.undoStack = [];
  newSlide.redoStack = [];

  // Assign new unique IDs to elements
  if (newSlide.elements && Array.isArray(newSlide.elements)) {
    newSlide.elements.forEach((element) => {
      element.id = store.newElementId();
    });
  }

  store.slides.splice(slideIndex + 1, 0, newSlide);
  updateSlideSelector();
}

/** Clear the preview area and reset the title when no slides remain. */
function clearPreviewWhenEmpty() {
  const previewSlide = document.querySelector(".preview-slide");
  if (previewSlide)
    previewSlide.innerHTML =
      '<p class="text-center text-muted mt-5 no-content-placeholder">' +
      gettext("No slides available.") +
      "</p>";

  const slideshowNameEl = document.getElementById("slideshow-name");
  if (slideshowNameEl)
    slideshowNameEl.textContent =
      queryParams.mode === "template_editor"
        ? gettext("Template Manager")
        : gettext("Slideshow");
}

/**
 * Update store.currentSlideIndex after a slide at `deletedIndex` has been
 * removed from store.slides, then load the new current slide (or clear the
 * preview if none remain).
 */
function adjustCurrentIndexAfterDelete(deletedIndex) {
  if (store.currentSlideIndex === deletedIndex) {
    store.currentSlideIndex =
      store.slides.length > 0 ? store.slides.length - 1 : -1; // Ensure -1 if empty
    if (store.currentSlideIndex >= 0) {
      loadSlide(store.slides[store.currentSlideIndex]);
    } else {
      clearPreviewWhenEmpty();
    }
  } else if (store.currentSlideIndex > deletedIndex) {
    store.currentSlideIndex--;
  }
}

/** Handle deletion when in template_editor / suborg_templates mode. */
function deleteTemplateSlide(index) {
  const currentSlide = store.slides[index];
  if (!currentSlide || !currentSlide.templateId) {
    showToast(
      gettext("Error: Cannot delete template. Template ID is missing."),
      "Error",
    );
    return;
  }
  deleteTemplateOnBackend(currentSlide.templateId);
}

function deleteSlide(index) {
  // If in template editor mode, use the backend API
  if (
    queryParams.mode === "template_editor" ||
    queryParams.mode === "suborg_templates"
  ) {
    deleteTemplateSlide(index);
    return;
  }

  // Original logic for regular slides
  store.slides.splice(index, 1);
  adjustCurrentIndexAfterDelete(index);
  updateSlideSelector();
  if (
    (queryParams.mode === "template_editor" ||
      queryParams.mode === "suborg_templates") &&
    store.slides.length === 0
  ) {
    // If in template editor and all templates are deleted, re-init to show "No templates" message
    initTemplateEditor(parentOrgID);
  }
}
