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
import { populateStoreFromTemplates } from "../templateDataManager.js";
import { ensureSuborgTemplatesBranch } from "../suborgTemplateDataManager.js";
import { store } from "../slideStore.js";
import { parentOrgID } from "../../../../../utils/utils.js";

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

  const { ydoc, provider, awareness, timeline } = await connectCollabTemplate(
    scope,
    templateId,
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
      },
    ],
    templateIdToPreserve: templateId,
    transformSlideObject: (slideObject, t) => {
      slideObject.isGlobalTemplate = scope === "global";
      slideObject.isSuborgTemplate = scope === "suborg";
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
