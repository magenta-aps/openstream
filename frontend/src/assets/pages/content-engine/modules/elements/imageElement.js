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
import { displayMediaModal } from "../modals/mediaModalLazy.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { isDirectImageUrl } from "../utils/specialSaveUtils.js";
import {
  updateMediaAlignmentButtons,
  updateMediaSizingButtons,
} from "../utils/mediaElementUtils.js";

// Define image extensions list locally
const imageExtensionsList = ["png", "jpeg", "jpg", "svg", "pdf", "webp", "gif"];

/**
 * Fetch the file URL for an image document and apply it to the given <img>.
 * Shared with the element type converter so both code paths load the source
 * identically.
 * @param {HTMLImageElement|null} img - The image element to update
 * @param {string|number} imageId - The document id of the selected image
 */
export function applyImageSourceFromId(img, imageId) {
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
}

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
    applyImageSourceFromId(img, imageId);
    // Leave selectedElementForUpdate pointing at the still-selected element so
    // its toolbar controls (align/sizing/change/image-editor) keep working after
    // a source swap. handleAddImage nulls it itself before adding a NEW element.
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
      id: store.newElementId(),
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

    // Re-read the pushed element back out of the store instead of reusing the
    // raw `newImage` reference: the push wraps it in the reactive Proxy that
    // drives collab sync/persistence, and edits (alignment, sizing, the image
    // editor) must go through that Proxy.
    const pushedImage = store.slides[store.currentSlideIndex].elements.at(-1);
    selectElement(document.getElementById("el-" + newImage.id), pushedImage);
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
      // Lazily pull in the image editor modal (react + filerobot) only when the
      // user actually opens it, so it never loads on the render/preview path.
      const selected = window.selectedElementForUpdate;
      import("../modals/imageEditorModal.js").then((m) =>
        m.openImageEditorForElement(selected),
      );
    } else {
      showToast(gettext("Please select an image element first!"), "Info");
    }
  });
}

/**
 * Entry point for the "Add Element" menu: open the media modal to add a new image element.
 */
export function handleAddImage() {
  window.selectedElementForUpdate = null;
  // Pass the image-specific callback and image filters
  displayMediaModal(
    1,
    addImageElementToSlide,
    {
      file_types: imageExtensionsList,
    },
    gettext("Image"),
  );
}

function initImageInlineControls() {
  document.querySelectorAll(".image-align-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type !== "image") return;
      pushCurrentSlideState();
      const pos = `${btn.dataset.h} ${btn.dataset.v}`;
      window.selectedElementForUpdate.element.objectPosition = pos;
      const img =
        window.selectedElementForUpdate.container.querySelector("img");
      if (img) img.style.objectPosition = pos;
      updateImageAlignmentButtons();
    });
  });

  document.querySelectorAll('input[name="imageSizing"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (window.selectedElementForUpdate?.element?.type !== "image") return;
      pushCurrentSlideState();
      const value = radio.value;
      window.selectedElementForUpdate.element.sizingMode = value;
      const img =
        window.selectedElementForUpdate.container.querySelector("img");
      if (img) {
        const objectFitMap = {
          scaled: "contain",
          stretch: "fill",
          crop: "cover",
          original: "none",
        };
        img.style.objectFit = objectFitMap[value] ?? "none";
      }
      updateImageSizingButtons();
    });
  });
}

function updateImageAlignmentButtons() {
  updateMediaAlignmentButtons(".image-align-btn");
}

function updateImageSizingButtons() {
  updateMediaSizingButtons("imageSizing");
}

// Helper function used by the rendering engine in renderSlide.js
export function _renderImage(el, container) {
  const img = document.createElement("img");
  img.style.width = "100%";
  img.style.height = "100%";

  if (!el.sizingMode) {
    el.sizingMode = "scaled"; // Default if missing
  }
  const objectFitMap = {
    scaled: "contain",
    stretch: "fill",
    crop: "cover",
    original: "none",
  };
  img.style.objectFit = objectFitMap[el.sizingMode] ?? "contain";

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
