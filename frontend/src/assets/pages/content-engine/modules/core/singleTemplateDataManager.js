// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Single-template editor mode (Phase T1 of the template redesign).
//
// Loads ONE template by id+scope into the editor as a single slide, mirroring
// how the slideshow editor opens one slideshow. This is the foundation for
// per-template URLs/listing (T2) and per-template collab rooms (T3). The
// existing template autosave already persists store.slides[currentSlideIndex]
// by its templateId, so it works unchanged for a single template.
//
// Lives in its own module (imported only by main.js) to avoid an import cycle:
// it pulls from both templateDataManager and suborgTemplateDataManager, and
// neither imports this module back.

import { store } from "./slideStore.js";
import {
  populateStoreFromTemplates,
  templateApiRequest,
} from "./templateDataManager.js";
import { ensureSuborgTemplatesBranch } from "./suborgTemplateDataManager.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { parentOrgID } from "../../../../utils/utils.js";

// scope: "org" | "global" | "suborg"
function endpointFor(scope, templateId) {
  if (scope === "global")
    return `${BASE_URL}/api/global-templates/${templateId}/`;
  if (scope === "suborg")
    return `${BASE_URL}/api/suborg-templates/${templateId}/`;
  return `${BASE_URL}/api/slide-templates/${templateId}/`;
}

export async function loadSingleTemplate({ scope, templateId, suborgId }) {
  store.editorMode =
    scope === "suborg" ? "suborg_templates" : "template_editor";
  store.globalTemplateContext = scope === "global";

  // Suborg media operations need the suborg_templates branch in localStorage.
  if (scope === "suborg" && suborgId) {
    const branchId = await ensureSuborgTemplatesBranch(suborgId);
    localStorage.setItem("selectedBranchID", branchId);
  }

  const template = await templateApiRequest(endpointFor(scope, templateId), {
    errorPrefix: "Failed to load template",
  });

  await populateStoreFromTemplates({
    templates: [template],
    templateIdToPreserve: template.id,
    transformSlideObject: (slideObject, t) => {
      slideObject.isGlobalTemplate = scope === "global";
      slideObject.isSuborgTemplate = scope === "suborg";
      if (scope === "suborg") {
        slideObject.parentTemplate = t.parent_template;
        slideObject.organisationId = t.organisation?.id ?? parentOrgID ?? null;
        slideObject.suborganisationId =
          t.suborganisation?.id ?? suborgId ?? null;
      }
    },
  });

  return template;
}
