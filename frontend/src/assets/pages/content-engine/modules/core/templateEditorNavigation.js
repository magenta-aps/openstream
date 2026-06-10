// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Navigation between the template overview pages and the single-template
// editor.
//
// The overview lives on /manage-templates (org + suborg scopes) and
// /global-templates (global scope); the editor lives on /edit-template with
// mode/template_scope/template_id query params. URLs are derived from the
// current location by swapping the page slug (the last path segment), so the
// org/suborg/branch path prefix and any other query params (mode,
// template_scope, special_save, ...) are preserved as-is.
//
// Leaf module by design: it must stay import-free within the editor so that
// slideSelector.js, templateDataManager.js and main.js can all use it without
// creating import cycles.

const EDITOR_PAGE = "edit-template";

function withPageSlug(url, slug) {
  const segments = url.pathname.split("/").filter(Boolean);
  segments[segments.length ? segments.length - 1 : 0] = slug;
  url.pathname = `/${segments.join("/")}`;
  return url;
}

function listPageSlug() {
  const params = new URLSearchParams(window.location.search);
  return params.get("template_scope") === "global"
    ? "global-templates"
    : "manage-templates";
}

function buildTemplateEditorUrl(templateId) {
  const url = withPageSlug(new URL(window.location.href), EDITOR_PAGE);
  url.searchParams.set("template_id", templateId);
  return url.pathname + url.search;
}

export function buildTemplateListUrl() {
  const url = withPageSlug(new URL(window.location.href), listPageSlug());
  url.searchParams.delete("template_id");
  return url.pathname + url.search;
}

export function navigateToTemplate(templateId) {
  window.location.href = buildTemplateEditorUrl(templateId);
}

export function navigateToTemplateList() {
  window.location.href = buildTemplateListUrl();
}
