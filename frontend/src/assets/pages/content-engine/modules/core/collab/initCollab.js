// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Orchestrates collaborative editing for one slideshow:
//   connect -> (server seeds from Django) -> apply the synced doc into the
//   store and render it -> start the two-way binding.
//
// The sidecar is REQUIRED for editing in collab mode; there is no fallback to
// the legacy HTTP autosave. If connect fails, this throws and the caller shows
// the editor load error.

import { connectCollab, connectCollabTemplate } from "./collabClient.js";
import { startBinding } from "./collabBinding.js";
import { initLocks } from "./collabLocks.js";
import { initCollabUndo } from "./collabUndo.js";
import { initConnectionStatus } from "./collabStatus.js";
import { materializeYDoc } from "./collabYjs.js";
import {
  applySlideshowData,
  setActiveSlideshowId,
} from "../slideshowDataManager.js";
import {
  populateStoreFromTemplates,
  templateApiRequest,
} from "../templateDataManager.js";
import { ensureSuborgTemplatesBranch } from "../suborgTemplateDataManager.js";
import { store } from "../slideStore.js";
import { parentOrgID } from "../../../../../utils/utils.js";
import { BASE_URL } from "../../../../../utils/constants.js";

// The collaborative doc carries slide content + name/aspect/preview, but the
// REST-owned template metadata (category, tags, thumbnail) is deliberately kept
// OUT of the synced doc (see LOCAL_ONLY_KEYS). Fetch it over REST so the "Edit
// Template Details" modal has it: otherwise the modal PATCHes category_id:null,
// tag_ids:[] (and thumbnail_url:null for global) and silently wipes them.
const TEMPLATE_METADATA_PATH = {
  global: "global-templates",
  suborg: "suborg-templates",
  org: "slide-templates",
};

async function fetchTemplateMetadata(scope, templateId) {
  const path = TEMPLATE_METADATA_PATH[scope] || TEMPLATE_METADATA_PATH.org;
  try {
    return await templateApiRequest(`${BASE_URL}/api/${path}/${templateId}/`, {
      errorPrefix: "Failed to load template metadata",
    });
  } catch (err) {
    // Non-fatal for editing slide content; warn and continue with empty values.
    console.warn("Failed to load template metadata for collab editor:", err);
    return null;
  }
}

// Wire the shared collab features (locks, undo, status, binding) onto a doc.
function attachCollabFeatures(ydoc, provider, awareness) {
  initLocks(awareness);
  initCollabUndo(ydoc);
  initConnectionStatus(provider);
  startBinding(ydoc);
}

export async function initCollabEditing(slideshowId) {
  const { ydoc, provider, awareness, timeline } =
    await connectCollab(slideshowId);

  const m = materializeYDoc(ydoc);
  timeline?.mark("materialized", `(${m.slides?.length ?? 0} slides)`);
  await applySlideshowData({
    mode: m.mode,
    name: m.name,
    preview_width: m.preview_width,
    preview_height: m.preview_height,
    slideshow_data: { slides: m.slides },
  });
  timeline?.mark("rendered");

  // Keep title-rename (HTTP PATCH of `name`) working without the autosave loop.
  setActiveSlideshowId(slideshowId);

  // The provider keeps the connection alive via its own socket/timers; the
  // binding's observers retain the doc for the lifetime of the editor page.
  attachCollabFeatures(ydoc, provider, awareness);
  timeline?.summary();
}

// Collaborative editing for a single template (org/global/suborg). One room
// per template = one row, mirroring the slideshow flow. Reuses the binding,
// locks, undo, presence and status unchanged.
export async function initCollabTemplateEditing({
  scope,
  templateId,
  suborgId,
}) {
  store.editorMode =
    scope === "suborg" ? "suborg_templates" : "template_editor";
  store.globalTemplateContext = scope === "global";

  if (scope === "suborg" && suborgId) {
    const branchId = await ensureSuborgTemplatesBranch(suborgId);
    localStorage.setItem("selectedBranchID", branchId);
  }

  // Fetch the REST-owned metadata alongside the connect so the round trip is
  // hidden behind the (slower) socket sync rather than adding to load latency.
  const [{ ydoc, provider, awareness, timeline }, metadata] = await Promise.all(
    [
      connectCollabTemplate(scope, templateId),
      fetchTemplateMetadata(scope, templateId),
    ],
  );

  // The doc holds the template's single slide; reconstruct a template-shaped
  // object so the existing template populate path renders it.
  const m = materializeYDoc(ydoc);
  timeline?.mark("materialized", `(${m.slides?.length ?? 0} slides)`);
  await populateStoreFromTemplates({
    templates: [
      {
        id: templateId,
        slide_data: m.slides[0] || {},
        name: m.name,
        aspect_ratio: m.aspect_ratio,
        preview_width: m.preview_width,
        preview_height: m.preview_height,
        // category/tags consumed natively by populateStoreFromTemplates.
        category: metadata?.category ?? null,
        tags: metadata?.tags ?? [],
      },
    ],
    templateIdToPreserve: templateId,
    transformSlideObject: (slideObject, t) => {
      slideObject.isGlobalTemplate = scope === "global";
      slideObject.isSuborgTemplate = scope === "suborg";
      // Only global templates carry a thumbnail; null otherwise is harmless.
      slideObject.thumbnail_url = metadata?.thumbnail_url ?? null;
      if (scope === "suborg") {
        slideObject.parentTemplate = t.parent_template;
        slideObject.organisationId = parentOrgID ?? null;
        slideObject.suborganisationId = suborgId ?? null;
      }
    },
  });
  timeline?.mark("rendered");

  attachCollabFeatures(ydoc, provider, awareness);
  timeline?.summary();
}
