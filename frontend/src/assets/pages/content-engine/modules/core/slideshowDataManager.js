// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { loadSlide, scaleAllSlides } from "./renderSlide.js";
import { renderHooks } from "./renderHooks.js";
import {
  autoHyphenate,
  selectedBranchID,
  showToast,
  token,
} from "../../../../utils/utils.js";
import { openAddSlideModal } from "../modals/unifiedTemplateBrowser.js";
import { BASE_URL, COLLAB_ENABLED } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import {
  subscribeToPersistedStateChanges,
  suspendPersistedStateNotifications,
} from "./persistedStateObserver.js";
import { syncGridToCurrentSlide } from "../config/gridConfig.js";
import { registerFontsFromSlides } from "../utils/fontUtils.js";
import { splitHtmlElementContent } from "../utils/htmlElementContent.js";
import {
  SPECIAL_SAVE_ENABLED,
  resolveSlidesForSpecialSave,
} from "../utils/specialSaveUtils.js";

const AUTOSAVE_DEBOUNCE_MS = 150;
let autosaveDebounceHandle = null;
let unsubscribeFromPersistedChanges = null;
let activeSlideshowId = null;
let lastSavedSnapshot = null;
let pendingSnapshot = null;
let dirtySinceLastSave = false;
let saveInFlight = false;

export async function fetchSlideshow(slideshowId) {
  try {
    const resp = await fetch(
      `${BASE_URL}/api/manage_content/?id=${slideshowId}&includeSlideshowData=true&branch_id=${selectedBranchID}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );
    if (!resp.ok) {
      throw new Error(
        `Failed to load slideshow (ID = ${slideshowId}). Status: ${resp.status}`,
      );
    }
    const data = await resp.json();
    await applySlideshowData(data);
  } catch (err) {
    console.error("Error fetching slideshow data:", err);
    showToast(`Failed to load slideshow: ${err.message}`, "Error");
    throw err;
  }
}

/**
 * Apply a slideshow payload into the store and render it. Accepts the HTTP
 * response shape ({ mode, name, preview_*, slideshow_data: { slides } }); the
 * collaborative editing initializer builds an equivalent object from the Y.Doc
 * so both load paths share this processing. Reused by initCollabEditing.
 */
export async function applySlideshowData(data) {
  {
    const resumePersistedNotifications = suspendPersistedStateNotifications();
    try {
      store.slideshowMode = data.mode;
      document.querySelector("#contentEngineTitle").innerHTML = autoHyphenate(
        data.name,
      );
      initEditableSlideshowTitle();

      // Set preview dimensions if they exist in the data (regardless of slides)
      if (data.preview_height && data.preview_width) {
        store.emulatedWidth = data.preview_width;
        store.emulatedHeight = data.preview_height;
      }
      syncGridToCurrentSlide();

      if (
        data.slideshow_data &&
        data.slideshow_data.slides &&
        data.slideshow_data.slides.length > 0
      ) {
        store.slides.length = 0;
        data.slideshow_data.slides.forEach((s) => store.slides.push(s));

        store.slides.forEach((s) => {
          if (!s.undoStack) s.undoStack = [];
          if (!s.redoStack) s.redoStack = [];

          // --> ADDED: Default activation properties <--
          if (typeof s.activationEnabled === "undefined") {
            s.activationEnabled = false;
          }
          if (typeof s.activationDate === "undefined") {
            s.activationDate = null;
          }
          if (typeof s.deactivationDate === "undefined") {
            s.deactivationDate = null;
          }
        });

        for (const slide of store.slides) {
          slide.elements.forEach((element) => {
            if (element.id >= store.elementIdCounter) {
              store.elementIdCounter = element.id + 1;
            }
          });
        }

        // Restore html, css, js fields for HTML elements from the combined content
        store.slides.forEach((slide) => {
          slide.elements.forEach((element) => splitHtmlElementContent(element));
        });

        await registerFontsFromSlides(store.slides);

        store.lastSlidesStr = JSON.stringify(store.slides);
        store.currentSlideIndex = 0;

        if (store.currentSlideIndex > -1) {
          syncGridToCurrentSlide();
          loadSlide(store.slides[store.currentSlideIndex]);
        }
        scaleAllSlides();
      } else {
        // Instead of creating a blank slide, open the add slide modal
        // so users can choose to add a blank slide or use a template
        store.slides.length = 0;
        store.lastSlidesStr = JSON.stringify(store.slides);
        store.currentSlideIndex = -1;

        // Clear the preview area and show placeholder
        const previewSlide = document.querySelector(".preview-slide");
        if (previewSlide) {
          previewSlide.innerHTML =
            '<p class="text-center text-muted mt-5 no-content-placeholder">' +
            gettext("No slides available. Please add a slide to get started.") +
            "</p>";
        }

        syncGridToCurrentSlide();
        // Open the add slide modal
        setTimeout(() => {
          openAddSlideModal();
        }, 100); // Small delay to ensure DOM is ready
      }

      renderHooks.updateSlideSelector();
    } finally {
      resumePersistedNotifications();
    }
  }
}

/**
 * Point the autosave/rename machinery at a slideshow id without starting the
 * HTTP autosave loop. Used by the collab initializer so the title rename
 * (which still uses an HTTP PATCH of `name`) keeps working while the sidecar
 * owns slide-content persistence.
 */
export function setActiveSlideshowId(slideshowId) {
  activeSlideshowId = slideshowId;
}

export function initAutoSave(slideshowId) {
  // Collab mode owns persistence via the sidecar; never run the HTTP autosave
  // loop in parallel (one editing flow only).
  if (COLLAB_ENABLED) {
    return;
  }
  tearDownSlideshowAutoSave();
  activeSlideshowId = slideshowId;
  lastSavedSnapshot = captureSlideshowSnapshot();
  pendingSnapshot = lastSavedSnapshot;
  showSavingStatus("idle");

  unsubscribeFromPersistedChanges = subscribeToPersistedStateChanges(() => {
    if (!activeSlideshowId) {
      return;
    }
    scheduleSlideshowAutoSave();
  });
}

function tearDownSlideshowAutoSave() {
  if (autosaveDebounceHandle) {
    clearTimeout(autosaveDebounceHandle);
    autosaveDebounceHandle = null;
  }
  if (unsubscribeFromPersistedChanges) {
    unsubscribeFromPersistedChanges();
    unsubscribeFromPersistedChanges = null;
  }
  activeSlideshowId = null;
  pendingSnapshot = null;
  dirtySinceLastSave = false;
  saveInFlight = false;
}

function captureSlideshowSnapshot() {
  return JSON.stringify({
    slides: store.slides,
    emulatedWidth: store.emulatedWidth,
    emulatedHeight: store.emulatedHeight,
  });
}

function scheduleSlideshowAutoSave() {
  pendingSnapshot = captureSlideshowSnapshot();
  dirtySinceLastSave = pendingSnapshot !== lastSavedSnapshot;

  if (!dirtySinceLastSave) {
    return;
  }

  showSavingStatus("pending");

  if (saveInFlight) {
    return;
  }

  if (autosaveDebounceHandle) {
    clearTimeout(autosaveDebounceHandle);
  }

  autosaveDebounceHandle = window.setTimeout(() => {
    runSlideshowAutoSave();
  }, AUTOSAVE_DEBOUNCE_MS);
}

async function runSlideshowAutoSave() {
  if (!dirtySinceLastSave || !activeSlideshowId) {
    return;
  }

  if (autosaveDebounceHandle) {
    clearTimeout(autosaveDebounceHandle);
    autosaveDebounceHandle = null;
  }

  saveInFlight = true;
  const snapshotToPersist = pendingSnapshot;
  showSavingStatus("saving");

  try {
    await saveSlideshow(activeSlideshowId);
    lastSavedSnapshot = snapshotToPersist;
    store.lastSlidesStr = JSON.stringify(store.slides);
    dirtySinceLastSave = pendingSnapshot !== lastSavedSnapshot;
    showSavingStatus("success", { timestamp: new Date() });
  } catch (err) {
    dirtySinceLastSave = true;
    console.error("Auto-save failed:", err);
    showSavingStatus("error", { message: err.message });
    showToast(gettext("Auto-save error: ") + err.message, "Error");
  } finally {
    saveInFlight = false;
    if (dirtySinceLastSave) {
      scheduleSlideshowAutoSave();
    }
  }
}

async function saveSlideshow(slideshowId) {
  const slidesForPayload = SPECIAL_SAVE_ENABLED
    ? await resolveSlidesForSpecialSave(store.slides)
    : store.slides;

  const payload = {
    ...(store.emulatedHeight && { preview_height: store.emulatedHeight }),
    ...(store.emulatedWidth && { preview_width: store.emulatedWidth }),
    slideshow_data: { slides: slidesForPayload },
  };

  const url = `${BASE_URL}/api/manage_content/${slideshowId}/?branch_id=${selectedBranchID}`;
  const resp = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(
      gettext("Auto-save failed. Status: ") + `${resp.status}: ${errTxt}`,
    );
  }

  const updated = await resp.json();
  return updated;
}

function initEditableSlideshowTitle() {
  const titleEl = document.querySelector("#contentEngineTitle");
  if (!titleEl || titleEl._editableAttached) return;
  titleEl._editableAttached = true;
  titleEl.classList.add("slideshow-title-editable");

  titleEl.addEventListener("click", () => {
    if (!activeSlideshowId || titleEl.querySelector("input")) return;

    const currentText = titleEl.textContent.trim();
    const input = document.createElement("input");
    input.type = "text";
    input.value = currentText;
    input.className = "form-control form-control-sm slideshow-title-input";

    titleEl.innerHTML = "";
    titleEl.appendChild(input);
    input.focus();
    input.select();

    let committed = false;

    const commit = async () => {
      if (committed) return;
      committed = true;
      const newName = input.value.trim();
      if (!newName || newName === currentText) {
        titleEl.innerHTML = autoHyphenate(currentText);
        return;
      }
      titleEl.innerHTML = autoHyphenate(newName);
      try {
        await renameSlideshowViaApi(activeSlideshowId, newName);
      } catch (err) {
        titleEl.innerHTML = autoHyphenate(currentText);
        showToast(
          gettext("Failed to rename slideshow: ") + err.message,
          "Error",
        );
      }
    };

    const cancel = () => {
      if (committed) return;
      committed = true;
      titleEl.innerHTML = autoHyphenate(currentText);
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        cancel();
      }
    });

    input.addEventListener("blur", commit);
  });
}

async function renameSlideshowViaApi(slideshowId, newName) {
  const url = `${BASE_URL}/api/manage_content/${slideshowId}/?branch_id=${selectedBranchID}`;
  const resp = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name: newName }),
  });
  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`${resp.status}: ${errTxt}`);
  }
  return resp.json();
}

export function showSavingStatus(state = "idle", details = {}) {
  const autosaveInfo = document.querySelector(".autosave-info");
  if (!autosaveInfo) return;

  autosaveInfo.setAttribute("aria-live", "polite");
  const content = document.createElement("span");
  content.className = "d-inline-flex align-items-center gap-2 small text-muted";

  const icon = document.createElement("i");
  icon.className = "material-symbols-outlined text-secondary";

  const message = document.createElement("span");

  switch (state) {
    case "pending":
      icon.textContent = "pending";
      message.textContent = gettext("Changes pending...");
      break;
    case "saving":
      icon.textContent = "sync";
      message.textContent = gettext("Saving...");
      break;
    case "success": {
      icon.textContent = "check_circle";
      const timestamp =
        details.timestamp instanceof Date ? details.timestamp : new Date();
      const timeStr = timestamp.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      message.textContent = `${gettext("Saved at")} ${timeStr}`;
      break;
    }
    case "error":
      icon.textContent = "error";
      if (details.message) {
        message.textContent = `${gettext("Auto-save failed")}: ${details.message}`;
      } else {
        message.textContent = gettext("Auto-save failed");
      }
      content.classList.remove("text-muted");
      content.classList.add("text-danger");
      break;
    default:
      icon.textContent = "task_alt";
      message.textContent = gettext("Up to date");
      break;
  }

  content.innerHTML = "";
  content.appendChild(icon);
  content.appendChild(message);

  autosaveInfo.innerHTML = "";
  autosaveInfo.appendChild(content);
}
