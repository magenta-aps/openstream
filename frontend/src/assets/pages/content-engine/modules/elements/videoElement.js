import { queryParams, showToast } from "../../../../utils/utils.js";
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
import { gettext } from "../../../../utils/locales.js";
import { videoCacheManager } from "../core/videoCacheManager.js";
import {
  updateMediaAlignmentButtons,
  updateMediaSizingButtons,
} from "../utils/mediaElementUtils.js";
import { VIDEO_EXTENSIONS } from "../modals/mediaModalUtils.js";
// Filters for the unified media modal when picking a video
const videoFilters = { file_types: VIDEO_EXTENSIONS };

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
    // Leave selectedElementForUpdate pointing at the still-selected element so
    // its toolbar controls (align/sizing/change) keep working after a source
    // swap. handleAddVideo nulls it itself before adding a NEW element.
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
      id: store.newElementId(),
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

    // Re-read the pushed element back out of the store instead of reusing the
    // raw `newVideo` reference: the push wraps it in the reactive Proxy that
    // drives collab sync/persistence, and edits (alignment, sizing, source
    // swap) must go through that Proxy.
    const pushedVideo = store.slides[store.currentSlideIndex].elements.at(-1);
    selectElement(document.getElementById("el-" + newVideo.id), pushedVideo);
  }
}

const VIDEO_OBJECT_FIT = {
  scaled: "contain",
  stretch: "fill",
  crop: "cover",
  original: "none",
};

function initVideoInlineControls() {
  document.querySelectorAll(".video-align-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (window.selectedElementForUpdate?.element?.type !== "video") return;
      pushCurrentSlideState();
      const pos = `${btn.dataset.h} ${btn.dataset.v}`;
      window.selectedElementForUpdate.element.objectPosition = pos;
      const video =
        window.selectedElementForUpdate.container.querySelector("video");
      if (video) video.style.objectPosition = pos;
      updateVideoAlignmentButtons();
    });
  });

  document.querySelectorAll('input[name="videoSizing"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (window.selectedElementForUpdate?.element?.type !== "video") return;
      pushCurrentSlideState();
      const value = radio.value;
      window.selectedElementForUpdate.element.sizingMode = value;
      const video =
        window.selectedElementForUpdate.container.querySelector("video");
      if (video) {
        video.style.objectFit = VIDEO_OBJECT_FIT[value] ?? "contain";
      }
      updateVideoSizingButtons();
    });
  });
}

function updateVideoAlignmentButtons() {
  updateMediaAlignmentButtons(".video-align-btn");
}

function updateVideoSizingButtons() {
  updateMediaSizingButtons("videoSizing");
}

export function setupVideoAlignmentState() {
  updateVideoAlignmentButtons();
  updateVideoSizingButtons();
}

export function initVideoElement() {
  initVideoInlineControls();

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
}

/**
 * Entry point for the "Add Element" menu: open the media modal to add a new video element.
 */
export function handleAddVideo() {
  window.selectedElementForUpdate = null; // Ensure we are adding a new element

  // Call the unified modal, passing the video-specific callback and filters
  displayMediaModal(1, addVideoElementToSlide, videoFilters, gettext("Video"));
}

export function _renderVideo(el, container) {
  const video = document.createElement("video");
  video.style.width = "100%";
  video.style.height = "100%";
  if (!el.sizingMode) {
    el.sizingMode = "scaled";
  }
  video.style.objectFit = VIDEO_OBJECT_FIT[el.sizingMode] ?? "contain";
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
