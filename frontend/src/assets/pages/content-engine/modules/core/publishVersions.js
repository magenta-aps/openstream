// Publish & versioning panel for the slideshow editor.
//
// The slideshow's `slideshow_data` is the live working copy the collab sidecar
// autosaves continuously. Screens, however, only render the *published*
// snapshot. This module drives the editor panel that:
//   - publishes the current working copy to the screens (POST .../publish/),
//   - lists previously published versions (GET .../versions/),
//   - restores a chosen version into the editor (GET .../versions/<id>/), which
//     replaces the working copy. The restore flows through the normal store ->
//     Y.Doc binding, so it propagates to other editors and persists like any
//     other edit. Restoring does NOT change which version is published until
//     the user publishes again.

import { initSidebarToggle } from "./sidebarUtils.js";
import { registerFontsFromSlides } from "../utils/fontUtils.js";
import { splitHtmlElementContent } from "../utils/htmlElementContent.js";
import { showConfirmModal } from "../modals/confirmModal.js";
import { flushCollabToDjango } from "./collab/collabFlush.js";
import { whenRenameSettled } from "./slideshowDataManager.js";
import {
  escapeHTML,
  selectedBranchID,
  showToast,
  token,
} from "../../../../utils/utils.js";
import {
  BASE_URL,
  createLiveReloadEventSource,
} from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import {
  openRenderPreviewPopover,
  prewarmRenderPreviewPopover,
} from "../utils/renderPreview.js";

let slideshowId = null;

const PUBLISH_SIDEBAR_SELECTOR = ".publish-sidebar";

// Live-reload channel so this panel reflects publishes made by other editors
// of the same slideshow. Without it the version list only reloads on mount, on
// expand, or after a local action, so a peer's publish stays hidden until a
// manual refresh.
let versionsSseConnection = null;
let versionsSseReconnectTimeout = null;

function versionsBaseUrl() {
  return `${BASE_URL}/api/manage_content/${slideshowId}`;
}

function authHeaders(extra = {}) {
  return { Authorization: `Bearer ${token}`, ...extra };
}

function formatTimestamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

async function fetchVersions() {
  const url = `${versionsBaseUrl()}/versions/?branch_id=${selectedBranchID}`;
  const resp = await fetch(url, { headers: authHeaders() });
  if (!resp.ok) {
    throw new Error(`${resp.status}: ${await resp.text()}`);
  }
  return resp.json();
}

function renderStatus(versions) {
  const statusEl = document.getElementById("publishStatus");
  const topStatusEl = document.getElementById("topPublishStatus");
  const current = versions.find((v) => v.is_current);

  if (!current) {
    if (statusEl) {
      statusEl.innerHTML = `<span class="text-warning d-inline-flex align-items-center gap-1"><i class="material-symbols-outlined fs-6">warning</i>${gettext(
        "Not published yet — screens show nothing until you publish.",
      )}</span>`;
    }
    if (topStatusEl) topStatusEl.innerHTML = "";
    return;
  }

  const timestamp = formatTimestamp(current.created_at);
  if (statusEl) {
    statusEl.innerHTML = "";
  }
  if (topStatusEl) {
    topStatusEl.innerHTML = `${gettext("Last published")}:<br>${timestamp}`;
  }
}

function renderVersionList(versions) {
  const listEl = document.getElementById("versionList");
  if (!listEl) return;
  listEl.innerHTML = "";

  if (!versions.length) {
    const empty = document.createElement("p");
    empty.className = "text-muted small";
    empty.textContent = gettext("No versions have been published yet.");
    listEl.appendChild(empty);
    return;
  }

  versions.forEach((version) => {
    const row = document.createElement("div");
    row.className =
      "version-row d-flex align-items-center justify-content-between gap-2 py-2 border-bottom";

    const info = document.createElement("div");
    info.className = "small";
    const liveBadge = version.is_current
      ? `<div class="mb-1"><span class="badge bg-success" style="font-size: 0.8rem;">${gettext("Live")}</span></div>`
      : "";
    const by = version.published_by
      ? `<div class="text-muted">${escapeHTML(version.published_by)}</div>`
      : "";
    info.innerHTML = `${liveBadge}<div class="fw-bold">${formatTimestamp(
      version.created_at,
    )}</div>${by}`;

    const actions = document.createElement("div");
    actions.className = "d-flex gap-2 flex-shrink-0 flex-column";

    const previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "btn btn-outline-secondary btn-sm";
    previewBtn.textContent = gettext("Preview");
    previewBtn.addEventListener("click", () =>
      openRenderPreviewPopover(
        {
          type: "slideshow",
          id: slideshowId,
          versionId: version.id,
          branchId: selectedBranchID,
        },
        `${gettext("Preview")} — ${formatTimestamp(version.created_at)}`,
      ),
    );

    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "btn btn-outline-secondary btn-sm";
    restoreBtn.textContent = gettext("Restore");
    restoreBtn.addEventListener("click", () => confirmRestore(version.id));

    actions.appendChild(previewBtn);
    actions.appendChild(restoreBtn);

    row.appendChild(info);
    row.appendChild(actions);
    listEl.appendChild(row);
  });
}

async function refreshPanel() {
  try {
    const versions = await fetchVersions();
    renderStatus(versions);
    renderVersionList(versions);
  } catch (err) {
    showToast(gettext("Failed to load versions: ") + err.message, "Error");
  }
}

async function publishNow() {
  const btn = document.getElementById("publishNowBtn");
  // The button is icon-only, so show progress by swapping the glyph (never the
  // button's textContent — that would drop the <i> element entirely).
  const icon = btn ? btn.querySelector("i") : null;
  const iconGlyph = icon ? icon.textContent : null;
  if (btn) btn.disabled = true;
  if (icon) icon.textContent = "hourglass_top";
  try {
    // Publishing snapshots what Django holds, which lags the canvas by the
    // local push debounce plus the sidecar's write-back debounce. Flush both
    // first, so the version we create contains the edits on screen. On failure
    // we abort rather than publish content we know may be stale.
    try {
      // A version snapshots `name` from the Django row too, and the title
      // rename is an un-awaited PATCH fired by the blur this very click
      // caused — so wait for it or the version can carry the old name.
      await whenRenameSettled();
      await flushCollabToDjango(slideshowId);
    } catch (err) {
      showToast(
        gettext(
          "Could not save your latest changes, so nothing was published: ",
        ) + err.message,
        "Error",
      );
      return;
    }

    const url = `${versionsBaseUrl()}/publish/?branch_id=${selectedBranchID}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
    });
    if (!resp.ok) {
      throw new Error(`${resp.status}: ${await resp.text()}`);
    }
    showToast(gettext("Slideshow published to screens."), "Success");
    await refreshPanel();
  } catch (err) {
    showToast(gettext("Failed to publish: ") + err.message, "Error");
  } finally {
    if (btn) btn.disabled = false;
    if (icon && iconGlyph !== null) icon.textContent = iconGlyph;
  }
}

function confirmRestore(versionId) {
  showConfirmModal(
    gettext(
      "Restoring this version will replace your current slideshow and any unpublished work will be lost. Continue?",
    ),
    () => restoreVersion(versionId),
  );
}

async function restoreVersion(versionId) {
  try {
    const url = `${versionsBaseUrl()}/versions/${versionId}/?branch_id=${selectedBranchID}`;
    const resp = await fetch(url, { headers: authHeaders() });
    if (!resp.ok) {
      throw new Error(`${resp.status}: ${await resp.text()}`);
    }
    const version = await resp.json();

    const slides =
      (version.slideshow_data && version.slideshow_data.slides) || [];

    // Mirror the editor load path: HTML elements store combined content that
    // must be split back into html/css/js fields, and any custom fonts the
    // slides use must be registered before they render.
    slides.forEach((slide) => {
      (slide.elements || []).forEach((element) =>
        splitHtmlElementContent(element),
      );
    });
    await registerFontsFromSlides(slides);

    // Replace the whole document through the collab binding (write to the Y.Doc
    // + apply back into the store). This is keyed by slide id and idempotent, so
    // it cleanly reverts instead of appending, and propagates to other editors.
    // Dynamically imported so this module (statically loaded by main.js, which
    // also serves the Yjs-free player path) doesn't pull Yjs into that bundle.
    const { replaceAllSlides } = await import("./collab/collabBinding.js");
    const replaced = replaceAllSlides(slides, {
      preview_width: version.preview_width,
      preview_height: version.preview_height,
    });
    if (!replaced) {
      throw new Error(gettext("Editor is not connected for collaboration."));
    }

    showToast(gettext("Version restored into the editor."), "Success");
    await refreshPanel();
  } catch (err) {
    showToast(gettext("Failed to restore version: ") + err.message, "Error");
  }
}

// Subscribe to the polling-server SSE stream and refresh the panel whenever a
// change to *this* slideshow is broadcast. A publish saves the slideshow's
// `published_version`, which the backend broadcasts as a `{model:"Slideshow",
// id:<pk>}` event. Autosaves of the working copy (including restores, which
// write slide content through the collab binding) are suppressed server-side,
// so this does not fire on every edit.
function initVersionsLiveReload() {
  if (versionsSseConnection) {
    versionsSseConnection.close();
    versionsSseConnection = null;
  }
  if (versionsSseReconnectTimeout) {
    clearTimeout(versionsSseReconnectTimeout);
    versionsSseReconnectTimeout = null;
  }

  const eventSource = createLiveReloadEventSource();
  versionsSseConnection = eventSource;

  eventSource.addEventListener("custom-event", (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    // The Slideshow signal identifies the object via `data.id` (the pk); it
    // does not send a separate slideshowId param.
    if (data.model === "Slideshow" && String(data.id) === String(slideshowId)) {
      refreshPanel();
    }
  });

  eventSource.addEventListener("error", () => {
    eventSource.close();
    versionsSseReconnectTimeout = setTimeout(() => {
      initVersionsLiveReload();
    }, 10000);
  });
}

/**
 * Wire up the publish/versions panel for a slideshow. Call once after the
 * collab editor has connected (slideshow edit mode only).
 */
export function initPublishVersions(id) {
  slideshowId = id;

  // Reveal the docked sidebar (hidden by default so it never appears in the
  // template editors).
  const sidebar = document.querySelector(PUBLISH_SIDEBAR_SELECTOR);
  if (sidebar) sidebar.classList.remove("d-none");

  // Collapse handle behaves like the layers / element panels. Refresh the
  // versions list each time the panel is expanded.
  initSidebarToggle("publish-sidebar-toggle-btn");
  const collapseBtn = sidebar?.querySelector(".sidebar-collapse-btn");
  if (collapseBtn) {
    collapseBtn.addEventListener("click", () => {
      if (!sidebar.classList.contains("collapsed")) {
        refreshPanel();
        // The panel just opened and a version preview may be moments away — boot
        // the preview renderer now (in the background) so opening it is instant.
        prewarmRenderPreviewPopover();
      }
    });
  }

  const publishNowBtn = document.getElementById("publishNowBtn");
  if (publishNowBtn) {
    publishNowBtn.addEventListener("click", publishNow);
  }

  // Populate the top-bar "Last published" status immediately (the sidebar list
  // otherwise only refreshes when the panel is expanded).
  refreshPanel();

  // Keep the panel in sync with publishes/restores from other editors.
  initVersionsLiveReload();
}
