// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import {
  parentOrgID,
  queryParams,
  selectedBranchID,
  token,
  showToast,
} from "../../../../utils/utils.js";
import { selectElement } from "../core/elementSelector.js";
import { loadSlide } from "../core/renderSlide.js";
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { displayMediaModal } from "../modals/mediaModal.js";
import { openImageEditorForElement } from "../modals/imageEditorModal.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { isDirectImageUrl } from "../utils/specialSaveUtils.js";

// Define image extensions list locally
const imageExtensionsList = ["png", "jpeg", "jpg", "svg", "pdf", "webp"];

function addImageElementToSlide(imageId) {
  if (
    window.selectedElementForUpdate &&
    window.selectedElementForUpdate.element &&
    window.selectedElementForUpdate.element.type === "image"
  ) {
    // push state
    pushCurrentSlideState();
    window.selectedElementForUpdate.element.content = imageId;
    const img = window.selectedElementForUpdate.container.querySelector("img");
    if (img) {
      fetch(
        `${BASE_URL}/api/documents/file-token/${imageId}/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      )
        .then((resp) => resp.json())
        .then((data) => {
          img.src = data.file_url;
        })
        .catch((err) => console.error("Failed to load image:", err));
    }
    window.selectedElementForUpdate = null;
  } else {
    if (store.currentSlideIndex === -1) {
      showToast(gettext("Please select a slide first!"), "Info");
      return;
    }
    pushCurrentSlideState();
    const defaultSize = getDefaultElementSize("medium");
    const centeredPos = getCenteredPosition(
      defaultSize.width,
      defaultSize.height,
    );
    const newImage = {
      id: store.elementIdCounter++,
      type: "image",
      content: imageId,
      gridX: defaultSize.x ?? centeredPos.x,
      gridY: defaultSize.y ?? centeredPos.y,
      gridWidth: defaultSize.width,
      gridHeight: defaultSize.height,
      backgroundColor: "transparent",
      zIndex: getNewZIndex(),
      sizingMode: "scaled",
      objectPosition: "center center", // Default object position
      originSlideIndex: store.currentSlideIndex, // Track which slide this element was created on
      isLocked: false, // Initialize lock state
      isHidden: false, // Initialize visibility state
    };
    store.slides[store.currentSlideIndex].elements.push(newImage);

    loadSlide(store.slides[store.currentSlideIndex]);

    selectElement(document.getElementById("el-" + newImage.id), newImage);
  }
}

export function initImageElement() {
  initImageEventListeners();
  initImageInlineControls();
}

function initImageEventListeners() {
  const changeImageBtn = document.getElementById("change-image");

  if (changeImageBtn) {
    changeImageBtn.classList.add("flex-shrink-0");
  }

  changeImageBtn?.addEventListener("click", () => {
    // Ensure we are actually selecting an element to update
    if (
      window.selectedElementForUpdate &&
      window.selectedElementForUpdate.element.type === "image"
    ) {
      // Pass the image-specific callback and image filters
      displayMediaModal(
        1,
        addImageElementToSlide,
        {
          file_types: imageExtensionsList,
        },
        gettext("Image"),
      );
    } else {
      showToast(gettext("Please select an image element first!"), "Info");
    }
  });

  const openImageEditorBtn = document.getElementById("open-image-editor");

  if (openImageEditorBtn) {
    openImageEditorBtn.classList.add("flex-shrink-0");
  }

  openImageEditorBtn?.addEventListener("click", () => {
    if (
      window.selectedElementForUpdate &&
      window.selectedElementForUpdate.element.type === "image"
    ) {
      openImageEditorForElement(window.selectedElementForUpdate);
    } else {
      showToast(gettext("Please select an image element first!"), "Info");
    }
  });

  document
    .querySelector('[data-type="image"]')
    ?.addEventListener("click", () => {
      window.selectedElementForUpdate = null;
      if (store.currentSlideIndex === -1) {
        showToast(gettext("Please select a slide first!"), "Info");
        return;
      }
      // Pass the image-specific callback and image filters
      displayMediaModal(
        1,
        addImageElementToSlide,
        {
          file_types: imageExtensionsList,
        },
        gettext("Image"),
      );
    });
}

function initImageInlineControls() {
  document.querySelectorAll(".image-h-align-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type !== "image") return;
      pushCurrentSlideState();
      const value = btn.dataset.value;
      const parts = (
        window.selectedElementForUpdate.element.objectPosition ||
        "center center"
      ).split(" ");
      parts[0] = value;
      window.selectedElementForUpdate.element.objectPosition = parts.join(" ");
      const img =
        window.selectedElementForUpdate.container.querySelector("img");
      if (img) img.style.objectPosition = parts.join(" ");
      updateImageAlignmentButtons();
    });
  });

  document.querySelectorAll(".image-v-align-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type !== "image") return;
      pushCurrentSlideState();
      const value = btn.dataset.value;
      const parts = (
        window.selectedElementForUpdate.element.objectPosition ||
        "center center"
      ).split(" ");
      parts[1] = value;
      window.selectedElementForUpdate.element.objectPosition = parts.join(" ");
      const img =
        window.selectedElementForUpdate.container.querySelector("img");
      if (img) img.style.objectPosition = parts.join(" ");
      updateImageAlignmentButtons();
    });
  });

  document.querySelectorAll(".image-size-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type !== "image") return;
      pushCurrentSlideState();
      const value = btn.dataset.value;
      window.selectedElementForUpdate.element.sizingMode = value;
      const img =
        window.selectedElementForUpdate.container.querySelector("img");
      if (img) {
        img.style.objectFit =
          value === "scaled"
            ? "contain"
            : value === "stretch"
              ? "fill"
              : "none";
      }
      updateImageSizingButtons();
    });
  });
}

function updateImageAlignmentButtons() {
  const pos =
    window.selectedElementForUpdate?.element?.objectPosition || "center center";
  const [hAlign, vAlign] = pos.split(" ");

  document.querySelectorAll(".image-h-align-btn").forEach((btn) => {
    btn.classList.toggle("btn-primary", btn.dataset.value === hAlign);
    btn.classList.toggle("btn-outline-secondary", btn.dataset.value !== hAlign);
  });
  document.querySelectorAll(".image-v-align-btn").forEach((btn) => {
    btn.classList.toggle("btn-primary", btn.dataset.value === vAlign);
    btn.classList.toggle("btn-outline-secondary", btn.dataset.value !== vAlign);
  });
}

function updateImageSizingButtons() {
  const mode = window.selectedElementForUpdate?.element?.sizingMode || "scaled";
  document.querySelectorAll(".image-size-btn").forEach((btn) => {
    btn.classList.toggle("btn-primary", btn.dataset.value === mode);
    btn.classList.toggle("btn-outline-secondary", btn.dataset.value !== mode);
  });
}

// Helper function used by the rendering engine in renderSlide.js
export function _renderImage(el, container) {
  const img = document.createElement("img");
  img.style.width = "100%";
  img.style.height = "100%";

  // Use 'contain' for 'scaled', 'fill' for 'stretch', 'none' for 'original'
  img.style.objectFit =
    el.sizingMode === "scaled"
      ? "contain"
      : el.sizingMode === "stretch"
        ? "fill"
        : "none";
  if (!el.sizingMode) {
    el.sizingMode = "scaled"; // Default if missing
    img.style.objectFit = "contain";
  }

  img.style.objectPosition = el.objectPosition || "center center";
  if (!el.objectPosition) {
    el.objectPosition = "center center";
  }

  if (el.content) {
    if (isDirectImageUrl(el.content)) {
      img.src = el.content;
    } else {
      const apiKey = queryParams.apiKey;

      const headers = { "Content-Type": "application/json" };
      if (apiKey) {
        headers["X-API-KEY"] = apiKey;
      } else if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      fetch(
        `${BASE_URL}/api/documents/file-token/${el.content}/?branch_id=${selectedBranchID}&id=${queryParams.displayWebsiteId}&organisation_id=${parentOrgID}`,
        { method: "GET", headers },
      )
        .then((r) => r.json())
        .then((data) => {
          if (data.file_url) {
            img.src = data.file_url;
          } else {
            console.error("Thumb: Failed to get image URL:", data);
          }
        })
        .catch((err) => console.error("Thumb: Failed to load image:", err));
    }
  } else {
    console.warn("Image element has no content ID:", el.id);
  }
  container.appendChild(img);
}

export function setupImageToolbarState() {
  updateImageAlignmentButtons();
  updateImageSizingButtons();
}
