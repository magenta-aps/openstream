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
  initImagePopoverButtons();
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

  document.querySelectorAll('[name="imageSize"]').forEach((radioBtn) => {
    radioBtn.addEventListener("change", () => {
      if (
        window.selectedElementForUpdate &&
        window.selectedElementForUpdate.element.type === "image"
      ) {
        pushCurrentSlideState();
        window.selectedElementForUpdate.element.sizingMode = radioBtn.value;
        const img =
          window.selectedElementForUpdate.container.querySelector("img");
        if (img) {
          img.style.objectFit =
            radioBtn.value === "scaled"
              ? "contain"
              : radioBtn.value === "stretch"
                ? "fill"
                : "none";
        }
      }
    });
  });
}

function initImagePopoverButtons() {
  const alignmentBtn = document.getElementById("image-alignment-btn");
  if (alignmentBtn) {
    alignmentBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showImageAlignmentPopover(alignmentBtn);
    });
  }

  const sizingBtn = document.getElementById("image-sizing-btn");
  if (sizingBtn) {
    sizingBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showImageSizingPopover(sizingBtn);
    });
  }
}

function showImageAlignmentPopover(button) {
  document.querySelectorAll(".image-popover").forEach((p) => p.remove());

  const popover = document.createElement("div");
  popover.className = "image-popover popover";
  popover.style.position = "absolute";
  popover.style.zIndex = "10000";
  popover.style.minWidth = "220px";
  popover.style.padding = "15px";

  const header = document.createElement("h6");
  header.textContent = gettext("Image Alignment");
  header.style.marginBottom = "15px";
  header.style.borderBottom = "1px solid #dee2e6";
  header.style.paddingBottom = "8px";
  popover.appendChild(header);

  // Horizontal align section
  const hLabel = document.createElement("label");
  hLabel.textContent = gettext("Horizontal Align");
  hLabel.className = "form-label small fw-bold d-block mb-2";
  popover.appendChild(hLabel);

  const hOptions = [
    { value: "left", icon: "arrow_back", label: gettext("Left") },
    { value: "center", icon: "filter_tilt_shift", label: gettext("Center") },
    { value: "right", icon: "arrow_forward", label: gettext("Right") },
  ];

  const hGroup = document.createElement("div");
  hGroup.className = "d-flex gap-2 mb-3";
  const currentHAlign =
    window.selectedElementForUpdate?.element?.objectPosition?.split(" ")[0] ||
    "center";

  hOptions.forEach(({ value, icon, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "btn btn-sm " +
      (currentHAlign === value ? "btn-primary" : "btn-outline-secondary");
    btn.title = label;
    btn.innerHTML = `<span class="material-symbols-outlined" style="font-size:1rem">${icon}</span>`;
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type === "image") {
        pushCurrentSlideState();
        const parts = (
          window.selectedElementForUpdate.element.objectPosition ||
          "center center"
        ).split(" ");
        parts[0] = value;
        window.selectedElementForUpdate.element.objectPosition =
          parts.join(" ");
        const img =
          window.selectedElementForUpdate.container.querySelector("img");
        if (img) img.style.objectPosition = parts.join(" ");
        document.getElementById("image-ha-left").checked = value === "left";
        document.getElementById("image-ha-center").checked = value === "center";
        document.getElementById("image-ha-up").checked = value === "right";
        hGroup.querySelectorAll("button").forEach((b) => {
          b.className = "btn btn-sm btn-outline-secondary";
        });
        btn.className = "btn btn-sm btn-primary";
      }
    });
    hGroup.appendChild(btn);
  });
  popover.appendChild(hGroup);

  // Vertical align section
  const vLabel = document.createElement("label");
  vLabel.textContent = gettext("Vertical Align");
  vLabel.className = "form-label small fw-bold d-block mb-2";
  popover.appendChild(vLabel);

  const vOptions = [
    { value: "top", icon: "arrow_upward", label: gettext("Top") },
    { value: "center", icon: "filter_tilt_shift", label: gettext("Center") },
    { value: "bottom", icon: "arrow_downward", label: gettext("Bottom") },
  ];

  const vGroup = document.createElement("div");
  vGroup.className = "d-flex gap-2";
  const currentVAlign =
    window.selectedElementForUpdate?.element?.objectPosition?.split(" ")[1] ||
    "center";

  vOptions.forEach(({ value, icon, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "btn btn-sm " +
      (currentVAlign === value ? "btn-primary" : "btn-outline-secondary");
    btn.title = label;
    btn.innerHTML = `<span class="material-symbols-outlined" style="font-size:1rem">${icon}</span>`;
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type === "image") {
        pushCurrentSlideState();
        const parts = (
          window.selectedElementForUpdate.element.objectPosition ||
          "center center"
        ).split(" ");
        parts[1] = value;
        window.selectedElementForUpdate.element.objectPosition =
          parts.join(" ");
        const img =
          window.selectedElementForUpdate.container.querySelector("img");
        if (img) img.style.objectPosition = parts.join(" ");
        document.getElementById("image-va-top").checked = value === "top";
        document.getElementById("image-va-center").checked = value === "center";
        document.getElementById("image-va-bottom").checked = value === "bottom";
        vGroup.querySelectorAll("button").forEach((b) => {
          b.className = "btn btn-sm btn-outline-secondary";
        });
        btn.className = "btn btn-sm btn-primary";
      }
    });
    vGroup.appendChild(btn);
  });
  popover.appendChild(vGroup);

  positionImagePopover(button, popover);
  document.body.appendChild(popover);
}

function showImageSizingPopover(button) {
  document.querySelectorAll(".image-popover").forEach((p) => p.remove());

  const popover = document.createElement("div");
  popover.className = "image-popover popover";
  popover.style.position = "absolute";
  popover.style.zIndex = "10000";
  popover.style.minWidth = "200px";
  popover.style.padding = "15px";

  const header = document.createElement("h6");
  header.textContent = gettext("Image Sizing");
  header.style.marginBottom = "15px";
  header.style.borderBottom = "1px solid #dee2e6";
  header.style.paddingBottom = "8px";
  popover.appendChild(header);

  const sizeOptions = [
    { value: "scaled", label: gettext("Scale") },
    { value: "stretch", label: gettext("Stretch") },
    { value: "original", label: gettext("Original") },
  ];

  const currentMode =
    window.selectedElementForUpdate?.element?.sizingMode || "scaled";

  const group = document.createElement("div");
  group.className = "d-flex flex-column gap-2";

  sizeOptions.forEach(({ value, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "btn btn-sm " +
      (currentMode === value ? "btn-primary" : "btn-outline-secondary");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type === "image") {
        pushCurrentSlideState();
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
        document.getElementById("image-size-scale").checked =
          value === "scaled";
        document.getElementById("image-size-stretch").checked =
          value === "stretch";
        document.getElementById("image-size-original").checked =
          value === "original";
        group.querySelectorAll("button").forEach((b) => {
          b.className = "btn btn-sm btn-outline-secondary";
        });
        btn.className = "btn btn-sm btn-primary";
      }
    });
    group.appendChild(btn);
  });
  popover.appendChild(group);

  positionImagePopover(button, popover);
  document.body.appendChild(popover);
}

function positionImagePopover(button, popover) {
  const rect = button.getBoundingClientRect();
  const popoverWidth = 260;

  let top = rect.bottom + 5;
  let left = rect.left;

  if (left + popoverWidth > window.innerWidth) {
    left = window.innerWidth - popoverWidth - 10;
  }

  popover.style.top = top + "px";
  popover.style.left = left + "px";

  setTimeout(() => {
    document.addEventListener("click", function closePopover(e) {
      if (!popover.contains(e.target)) {
        popover.remove();
        document.removeEventListener("click", closePopover);
      }
    });
  }, 10);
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

export function setupImageSizeMode() {
  const radioBtns = document.querySelectorAll('[name="imageSize"]');
  const currentMode =
    window.selectedElementForUpdate?.element?.sizingMode || "scaled";

  radioBtns.forEach((radioBtn) => {
    radioBtn.checked = radioBtn.value === currentMode;
  });
}
