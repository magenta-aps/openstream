// Navigation between the template overview pages and the single-template
// editor.
//
// Both come in an org/suborg flavour that lives under a settings area and a global
// flavour that does not — global templates are org-less, so they are not settings:
//
//                 org / suborg                          global
//   overview      <area>/manage-templates               global-templates
//   editor        <area>/edit-template                  edit-global-template
//
// URLs are derived from the current location by swapping the page slug (the last
// path segment), so the org/suborg/branch path prefix, the settings-area segment
// that marks the scope, and any other query params (template_scope, special_save,
// ...) are all preserved as-is. Only the global pair changes the slug on its own,
// which is why both slug pickers below key off template_scope.
//
// Leaf module by design: it must stay import-free within the editor so that
// slideSelector.js, templateDataManager.js and main.js can all use it without
// creating import cycles.

function withPageSlug(url, slug) {
  const segments = url.pathname.split("/").filter(Boolean);
  segments[segments.length ? segments.length - 1 : 0] = slug;
  url.pathname = `/${segments.join("/")}`;
  return url;
}

function isGlobalScope() {
  const params = new URLSearchParams(window.location.search);
  return params.get("template_scope") === "global";
}

function listPageSlug() {
  return isGlobalScope() ? "global-templates" : "manage-templates";
}

function editorPageSlug() {
  return isGlobalScope() ? "edit-global-template" : "edit-template";
}

function buildTemplateEditorUrl(templateId) {
  const url = withPageSlug(new URL(window.location.href), editorPageSlug());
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
