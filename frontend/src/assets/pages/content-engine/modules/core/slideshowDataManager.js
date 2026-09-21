import { store } from "./slideStore.js";
import { loadSlide, scaleAllSlides } from "./renderSlide.js";
import { renderHooks } from "./renderHooks.js";
import { selectedBranchID, showToast, token } from "../../../../utils/utils.js";
import { openAddSlideModal } from "../modals/unifiedTemplateBrowser.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { suspendPersistedStateNotifications } from "./persistedStateObserver.js";
import { setDocName } from "./collab/collabBinding.js";
import { syncGridToCurrentSlide } from "../config/gridConfig.js";
import { registerFontsFromSlides } from "../utils/fontUtils.js";
import { splitHtmlElementContent } from "../utils/htmlElementContent.js";

let activeSlideshowId = null;

/**
 * Apply a slideshow payload into the store and render it. The collaborative
 * editing initializer builds this object from the synced Y.Doc
 * ({ mode, name, preview_*, slideshow_data: { slides } }).
 */
export async function applySlideshowData(data) {
  {
    const resumePersistedNotifications = suspendPersistedStateNotifications();
    try {
      store.slideshowMode = data.mode;
      document.querySelector("#contentEngineTitle").textContent = data.name;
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
 * Point the title-rename machinery at a slideshow id. The title rename is the
 * one slideshow write that stays an HTTP PATCH of `name`; the sidecar owns
 * slide-content persistence.
 */
export function setActiveSlideshowId(slideshowId) {
  activeSlideshowId = slideshowId;
}

// The title rename commits on blur and is not awaited by whoever caused the
// blur, so clicking Publish fires the PATCH and the publish POST back to back.
// A published version snapshots `name` from the Django row, so it could still
// capture the OLD name. Publishing awaits this instead (publishVersions.js).
let pendingRename = null;

/**
 * Resolve once any in-flight title rename has settled (it never rejects — the
 * rename reports its own failure and reverts the title).
 */
export function whenRenameSettled() {
  return pendingRename || Promise.resolve();
}

/**
 * Reflect a slideshow rename in the editor title, used to apply a
 * collaborator's rename live (wired in via renderHooks.updateSlideshowTitle).
 * Skips while the local user is mid-rename (an <input> is open) so we never
 * clobber their in-progress edit.
 */
export function updateSlideshowTitleDisplay(name) {
  if (name == null) return;
  const titleEl = document.querySelector("#contentEngineTitle");
  if (!titleEl || titleEl.querySelector("input")) return;
  if (titleEl.textContent !== name) titleEl.textContent = name;
}

function initEditableSlideshowTitle() {
  const titleEl = document.querySelector("#contentEngineTitle");
  if (!titleEl || titleEl._editableAttached) return;
  titleEl._editableAttached = true;
  titleEl.classList.add("slideshow-title-editable");

  titleEl.addEventListener("click", () => {
    if (!activeSlideshowId || titleEl.querySelector("input")) return;

    // The title holds the name verbatim, so this reads back exactly what was
    // rendered. It used to be written through autoHyphenate(), which meant
    // textContent handed back a copy with a soft hyphen between every
    // character -- and any edit then PATCHed that to the API.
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

    const commit = () => {
      if (committed) return pendingRename || Promise.resolve();
      committed = true;
      const p = runCommit()
        // runCommit reports its own failure and reverts the title. Swallowing
        // here keeps that true structurally, so awaiting this promise can
        // never turn a rename problem into a blocked publish.
        .catch((err) => console.error("[content-engine] rename failed:", err))
        .finally(() => {
          if (pendingRename === p) pendingRename = null;
        });
      pendingRename = p;
      return p;
    };

    const runCommit = async () => {
      const newName = input.value.trim();
      if (!newName || newName === currentText) {
        titleEl.textContent = currentText;
        return;
      }
      titleEl.textContent = newName;
      try {
        await renameSlideshowViaApi(activeSlideshowId, newName);
        // Mirror the new name into the shared doc so other collaborators see
        // it live (Django stays the source of truth via the PATCH above). The
        // doc owns content; this carries the name as a live-notify channel.
        // No-op when collab is not active.
        setDocName(newName);
      } catch (err) {
        titleEl.textContent = currentText;
        showToast(
          gettext("Failed to rename slideshow: ") + err.message,
          "Error",
        );
      }
    };

    const cancel = () => {
      if (committed) return;
      committed = true;
      titleEl.textContent = currentText;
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
