// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { loadSlide, scaleAllSlides } from "./renderSlide.js";
import { renderHooks } from "./renderHooks.js";
import {
  showToast,
  token,
  parentOrgID,
  selectedSubOrgID,
} from "../../../../utils/utils.js";
import { showSavingStatus } from "./slideshowDataManager.js"; // Assuming this can be reused
import {
  subscribeToPersistedStateChanges,
  suspendPersistedStateNotifications,
} from "./persistedStateObserver.js";
import { setResolutionFromAspectRatio } from "./resolutionController.js";
import { BASE_URL, COLLAB_ENABLED } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { DEFAULT_ASPECT_RATIO } from "../../../../utils/availableAspectRatios.js";
import { syncGridToCurrentSlide } from "../config/gridConfig.js";
import {
  refreshTemplateFilterOptions,
  updateTemplateSlideCount,
} from "./templateFilterControls.js";
import { registerFontsFromSlides } from "../utils/fontUtils.js";
import { getTemplateRefreshHandler } from "./templateRefreshRegistry.js";
import {
  isSingleTemplateMode,
  navigateToTemplate,
  navigateToTemplateList,
} from "./templateEditorNavigation.js";
import {
  SPECIAL_SAVE_ENABLED,
  resolveSingleSlideForSpecialSave,
} from "../utils/specialSaveUtils.js";
import { splitHtmlElementContent } from "../utils/htmlElementContent.js";

const TEMPLATE_AUTOSAVE_DEBOUNCE_MS = 1200;
let templateAutosaveTimer = null;
let templateAutosaveUnsubscribe = null;
let templatePendingSnapshot = null;
let templateLastSavedSnapshot = null;
let templateDirtySinceLastSave = false;
let templateSaveInFlight = false;

/**
 * Perform an authenticated JSON request against the template APIs and return
 * the parsed response body (or null for empty responses).
 */
export async function templateApiRequest(
  url,
  { method = "GET", body, errorPrefix = "Request failed" } = {},
) {
  const resp = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!resp.ok) {
    throw new Error(
      `${errorPrefix}. Status: ${resp.status} ${await resp.text()}`,
    );
  }

  if (resp.status === 204 || resp.status === 205) {
    return null;
  }
  const text = await resp.text();
  return text ? JSON.parse(text) : null;
}

/**
 * Resolve which template scope (org / suborg / global) the editor is working
 * in, based on the query string and the store's global template context.
 */
function getTemplateScopeFromQuery() {
  const queryParams = new URLSearchParams(window.location.search);
  return {
    isSuborgMode: queryParams.get("mode") === "suborg_templates",
    isGlobalMode:
      store.globalTemplateContext === true ||
      queryParams.get("template_scope") === "global",
    suborgId:
      queryParams.get("suborgId") ??
      queryParams.get("suborg_id") ??
      selectedSubOrgID ??
      "",
  };
}

export async function populateStoreFromTemplates({
  templates = [],
  templateIdToPreserve = null,
  transformSlideObject = () => {},
} = {}) {
  const resumePersistedNotifications = suspendPersistedStateNotifications();
  try {
    store.slides.length = 0;
    store.currentSlideIndex = -1;
    store.lastSlideIndex = null;

    templates.forEach((template) => {
      if (!template?.slide_data) {
        console.warn(
          `Template ID ${template?.id} ('${template?.name}') is missing slide_data. Skipping.`,
        );
        return;
      }

      const slideObject = JSON.parse(JSON.stringify(template.slide_data));
      slideObject.templateId = template.id;
      slideObject.templateOriginalName = template.name;
      slideObject.name = template.name;
      slideObject.aspect_ratio = template.aspect_ratio || DEFAULT_ASPECT_RATIO;
      slideObject.created_at = template.created_at;
      slideObject.updated_at = template.updated_at;

      const templateCategory = template.category || null;
      slideObject.categoryId =
        template.category_id || (templateCategory ? templateCategory.id : null);
      slideObject.categoryName = templateCategory
        ? templateCategory.name
        : null;

      const templateTags = Array.isArray(template.tags) ? template.tags : [];
      slideObject.tagIds = templateTags.map((tag) => tag.id);
      slideObject.tagNames = templateTags.map((tag) => tag.name || "");

      slideObject.preview_width = template.preview_width;
      slideObject.preview_height = template.preview_height;

      if (!slideObject.duration) slideObject.duration = 5;
      if (!Array.isArray(slideObject.elements)) slideObject.elements = [];
      if (!slideObject.undoStack) slideObject.undoStack = [];
      if (!slideObject.redoStack) slideObject.redoStack = [];
      if (typeof slideObject.activationEnabled === "undefined")
        slideObject.activationEnabled = false;
      if (typeof slideObject.activationDate === "undefined")
        slideObject.activationDate = null;
      if (typeof slideObject.deactivationDate === "undefined")
        slideObject.deactivationDate = null;

      slideObject.elements.forEach((element) => {
        if (element.id === undefined) {
          element.id = store.newElementId();
        } else if (element.id >= store.elementIdCounter) {
          store.elementIdCounter = element.id + 1;
        }

        if (typeof element.isLocked === "undefined") {
          element.isLocked = false;
        }

        splitHtmlElementContent(element);
      });

      transformSlideObject(slideObject, template);
      store.slides.push(slideObject);
    });
    updateTemplateSlideCount();

    await registerFontsFromSlides(store.slides);

    let targetSlideIndex = 0;
    if (templateIdToPreserve && store.slides.length > 0) {
      const foundIndex = store.slides.findIndex(
        (slide) => slide.templateId === templateIdToPreserve,
      );
      if (foundIndex !== -1) {
        targetSlideIndex = foundIndex;
      }
    }

    store.currentSlideIndex = store.slides.length > 0 ? targetSlideIndex : -1;
    renderHooks.updateSlideSelector();
    refreshTemplateFilterOptions();

    if (store.currentSlideIndex !== -1) {
      const currentTemplateSlide = store.slides[store.currentSlideIndex];
      const aspectRatio =
        currentTemplateSlide.aspect_ratio || DEFAULT_ASPECT_RATIO;
      setResolutionFromAspectRatio(aspectRatio, { syncGrid: true });

      if (!store.emulatedWidth || !store.emulatedHeight) {
        store.emulatedWidth = currentTemplateSlide.preview_width || 1920;
        store.emulatedHeight = currentTemplateSlide.preview_height || 1080;
        syncGridToCurrentSlide(currentTemplateSlide);
      }

      syncGridToCurrentSlide(currentTemplateSlide);
      loadSlide(currentTemplateSlide);
      scaleAllSlides();
      // Templates are only edited in the single-template editor; the
      // all-templates view is a read-only list and must never autosave.
      if (isSingleTemplateMode()) {
        initTemplateAutoSave();
      }
    }
  } finally {
    resumePersistedNotifications();
  }

  return true;
}

async function fetchAllOrgTemplatesAndPopulateStore(
  templateIdToPreserve = null,
) {
  if (!parentOrgID) {
    showToast(
      gettext("Organisation ID is missing. Cannot fetch templates."),
      "Error",
    );
    console.error("fetchAllOrgTemplates: Organisation ID is missing.");
    return false;
  }

  store.globalTemplateContext = false;

  try {
    const fetchedTemplates = await templateApiRequest(
      `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
      { errorPrefix: "Failed to load templates" },
    );
    await populateStoreFromTemplates({
      templates: fetchedTemplates,
      templateIdToPreserve,
      transformSlideObject: (slideObject) => {
        slideObject.isSuborgTemplate = false;
        slideObject.isGlobalTemplate = false;
      },
    });
    return true;
  } catch (err) {
    console.error("Error fetching and populating templates:", err);
    showToast(`Failed to load templates: ${err.message}`, "Error");
    store.slides.length = 0;
    store.currentSlideIndex = -1;
    renderHooks.updateSlideSelector();
    document.querySelector(".preview-slide").innerHTML =
      "<p class='text-center text-danger mt-5'>" +
      gettext("Error loading templates.") +
      "</p>";
    return false;
  }
}

/**
 * Strip all frontend-only keys from a slide object copy so it is safe to
 * send to the backend, and purge element-level frontend properties in place.
 */
async function buildSlideDataForSave(slideObject) {
  const FRONTEND_ONLY_KEYS = [
    "templateId",
    "templateOriginalName",
    "preview_width",
    "preview_height",
    "categoryId",
    "tagIds",
    "aspect_ratio",
    "isSuborgTemplate",
    "isGlobalTemplate",
    "organisationId",
    "suborganisationId",
    "parentTemplate",
  ];

  let slideData = { ...slideObject };
  FRONTEND_ONLY_KEYS.forEach((key) => delete slideData[key]);

  if (Array.isArray(slideData.elements)) {
    slideData.elements.forEach((element) => delete element.lockedFromParent);
  }

  if (SPECIAL_SAVE_ENABLED) {
    slideData = await resolveSingleSlideForSpecialSave(slideData);
  }

  return slideData;
}

/**
 * Resolve the template context flags (global vs suborg vs org), the effective
 * organisation ID, and the PATCH endpoint for the given slide object.
 */
function resolveTemplateSaveTarget(slideObject, templateId) {
  const isSuborgTemplate = slideObject.isSuborgTemplate === true;
  const isGlobalTemplateContext =
    store.globalTemplateContext === true ||
    slideObject.isGlobalTemplate === true;

  let orgId = null;
  if (!isGlobalTemplateContext) {
    orgId =
      isSuborgTemplate && slideObject.organisationId
        ? slideObject.organisationId
        : parentOrgID;
  }

  let apiEndpoint;
  if (isGlobalTemplateContext) {
    apiEndpoint = `${BASE_URL}/api/global-templates/${templateId}/`;
  } else if (isSuborgTemplate) {
    apiEndpoint = `${BASE_URL}/api/suborg-templates/${templateId}/`;
  } else {
    apiEndpoint = `${BASE_URL}/api/slide-templates/${templateId}/`;
  }

  return { isGlobalTemplateContext, orgId, apiEndpoint };
}

/**
 * Build the PATCH payload from context and slide data, then apply the server
 * response back onto the in-memory slide object.
 */
function buildSavePayload(
  slideObject,
  slideDataToSave,
  isGlobalTemplateContext,
  orgId,
) {
  const payload = {
    name: slideObject.name,
    slide_data: slideDataToSave,
    preview_width: store.emulatedWidth,
    preview_height: store.emulatedHeight,
    aspect_ratio: slideObject.aspect_ratio || DEFAULT_ASPECT_RATIO,
  };

  if (!isGlobalTemplateContext) {
    payload.organisation_id = orgId;
  } else {
    payload.thumbnail_url = slideObject.thumbnail_url || null;
  }

  return payload;
}

/**
 * Apply the fields returned by the server back onto the in-memory slide object.
 */
function applyServerResponseToSlide(
  slideObject,
  serverTemplate,
  isGlobalTemplateContext,
) {
  slideObject.templateOriginalName = serverTemplate.name;
  slideObject.preview_width = serverTemplate.preview_width;
  slideObject.preview_height = serverTemplate.preview_height;
  slideObject.aspect_ratio =
    serverTemplate.aspect_ratio || DEFAULT_ASPECT_RATIO;

  if (isGlobalTemplateContext) {
    slideObject.thumbnail_url = serverTemplate.thumbnail_url || null;
  }
}

async function saveCurrentTemplateData() {
  if (
    store.currentSlideIndex === -1 ||
    !store.slides[store.currentSlideIndex]
  ) {
    console.warn("saveCurrentTemplateData: No template selected or no data.");
    return Promise.reject("No template selected");
  }

  const currentSlideObject = store.slides[store.currentSlideIndex];
  const templateIdToSave = currentSlideObject.templateId;

  if (!templateIdToSave) {
    showToast(
      gettext("Error: Cannot save template. Original template ID is missing."),
      "Error",
    );
    console.error(
      "saveCurrentTemplateData: templateId missing on slide object",
      currentSlideObject,
    );
    return Promise.reject("Missing templateId");
  }

  const slideDataToSave = await buildSlideDataForSave(currentSlideObject);
  const { isGlobalTemplateContext, orgId, apiEndpoint } =
    resolveTemplateSaveTarget(currentSlideObject, templateIdToSave);
  const payload = buildSavePayload(
    currentSlideObject,
    slideDataToSave,
    isGlobalTemplateContext,
    orgId,
  );

  try {
    const updatedTemplateFromServer = await templateApiRequest(apiEndpoint, {
      method: "PATCH",
      body: payload,
      errorPrefix: "Save failed",
    });

    applyServerResponseToSlide(
      currentSlideObject,
      updatedTemplateFromServer,
      isGlobalTemplateContext,
    );

    return updatedTemplateFromServer;
  } catch (err) {
    console.error("Error saving template:", err);
    showToast(`Failed to save template: ${err.message}`, "Error");
    throw err;
  }
}

function initTemplateAutoSave() {
  stopTemplateAutoSave();

  // Collab mode owns persistence via the sidecar; never run the HTTP autosave
  // loop in parallel (one editing flow only).
  if (COLLAB_ENABLED) {
    return;
  }

  if (!canTemplateAutoSave()) {
    console.warn("Template auto-save not initialized - conditions not met");
    showSavingStatus("idle");
    return;
  }

  templateLastSavedSnapshot = captureCurrentTemplateSnapshot();
  templatePendingSnapshot = templateLastSavedSnapshot;
  templateDirtySinceLastSave = false;
  showSavingStatus("idle");

  templateAutosaveUnsubscribe = subscribeToPersistedStateChanges(() => {
    if (!canTemplateAutoSave()) {
      return;
    }
    scheduleTemplateAutoSave();
  });
}

function canTemplateAutoSave() {
  return (
    store.currentSlideIndex !== -1 &&
    (store.editorMode === "template_editor" ||
      store.editorMode === "suborg_templates") &&
    !!store.slides[store.currentSlideIndex]
  );
}

function captureCurrentTemplateSnapshot() {
  if (!canTemplateAutoSave()) {
    return null;
  }
  return JSON.stringify(store.slides[store.currentSlideIndex]);
}

function scheduleTemplateAutoSave() {
  const snapshot = captureCurrentTemplateSnapshot();
  if (!snapshot) {
    templateDirtySinceLastSave = false;
    return;
  }

  templatePendingSnapshot = snapshot;
  templateDirtySinceLastSave =
    templatePendingSnapshot !== templateLastSavedSnapshot;

  if (!templateDirtySinceLastSave) {
    return;
  }

  showSavingStatus("pending");

  if (templateSaveInFlight) {
    return;
  }

  if (templateAutosaveTimer) {
    clearTimeout(templateAutosaveTimer);
  }

  templateAutosaveTimer = window.setTimeout(() => {
    runTemplateAutoSave();
  }, TEMPLATE_AUTOSAVE_DEBOUNCE_MS);
}

async function runTemplateAutoSave() {
  if (!templateDirtySinceLastSave || !canTemplateAutoSave()) {
    return;
  }

  if (templateAutosaveTimer) {
    clearTimeout(templateAutosaveTimer);
    templateAutosaveTimer = null;
  }

  templateSaveInFlight = true;
  const snapshotToPersist = templatePendingSnapshot;
  showSavingStatus("saving");

  try {
    await saveCurrentTemplateData();
    templateLastSavedSnapshot = snapshotToPersist;
    templateDirtySinceLastSave =
      templatePendingSnapshot !== templateLastSavedSnapshot;
    showSavingStatus("success", { timestamp: new Date() });
  } catch (err) {
    templateDirtySinceLastSave = true;
    console.error("Template auto-save failed:", err);
    showSavingStatus("error", { message: err.message });
  } finally {
    templateSaveInFlight = false;
    if (templateDirtySinceLastSave) {
      scheduleTemplateAutoSave();
    }
  }
}

function stopTemplateAutoSave() {
  if (templateAutosaveTimer) {
    clearTimeout(templateAutosaveTimer);
    templateAutosaveTimer = null;
  }
  if (templateAutosaveUnsubscribe) {
    templateAutosaveUnsubscribe();
    templateAutosaveUnsubscribe = null;
  }
  templateSaveInFlight = false;
}

export async function initTemplateEditor() {
  store.editorMode = "template_editor";
  store.globalTemplateContext = false;

  const slideshowNameEl = document.getElementById("slideshow-name");
  if (slideshowNameEl)
    slideshowNameEl.textContent = gettext("Manage Templates");

  const addSlideButton = document.getElementById("add-slide-button");
  if (addSlideButton) addSlideButton.style.display = "none";

  const slideSelectorContainer = document.querySelector(
    ".slide-selector-container",
  );
  if (slideSelectorContainer) slideSelectorContainer.style.display = "block";

  await fetchAllOrgTemplatesAndPopulateStore(parentOrgID);
}

/**
 * Duplicate a suborg template via a two-step create-then-patch sequence that
 * first instantiates a fresh copy from the parent global template and then
 * overlays the customised slide data from the original suborg template.
 */
async function duplicateSuborgTemplate(templateId, suborgIdInt) {
  const originalTemplate = await templateApiRequest(
    `${BASE_URL}/api/suborg-templates/${templateId}/`,
    { errorPrefix: "Failed to fetch suborg template" },
  );

  if (!originalTemplate?.parent_template?.id) {
    showToast(
      gettext(
        "Cannot duplicate this template because the parent template reference is missing.",
      ),
      "Error",
    );
    return false;
  }

  // Step 1: create a fresh copy from the parent global template
  const createdTemplate = await templateApiRequest(
    `${BASE_URL}/api/suborg-templates/`,
    {
      method: "POST",
      body: {
        suborg_id: suborgIdInt,
        parent_template_id: originalTemplate.parent_template.id,
        name: gettext("Copy of ") + originalTemplate.name,
      },
      errorPrefix: "Failed to create duplicate template",
    },
  );

  // Step 2: apply the customised data from the original suborg template
  const patchPayload = {
    slide_data: originalTemplate.slide_data,
    preview_width: originalTemplate.preview_width,
    preview_height: originalTemplate.preview_height,
    aspect_ratio: originalTemplate.aspect_ratio || DEFAULT_ASPECT_RATIO,
  };

  if (originalTemplate.category?.id) {
    patchPayload.category_id = originalTemplate.category.id;
  }

  if (originalTemplate.tags && originalTemplate.tags.length > 0) {
    patchPayload.tag_ids = originalTemplate.tags.map((tag) => tag.id);
  }

  const duplicatedTemplate = await templateApiRequest(
    `${BASE_URL}/api/suborg-templates/${createdTemplate.id}/`,
    {
      method: "PATCH",
      body: patchPayload,
      errorPrefix: "Failed to update duplicated template",
    },
  );
  showToast(gettext("Template duplicated successfully."), "success");

  if (isSingleTemplateMode()) {
    navigateToTemplate(duplicatedTemplate.id);
  } else {
    await getTemplateRefreshHandler("suborg")?.(
      suborgIdInt,
      duplicatedTemplate.id,
    );
  }

  return duplicatedTemplate;
}

/**
 * Duplicate a global template by fetching it and POSTing a new copy.
 */
async function duplicateGlobalTemplate(templateId) {
  const originalTemplate = await templateApiRequest(
    `${BASE_URL}/api/global-templates/${templateId}/`,
    { errorPrefix: "Failed to fetch global template" },
  );

  const duplicatedTemplate = await templateApiRequest(
    `${BASE_URL}/api/global-templates/`,
    {
      method: "POST",
      body: {
        name: gettext("Copy of ") + originalTemplate.name,
        slide_data: originalTemplate.slide_data,
        preview_width: originalTemplate.preview_width,
        preview_height: originalTemplate.preview_height,
        aspect_ratio: originalTemplate.aspect_ratio || DEFAULT_ASPECT_RATIO,
        thumbnail_url: originalTemplate.thumbnail_url || null,
      },
      errorPrefix: "Failed to create duplicate template",
    },
  );
  showToast(gettext("Template duplicated successfully."), "success");
  if (isSingleTemplateMode()) {
    navigateToTemplate(duplicatedTemplate.id);
  } else {
    await getTemplateRefreshHandler("global")?.(duplicatedTemplate.id);
  }
  return duplicatedTemplate;
}

/**
 * Duplicate an org-level template by fetching it and POSTing a new copy,
 * then refreshing the full org template list.
 */
async function duplicateOrgTemplate(templateId) {
  const originalTemplate = await templateApiRequest(
    `${BASE_URL}/api/slide-templates/${templateId}/`,
    { errorPrefix: "Failed to fetch template" },
  );

  const duplicatedTemplate = await templateApiRequest(
    `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
    {
      method: "POST",
      body: {
        name: gettext("Copy of ") + originalTemplate.name,
        slide_data: originalTemplate.slide_data,
        preview_width: originalTemplate.preview_width,
        preview_height: originalTemplate.preview_height,
        aspect_ratio: originalTemplate.aspect_ratio || DEFAULT_ASPECT_RATIO,
        category_id: originalTemplate.category_id,
        tags: originalTemplate.tags || [],
      },
      errorPrefix: "Failed to create duplicate template",
    },
  );
  showToast(gettext("Template duplicated successfully."), "success");
  if (isSingleTemplateMode()) {
    navigateToTemplate(duplicatedTemplate.id);
  } else {
    await fetchAllOrgTemplatesAndPopulateStore(duplicatedTemplate.id);
  }

  return duplicatedTemplate;
}

export async function duplicateTemplateOnBackend(templateId) {
  if (!templateId) {
    showToast(gettext("Cannot duplicate: Template ID is missing."), "Error");
    return false;
  }

  const {
    isSuborgMode,
    isGlobalMode,
    suborgId: suborgIdFromParams,
  } = getTemplateScopeFromQuery();
  const suborgIdInt = parseInt(suborgIdFromParams, 10);
  const hasValidSuborgId = !Number.isNaN(suborgIdInt);

  if (!isSuborgMode && !parentOrgID) {
    showToast(
      gettext("Organisation ID is missing. Cannot duplicate template."),
      "Error",
    );
    return false;
  }

  if (isSuborgMode && !hasValidSuborgId) {
    showToast(
      gettext("Suborganisation ID is missing. Cannot duplicate template."),
      "Error",
    );
    return false;
  }

  try {
    if (isSuborgMode && hasValidSuborgId) {
      return await duplicateSuborgTemplate(templateId, suborgIdInt);
    }

    if (isGlobalMode) {
      return await duplicateGlobalTemplate(templateId);
    }

    // Org template duplication fallback
    return await duplicateOrgTemplate(templateId);
  } catch (err) {
    console.error("Error duplicating template:", err);
    showToast(`Failed to duplicate template: ${err.message}`, "Error");
    return false;
  }
}

export async function deleteTemplateOnBackend(templateId) {
  if (!templateId) {
    showToast(gettext("Cannot delete: Template ID is missing."), "Error");
    return false;
  }

  const { isSuborgMode, isGlobalMode, suborgId } = getTemplateScopeFromQuery();

  try {
    // Use appropriate endpoint based on mode
    const endpoint = isGlobalMode
      ? `${BASE_URL}/api/global-templates/${templateId}/`
      : isSuborgMode
        ? `${BASE_URL}/api/suborg-templates/${templateId}/`
        : `${BASE_URL}/api/slide-templates/${templateId}/`;

    await templateApiRequest(endpoint, {
      method: "DELETE",
      errorPrefix: "Failed to delete template",
    });
    showToast(gettext("Template deleted successfully."), "success");

    // The open template no longer exists; go back to the template list.
    if (isSingleTemplateMode()) {
      navigateToTemplateList();
      return true;
    }

    // Refresh the appropriate template list
    if (isGlobalMode) {
      await getTemplateRefreshHandler("global")?.();
    } else if (isSuborgMode && suborgId) {
      // Refresh suborg templates; do not reapply a previously captured
      // resolution. The populate function will set resolution based on
      // the currently selected template (or defaults) when applicable.
      await getTemplateRefreshHandler("suborg")?.(suborgId);
    } else if (parentOrgID) {
      // Refresh org templates; do not reapply a previously captured
      // resolution. The populate function will set resolution based on
      // the currently selected template (or defaults) when applicable.
      await fetchAllOrgTemplatesAndPopulateStore();
    }
    return true;
  } catch (err) {
    console.error("Error deleting template:", err);
    showToast(`Failed to delete template: ${err.message}`, "Error");
    return false;
  }
}
