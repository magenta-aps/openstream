// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { queryParams, showToast } from "../../../../utils/utils.js";
import { selectElement } from "../core/elementSelector.js";
import { loadSlide } from "../core/renderSlide.js";
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { displayMediaModal } from "../modals/mediaModal.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { gettext } from "../../../../utils/locales.js";
import { videoCacheManager } from "../core/videoCacheManager.js";
const videoExtensionsList = ["mp4", "webm", "gif"];

function addVideoElementToSlide(videoId) {
  if (
    window.selectedElementForUpdate &&
    window.selectedElementForUpdate.element &&
    window.selectedElementForUpdate.element.type === "video" // Ensure we are updating a video
  ) {
    pushCurrentSlideState();
    window.selectedElementForUpdate.element.content = videoId;
    const video =
      window.selectedElementForUpdate.container.querySelector("video");
    if (video) {
      videoCacheManager.attachVideoToElement(video, videoId);
      video.addEventListener(
        "loadeddata",
        () => {
          video.play().catch((e) => console.warn("Video play failed:", e));
        },
        { once: true },
      );
    }
    window.selectedElementForUpdate = null;
  } else {
    if (store.currentSlideIndex === -1) {
      showToast(gettext("Please select a slide first!"), "Error");
      return;
    }
    pushCurrentSlideState();
    const defaultSize = getDefaultElementSize("medium");
    const centeredPos = getCenteredPosition(
      defaultSize.width,
      defaultSize.height,
    );
    const newVideo = {
      id: store.elementIdCounter++,
      type: "video",
      content: videoId, // The ID of the selected video from the modal
      gridX: defaultSize.x ?? centeredPos.x,
      gridY: defaultSize.y ?? centeredPos.y,
      gridWidth: defaultSize.width,
      gridHeight: defaultSize.height,
      backgroundColor: "transparent",
      zIndex: getNewZIndex(),
      muted: true, // Default to muted
      objectPosition: "center center", // Default object position
      originSlideIndex: store.currentSlideIndex, // Track which slide this element was created on
      isLocked: false, // Initialize lock state
      isHidden: false, // Initialize visibility state
    };
    store.slides[store.currentSlideIndex].elements.push(newVideo);
    loadSlide(store.slides[store.currentSlideIndex]);
    selectElement(document.getElementById("el-" + newVideo.id), newVideo);
  }
}

function initVideoPopoverButtons() {
  const alignmentBtn = document.getElementById("video-alignment-btn");
  if (alignmentBtn) {
    alignmentBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showVideoAlignmentPopover(alignmentBtn);
    });
  }
}

function showVideoAlignmentPopover(button) {
  document.querySelectorAll(".video-popover").forEach((p) => p.remove());

  const popover = document.createElement("div");
  popover.className = "video-popover popover";
  popover.style.position = "absolute";
  popover.style.zIndex = "10000";
  popover.style.minWidth = "220px";
  popover.style.padding = "15px";

  const header = document.createElement("h6");
  header.textContent = gettext("Video Alignment");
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
      if (window.selectedElementForUpdate?.element?.type === "video") {
        pushCurrentSlideState();
        const parts = (
          window.selectedElementForUpdate.element.objectPosition ||
          "center center"
        ).split(" ");
        parts[0] = value;
        window.selectedElementForUpdate.element.objectPosition =
          parts.join(" ");
        const video =
          window.selectedElementForUpdate.container.querySelector("video");
        if (video) video.style.objectPosition = parts.join(" ");
        document.getElementById("video-ha-left").checked = value === "left";
        document.getElementById("video-ha-center").checked = value === "center";
        document.getElementById("video-ha-right").checked = value === "right";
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
      if (window.selectedElementForUpdate?.element?.type === "video") {
        pushCurrentSlideState();
        const parts = (
          window.selectedElementForUpdate.element.objectPosition ||
          "center center"
        ).split(" ");
        parts[1] = value;
        window.selectedElementForUpdate.element.objectPosition =
          parts.join(" ");
        const video =
          window.selectedElementForUpdate.container.querySelector("video");
        if (video) video.style.objectPosition = parts.join(" ");
        document.getElementById("video-va-top").checked = value === "top";
        document.getElementById("video-va-center").checked = value === "center";
        document.getElementById("video-va-bottom").checked = value === "bottom";
        vGroup.querySelectorAll("button").forEach((b) => {
          b.className = "btn btn-sm btn-outline-secondary";
        });
        btn.className = "btn btn-sm btn-primary";
      }
    });
    vGroup.appendChild(btn);
  });
  popover.appendChild(vGroup);

  positionVideoPopover(button, popover);
  document.body.appendChild(popover);
}

function positionVideoPopover(button, popover) {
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

export function initVideoElement() {
  initVideoPopoverButtons();

  // Define initial filters for video types
  const videoFilters = { file_types: videoExtensionsList }; // Use local list

  // Update 'Change Video' button to use the unified modal
  const changeVideoBtn = document.getElementById("change-video-btn");
  if (changeVideoBtn) {
    changeVideoBtn.addEventListener("click", () => {
      // Ensure we are actually selecting an element to update
      if (
        window.selectedElementForUpdate &&
        window.selectedElementForUpdate.element.type === "video"
      ) {
        displayMediaModal(
          1,
          addVideoElementToSlide,
          videoFilters,
          gettext("Video"),
        );
      } else {
        showToast(gettext("Please select a video element first!"), "Warning");
      }
    });
  }

  // Update 'Add Video' top option to use the unified modal
  const videoOption = document.querySelector('[data-type="video"]');
  if (videoOption) {
    videoOption.addEventListener("click", () => {
      window.selectedElementForUpdate = null; // Ensure we are adding a new element

      if (store.currentSlideIndex === -1) {
        showToast(gettext("Please select a slide first!"), "Error");
        return;
      }
      // Call the unified modal, passing the video-specific callback and filters
      displayMediaModal(
        1,
        addVideoElementToSlide,
        videoFilters,
        gettext("Video"),
      );
    });
  }
}

export function _renderVideo(el, container) {
  const video = document.createElement("video");
  video.style.width = "100%";
  video.style.height = "100%";
  video.style.objectFit = "contain";
  video.style.objectPosition = el.objectPosition || "center center";
  if (!el.objectPosition) {
    el.objectPosition = "center center";
  }
  video.autoplay = true;
  video.loop = true;
  video.controls = false;
  video.muted = el.muted !== false;

  if (el.content) {
    videoCacheManager.attachVideoToElement(video, el.content);
  } else {
    console.warn("Video element has no content ID:", el.id);
  }
  container.appendChild(video);

  if (el.muted === false) {
    if (queryParams.mode !== "edit") {
      // Delay unmuting slightly to ensure video is ready and avoid browser restrictions
      setTimeout(() => {
        video.muted = false;
        video.volume = 1.0; // Ensure volume is set
        // Attempt to play again if needed, though autoplay should handle it
        video
          .play()
          .catch((e) => console.warn("Autoplay possibly blocked:", e));
      }, 500);
    }
  }
}
