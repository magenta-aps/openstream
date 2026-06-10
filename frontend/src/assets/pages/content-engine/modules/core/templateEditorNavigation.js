// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Per-template URL navigation (Phase T2 of the template redesign).
//
// The template editors are addressed by query params on the current page URL
// (mode, template_scope, template_id, ...). These helpers derive the
// single-template and list URLs from the current location, so the
// org/suborg/branch path segments and any other query params (e.g.
// template_scope=global, special_save) are preserved as-is.
//
// Leaf module by design: it must stay import-free within the editor so that
// slideSelector.js, templateDataManager.js and main.js can all use it without
// creating import cycles.

function templateModeFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const isTemplateMode =
    mode === "template_editor" || mode === "suborg_templates";
  return { isTemplateMode, hasTemplateId: params.has("template_id") };
}

/** True when the editor shows the all-templates list (no template_id). */
export function isTemplateListMode() {
  const { isTemplateMode, hasTemplateId } = templateModeFromLocation();
  return isTemplateMode && !hasTemplateId;
}

/** True when the editor has ONE template open via a template_id URL. */
export function isSingleTemplateMode() {
  const { isTemplateMode, hasTemplateId } = templateModeFromLocation();
  return isTemplateMode && hasTemplateId;
}

function buildTemplateEditorUrl(templateId) {
  const url = new URL(window.location.href);
  url.searchParams.set("template_id", templateId);
  return url.pathname + url.search;
}

export function buildTemplateListUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("template_id");
  return url.pathname + url.search;
}

export function navigateToTemplate(templateId) {
  window.location.href = buildTemplateEditorUrl(templateId);
}

export function navigateToTemplateList() {
  window.location.href = buildTemplateListUrl();
}
