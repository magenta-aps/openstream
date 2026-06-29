// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helpers for previewing slideshows, published versions and templates through
// the standalone render route (content-engine main.js, mode=render). The render
// page runs in an <iframe> so it renders with its own document/store and never
// interferes with the editor that embeds it.

import * as bootstrap from "bootstrap";
import { gettext } from "../../../../utils/locales.js";
import { parentOrgID } from "../../../../utils/utils.js";

/**
 * Build the same-origin URL for the render route.
 *
 * The path is org-prefixed (`/{org}/open-screen`) so the render page receives
 * org context (window.ORG_NAME). The font and slide-type APIs require it — the
 * same way the editor resolves them — and it's still a root-relative frontend
 * path (NOT the API BASE_URL), so it stays same-origin and shares the parent's
 * localStorage token. branch_id is still passed explicitly because the render
 * page has no branch/suborg segment in its URL.
 *
 * @param {object} opts
 * @param {"slideshow"|"template"} opts.type
 * @param {number|string} opts.id
 * @param {number|string} [opts.versionId] - render a published version (slideshow only)
 * @param {"org"|"suborg"|"global"} [opts.scope] - template source (template only)
 * @param {number|string} [opts.branchId] - required for slideshows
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
  // Org-prefix so window.ORG_NAME is populated on the render page (required by
  // the font + slide-type endpoints). Falls back to the bare org-less route.
  const prefix = parentOrgID ? `/${encodeURIComponent(parentOrgID)}` : "";
  return `${prefix}/open-screen?${params.toString()}`;
}

// Spinner has no useful signal until the render route paints, so don't leave it
// up forever if the iframe never reports back.
const SPINNER_FALLBACK_MS = 20000;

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
  container.innerHTML = "";
  if (getComputedStyle(container).position === "static") {
    container.style.position = "relative";
  }

  const iframe = document.createElement("iframe");
  iframe.title = gettext("Preview");
  iframe.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;";

  const spinner = document.createElement("div");
  spinner.style.cssText =
    "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000;";
  spinner.innerHTML = `<div class="spinner-border text-light" role="status"><span class="visually-hidden">${gettext(
    "Loading…",
  )}</span></div>`;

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
    if (event.origin !== window.location.origin) return;
    if (event.source !== iframe.contentWindow) return;
    if (event.data?.source !== "openstream-render") return;
    finish();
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
 * Open a shared modal that embeds the render route. The iframe is torn down on
 * close so any videos / live iframes inside stop running.
 *
 * @param {string} renderUrl - from buildRenderUrl()
 * @param {string} [title]
 */
export function openRenderPreviewModal(renderUrl, title) {
  let modalEl = document.getElementById("renderPreviewModal");
  if (!modalEl) {
    modalEl = document.createElement("div");
    modalEl.id = "renderPreviewModal";
    modalEl.className = "modal fade";
    modalEl.tabIndex = -1;
    modalEl.innerHTML = `
      <div class="modal-dialog modal-xl modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title"></h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${gettext(
              "Close",
            )}"></button>
          </div>
          <div class="modal-body p-0">
            <div class="render-preview-stage" style="position:relative;width:100%;aspect-ratio:16/9;background:#000;"></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modalEl);
  }

  modalEl.querySelector(".modal-title").textContent =
    title || gettext("Preview");

  const stage = modalEl.querySelector(".render-preview-stage");
  const handle = mountRenderPreview(stage, renderUrl);

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();

  modalEl.addEventListener("hidden.bs.modal", () => handle.destroy(), {
    once: true,
  });
}
