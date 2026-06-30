// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { loadSlide, scaleSlide } from "./renderSlide.js";
import { queryParams } from "../../../../utils/utils.js";
// Slide-selector and element-selection UI are editor-only. Reaching them
// through renderHooks (no-ops unless the editor registers them) keeps the
// slideSelector subtree — Sortable, templateDataManager, etc. — off the
// render path, which only needs playSlideshow to draw slides.
import { renderHooks } from "./renderHooks.js";
import { gettext } from "../../../../utils/locales.js";
import { videoCacheManager } from "./videoCacheManager.js";
import * as bootstrap from "bootstrap";
import { enterPlayerMode, exitPlayerMode } from "./playerMode.js";
import { isSlideActive } from "./slideActivation.js";

// Halt any playSlideshow loop running in this realm. Used by the standalone
// render route's persistent preview iframe (renderSlide.js) to switch the
// previewed content — or stop it when the preview is hidden — without stacking
// overlapping playback loops. Bumping the generation makes the running loop
// bail at its next checkpoint; resolving the pending exit promise unblocks it
// immediately if it's parked mid-slide; clearing the countdown interval stops
// its ticking. The caller clears the stage DOM afterwards.
export function stopPlayback() {
  store.playbackGeneration++;
  if (store.countdownInterval) {
    clearInterval(store.countdownInterval);
    store.countdownInterval = null;
  }
  if (store.resolveSlideshowExit) {
    const resolve = store.resolveSlideshowExit;
    store.resolveSlideshowExit = null;
    resolve();
  }
}

export async function playSlideshow(showInfoBox = true) {
  // Pre-cache videos for offline support
  // Kick off caching in the background so playback can start immediately
  void videoCacheManager.preCacheVideos(store.slides);

  document.querySelectorAll(".persistent-indicator").forEach((el) => {
    el.style.visibility = "hidden";
  });

  renderHooks.hideResizeHandles();
  renderHooks.hideElementToolbars();

  // Get all elements with tooltips
  const tooltipTriggerList = [].slice.call(
    document.querySelectorAll('[data-bs-toggle="tooltip"]'),
  );

  // Loop through and hide each tooltip
  tooltipTriggerList.forEach((el) => {
    const tooltip = bootstrap.Tooltip.getInstance(el);
    if (tooltip) {
      tooltip.hide();
    }
  });

  let slideshowRunning = true;
  // The generation this run started under. stopPlayback() bumps store's value
  // when the render iframe switches/stops content; once it moves past this, our
  // loop is stale and must bail (another playSlideshow has taken over).
  const myGeneration = store.playbackGeneration;
  const previewContainer = document.querySelector(".preview-container");

  // Enter player-mode (this hides editor chrome and makes preview fullscreen)
  enterPlayerMode(previewContainer);
  // Save originalSlideIndex so we can restore later
  const originalSlideIndex = store.currentSlideIndex;
  // Ensure proper scaling after entering player mode
  if (previewContainer) scaleSlide(previewContainer);

  // Info box + exit promise (only append if showInfoBox)
  let infoBox = null;
  let exitPromise;
  if (showInfoBox) {
    infoBox = document.createElement("div");
    Object.assign(infoBox.style, {
      position: "absolute",
      top: "10px",
      right: "10px",
      padding: "15px",
      background: "rgba(0,0,0,0.7)",
      color: "white",
      borderRadius: "8px",
      zIndex: "10000",
    });
    infoBox.innerHTML = `
      <button id="exitSlideshow" class="btn btn-danger">${gettext("Exit")}</button>
      <p id="slideCounter"></p>
      <p id="countdown"></p>
      <p>${gettext("Size")}: ${store.emulatedWidth}x${store.emulatedHeight}</p>
    `;
    document.body.appendChild(infoBox);

    // Create exitPromise that resolves on first click
    exitPromise = new Promise((res) => {
      const btn = document.getElementById("exitSlideshow");
      btn.addEventListener(
        "click",
        () => {
          queryParams.mode = "edit";

          loadSlide(
            store.slides[store.currentSlideIndex],
            undefined,
            undefined,
            true,
          );
          slideshowRunning = false;
          document.querySelectorAll(".persistent-indicator").forEach((el) => {
            el.style.visibility = "visible";
          });
          res();
        },
        { once: true },
      );
    });
  } else {
    // If not showing info box, create a promise that never resolves until
    // exit; we still need an exitPromise to race against slide duration.
    exitPromise = new Promise((res) => {
      // store resolver on central slide store so exit can be triggered
      store.resolveSlideshowExit = res;
    });
  }

  // Unified slide runner
  async function runSlides() {
    const activeSlides = store.slides
      .map((s, i) => ({ slide: s, index: i }))
      .filter(({ slide }) => isSlideActive(slide));
    const count = activeSlides.length;

    if (count === 0) {
      const slideCounterEl = document.getElementById("slideCounter");
      if (slideCounterEl) {
        slideCounterEl.innerText = gettext("No active slides");
      }
      await exitPromise;
      return;
    }

    if (count === 1) {
      // Single-slide: show and wait for exit
      const { slide, index } = activeSlides[0];

      const slideCounterEl = document.getElementById("slideCounter");
      const countdownEl = document.getElementById("countdown");
      if (slideCounterEl) slideCounterEl.innerText = gettext("Slide") + ": 1/1";
      if (countdownEl) countdownEl.innerText = "";
      store.currentSlideIndex = index;
      loadSlide(slide, undefined, true, true);
      // Ensure slide is properly scaled after loading
      await new Promise((r) => setTimeout(r, 100));
      scaleSlide(previewContainer);
      await exitPromise;
      return;
    }

    // Multi-slide mode
    let firstRun = true;

    do {
      for (
        let i = 0;
        i < count &&
        slideshowRunning &&
        store.playbackGeneration === myGeneration;
        i++
      ) {
        const { slide, index } = activeSlides[i];
        // Update info
        const slideCounterEl = document.getElementById("slideCounter");
        let remaining = slide.duration;
        const countdownEl = document.getElementById("countdown");
        if (slideCounterEl)
          slideCounterEl.innerText = gettext("Slide") + `: ${i + 1}/${count}`;
        if (countdownEl)
          countdownEl.innerText = gettext("Next in") + `: ${remaining}s`;

        // Load slide first, then set up countdown
        store.currentSlideIndex = index;

        const forceCompleteReload = firstRun;
        loadSlide(slide, undefined, true, forceCompleteReload);
        firstRun = false;

        // Small delay to ensure elements are rendered, then scale
        await new Promise((r) => setTimeout(r, 100));
        scaleSlide(previewContainer);

        // Start countdown after slide is loaded and scaled. Tracked on the
        // store so stopPlayback() can clear it if a switch interrupts the slide
        // mid-countdown.
        if (store.countdownInterval) clearInterval(store.countdownInterval);
        store.countdownInterval = setInterval(() => {
          remaining--;
          if (remaining >= 0 && countdownEl)
            countdownEl.innerText = gettext("Next in") + `: ${remaining}s`;
          if (remaining <= 0 && store.countdownInterval) {
            clearInterval(store.countdownInterval);
            store.countdownInterval = null;
          }
        }, 1000);

        await Promise.race([
          new Promise((r) => setTimeout(r, slide.duration * 1000)),
          exitPromise,
        ]);
        if (!slideshowRunning || store.playbackGeneration !== myGeneration)
          break;
      }
      if (slideshowRunning && store.playbackGeneration === myGeneration)
        await new Promise((r) => setTimeout(r, 100));
    } while (slideshowRunning && store.playbackGeneration === myGeneration);
  }

  await runSlides();

  // Superseded by a newer render: stopPlayback() bumped the generation and
  // another playSlideshow has taken over this realm (the persistent preview
  // iframe switched content, or it was stopped). store.slides has already been
  // swapped out from under us, so skip the editor-restore tail entirely.
  if (store.playbackGeneration !== myGeneration) {
    if (store.countdownInterval) {
      clearInterval(store.countdownInterval);
      store.countdownInterval = null;
    }
    return;
  }

  // Restore edit mode properly
  queryParams.mode = "edit";
  // Exit player mode and restore DOM state
  exitPlayerMode();
  // Remove info box
  if (infoBox && document.body.contains(infoBox)) {
    document.body.removeChild(infoBox);
  }

  // Restore the original slide that was being edited before slideshow started
  store.currentSlideIndex = originalSlideIndex;

  // Restore edit mode by reloading the original slide with edit capabilities
  scaleSlide(previewContainer);
  if (store.slides[store.currentSlideIndex]) {
    loadSlide(store.slides[store.currentSlideIndex], undefined, true);
    renderHooks.updateSlideSelector(); // Update the slide selector to show the correct active slide
  }
}

function showInteractivePreviewFromEditor() {
  const previewContainer = document.querySelector(".preview-container");
  // Use centralized player-mode helper to enter fullscreen editor-less view
  enterPlayerMode(previewContainer);
  if (previewContainer) scaleSlide(previewContainer);

  // Provide a small exit control for the interactive preview
  const infoBox = document.createElement("div");
  infoBox.style.position = "absolute";
  infoBox.style.top = "10px";
  infoBox.style.right = "10px";
  infoBox.style.padding = "15px";
  infoBox.style.background = "rgba(0, 0, 0, 0.7)";
  infoBox.style.color = "white";
  infoBox.style.borderRadius = "8px";
  infoBox.style.zIndex = "10000";

  infoBox.innerHTML = `
    <button id="exitInteractiveBtn" class="btn btn-danger">${gettext("Exit")}</button>
    <p>${gettext("Interactive Preview")}</p>
    <p>${gettext("Emulated Size")}: ${store.emulatedWidth} x ${store.emulatedHeight}</p>
  `;
  document.body.appendChild(infoBox);

  document
    .getElementById("exitInteractiveBtn")
    .addEventListener("click", () => {
      queryParams.mode = "edit";
      if (infoBox && document.body.contains(infoBox))
        document.body.removeChild(infoBox);
      exitPlayerMode();
      scaleSlide(previewContainer);
      loadSlide(
        store.slides[store.currentSlideIndex],
        undefined,
        undefined,
        true,
      );
    });

  (async () => {
    await new Promise((res) => setTimeout(res, 600));

    loadSlide(
      store.slides[store.currentSlideIndex],
      undefined,
      undefined,
      true,
    );

    await new Promise((res) => setTimeout(res, 600));
  })();
}

export function initSlideshowPlayer() {
  document.getElementById("playBtn").addEventListener("click", () => {
    // Check if there are any active slides before starting
    const activeSlides = store.slides.filter((slide) => isSlideActive(slide));

    if (activeSlides.length === 0) {
      alert(
        gettext("No Active Slides") +
          "\n\n" +
          gettext(
            "There are currently no slides scheduled to play at this time. Please check your slide activation settings.",
          ),
      );
      return;
    }

    queryParams.mode = "slideshowPlayer";
    if (
      store.slideshowMode &&
      store.slideshowMode.toLowerCase() === "interactive"
    ) {
      if (store.slides.length > 0) {
        store.currentSlideIndex = 0;
        showInteractivePreviewFromEditor();
      }
    } else {
      if (store.slides.length > 0) {
        playSlideshow(true, true);
      }
    }
  });
}
