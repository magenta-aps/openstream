import {
  queryParams,
  selectedBranchID,
  token,
} from "../../../../utils/utils.js";
import { BASE_URL, POLLING_URL } from "../../../../utils/constants.js";
import { _renderBackgroundColor } from "../element_formatting/backgroundColor.js";
import { _renderBorder } from "../element_formatting/border.js";
import { _renderBorderRadius } from "../element_formatting/borderRadius.js";
import { _renderBoxShadow } from "../element_formatting/boxShadow.js";
import { _renderZIndex } from "../element_formatting/bringFrontBack.js";
import { _renderOffset } from "../element_formatting/offset.js";
import { _renderOpacity } from "../element_formatting/opacity.js";
import { _renderPadding } from "../element_formatting/padding.js";
import { _renderRotate } from "../element_formatting/rotate.js";
import { _renderMirror } from "../element_formatting/mirror.js";
import { _renderScale } from "../element_formatting/scale.js";
import { _renderBlur } from "../element_formatting/blur.js";
import { _renderGrayscale } from "../element_formatting/grayscale.js";
import { getElementRenderer } from "../elements/elementRendererRegistry.js";
import { getMaxFontSizeFromHtml } from "../utils/fontUtils.js";
// Interaction modules (selection, drag/resize, slide selector, player, lock
// indicators) are called through renderHooks to avoid import cycles — they are
// wired in at startup by registerRenderHooks() in main.js.
import { renderHooks } from "./renderHooks.js";
import { enterPlayerMode, refreshPlayerModeSize } from "./playerMode.js";
import { store } from "./slideStore.js";
import { secondsUntilNextActivationChange } from "./slideActivation.js";
import {
  updateAllSlidesZoom,
  getCurrentZoomInfo,
  computeFitScale,
  applyFitDimensions,
} from "../utils/zoomController.js";
import { gettext } from "../../../../utils/locales.js";
import { requestReload } from "../../../../utils/wayfinding/busy.js";
import {
  mountWayfinding,
  rememberActiveContent,
  rememberedActiveContent,
  wayfindingItem,
} from "../../../../utils/wayfinding/player.js";
import { getResolutionForAspectRatio } from "../../../../utils/availableAspectRatios.js";
import {
  syncGridToCurrentSlide,
  getDefaultSnapSettings,
  getSlideMargin,
  applySlideSettings,
} from "../config/gridConfig.js";
import {
  updateSnapControlsUI,
  syncSlideSettingsControls,
} from "../utils/statusBar.js";

let backgroundFetchSequence = 0;

/**
 * Build request headers with the appropriate authentication, preferring an
 * API key and falling back to the bearer token.
 */
function buildAuthHeaders(apiKey) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    headers["X-API-KEY"] = apiKey;
  } else if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  } else {
    throw new Error(gettext("No API Key or Authorization token found."));
  }
  return headers;
}

/**
 * Apply the current emulated dimensions and grid visibility class to a grid
 * container element.
 */
function applyGridContainerDimensions(gridContainer) {
  gridContainer.style.width = store.emulatedWidth + "px";
  gridContainer.style.height = store.emulatedHeight + "px";
  if (store.showGrid) gridContainer.classList.add("show-grid");
  else gridContainer.classList.remove("show-grid"); // Ensure grid class is removed if needed

  // Grid line colour preference (dark / light), re-applied here since the grid
  // container is rebuilt on slide navigation.
  gridContainer.classList.toggle("grid-light", store.gridLineColor === "light");

  // Show the usable-area boundary when a slide margin is set, and mark whether
  // snapping is active (grid lines only draw then) — re-applied here since the
  // grid container is rebuilt on slide navigation.
  const m = getSlideMargin();
  const hasMargin = Boolean(m.top || m.right || m.bottom || m.left);
  gridContainer.classList.toggle("has-slide-margin", hasMargin);
  gridContainer.classList.toggle(
    "snap-active",
    store.dragSnapSettings?.snapEnabled !== false,
  );
}

export function loadSlide(
  slide,
  targetContainer = ".preview-slide",
  completeReload = false,
  forceCompleteReload = false,
  options = {},
) {
  const isPreviewMode = options.previewMode === true;
  // Use lastSlideIndex if available, otherwise use currentSlideIndex
  if (!isPreviewMode) {
    initDragSnapSettings();
    // Apply this slide's saved settings (margin, grid divisions, spacing, snap
    // step) — the snap mode is left as the user's session choice — then refresh
    // the Slide Settings panel to match.
    applySlideSettings(slide?.slideSettings);
    syncSlideSettingsControls();
  }
  // Sanitize all slides to ensure unique IDs and correct indices
  if (!isPreviewMode) {
    sanitizeSlideAndElementIds();
  }

  const noContentPlaceHolder = document.querySelector(
    ".no-content-placeholder",
  );
  if (noContentPlaceHolder) {
    noContentPlaceHolder.style.display = "none";
  }

  _syncSlideBgColorIcon(slide.backgroundColor);

  const previewSlide = document.querySelector(targetContainer);

  if (!previewSlide) {
    console.error(`Target container "${targetContainer}" not found.`);
    return;
  }

  // Find or create the zoom wrapper *within* the previewSlide
  let zoomWrapper = previewSlide.querySelector(".zoom-wrapper");
  if (!zoomWrapper) {
    zoomWrapper = document.createElement("div");
    zoomWrapper.className = "zoom-wrapper"; // Add a class for easier selection
    previewSlide.appendChild(zoomWrapper); // Append early
  }

  // ALWAYS set dimensions after finding or creating
  zoomWrapper.style.width = store.emulatedWidth + "px";
  zoomWrapper.style.height = store.emulatedHeight + "px";

  // Apply background color to zoomWrapper. Always assign (clearing when the
  // slide has none) so a previous slide's colour never lingers on the shared
  // zoom wrapper when switching to a slide without one.
  zoomWrapper.style.backgroundColor = slide.backgroundColor || "";

  applyZoomWrapperBackground(zoomWrapper, slide);

  const gridContainer = prepareGridContainer(
    zoomWrapper,
    slide,
    forceCompleteReload,
    completeReload,
  );

  // Render elements - _renderSlideElement handles checking if element already exists
  // Defensive check: ensure slide has elements array
  if (!slide.elements) {
    slide.elements = [];
  }

  const shouldRenderPersistentInline = isPreviewMode;

  slide.elements.forEach((el) => {
    if (el.isPersistent && !shouldRenderPersistentInline) {
      return;
    }
    _renderSlideElement(el, false, gridContainer);
  });

  if (!isPreviewMode) {
    renderPersistentAndUnpinnedElements(gridContainer);
  }

  if (!isPreviewMode) {
    store.lastSlideIndex = store.currentSlideIndex;

    if (typeof document !== "undefined") {
      document.dispatchEvent(
        new CustomEvent("content-engine:active-slide-changed", {
          detail: {
            slideIndex: store.currentSlideIndex,
            slideId: slide?.id ?? null,
          },
        }),
      );
    }

    // Add lock indicators to locked elements in template editor mode
    renderHooks.addLockIndicatorsToElements();
  }
}

function renderPersistentElements() {
  const persistentContainer = document.querySelector(
    ".persistent-elements-container",
  );
  if (!persistentContainer) return;

  // Clear existing persistent elements
  persistentContainer.innerHTML = "";

  // Find and render all persistent elements from all slides
  store.slides.forEach((slide) => {
    slide.elements.forEach((element) => {
      if (element.isPersistent) {
        _renderSlideElement(element, false, persistentContainer);
      }
    });
  });
}

/**
 * Update a single element by removing it and re-rendering it with updated data.
 * This is more efficient than reloading the entire slide when only one element changes.
 *
 * @param {Object} elementData - The updated element data object
 */
export function updateSlideElement(elementData) {
  if (!elementData || !elementData.id) {
    console.error("updateSlideElement: Invalid element data");
    return;
  }

  // Find the grid container where this element should be rendered
  const previewSlide = document.querySelector(".preview-slide");
  if (!previewSlide) {
    console.error("updateSlideElement: Preview slide not found");
    return;
  }

  const gridContainer = previewSlide.querySelector(
    ".zoom-wrapper .grid-container",
  );
  if (!gridContainer) {
    console.error("updateSlideElement: Grid container not found");
    return;
  }

  // Remove the old element DOM node if it exists
  const oldElement = gridContainer.querySelector(`#el-${elementData.id}`);
  if (oldElement) {
    // Tear down its resize-handle siblings + MutationObserver first; otherwise
    // they orphan in the grid container and the observer leaks (same cleanup
    // the delete path runs via cleanupElementNode).
    oldElement._cleanupResizeHandles?.();
    oldElement.remove();
  }

  // Re-render the element with updated data
  _renderSlideElement(elementData, false, gridContainer);
}

/**
 * Update only an element's position/size/stacking on its existing DOM node,
 * without rebuilding it. Used for remote (collab) edits that changed nothing
 * but geometry: a full updateSlideElement() recreates the node, which reloads
 * an iframe/embed/video element's content on the other clients. Returns false
 * if the node isn't present (caller should fall back to updateSlideElement).
 */
export function updateSlideElementGeometry(elementData) {
  if (!elementData || !elementData.id) return false;
  const previewSlide = document.querySelector(".preview-slide");
  const gridContainer = previewSlide?.querySelector(
    ".zoom-wrapper .grid-container",
  );
  const node = gridContainer?.querySelector(`#el-${elementData.id}`);
  if (!node) return false;
  node.style.left = elementData.gridX + "px";
  node.style.top = elementData.gridY + "px";
  node.style.width = elementData.gridWidth + "px";
  node.style.height = elementData.gridHeight + "px";
  _renderZIndex(node, elementData);
  return true;
}

export function scaleSlide(previewContainer) {
  const zoomInfo = getCurrentZoomInfo();

  if (zoomInfo.mode === "fit") {
    // Original fit-to-window behavior
    const scale = computeFitScale(previewContainer);

    const previewSlide = previewContainer.querySelector(".preview-slide");
    if (previewSlide) {
      previewSlide.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }
  } else {
    // Zoom mode - let zoom controller handle it
    updateAllSlidesZoom();
  }
}

export function scaleAllSlides() {
  const zoomInfo = getCurrentZoomInfo();

  // Use the same selector pattern as zoom controller to get the correct preview containers
  const previewContainers = document.querySelectorAll(
    ".preview-column .preview-container, .slide-canvas .preview-container:not(.preview-column .preview-container)",
  );

  previewContainers.forEach((container) => {
    const previewSlide = container.querySelector(".preview-slide");

    if (previewSlide) {
      // Update zoomWrapper and gridContainer dimensions here as well,
      // because scaleAllSlides might be called independently after resolution change
      applyFitDimensions(previewSlide);
    }

    if (previewSlide) {
      if (zoomInfo.mode === "fit") {
        scaleSlide(container); // Scale the container based on the new dimensions
      } else {
        // In zoom mode, just update the zoom
        updateAllSlidesZoom();
      }
    }
  });
}

// One-shot timer that reloads the screen exactly when its next planned content
// transition is due. Independent of (and additive to) the periodic 30-minute
// refresh — whichever fires first reloads, re-fetches active content, and the
// timers are re-armed fresh.
let nextChangeReloadTimeout = null;

// Arm a reload for the next scheduled boundary reported by get-active-content.
// `seconds` is computed server-side (relative, so a skewed display clock can't
// throw it off). Boundaries beyond the 30-minute periodic refresh are skipped —
// that refresh will reload and re-arm before they arrive.
function scheduleNextChangeReload(seconds) {
  if (nextChangeReloadTimeout) {
    clearTimeout(nextChangeReloadTimeout);
    nextChangeReloadTimeout = null;
  }
  if (
    typeof seconds !== "number" ||
    !Number.isFinite(seconds) ||
    seconds <= 0
  ) {
    return;
  }
  if (seconds > 30 * 60) {
    return;
  }
  const delayMs = (seconds + 3) * 1000; // buffer so the reload lands past the boundary
  nextChangeReloadTimeout = setTimeout(() => {
    if (navigator.onLine) {
      // Waits while a visitor is using a wayfinding view.
      requestReload();
    }
  }, delayMs);
}

export function initSlideshowPlayerMode() {
  function autoRefreshEvery(minutes) {
    const interval = minutes * 60 * 1000;
    setInterval(() => {
      if (navigator.onLine) {
        // Only refresh if online, and not while a visitor uses a wayfinding
        // view.
        requestReload();
      }
    }, interval);
  }
  autoRefreshEvery(30); // Refresh every 30 minutes

  localStorage.setItem("apiKey", queryParams.apiKey);
  // Emulated size becomes full window
  store.emulatedWidth = window.innerWidth;
  store.emulatedHeight = window.innerHeight;
  const previewContainer = document.querySelector(".preview-container");
  if (previewContainer) {
    previewContainer.style.background = "unset";
  }
  const slideRightSidebar = document.querySelector(".slide-right-sidebar");
  if (slideRightSidebar) {
    slideRightSidebar.classList.add("d-none");
  }
  _startSlideshowPlayer();
}

// Build the slideshow-player metadata object stored for live updates.
function buildSlideshowPlayerMetadata(data) {
  return {
    slideshow_ids: data.slideshow_ids,
    slideshow_playlist_ids: data.slideshow_playlist_ids,
    scheduled_content_ids: data.scheduled_content_ids,
    recurring_scheduled_content_ids: data.recurring_scheduled_content_ids,
    display_website_group_id: data.display_website_group_id,
    wayfinding_system_ids: data.wayfinding_system_ids,
    branch_id: data.branch_id,
    suborg_id: data.suborg_id,
    org_id: data.org_id,
    next_change_in_seconds: data.next_change_in_seconds,
  };
}

// On a "no display group" error, redirect to the connect-screen carrying the
// current query params forward.
function redirectToConnectScreen() {
  window.location.href =
    `/connect-screen?apiKey=${queryParams.apiKey}` +
    (queryParams.hostname ? `&hostname=${queryParams.hostname}` : "") +
    (queryParams.uid ? `&uid=${queryParams.uid}` : "") +
    (queryParams.displayWebsiteId
      ? `&displayWebsiteId=${queryParams.displayWebsiteId}`
      : "");
}

// Flatten the slides from active content into a single ordered array. For a
// playlist, each slideshow is concatenated and its internal goToSlideIndex
// references are re-based onto the combined list.
function collectActiveContentSlides(data) {
  const allSlides = [];

  if (data.items) {
    let slideIndexOffset = 0;
    for (const item of data.items) {
      const slides = item.slideshow?.slideshow_data?.slides;
      if (!Array.isArray(slides)) continue;

      const slidesFromOneSlideshow = JSON.parse(JSON.stringify(slides));
      slidesFromOneSlideshow.forEach((slide) => {
        if (!Array.isArray(slide.elements)) return;
        slide.elements.forEach((element) => {
          if (typeof element.goToSlideIndex === "number") {
            element.goToSlideIndex += slideIndexOffset;
          }
        });
      });
      allSlides.push(...slidesFromOneSlideshow);
      slideIndexOffset = allSlides.length;
    }
  } else if (data.slideshow_data && data.slideshow_data.slides) {
    allSlides.push(...data.slideshow_data.slides);
  }

  return allSlides;
}

// Ensure slide and element IDs are unique and stamp each element with its
// originating slide index. Mutates the slides in place.
function sanitizeCollectedSlides(allSlides) {
  const slideIdSet = new Set();
  const elementIdSet = new Set();
  let maxSlideId = 0;
  let maxElementId = 0;

  allSlides.forEach((slide) => {
    if (slide.id > maxSlideId) maxSlideId = slide.id;
    if (slide.elements) {
      slide.elements.forEach((element) => {
        if (element.id > maxElementId) maxElementId = element.id;
      });
    }
  });

  let slideIdCounter = maxSlideId + 1;
  let elementIdCounter = maxElementId + 1;

  allSlides.forEach((slide, index) => {
    if (slideIdSet.has(slide.id)) {
      slide.id = slideIdCounter++;
    }
    slideIdSet.add(slide.id);

    if (slide.elements) {
      slide.elements.forEach((element) => {
        if (elementIdSet.has(element.id)) {
          element.id = elementIdCounter++;
        }
        elementIdSet.add(element.id);
        element.originSlideIndex = index;
      });
    }
  });
}

// Fetch the active content for this display website, populate the slide store,
// and stash live-update metadata. Redirects to the connect-screen when no
// display group is associated.
async function fetchActiveContent(apiKey, { embedded = false } = {}) {
  try {
    const headers = buildAuthHeaders(apiKey);

    const response = await fetch(
      `${BASE_URL}/api/display-website/get-active-content?id=${queryParams.displayWebsiteId}`,
      { method: "GET", headers },
    );
    if (!response.ok) {
      console.error("Failed to fetch data", response.status);
      const errorData = await response.json();
      // Embedded previews (manage-displays modal) must not navigate the iframe
      // away to the connect-screen page — they just show an empty stage.
      if (errorData.detail === "No display_website_group found." && !embedded) {
        redirectToConnectScreen();
      }
      return;
    }

    const data = await response.json();
    applyActiveContent(data);
  } catch (err) {
    console.error("Fetch error:", err);
    // Offline: a wayfinding screen keeps showing its last known content.
    const remembered = rememberedActiveContent(queryParams.displayWebsiteId);
    if (remembered) applyActiveContent(remembered);
  }
}

// Put fetched active content into the store.
function applyActiveContent(data) {
  // Metadata used for live updating set in the store for easy access.
  store.slideshowPlayerMetaData = buildSlideshowPlayerMetadata(data);

  // Wayfinding is exclusive, full-screen content (WAYFINDING_SPEC.md §8.1).
  const wayfinding = wayfindingItem(data);
  store.wayfindingSystem = wayfinding ? wayfinding.wayfinding_system : null;
  if (wayfinding) {
    rememberActiveContent(queryParams.displayWebsiteId, data);
    store.slides.length = 0;
    return;
  }

  if (data.items && data.items.length > 0) {
    const firstSlideshow = data.items[0].slideshow;
    store.emulatedWidth = firstSlideshow.preview_width ?? 1920;
    store.emulatedHeight = firstSlideshow.preview_height ?? 1080;
    store.slideshowMode = firstSlideshow.mode;
  } else if (data.slideshow_data) {
    store.slideshowMode = data.slideshow_data.mode;
  }

  const allSlides = collectActiveContentSlides(data);
  sanitizeCollectedSlides(allSlides);

  store.slides.length = 0;
  store.slides.push(...allSlides);
}

// Show the display group's wayfinding system full screen instead of slides.
async function startWayfinding(apiKey) {
  const container = document.querySelector(".preview-container");
  if (!container) return;
  container.replaceChildren();
  Object.assign(container.style, {
    position: "fixed",
    inset: "0",
    width: "100vw",
    height: "100vh",
  });
  try {
    await mountWayfinding(container, {
      systemId: store.wayfindingSystem.id,
      displayId: queryParams.displayWebsiteId,
      apiKey,
      token,
      source: "player",
    });
  } catch (error) {
    console.error("Wayfinding couldn't be loaded:", error);
  }
}

// Load and warm up fonts before rendering any content. Shared by the screen
// player and the standalone render route.
async function ensureFontsReady() {
  const { fetchAndInitializeFonts, waitForFontsReady } = await import(
    "../utils/fontUtils.js"
  );
  await fetchAndInitializeFonts();

  // Wait for browser font loading to complete
  try {
    await document.fonts.ready;
  } catch (e) {
    console.warn("document.fonts.ready failed:", e);
  }

  // Custom readiness check with longer timeout
  await waitForFontsReady(5000);

  // Extra buffer for font processing
  await new Promise((resolve) => setTimeout(resolve, 500));
}

// Render whatever is currently in store.slides: interactive decks enter the
// interactive player, linear decks auto-advance through playSlideshow. Shared
// by the screen player and the standalone render route.
async function startPlaybackFromStore() {
  if (store.slideshowMode === "interactive") {
    if (store.slides.length > 0) {
      store.currentSlideIndex = 0;
      loadSlide(store.slides[0], undefined, undefined, true);
      // Centralized player-mode entry so interactive and slideshow
      // playback share the same behavior.
      try {
        const previewContainer = document.querySelector(".preview-container");
        enterPlayerMode(previewContainer);
        if (previewContainer) scaleSlide(previewContainer);
      } catch (e) {
        console.warn("Failed to enter player mode:", e);
      }
    }
  } else {
    // Not interactive mode: ensure any player-mode class is removed
    if (store.slides.length > 0) {
      await renderHooks.playSlideshow(false);
    }
  }
  renderPersistentElements();
}

async function _startSlideshowPlayer() {
  const apiKey = queryParams.apiKey;

  // Re-fetch and ensure fonts are ready BEFORE loading any content
  await ensureFontsReady();

  await fetchActiveContent(apiKey);

  // Reload precisely when the next planned content transition is due, so
  // scheduled/recurring content appears and clears on time rather than waiting
  // for the periodic 30-minute refresh.
  // Slide activation is client-side, so its boundaries are merged in here.
  const serverSeconds = store.slideshowPlayerMetaData?.next_change_in_seconds;
  const activationSeconds = secondsUntilNextActivationChange(store.slides);
  scheduleNextChangeReload(
    Math.min(
      ...[serverSeconds, activationSeconds].filter(
        (s) => typeof s === "number" && s > 0,
      ),
    ),
  );

  // Start SSE listener before entering potentially long-running playback loops
  initLiveReload();

  if (store.wayfindingSystem) {
    await startWayfinding(apiKey);
    return;
  }

  await startPlaybackFromStore();
}

// ---------------------------------------------------------------------------
// Standalone render route (main.js: mode=render)
//
// Renders a single slideshow or template — the live working copy, a published
// version, or a template — into the player canvas. It is meant to be embedded
// in an <iframe>, so it runs in its own document and never shares the editor's
// `store`/DOM/font state (which is what made the in-process template preview
// interfere with the slideshow being edited). Selection is by query param:
//
//   ?mode=render&type=slideshow&id=<id>                 live working copy
//   ?mode=render&type=slideshow&id=<id>&versionId=<n>   a published version
//   ?mode=render&type=template&scope=org|suborg|global&id=<id>
//
// Auth is the bearer token from localStorage (shared with the parent on the
// same origin). branch_id is passed explicitly because this page has no org
// context in its URL, so `selectedBranchID` is empty here.
// ---------------------------------------------------------------------------
export async function initRenderMode() {
  // Match the screen player's full-window stage; scaleSlide fits the content's
  // native resolution into it.
  store.emulatedWidth = window.innerWidth;
  store.emulatedHeight = window.innerHeight;
  const previewContainer = document.querySelector(".preview-container");
  if (previewContainer) previewContainer.style.background = "unset";

  // Keep the content fitted to the stage across size changes — see
  // observeStageResize. Matters for the persistent service iframe, which can be
  // handed content while hidden / mid-animation and outlives window resizes.
  observeStageResize();

  // Fonts + text-formatting defaults are loaded once here (renderMain.js) before
  // any content renders; in service mode that bootstrap is then reused across
  // every switch instead of being repaid per preview.
  await ensureFontsReady();

  if (queryParams.service) {
    // Persistent "service" mode: the renderer is booted once inside a long-lived
    // <iframe> and then driven entirely by postMessage from the embedding page,
    // re-rendering on each message without re-paying the bootstrap cost. See
    // mountPersistentRenderPreview() in utils/renderPreview.js.
    initRenderService();
    return;
  }

  // One-shot URL-driven mode (back-compat): the selection comes from the query
  // string and the page renders it once. Used by direct render-route links and
  // any embed that still mounts a full render URL via mountRenderPreview().
  await renderContent(contentFromQueryParams());
}

// The content descriptor for the one-shot URL path; the message-driven path
// receives the same shape directly from the host page.
function contentFromQueryParams() {
  return {
    type: queryParams.type,
    id: queryParams.id,
    versionId: queryParams.versionId,
    scope: queryParams.scope,
    branchId: queryParams.branch_id,
  };
}

// Announce readiness, then render on every "show" and tear down on "stop" (the
// preview was hidden) so off-screen videos/timers don't keep running.
function initRenderService() {
  postRenderStatus("ready-for-data");
  window.addEventListener("message", (event) => {
    // Same-origin only, and only our host protocol.
    if (event.origin !== window.location.origin) return;
    if (event.data?.source !== "openstream-render-host") return;
    const { type, gen, content } = event.data;
    if (type === "show" && content) {
      void renderContent(content, gen);
    } else if (type === "stop") {
      renderHooks.stopPlayback();
      clearStage();
    }
  });
}

// Stop whatever is playing, fetch the requested content, and start playback —
// all inside the already-booted renderer. `hostGen` (when present) is echoed in
// the "ready" signal so the host can ignore stale frames from rapid switching.
async function renderContent(content, hostGen) {
  // Halt any in-progress playback and clear the stage + slide store so the
  // previous content can't keep advancing, leave element/video nodes behind, or
  // be (re)rendered if this request loads nothing.
  renderHooks.stopPlayback();
  clearStage();
  store.slides.length = 0;
  const myGeneration = store.playbackGeneration;

  // Tell the host once the first slide of THIS request is painted.
  armReadyOnce(hostGen, myGeneration);

  if (content.kind === "screen-preview") {
    // Live preview of what a display is currently playing (manage-displays).
    // The display id normally rides in the URL; in service mode it arrives per
    // message, so publish it on queryParams where fetchActiveContent AND the
    // background-image file-token URLs both read it. fetchActiveContent writes
    // the store directly (it's shared with the screen player), so the
    // generation check below — not a pre-commit drop — guards a stale switch.
    queryParams.displayWebsiteId = content.displayWebsiteId;
    await fetchActiveContent(undefined, { embedded: true });
    if (myGeneration !== store.playbackGeneration) return;
    if (store.wayfindingSystem) {
      await showWayfindingPreview(hostGen);
      return;
    }
  } else {
    const parsed =
      content.kind === "playlist"
        ? await fetchPlaylistSlides(content.playlistId)
        : await fetchSlides(content);
    // Superseded while fetching (a newer "show"/"stop" arrived) — drop this
    // result so a slow fetch can't clobber newer content.
    if (myGeneration !== store.playbackGeneration) return;
    if (!parsed) {
      showRenderError(hostGen);
      return;
    }
    applyParsedSlides(parsed);
  }

  // The persistent iframe stays in player mode across switches; refresh the
  // size captured at first entry so content of a different resolution scales
  // and centers correctly.
  if (store.playerModeState) refreshPlayerModeSize();

  if (store.slides.length === 0) {
    // Nothing to render — reveal the (empty) stage instead of spinning forever.
    postRenderStatus("ready", hostGen);
    return;
  }

  await startPlaybackFromStore();
}

// Arm a one-shot "ready" signal for the current render generation. loadSlide
// dispatches active-slide-changed for every non-preview load; the first one
// means content is on screen. playSlideshow scales it ~100ms later, so wait
// past that before clearing the host's spinner. Stale generations (a newer
// switch already took over) skip posting.
function armReadyOnce(hostGen, myGeneration) {
  document.addEventListener(
    "content-engine:active-slide-changed",
    () => {
      if (store.playbackGeneration !== myGeneration) return;
      setTimeout(() => {
        if (store.playbackGeneration === myGeneration) {
          postRenderStatus("ready", hostGen);
        }
      }, 250);
    },
    { once: true },
  );
}

// Empty the preview stage so a switch doesn't briefly show the previous slide
// and so its element/video nodes are dropped from the DOM. loadSlide recreates
// the zoom wrapper on the next render.
function clearStage() {
  const previewSlide = document.querySelector(".preview-slide");
  if (previewSlide) previewSlide.innerHTML = "";
  if (previewWayfinding) {
    previewWayfinding.view?.destroy();
    previewWayfinding.host.remove();
    previewWayfinding = null;
  }
}

// A display whose group shows wayfinding, previewed in manage-displays.
let previewWayfinding = null;

async function showWayfindingPreview(hostGen) {
  const container = document.querySelector(".preview-container");
  if (!container) return;
  const host = document.createElement("div");
  Object.assign(host.style, { position: "absolute", inset: "0", zIndex: "5" });
  container.appendChild(host);
  previewWayfinding = { host, view: null };
  try {
    previewWayfinding.view = await mountWayfinding(host, {
      systemId: store.wayfindingSystem.id,
      displayId: queryParams.displayWebsiteId,
      token,
      source: "preview",
    });
    postRenderStatus("ready", hostGen);
  } catch (error) {
    console.error("Wayfinding preview couldn't be loaded:", error);
    showRenderError(hostGen);
  }
}

// Re-fit the current slide whenever the stage changes size. computeFitScale
// measures the container once at render time; that's fine for an iframe created
// at its final size, but the persistent service iframe can render while it's
// still hidden / mid-animation (e.g. inside a modal that's opening) — measuring
// ~0 and locking in a tiny scale — and it survives later window resizes. A
// ResizeObserver re-scales on every nonzero size change so the fit self-heals.
function observeStageResize() {
  const previewContainer = document.querySelector(".preview-container");
  if (!previewContainer || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect && rect.width > 0 && rect.height > 0 && store.slides.length > 0) {
      scaleSlide(previewContainer);
    }
  });
  observer.observe(previewContainer);
}

// Notify the embedding page of load status (the render route runs inside an
// <iframe>). Same-origin, so the parent can scope messages to this frame.
function postRenderStatus(status, gen) {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(
      { source: "openstream-render", status, gen },
      window.location.origin,
    );
  }
}

// Map a content descriptor to its backend endpoint and return the parsed slides
// + resolution + mode, WITHOUT touching the store (so a stale fetch can be
// dropped before it mutates anything). Returns null on failure; the caller
// decides whether to surface the error (a superseded fetch stays silent).
async function fetchSlides(content) {
  const branchId =
    content.branchId || queryParams.branch_id || selectedBranchID;
  const isTemplate = content.type === "template";

  let url;
  if (isTemplate) {
    const endpoint =
      content.scope === "global"
        ? "global-templates"
        : content.scope === "suborg"
          ? "suborg-templates"
          : "slide-templates";
    url = `${BASE_URL}/api/${endpoint}/${content.id}/`;
  } else if (content.versionId) {
    url = `${BASE_URL}/api/manage_content/${content.id}/versions/${content.versionId}/?branch_id=${branchId}`;
  } else {
    // publishedOnly previews (e.g. the playlists slideshow picker) render the
    // published snapshot — what a screen plays — not the live working copy.
    const publishedParam = content.publishedOnly ? "&published_only=true" : "";
    url = `${BASE_URL}/api/manage_content/?id=${content.id}&branch_id=${branchId}${publishedParam}`;
  }

  let data;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: buildAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error(`${response.status}: ${await response.text()}`);
    }
    data = await response.json();
  } catch (err) {
    console.error("Render fetch failed:", err);
    return null;
  }

  if (isTemplate) {
    const slide = data.slide_data || {};
    // Global templates carry explicit dimensions; org/suborg templates only
    // carry an aspect ratio (mirrors how the template editor sizes its canvas).
    let emulatedWidth, emulatedHeight;
    if (data.preview_width && data.preview_height) {
      emulatedWidth = data.preview_width;
      emulatedHeight = data.preview_height;
    } else {
      ({ width: emulatedWidth, height: emulatedHeight } =
        getResolutionForAspectRatio(data.aspect_ratio || slide.aspect_ratio));
    }
    // Templates are a single, non-advancing slide.
    return {
      slides: [slide],
      slideshowMode: "slideshow",
      emulatedWidth,
      emulatedHeight,
    };
  }

  const slideshowData = data.slideshow_data || {};
  return {
    slides: Array.isArray(slideshowData.slides) ? slideshowData.slides : [],
    slideshowMode: data.mode || slideshowData.mode || "slideshow",
    emulatedWidth: data.preview_width || 1920,
    emulatedHeight: data.preview_height || 1080,
  };
}

// Load parsed slides into the store: set the emulated resolution + mode, then
// deep clone (never mutate the fetched payload) and reuse the player's id
// sanitization (unique slide/element ids + origin slide index stamping).
function applyParsedSlides(parsed) {
  store.slideshowMode = parsed.slideshowMode;
  store.emulatedWidth = parsed.emulatedWidth;
  store.emulatedHeight = parsed.emulatedHeight;
  const allSlides = JSON.parse(JSON.stringify(parsed.slides));
  sanitizeCollectedSlides(allSlides);
  store.slides.length = 0;
  store.slides.push(...allSlides);
}

// Fetch a playlist's ordered slideshows and flatten them into one linear deck,
// for the slideshow-playlists preview. The playlist-items endpoint already
// returns each item carrying its slideshow's slideshow_data — the same
// {items:[{slideshow:{...}}]} shape get-active-content produces for a playlist.
// Request published_only=true so the preview renders each slideshow's published
// snapshot — exactly what a screen plays — instead of the live working copy.
// Reuse collectActiveContentSlides (concatenates the slideshows in order and
// re-bases goToSlideIndex across the combined deck). Returns null on failure;
// the caller surfaces the error. Always linear ("slideshow") so the preview
// plays the slideshows through, one after another.
async function fetchPlaylistSlides(playlistId) {
  let items;
  try {
    const response = await fetch(
      `${BASE_URL}/api/slideshow-playlist-items/?playlist_id=${playlistId}&published_only=true`,
      { method: "GET", headers: buildAuthHeaders() },
    );
    if (!response.ok) {
      throw new Error(`${response.status}: ${await response.text()}`);
    }
    items = await response.json();
  } catch (err) {
    console.error("Render fetch failed:", err);
    return null;
  }

  const first = Array.isArray(items) ? items[0]?.slideshow : null;
  return {
    slides: collectActiveContentSlides({ items }),
    slideshowMode: "slideshow",
    emulatedWidth: first?.preview_width || 1920,
    emulatedHeight: first?.preview_height || 1080,
  };
}

function showRenderError(gen) {
  postRenderStatus("error", gen);
  const previewSlide = document.querySelector(".preview-slide");
  if (previewSlide) {
    previewSlide.innerHTML = `<p style="color:#fff;font-family:sans-serif;padding:2rem;text-align:center;">${gettext(
      "Couldn't load this preview.",
    )}</p>`;
  }
}

let sseConnection = null;
let sseReconnectTimeout = null;

// Decide whether an incoming live-reload SSE event targets the content
// currently shown on this display. Pure predicate — the listener performs the
// reload when this returns true.
function shouldReloadForLiveEvent(data, metadata) {
  const includesId = (collection, candidate) =>
    Array.isArray(collection) &&
    collection.some((id) => String(id) === String(candidate));

  const matchesCurrentDisplayGroup = (candidateGroupId) =>
    candidateGroupId &&
    String(candidateGroupId) === String(metadata.display_website_group_id);

  switch (data.model) {
    case "Slideshow":
      return includesId(metadata.slideshow_ids, data.id);
    case "SlideshowPlaylist":
      return includesId(metadata.slideshow_playlist_ids, data.id);
    case "ScheduledContent":
      // Match by id, or by group to handle newly added content.
      return (
        includesId(metadata.scheduled_content_ids, data.id) ||
        matchesCurrentDisplayGroup(data.displayWebsiteGroupId)
      );
    case "RecurringScheduledContent":
      // Match by id, or by group to handle newly added content.
      return (
        includesId(metadata.recurring_scheduled_content_ids, data.id) ||
        matchesCurrentDisplayGroup(data.displayWebsiteGroupId)
      );
    case "DisplayWebsiteGroup":
      return String(data.id) === String(metadata.display_website_group_id);
    case "DisplayWebsite": {
      const urlParams = new URLSearchParams(window.location.search);
      return String(data.id) === String(urlParams.get("displayWebsiteId"));
    }
    case "WayfindingSystem":
      return includesId(metadata.wayfinding_system_ids, data.id);
    case "EmergencySlideshow": {
      const currentGroupId = metadata.display_website_group_id;
      const targetedGroupIds = Array.isArray(data.groupIds)
        ? data.groupIds
        : [];
      return Boolean(
        currentGroupId && includesId(targetedGroupIds, currentGroupId),
      );
    }
    default:
      return false;
  }
}

function initLiveReload() {
  if (sseConnection) {
    sseConnection.close();
    sseConnection = null;
  }

  if (sseReconnectTimeout) {
    clearTimeout(sseReconnectTimeout);
    sseReconnectTimeout = null;
  }

  // 1. Point this to your Express route
  const eventSource = new EventSource(POLLING_URL);
  sseConnection = eventSource;

  // Check connection status
  eventSource.onopen = () => {};

  // 2. Listen for the "custom-event" sent by channel.broadcast()
  eventSource.addEventListener("custom-event", (event) => {
    const data = JSON.parse(event.data);
    const metadata = store.slideshowPlayerMetaData || {};

    if (shouldReloadForLiveEvent(data, metadata)) {
      // Emergencies take over at once; everything else waits while a
      // visitor is using a wayfinding view.
      requestReload({ urgent: data.model === "EmergencySlideshow" });
    }
  });

  // Handle errors (like server going down)
  eventSource.onerror = (err) => {
    console.error("[sse] error", err);
    eventSource.close();
    sseReconnectTimeout = setTimeout(() => {
      console.log("[sse] Reconnecting...");
      initLiveReload();
    }, 10000);
  };
}

function _syncSlideBgColorIcon(backgroundColor) {
  const slideBgColorOption = document.querySelector(
    '[data-type="change-background-color"]',
  );
  if (!slideBgColorOption) return;

  const icon = slideBgColorOption.querySelector(".img-container i");
  if (icon) {
    icon.style.border = `5px solid ${backgroundColor}`;
  }
}

async function _renderSlideElement(el, isInteractivePlayback, gridContainer) {
  // Consider this an interactive playback render when we're not in the
  // editor or template editor modes. That covers slideshow and interactive
  // playback contexts where we shouldn't show editor-only indicators.
  if (
    queryParams.mode !== "edit" &&
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates"
  ) {
    isInteractivePlayback = true;
  }

  // Check if element already exists *within this specific gridContainer*
  const elExists = gridContainer.querySelector("#el-" + el.id);
  if (elExists) {
    return;
  }

  const container = document.createElement("div");
  container.classList.add("slide-element", el.type);
  if (el.isPersistent) {
    container.classList.add("is-persistent");
  }
  container.id = "el-" + el.id;
  container.style.left = el.gridX + "px";
  container.style.top = el.gridY + "px";
  container.style.width = el.gridWidth + "px";
  container.style.height = el.gridHeight + "px";

  container.addEventListener("click", () => {
    document.querySelectorAll(".popover").forEach((popover) => {
      popover.style.display = "none";
    });
  });

  // If element blocks selection, mark visually and disable pointer events
  if (el.isSelectionBlocked) {
    container.classList.add("is-selection-blocked");
    // Prevent clicks and interactions that would select/edit the element
    container.style.pointerEvents = "none";
  }

  // Add is-locked class if element is locked
  if (el.isLocked) {
    container.classList.add("is-locked");
  }

  applyElementFormatting(container, el);

  const { resizeHandles, dragIndicator } = createResizeHandles(container);

  attachEditorInteractions(container, el);
  attachInteractiveNavigation(container, el);

  const renderElement = getElementRenderer(el.type);
  if (renderElement) {
    renderElement(el, container, isInteractivePlayback);
  }

  gridContainer.appendChild(container);

  setupResizerPositioning(container, resizeHandles, dragIndicator);

  // Ensure the selected element stays highlighted after re-rendering
  const isEditorPreview = Boolean(
    gridContainer && gridContainer.closest(".preview-slide"),
  );

  if (
    isEditorPreview &&
    store.selectedElementData &&
    store.selectedElementData.id === el.id &&
    store.selectedElement !== container
  ) {
    // Re-syncing selection to the freshly rebuilt DOM node for an element
    // that's already selected — not a new user-initiated selection — so it
    // must bypass isSelectionBlocked or a blocked element's selection gets
    // silently left pointing at the removed old container (subsequent style
    // edits then apply to a detached node and don't show up until reload).
    renderHooks.selectElement(container, el, { ignoreSelectionBlock: true });
  }
}

/**
 * Position and manage the eight resize handles and the drag indicator overlay
 * for an element. Handles live as siblings of the element (in its parent) so
 * they aren't clipped; a MutationObserver keeps them aligned as the element
 * moves or resizes. Stores _updateResizerPosition / _cleanupResizeHandles on
 * the container for later use. No-op if the element has no handles or parent.
 */
function setupResizerPositioning(container, resizeHandles, dragIndicator) {
  if (!resizeHandles.length || !container.parentNode) {
    return;
  }

  const ensureHandlesInDom = () => {
    resizeHandles.forEach((handle) => {
      if (!handle.isConnected) {
        container.parentNode.appendChild(handle);
      }
    });

    if (dragIndicator && !dragIndicator.isConnected) {
      container.parentNode.appendChild(dragIndicator);
    }
  };

  const parseZIndex = (node) => {
    if (!node) {
      return 0;
    }

    let parsedValue = 0;
    try {
      const computed = window.getComputedStyle(node).zIndex;
      const parsedComputed = parseInt(computed, 10);
      if (!isNaN(parsedComputed)) {
        parsedValue = parsedComputed;
      }
    } catch (err) {
      console.warn(
        "Failed to read computed styles (element may be detached):",
        err,
      );
    }

    if (parsedValue === 0 && node.style) {
      const inline = parseInt(node.style.zIndex ?? "", 10);
      if (!isNaN(inline)) {
        parsedValue = inline;
      }
    }

    return parsedValue;
  };

  const getHighestSlideZIndex = () => {
    if (!container.parentNode) {
      return parseZIndex(container);
    }

    let highestZIndex = 0;
    container.parentNode.querySelectorAll(".slide-element").forEach((node) => {
      highestZIndex = Math.max(highestZIndex, parseZIndex(node));
    });

    return highestZIndex;
  };

  const updateResizerPosition = () => {
    if (!container.parentNode) return;

    const baseLeft = container.offsetLeft;
    const baseTop = container.offsetTop;
    const width = container.offsetWidth;
    const height = container.offsetHeight;
    const parentWidth = container.parentNode.offsetWidth;
    const parentHeight = container.parentNode.offsetHeight;

    const elementZIndex = parseZIndex(container);
    const highestSlideZIndex = Math.max(elementZIndex, getHighestSlideZIndex());
    const handleZIndex = Math.max(highestSlideZIndex + 2, 1000);

    resizeHandles.forEach((handle) => {
      const direction = handle.dataset.resizeDirection || "se";

      // Anchor each handle at its corner / edge-midpoint. CSS translate(-50%,
      // -50%) then centres the handle on this point regardless of its size, so
      // the handle's size can change freely without re-tuning offsets here.
      let handleLeft = baseLeft + width;
      let handleTop = baseTop + height;

      switch (direction) {
        case "nw":
          handleLeft = baseLeft;
          handleTop = baseTop;
          break;
        case "n":
          handleLeft = baseLeft + width / 2;
          handleTop = baseTop;
          break;
        case "ne":
          handleLeft = baseLeft + width;
          handleTop = baseTop;
          break;
        case "e":
          handleLeft = baseLeft + width;
          handleTop = baseTop + height / 2;
          break;
        case "se":
          handleLeft = baseLeft + width;
          handleTop = baseTop + height;
          break;
        case "s":
          handleLeft = baseLeft + width / 2;
          handleTop = baseTop + height;
          break;
        case "sw":
          handleLeft = baseLeft;
          handleTop = baseTop + height;
          break;
        case "w":
          handleLeft = baseLeft;
          handleTop = baseTop + height / 2;
          break;
        default:
          break;
      }

      handleLeft = Math.min(Math.max(handleLeft, 0), parentWidth);
      handleTop = Math.min(Math.max(handleTop, 0), parentHeight);

      handle.style.left = Math.round(handleLeft) + "px";
      handle.style.top = Math.round(handleTop) + "px";
      handle.style.zIndex = String(handleZIndex);
    });

    if (dragIndicator) {
      // Position by the element's centre point; CSS translate(-50%, -50%) then
      // centres the indicator on it regardless of the indicator's size, so it
      // stays perfectly centred at any size or zoom.
      const indicatorLeft = Math.min(
        Math.max(baseLeft + width / 2, 0),
        parentWidth,
      );
      const indicatorTop = Math.min(
        Math.max(baseTop + height / 2, 0),
        parentHeight,
      );

      dragIndicator.style.left = Math.round(indicatorLeft) + "px";
      dragIndicator.style.top = Math.round(indicatorTop) + "px";
      dragIndicator.style.zIndex = String(handleZIndex + 1);
    }
  };

  ensureHandlesInDom();
  updateResizerPosition();

  container._updateResizerPosition = () => {
    ensureHandlesInDom();
    updateResizerPosition();
  };

  if (container._resizerObserver) {
    container._resizerObserver.disconnect();
  }

  const resizerObserver = new MutationObserver(() => {
    updateResizerPosition();
  });
  resizerObserver.observe(container, {
    attributes: true,
    attributeFilter: ["style", "class"],
  });
  container._resizerObserver = resizerObserver;

  container._cleanupResizeHandles = () => {
    if (container._resizerObserver) {
      container._resizerObserver.disconnect();
      delete container._resizerObserver;
    }
    resizeHandles.forEach((handle) => {
      if (handle.parentNode) {
        handle.parentNode.removeChild(handle);
      }
    });
    if (dragIndicator && dragIndicator.parentNode) {
      dragIndicator.parentNode.removeChild(dragIndicator);
    }
    delete container._resizeHandles;
    delete container._resizeHandle;
    delete container._dragIndicator;
  };
}

/**
 * Apply the element's persisted visual formatting (transforms, opacity, border,
 * shadow, filters, z-index, offset, padding, visibility) to its container.
 */
function applyElementFormatting(container, el) {
  if (el.rotation) {
    _renderRotate(container, el);
  }

  if (el.mirror) {
    _renderMirror(container, el);
  }

  if (el.scale) {
    _renderScale(container, el);
  }

  if (el.opacity != null) {
    _renderOpacity(container, el);
  }
  if (el.rounded || el.borderRadius) {
    _renderBorderRadius(container, el);
  }

  if (el.backgroundColor) {
    _renderBackgroundColor(container, el);
  }
  if (el.border || el.borderData) {
    _renderBorder(container, el);
  }
  if (el.boxShadow || el.boxShadowData) {
    _renderBoxShadow(container, el);
  }

  if (el.blur) {
    _renderBlur(container, el);
  }

  if (el.grayscale) {
    _renderGrayscale(container, el);
  }

  if (el.zIndex) {
    _renderZIndex(container, el);
  }

  if (el.left || el.top) {
    _renderOffset(container, el);
  }

  if (el.padding) {
    _renderPadding(container, el);
  }

  // Handle element visibility (default to visible if property is undefined)
  if (el.isHidden === true) {
    container.style.visibility = "hidden";
  } else {
    container.style.visibility = "visible";
  }
}

/**
 * Create the eight directional resize handles and the drag indicator for an
 * element, store references on the container, and return them for positioning.
 */
function createResizeHandles(container) {
  const resizeHandleConfigs = [
    { direction: "nw", cursor: "nwse-resize" },
    { direction: "n", cursor: "ns-resize" },
    { direction: "ne", cursor: "nesw-resize" },
    { direction: "e", cursor: "ew-resize" },
    { direction: "se", cursor: "nwse-resize" },
    { direction: "s", cursor: "ns-resize" },
    { direction: "sw", cursor: "nesw-resize" },
    { direction: "w", cursor: "ew-resize" },
  ];

  const resizeHandles = resizeHandleConfigs.map((config) => {
    const handle = document.createElement("div");
    handle.classList.add("resize-handle", `resize-handle--${config.direction}`);
    handle.dataset.resizeDirection = config.direction;
    return handle;
  });

  container._resizeHandles = resizeHandles;
  container._resizeHandle =
    resizeHandles.find((handle) => {
      return handle.dataset.resizeDirection === "se";
    }) || resizeHandles[0];

  const dragIndicator = document.createElement("div");
  dragIndicator.classList.add("drag-indicator");
  dragIndicator.dataset.dragIndicator = "true";
  const dragIndicatorIcon = document.createElement("span");
  dragIndicatorIcon.classList.add("material-symbols-outlined");
  dragIndicatorIcon.textContent = "drag_pan";
  dragIndicator.appendChild(dragIndicatorIcon);
  container._dragIndicator = dragIndicator;

  return { resizeHandles, dragIndicator };
}

/**
 * In editor modes, wire up click-to-select plus drag/resize for the element
 * (unless selection is blocked, in which case it's left visual-only).
 */
function attachEditorInteractions(container, el) {
  if (
    queryParams.mode !== "edit" &&
    queryParams.mode !== "template_editor" &&
    queryParams.mode !== "suborg_templates"
  ) {
    return;
  }

  if (!el.isSelectionBlocked) {
    container.addEventListener("click", (ev) => {
      // Check if we're clicking within a contentEditable element that's already in edit mode
      const clickedEditableElement = ev.target.closest(
        '[contenteditable="true"]',
      );

      // If clicking within an already-editable element, don't trigger selection
      if (clickedEditableElement && clickedEditableElement.isContentEditable) {
        return; // Let the text editing happen naturally
      }

      ev.stopPropagation();

      renderHooks.selectElement(container, el);
    });
    renderHooks.makeDraggable(container, el);
    // For tiptap-textboxes, calculate the minimum height in pixels needed to fit the largest font size in the content (including padding)
    const resizeOptions =
      el.type === "tiptap-textbox"
        ? {
            getMinHeight() {
              const html = el.tiptapContent || el.text || "";
              const fallback = parseFloat(el.fontSize) || 40;
              const maxFontSize = getMaxFontSizeFromHtml(html, fallback);
              const padding = Math.round(maxFontSize * 0.5);
              return Math.ceil(maxFontSize + padding);
            },
          }
        : {};
    renderHooks.makeResizable(container, el, resizeOptions);
  } else {
    // Visual only; don't attach interactive handlers
    container.style.cursor = "default";
  }
}

/**
 * In interactive (non-edit) slideshow playback, make elements with a
 * goToSlideIndex clickable, navigating to the linked slide (debounced in the
 * slideshow player preview).
 */
function attachInteractiveNavigation(container, el) {
  if (store.slideshowMode !== "interactive" || queryParams.mode === "edit") {
    return;
  }
  if (typeof el.goToSlideIndex !== "number") {
    return;
  }

  container.style.cursor = "pointer";
  container.addEventListener("click", (ev) => {
    ev.stopPropagation();
    try {
      if (typeof window.__os_lastInteractivePageChangeAt === "undefined") {
        window.__os_lastInteractivePageChangeAt = 0;
      }

      // Only debounce when we're actively in the slideshow player preview
      if (queryParams.mode === "slideshowPlayer") {
        const now = Date.now();
        if (
          window.__os_lastInteractivePageChangeAt &&
          now - window.__os_lastInteractivePageChangeAt < 1000
        ) {
          return;
        }
        window.__os_lastInteractivePageChangeAt = now;
      }

      if (store.slides[el.goToSlideIndex]) {
        store.currentSlideIndex = el.goToSlideIndex;
        loadSlide(store.slides[el.goToSlideIndex]);
        renderHooks.updateSlideSelector();
      }
    } catch (err) {
      console.warn("Debounce slide navigation failed, using fallback:", err);
      if (store.slides[el.goToSlideIndex]) {
        store.currentSlideIndex = el.goToSlideIndex;
        loadSlide(store.slides[el.goToSlideIndex]);
        renderHooks.updateSlideSelector();
      }
    }
  });
}

/**
 * Seed store.dragSnapSettings from the current emulated resolution, keeping any
 * snap settings the user already has, and refresh the snap controls UI.
 */
function initDragSnapSettings() {
  syncGridToCurrentSlide();

  // Initial snap settings
  const defaultSnapSettings = getDefaultSnapSettings(
    store.emulatedWidth,
    store.emulatedHeight,
  );

  let appliedSnapSettings = defaultSnapSettings;

  if (store.dragSnapSettings) {
    // Keep current settings if they exist
    appliedSnapSettings = store.dragSnapSettings;
  }

  store.dragSnapSettings = appliedSnapSettings;
  updateSnapControlsUI();
}

/**
 * Ensure every slide and element has a unique ID (bumping the store counters as
 * needed) and stamp each element's originSlideIndex.
 */
function sanitizeSlideAndElementIds() {
  const slideIdSet = new Set();
  const elementIdSet = new Set();
  let maxSlideId = 0;
  let maxElementId = 0;

  store.slides.forEach((s) => {
    if (s.id > maxSlideId) maxSlideId = s.id;
    if (s.elements) {
      s.elements.forEach((element) => {
        if (element.id > maxElementId) maxElementId = element.id;
      });
    }
  });

  store.slideIdCounter = Math.max(store.slideIdCounter || 1, maxSlideId + 1);
  store.elementIdCounter = Math.max(
    store.elementIdCounter || 1,
    maxElementId + 1,
  );

  store.slides.forEach((s, index) => {
    // Sanitize slide ID
    if (slideIdSet.has(s.id)) {
      s.id = store.newSlideId();
    }
    slideIdSet.add(s.id);

    // Sanitize element IDs and update originSlideIndex
    if (s.elements) {
      s.elements.forEach((element) => {
        if (elementIdSet.has(element.id)) {
          element.id = store.newElementId();
        }
        elementIdSet.add(element.id);
        element.originSlideIndex = index;
      });
    }
  });
}

/**
 * Apply the slide's background image to the zoom wrapper, fetching a fresh file
 * token. Aborts any in-flight fetch tied to the wrapper first, and ignores
 * responses that have been superseded. Clears the image when the slide has none.
 */
function applyZoomWrapperBackground(zoomWrapper, slide) {
  // Cancel any pending background fetch tied to this wrapper before starting a new one
  if (zoomWrapper._backgroundFetchController) {
    zoomWrapper._backgroundFetchController.abort();
    delete zoomWrapper._backgroundFetchController;
    delete zoomWrapper._backgroundRequestId;
  }

  // Apply background image styles to zoomWrapper if they exist
  if (slide.backgroundImage) {
    const apiKey = queryParams.apiKey;

    const headers = buildAuthHeaders(apiKey);

    const backgroundFetchController = new AbortController();
    const backgroundRequestId = `${++backgroundFetchSequence}`;
    zoomWrapper._backgroundFetchController = backgroundFetchController;
    zoomWrapper._backgroundRequestId = backgroundRequestId;
    // Fetch and apply logic remains here, targeting zoomWrapper
    fetch(
      `${BASE_URL}/api/documents/file-token/${slide.backgroundImage}/?branch_id=${selectedBranchID}&id=${queryParams.displayWebsiteId}`,
      {
        method: "GET",
        headers,
        signal: backgroundFetchController.signal,
      },
    )
      .then((r) => r.json())
      .then((data) => {
        if (
          backgroundFetchController.signal.aborted ||
          zoomWrapper._backgroundRequestId !== backgroundRequestId
        ) {
          return;
        }
        zoomWrapper.style.backgroundImage = `url(${data.file_url})`;
        zoomWrapper.style.backgroundSize = slide.backgroundSize || "contain";
        zoomWrapper.style.backgroundRepeat =
          slide.backgroundRepeat || "no-repeat";
        zoomWrapper.style.backgroundPosition =
          slide.backgroundPosition || "center";
        delete zoomWrapper._backgroundFetchController;
        delete zoomWrapper._backgroundRequestId;
      })
      .catch((err) => {
        if (err.name === "AbortError") {
          return;
        }
        console.error("Failed to load background image:", err);
        // Potentially set background color on zoomWrapper as fallback?
      });
  } else {
    zoomWrapper.style.backgroundImage = "";
  }
}

/**
 * Re-apply the current slide's background (colour + image) to the live canvas
 * without re-rendering its elements. Used by the Slide Settings background
 * controls so edits preview instantly. Defaults to the active slide.
 */
export function refreshSlideBackground(
  slide = store.slides?.[store.currentSlideIndex],
) {
  if (!slide) return;
  const zoomWrapper = document.querySelector(".preview-slide .zoom-wrapper");
  if (!zoomWrapper) return;
  zoomWrapper.style.backgroundColor = slide.backgroundColor || "";
  applyZoomWrapperBackground(zoomWrapper, slide);
  _syncSlideBgColorIcon(slide.backgroundColor);
}

/**
 * Attach the grid-container's empty-space click handlers exactly once per node.
 * The grid container is reused across slide reloads (only its children are
 * cleared), so binding these on every reload would stack duplicate listeners.
 */
function attachGridClickHandlers(gridContainer) {
  if (gridContainer.__gridClickHandlersAttached) return;
  gridContainer.__gridClickHandlersAttached = true;

  gridContainer.addEventListener("click", (event) => {
    // Only deselect if clicking directly on the grid container (empty space),
    // not on child elements.
    if (event.target === gridContainer) {
      renderHooks.deselectElement();
    }
  });
  gridContainer.addEventListener("click", () => {
    document.querySelectorAll(".popover").forEach((popover) => {
      popover.style.display = "none";
    });
  });
}

/**
 * Find or (re)create the grid container inside the zoom wrapper, clearing or
 * fading out existing elements as the reload flags dictate, and attach the
 * empty-space click handlers. Returns the grid container element.
 */
function prepareGridContainer(
  zoomWrapper,
  slide,
  forceCompleteReload,
  completeReload,
) {
  // Find or create the grid container *within* the zoomWrapper
  let gridContainer = zoomWrapper.querySelector(".grid-container");

  // Determine the current slide ID to compare with the slide being loaded
  const currentSlideId = store.slides[store.currentSlideIndex]?.id;
  const loadingSlideId = slide.id;
  const isSameSlide = currentSlideId === loadingSlideId;

  // Only clear elements if it's a different slide OR if completeReload is true AND it's not the same slide
  // This prevents clearing elements when reloading the same slide in slideshow mode
  const shouldClearElements =
    store.currentSlideIndex !== store.lastSlideIndex ||
    (completeReload && !isSameSlide);

  if (forceCompleteReload || shouldClearElements) {
    if (gridContainer) {
      if (forceCompleteReload) {
        // Simply remove all elements for a forced reload
        gridContainer.innerHTML = "";
      } else {
        // Instead of clearing everything, remove only non-persistent slide elements
        gridContainer
          .querySelectorAll(".slide-element:not(.is-persistent)")
          .forEach((e) => {
            // Apply the transition and initial styles
            e.style.animation = "none";
            e.style.transition = "opacity 1s ease";
            e.style.opacity = "1"; // ensure it's fully visible to start

            // Force reflow to ensure transition applies
            void e.offsetWidth;

            // Start fade-out
            e.style.opacity = "0";

            // Remove after 1 second (duration of fade-out)
            setTimeout(() => {
              e.remove();
            }, 1000);
          });
      }
    } else {
      // If gridContainer doesn't exist, create it
      gridContainer = document.createElement("div");
      gridContainer.className = "grid-container";
      zoomWrapper.appendChild(gridContainer); // Append early
    }

    // ALWAYS set grid dimensions after finding/creating/clearing
    applyGridContainerDimensions(gridContainer);

    // Attach empty-space click handlers (once per grid-container node).
    attachGridClickHandlers(gridContainer);
  } else if (!gridContainer) {
    // If it's the same slide, no completeReload, but grid is missing (shouldn't happen often)
    gridContainer = document.createElement("div");
    gridContainer.className = "grid-container";
    zoomWrapper.appendChild(gridContainer); // Append early

    // ALWAYS set grid dimensions after finding/creating
    applyGridContainerDimensions(gridContainer);

    // Attach empty-space click handlers (once per grid-container node).
    attachGridClickHandlers(gridContainer);
  } else {
    // If gridContainer exists and it's the same slide, still update its dimensions and grid class
    applyGridContainerDimensions(gridContainer);
  }

  return gridContainer;
}

/**
 * Render persistent elements onto the current slide (they appear on every
 * slide) plus any unpinned elements that originate from the current slide.
 */
function renderPersistentAndUnpinnedElements(gridContainer) {
  // Render persistent elements from all slides, plus unpinned elements on their origin slide
  store.slides.forEach((s, slideIndex) => {
    // Defensive check: ensure each slide has elements array
    if (!s.elements) {
      s.elements = [];
    }
    s.elements.forEach((el) => {
      if (el.isPersistent) {
        // Render persistent elements on all slides
        _renderSlideElement(el, false, gridContainer);
      } else if (
        typeof el.originSlideIndex === "number" &&
        el.originSlideIndex === store.currentSlideIndex &&
        slideIndex !== store.currentSlideIndex
      ) {
        // Render unpinned elements only on their origin slide (when they're from other slides)
        _renderSlideElement(el, false, gridContainer);
      }
    });
  });
}
