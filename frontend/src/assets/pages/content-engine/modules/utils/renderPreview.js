// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helpers for previewing slideshows, published versions and templates through
// the standalone render route (content-engine main.js, mode=render). The render
// page runs in an <iframe> so it renders with its own document/store and never
// interferes with the editor that embeds it.

import { gettext } from "../../../../utils/locales.js";
import { createUrl } from "../../../../utils/utils.js";

/**
 * Build the same-origin URL for the render route.
 *
 * The path inherits the embedding page's org / suborg / branch prefix (via
 * createUrl), so the render page receives the same window.ORG_NAME /
 * window.SUB_ORG / window.BRANCH context the editor has. That's required to
 * resolve org-scoped resources (fonts, slide types) AND branch-scoped ones
 * (document images), exactly the way the editor resolves them. It stays a
 * root-relative frontend path (NOT the API BASE_URL), so it remains same-origin
 * and shares the parent's localStorage token.
 *
 * @param {object} opts
 * @param {"slideshow"|"template"} opts.type
 * @param {number|string} opts.id
 * @param {number|string} [opts.versionId] - render a published version (slideshow only)
 * @param {"org"|"suborg"|"global"} [opts.scope] - template source (template only)
 * @param {number|string} [opts.branchId] - slideshow branch (also carried in the path)
 * @returns {string}
 */
export function buildRenderUrl({ type, id, versionId, scope, branchId }) {
  const params = new URLSearchParams({
    mode: "render",
    type,
    id: String(id),
  });
  if (versionId != null) params.set("versionId", String(versionId));
  if (scope) params.set("scope", scope);
  if (branchId) params.set("branch_id", String(branchId));
  // includeSubOrg + includeBranch so the render page inherits the parent's full
  // path context (window.SUB_ORG / window.BRANCH) — needed for document images.
  return createUrl(`/open-screen?${params.toString()}`, true, true);
}

// Spinner has no useful signal until the render route paints, so don't leave it
// up forever if the iframe never reports back.
const SPINNER_FALLBACK_MS = 20000;

// --- Shared scaffolding for the two mount helpers below ---------------------

// Clear `container` and make it the positioning context for an absolutely
// positioned iframe + overlay.
function prepareContainer(container) {
  container.innerHTML = "";
  if (getComputedStyle(container).position === "static") {
    container.style.position = "relative";
  }
}

// The render <iframe>: fills its container, black while it paints.
function createPreviewIframe() {
  const iframe = document.createElement("iframe");
  iframe.title = gettext("Preview");
  iframe.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;";
  return iframe;
}

// A centered loading spinner that fills the container (visible by default).
function createSpinnerOverlay() {
  const spinner = document.createElement("div");
  spinner.style.cssText =
    "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000;";
  spinner.innerHTML = `<div class="spinner-border text-light" role="status"><span class="visually-hidden">${gettext(
    "Loading…",
  )}</span></div>`;
  return spinner;
}

// True if `event` is a postMessage from the render route running in `iframe`
// (same-origin + our protocol). Both mount helpers gate their handlers on this.
function isRenderMessage(event, iframe) {
  return (
    event.origin === window.location.origin &&
    event.source === iframe.contentWindow &&
    event.data?.source === "openstream-render"
  );
}

/**
 * Mount the render route in an <iframe> inside `container`, with a centered
 * spinner overlay that clears when the render page signals it has painted the
 * first slide (or errored). The iframe's own `load` event is too early — it
 * fires before fonts load and content is fetched — so we listen for the
 * postMessage the render route sends instead.
 *
 * @param {HTMLElement} container - a sized box; it is cleared and made the
 *   positioning context for the iframe + spinner.
 * @param {string} renderUrl - from buildRenderUrl()
 * @returns {{ iframe: HTMLIFrameElement, destroy: () => void }}
 */
export function mountRenderPreview(container, renderUrl) {
  prepareContainer(container);
  const iframe = createPreviewIframe();
  const spinner = createSpinnerOverlay();

  let fallbackTimer;
  let done = false;

  function finish() {
    if (done) return;
    done = true;
    window.removeEventListener("message", onMessage);
    clearTimeout(fallbackTimer);
    spinner.remove();
  }

  function onMessage(event) {
    if (isRenderMessage(event, iframe)) finish();
  }

  window.addEventListener("message", onMessage);
  fallbackTimer = setTimeout(finish, SPINNER_FALLBACK_MS);

  iframe.src = renderUrl;
  container.appendChild(iframe);
  container.appendChild(spinner);

  return {
    iframe,
    destroy() {
      finish();
      iframe.src = "about:blank";
      iframe.remove();
    },
  };
}

/**
 * Mount the render route ONCE in a long-lived <iframe> inside `container`, then
 * drive what it shows by postMessage. Unlike mountRenderPreview — which reloads
 * the whole renderer (parse/compile/execute the bundle + reload fonts/settings)
 * on every content change — this boots the renderer a single time and asks it
 * to re-render via show(); switching previews then costs only a fetch, not a
 * full bootstrap. The render page must be in service mode (?mode=render&service=1).
 *
 * @param {HTMLElement} container - a sized box; cleared and made the positioning
 *   context for the iframe + its (initially hidden) spinner overlay.
 * @param {object} [opts]
 * @param {"org"|"global"} [opts.fontScope] - which font set the renderer loads
 *   at boot. Global templates use the global static-manifest fonts (not the
 *   org's custom fonts), selected via special_save exactly as the editor does;
 *   fonts are loaded once at boot, so this must be set before the first show().
 * @returns {{
 *   iframe: HTMLIFrameElement,
 *   show: (content: object) => void,
 *   stop: () => void,
 *   destroy: () => void,
 * }} show(content) renders a descriptor ({type,id,versionId,scope,branchId});
 *   stop() halts playback (call when the preview is hidden); destroy() removes it.
 */
export function mountPersistentRenderPreview(container, { fontScope } = {}) {
  prepareContainer(container);
  const iframe = createPreviewIframe();
  // Hidden until a show() is in flight; re-shown per switch (mountRenderPreview's
  // spinner instead clears once, for the iframe's single load).
  const spinner = createSpinnerOverlay();
  spinner.style.display = "none";

  let gen = 0; // bumped on every show(); echoed by the iframe in its "ready"
  let readyForData = false;
  let pendingContent = null; // a show() that landed before the iframe booted
  let fallbackTimer;

  function showSpinner() {
    spinner.style.display = "flex";
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(hideSpinner, SPINNER_FALLBACK_MS);
  }
  function hideSpinner() {
    spinner.style.display = "none";
    clearTimeout(fallbackTimer);
  }

  function postToFrame(message) {
    iframe.contentWindow?.postMessage(
      { source: "openstream-render-host", ...message },
      window.location.origin,
    );
  }

  function onMessage(event) {
    if (!isRenderMessage(event, iframe)) return;
    if (event.data.status === "ready-for-data") {
      readyForData = true;
      if (pendingContent) {
        const content = pendingContent;
        pendingContent = null;
        postToFrame({ type: "show", gen, content });
      }
      return;
    }
    // "ready"/"error": clear the spinner only for the current generation, so a
    // late signal from a superseded switch can't unhide a newer one's spinner.
    if (event.data.gen === gen) hideSpinner();
  }

  window.addEventListener("message", onMessage);

  // Global templates render with the global static-manifest fonts; the render
  // route reads that scope from special_save (fontUtils.js), same as the editor.
  const serviceParams = "mode=render&service=1";
  const bootUrl =
    fontScope === "global"
      ? `/open-screen?${serviceParams}&special_save=true`
      : `/open-screen?${serviceParams}`;
  iframe.src = createUrl(bootUrl, true, true);
  container.appendChild(iframe);
  container.appendChild(spinner);

  return {
    iframe,
    show(content) {
      gen++;
      showSpinner();
      if (readyForData) {
        postToFrame({ type: "show", gen, content });
      } else {
        // Boot not finished — remember the latest request, flush on ready-for-data.
        pendingContent = content;
      }
    },
    stop() {
      pendingContent = null; // cancel a not-yet-flushed show (closed before boot)
      hideSpinner();
      postToFrame({ type: "stop" });
    },
    destroy() {
      window.removeEventListener("message", onMessage);
      clearTimeout(fallbackTimer);
      iframe.src = "about:blank";
      iframe.remove();
    },
  };
}

// Lazily-created singleton popover + its persistent render iframe.
let previewPopoverHandle = null;

/**
 * Show the render-route preview in a top-layer popover (Popover API). The
 * popover element and its persistent render iframe are created once and reused:
 * opening just brings it to the top layer and posts the new content; closing
 * (button, Esc, or click-outside) stops playback so the hidden iframe isn't
 * advancing slides / playing video in the background. Replaces the old
 * Bootstrap-modal preview, which re-bootstrapped the renderer on every open.
 *
 * @param {object} content - descriptor for the render route (see show()).
 * @param {string} [title]
 */
export function openRenderPreviewPopover(content, title) {
  const { popover, titleEl, preview } = getRenderPreviewPopover();
  titleEl.textContent = title || gettext("Preview");
  popover.showPopover();
  preview.show(content);
}

/**
 * Create the popover and start its render iframe booting in the background
 * (hidden), without showing it — so the renderer is ready (or warming) by the
 * time the user opens a preview, making the first open feel instant too.
 * Idempotent. Call on a signal that a preview is likely soon (e.g. the
 * version-history panel being opened).
 */
export function prewarmRenderPreviewPopover() {
  getRenderPreviewPopover();
}

function getRenderPreviewPopover() {
  if (previewPopoverHandle) return previewPopoverHandle;

  const popover = document.createElement("div");
  popover.id = "renderPreviewPopover";
  // "auto" gives light-dismiss (Esc + click outside) and top-layer stacking.
  popover.setAttribute("popover", "auto");
  popover.style.cssText =
    "position:fixed;inset:0;margin:auto;width:min(92vw, calc(88vh * 16 / 9));" +
    "max-width:92vw;border:0;padding:0;background:transparent;overflow:visible;";
  popover.innerHTML = `
    <div style="display:flex;flex-direction:column;background:#1e1e1e;border-radius:.5rem;overflow:hidden;box-shadow:0 1rem 3rem rgba(0,0,0,.5);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.5rem .25rem .5rem .75rem;color:#fff;">
        <h5 class="render-preview-title" style="margin:0;font-size:1rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></h5>
        <button type="button" class="btn-close btn-close-white flex-shrink-0" aria-label="${gettext(
          "Close",
        )}"></button>
      </div>
      <div class="render-preview-stage" style="position:relative;width:100%;aspect-ratio:16/9;background:#000;"></div>
    </div>`;

  // Dim the page behind the popover's top layer.
  if (!document.getElementById("renderPreviewPopoverStyle")) {
    const style = document.createElement("style");
    style.id = "renderPreviewPopoverStyle";
    style.textContent =
      "#renderPreviewPopover::backdrop{background:rgba(0,0,0,.5);}";
    document.head.appendChild(style);
  }

  document.body.appendChild(popover);

  const titleEl = popover.querySelector(".render-preview-title");
  const stage = popover.querySelector(".render-preview-stage");
  const preview = mountPersistentRenderPreview(stage);

  popover
    .querySelector(".btn-close")
    .addEventListener("click", () => popover.hidePopover());

  // Stop playback whenever the popover closes (button, Esc, click-outside) so
  // the hidden iframe doesn't keep advancing slides / playing video.
  popover.addEventListener("toggle", (event) => {
    if (event.newState === "closed") preview.stop();
  });

  previewPopoverHandle = { popover, titleEl, preview };
  return previewPopoverHandle;
}
