// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * SubOrganisation Template Data Manager
 *
 * Handles template settings lock hierarchy:
 * 1. Global template locks (preventSettingsChanges) are enforced in suborg templates
 *    - Suborg admins cannot modify or unlock these settings
 *    - Elements with parent locks are marked with `lockedFromParent` flag
 *
 * 2. Suborg template locks (preventSettingsChanges) are enforced for branch users
 *    - Suborg admins can add additional locks on non-parent-locked elements
 *    - Branch users respect both parent and suborg locks
 */

import { store } from "./slideStore.js";
import { scaleAllSlides } from "./renderSlide.js";
import { showToast } from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { registerTemplateRefreshHandler } from "./templateRefreshRegistry.js";
import {
  populateStoreFromTemplates,
  templateApiRequest,
} from "./templateDataManager.js";

let suborgId = null;

/**
 * Check if a 'suborg_templates' branch exists for the suborg, create it if not
 * Returns the branch ID to use for media operations
 */
export async function ensureSuborgTemplatesBranch(suborgIdToUse) {
  try {
    // First, fetch all branches for the suborg to check if 'suborg_templates' exists
    const branches = await templateApiRequest(
      `${BASE_URL}/api/branches/?suborg_id=${suborgIdToUse}`,
      { errorPrefix: "Failed to fetch branches" },
    );

    // Check if 'suborg_templates' branch already exists
    const existingBranch = branches.find(
      (branch) => branch.name.toLowerCase() === "suborg_templates",
    );

    if (existingBranch) {
      return existingBranch.id;
    }

    // If not found, create the branch
    const newBranch = await templateApiRequest(`${BASE_URL}/api/branches/`, {
      method: "POST",
      body: {
        name: "suborg_templates",
        suborg_id: suborgIdToUse,
      },
      errorPrefix: "Failed to create branch",
    });
    return newBranch.id;
  } catch (err) {
    console.error("Error ensuring suborg_templates branch:", err);
    throw err;
  }
}

// Allow templateDataManager.js to refresh the suborg template list after
// duplicate/delete without importing this module (avoids a circular import).
registerTemplateRefreshHandler(
  "suborg",
  (suborgIdToUse, templateIdToPreserve) =>
    fetchAllSuborgTemplatesAndPopulateStore(
      suborgIdToUse,
      templateIdToPreserve,
    ),
);

/**
 * Fetch all templates available for a suborg (global + suborg-specific)
 */
export async function fetchAllSuborgTemplatesAndPopulateStore(
  suborgIdToUse,
  templateIdToPreserve = null,
) {
  if (!suborgIdToUse) {
    showToast(
      gettext("SubOrganisation ID is missing. Cannot fetch templates."),
      "Error",
    );
    console.error("fetchAllSuborgTemplates: SubOrganisation ID is missing.");
    return false;
  }

  try {
    const fetchedTemplates = await templateApiRequest(
      `${BASE_URL}/api/suborg-templates/?suborg_id=${suborgIdToUse}`,
      { errorPrefix: "Failed to load templates" },
    );

    // Filter to only show suborg-specific templates (not global ones)
    const suborgOnlyTemplates = (fetchedTemplates || []).filter(
      (t) => t.suborganisation !== null,
    );

    await populateStoreFromTemplates({
      templates: suborgOnlyTemplates,
      templateIdToPreserve,
      transformSlideObject: (slideObject, template) => {
        slideObject.isSuborgTemplate = true; // Always true since we filtered
        slideObject.isGlobalTemplate = false; // Always false since we filtered
        slideObject.parentTemplate = template.parent_template;
        slideObject.organisationId = template.organisation
          ? template.organisation.id
          : null;
        slideObject.suborganisationId = template.suborganisation
          ? template.suborganisation.id
          : null;

        // Mark elements that have settings locked from parent global template
        if (template.parent_template) {
          slideObject.elements.forEach((element) => {
            if (element.preventSettingsChanges) {
              element.lockedFromParent = true;
            }
          });
        }
      },
    });

    if (store.slides.length === 0) {
      console.warn(
        gettext(
          "No suborganisation-specific templates found. Create one using 'Create Template from Global' button.",
        ),
      );
      scaleAllSlides();
    }
    return true;
  } catch (err) {
    console.error("Error loading suborg templates:", err);
    showToast(gettext("Error loading templates: ") + err.message, "Error");
    return false;
  }
}

/**
 * Initialize the suborg template editor
 */
export async function initSuborgTemplateEditor(suborgIdToUse) {
  suborgId = suborgIdToUse;
  store.editorMode = "suborg_templates";
  store.globalTemplateContext = false;
  const templateEditorLink = document.querySelector(
    'a[href="/manage-templates?mode=template_editor"]',
  );
  templateEditorLink.href = "/manage-templates?mode=suborg_templates";
  try {
    // Ensure 'suborg_templates' branch exists and get its ID
    const suborgTemplatesBranchId = await ensureSuborgTemplatesBranch(suborgId);

    // Set the selectedBranchID in localStorage so media operations work
    localStorage.setItem("selectedBranchID", suborgTemplatesBranchId);

    const success = await fetchAllSuborgTemplatesAndPopulateStore(suborgId);
    if (!success) {
      console.error(gettext("Failed to fetch and populate suborg templates."));
      return;
    }

    // Set page title
    const pageTitle = document.getElementById("contentEngineTitle");
    if (pageTitle) {
      pageTitle.textContent = gettext("Suborganisation Templates");
    }
  } catch (err) {
    console.error(gettext("Error initializing suborg template editor:"), err);
    showToast(
      gettext("Error setting up template editor: ") + err.message,
      "Error",
    );
  }
}
