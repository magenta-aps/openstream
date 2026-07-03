// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Template overview page (org, suborg and global scopes) — the template
// counterpart of manage-content. Lists the templates of the current scope in
// a searchable table; rows open the single-template editor (/edit-template),
// where all editing (including collab) happens. The overview itself only
// creates, duplicates and deletes templates via the REST API.
//
// Scope comes from the URL:
//   /manage-templates                        -> org
//   /manage-templates?mode=suborg_templates  -> suborg (window.SUB_ORG)
//   /global-templates?template_scope=global  -> global

import * as bootstrap from "bootstrap";
import "./style.scss";
import {
  autoHyphenate,
  buildActionsMenu,
  createMiniSearchInstance,
  createUrl,
  genericFetch,
  getSelectedTagIds,
  initOrgUrlRouting,
  initSignOutButton,
  makeActiveInNav,
  parentOrgID,
  scrollRowIntoViewBelowHeader,
  searchItems,
  selectedSubOrgID,
  queryParams,
  showToast,
  updateNavbarBranchName,
  updateNavbarUsername,
} from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";
import { translateHTML, gettext } from "../../utils/locales";
import {
  DEFAULT_ASPECT_RATIO,
  DISPLAYABLE_ASPECT_RATIOS,
  getResolutionForAspectRatio,
} from "../../utils/availableAspectRatios";
import { initializeMultiSelectDropdown } from "../../utils/multiSelectDropdownUtils";
import { applySuborgSettingsNav } from "../../utils/suborgSettingsNav";
import {
  customTagsExtractField,
  buildTemplateSearchIndex,
  renderCategoryFilters,
  getSelectedCategoryFilterIds,
  renderTagsFilters,
  getSelectedTagFilters,
  templateMatchesTags,
  sortFilteredTemplates,
  renderTemplateTable,
  attachSortHandlers,
} from "../content-engine/modules/modals/unifiedModalHelpers";
import {
  buildRenderUrl,
  mountRenderPreview,
  mountPersistentRenderPreview,
} from "../content-engine/modules/utils/renderPreview";

const scope =
  queryParams.template_scope === "global"
    ? "global"
    : queryParams.mode === "suborg_templates"
      ? "suborg"
      : "org";

const suborgId = window.SUB_ORG || "";

let allTemplates = [];
let sortBy = "name";
let sortDir = "asc";
// In suborg scope, show only the suborg's own templates by default; the
// "show global" toggle additionally lists the org's read-only global templates.
let showGlobalTemplates = false;

// Category/tags are only available on org and suborg templates (SlideTemplate);
// GlobalSlideTemplate has no such fields, so they are skipped in global scope.
const supportsCategoriesTags = scope !== "global";
let categoriesList = [];
let tagsList = [];
const selectedCategoryIds = new Set();

// Parent-template browser state (suborg create modal): the global templates a
// new suborg template can be based on, with search / filter / preview.
let parentTemplates = [];
let filteredParentTemplates = [];
let selectedParentTemplate = null;
const parentSort = { column: null, order: "asc" };
let parentPreviewHandle = null;
let templatePreviewHandle = null;
// The template the preview panel is selected on, and the one currently loaded in
// the iframe — tracked so re-renders (search / sort / rename) keep the selection
// instead of snapping back to the first row, and don't needlessly reload.
let selectedTemplateId = null;
let previewedTemplateId = null;
// Set when an action (e.g. rename) may move the selected row under the current
// sort; consumed by the next render to scroll that row back into view.
let scrollToSelectedAfterRender = false;
const parentMiniSearcher = createMiniSearchInstance(
  ["name", "category", "tags"],
  { extractField: customTagsExtractField },
);

const tableBody = document.querySelector("#manage-templates-table tbody");
const emptyListAlert = document.getElementById("emptyListAlert");
const searchInput = document.getElementById("searchInput");

translateHTML();
updateNavbarUsername();
updateNavbarBranchName();
initSignOutButton();

makeActiveInNav(
  scope === "global"
    ? "/global-templates?mode=template_editor&template_scope=global"
    : scope === "suborg"
      ? "/manage-templates?mode=suborg_templates"
      : "/manage-templates?mode=template_editor",
);

// ---------------------------------------------------------------------------
// URLs and API endpoints
// ---------------------------------------------------------------------------

/**
 * Editor URL for one template: the /edit-template page with the scope params
 * carried over. Built with createUrl so it includes the org/suborg/branch
 * path prefix — required for plain window.location navigations (anchors that
 * are already org-prefixed are left alone by initOrgUrlRouting).
 */
function editorUrlFor(templateId) {
  const params = new URLSearchParams(window.location.search);
  params.set(
    "mode",
    scope === "suborg" ? "suborg_templates" : "template_editor",
  );
  if (scope === "global") {
    params.set("template_scope", "global");
    // Global templates always edit with global font scoping.
    params.set("special_save", "true");
  }
  params.set("template_id", templateId);
  return createUrl(
    `edit-template?${params.toString()}`,
    Boolean(window.SUB_ORG),
    Boolean(window.BRANCH),
  );
}

function listEndpoint() {
  if (scope === "global") {
    return `${BASE_URL}/api/global-templates/`;
  }
  if (scope === "suborg") {
    return `${BASE_URL}/api/suborg-templates/?suborg_id=${suborgId}`;
  }
  return `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`;
}

function templateEndpoint(templateId) {
  if (scope === "global") {
    return `${BASE_URL}/api/global-templates/${templateId}/`;
  }
  if (scope === "suborg") {
    return `${BASE_URL}/api/suborg-templates/${templateId}/`;
  }
  return `${BASE_URL}/api/slide-templates/${templateId}/`;
}

async function fetchAllTemplates() {
  let templates = (await genericFetch(listEndpoint())) || [];
  if (scope === "suborg" && !showGlobalTemplates) {
    // The suborg endpoint also returns the global parents; by default list only
    // the suborg's own templates. The "show global" toggle keeps them (rendered
    // read-only).
    templates = templates.filter((t) => t.suborganisation !== null);
  }
  allTemplates = templates;
}

// ---------------------------------------------------------------------------
// Categories and tags (org/suborg scopes only)
// ---------------------------------------------------------------------------

async function fetchCategoriesAndTags() {
  if (!supportsCategoriesTags) return;
  try {
    categoriesList =
      (await genericFetch(
        `${BASE_URL}/api/categories/?organisation_id=${parentOrgID}&domain=template${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
      )) || [];
    tagsList =
      (await genericFetch(
        `${BASE_URL}/api/tags/?organisation_id=${parentOrgID}&domain=template${selectedSubOrgID ? `&suborg_id=${selectedSubOrgID}` : ""}`,
      )) || [];
  } catch (err) {
    console.error("Error loading categories/tags:", err);
    categoriesList = [];
    tagsList = [];
  }
}

// In suborg scope, add a sidebar toggle to also list the org's global templates
// (rendered read-only). Off by default so the page shows only suborg templates.
function injectGlobalTemplatesToggle() {
  if (scope !== "suborg") return;
  const anchor = document.getElementById("categoriesFilterContainer");
  if (!anchor || document.getElementById("show-global-templates-toggle"))
    return;

  const wrap = document.createElement("div");
  wrap.className = "form-check mb-3";
  const toggle = document.createElement("input");
  toggle.className = "form-check-input";
  toggle.type = "checkbox";
  toggle.id = "show-global-templates-toggle";
  const label = document.createElement("label");
  label.className = "form-check-label";
  label.htmlFor = toggle.id;
  label.textContent = gettext("Show global templates");
  toggle.addEventListener("change", async () => {
    showGlobalTemplates = toggle.checked;
    await fetchAllTemplates();
    applySearchFilterSort();
  });
  wrap.appendChild(toggle);
  wrap.appendChild(label);
  anchor.insertAdjacentElement("beforebegin", wrap);
}

function renderSidebarFilters() {
  const container = document.getElementById("categoriesFilterContainer");
  if (!container || !supportsCategoriesTags) return;
  container.innerHTML = "";
  categoriesList.forEach((cat) => {
    const div = document.createElement("div");
    div.className = "form-check";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `categoryFilter_${cat.id}`;
    input.value = cat.id;
    input.checked = selectedCategoryIds.has(cat.id);
    input.addEventListener("change", () => {
      const val = parseInt(input.value, 10);
      if (input.checked) selectedCategoryIds.add(val);
      else selectedCategoryIds.delete(val);
      applySearchFilterSort();
    });

    const label = document.createElement("label");
    label.className = "form-check-label ms-1";
    label.htmlFor = input.id;
    label.textContent = cat.name;

    div.appendChild(input);
    div.appendChild(label);
    container.appendChild(div);
  });
}

// ---------------------------------------------------------------------------
// Table rendering, search and sort
// ---------------------------------------------------------------------------

function displayTagsFirst3(tags) {
  const names = (tags || []).map((tag) => tag.name).filter(Boolean);
  if (names.length === 0) {
    return gettext("(None)");
  }
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} +${names.length - 3}` : shown;
}

function templateSearchHaystack(t) {
  return [
    t.name,
    t.category?.name,
    ...(t.tags || []).map((tag) => tag.name),
    t.aspect_ratio,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function templateSortValue(t) {
  if (sortBy === "category") {
    return (t.category?.name || "").toLowerCase();
  }
  if (sortBy === "aspect") {
    return t.aspect_ratio || "";
  }
  return (t.name || "").toLowerCase();
}

function applySearchFilterSort() {
  const query = (searchInput?.value || "").trim().toLowerCase();
  let templates = allTemplates;
  if (query) {
    templates = templates.filter((t) =>
      templateSearchHaystack(t).includes(query),
    );
  }

  if (supportsCategoriesTags && selectedCategoryIds.size > 0) {
    templates = templates.filter((t) => {
      const catId = t.category?.id;
      return catId && selectedCategoryIds.has(catId);
    });
  }

  templates = [...templates].sort((a, b) => {
    const aVal = templateSortValue(a);
    const bVal = templateSortValue(b);
    const cmp = aVal.localeCompare(bVal, undefined, { numeric: true });
    return sortDir === "asc" ? cmp : -cmp;
  });

  renderTemplatesTable(templates);
}

function renderTemplatesTable(templates) {
  tableBody.innerHTML = "";
  if (!templates || templates.length === 0) {
    emptyListAlert.classList.remove("d-none");
    emptyListAlert.textContent =
      allTemplates.length > 0
        ? gettext("No matching templates found")
        : gettext(
            "No templates found. Use the 'Add Template' button to the left",
          );
    return;
  }
  emptyListAlert.classList.add("d-none");

  // Keep the previously-selected template previewed across re-renders; fall back
  // to the first row on initial load or when that template is no longer listed.
  const templateToPreview =
    templates.find((t) => t.id === selectedTemplateId) || templates[0];

  templates.forEach((t) => {
    // In suborg scope a template with no suborganisation is an inherited global
    // template, shown for reference only and not editable here.
    const isInheritedGlobal = scope === "suborg" && t.suborganisation === null;

    const row = tableBody.insertRow();

    // Clicking anywhere on the row previews it, except on the interactive
    // controls inside (links, action buttons, the inline edit icons), which
    // keep their own behaviour.
    row.style.cursor = "pointer";
    row.addEventListener("click", (e) => {
      if (e.target.closest("a, button, i")) return;
      renderTemplatePreviewPanel(t, row);
    });
    // Double-clicking the row opens the editor, same as the "Open" button.
    row.addEventListener("dblclick", (e) => {
      if (e.target.closest("a, button, i")) return;
      window.location.href = editorUrlFor(t.id);
    });

    if (t === templateToPreview) {
      renderTemplatePreviewPanel(t, row);
    }

    const nameCell = row.insertCell();
    const nameLink = document.createElement("a");
    nameLink.className = "text-decoration-none text-reset";
    nameLink.href = editorUrlFor(t.id);
    nameLink.innerHTML = autoHyphenate(t.name);
    nameCell.appendChild(nameLink);
    if (isInheritedGlobal) {
      const badge = document.createElement("span");
      badge.className = "badge bg-light text-secondary border ms-2";
      badge.textContent = gettext("Global");
      nameCell.appendChild(badge);
    } else {
      // Inherited globals are read-only, so only own templates get a rename icon.
      const editIcon = document.createElement("i");
      editIcon.className = "material-symbols-outlined ms-1";
      editIcon.style.cursor = "pointer";
      editIcon.title = gettext("Edit Name");
      editIcon.textContent = "edit";
      editIcon.addEventListener("click", () => renameTemplate(t.id, t.name));
      nameCell.appendChild(editIcon);
    }

    if (scope !== "global") {
      const catCell = row.insertCell();
      // Inherited globals show category/tags as plain text (no edit affordance).
      catCell.innerHTML = isInheritedGlobal
        ? `<span>${t.category?.name || gettext("(None)")}</span>`
        : `
        <span>${t.category?.name || gettext("(None)")}</span>
        <i class="material-symbols-outlined ms-1" style="cursor:pointer;"
           title="${gettext("Edit Category")}">edit</i>`;
      catCell
        .querySelector("i")
        ?.addEventListener("click", () => showCategoryModal(t.id, t.category));

      const tagsCell = row.insertCell();
      tagsCell.innerHTML = isInheritedGlobal
        ? `<span>${displayTagsFirst3(t.tags)}</span>`
        : `
        <span>${displayTagsFirst3(t.tags)}</span>
        <i class="material-symbols-outlined ms-1" style="cursor:pointer;"
           title="${gettext("Edit Tags")}">edit</i>`;
      tagsCell
        .querySelector("i")
        ?.addEventListener("click", () => showTagsModal(t.id, t.tags));
    }

    const aspectCell = row.insertCell();
    aspectCell.textContent = t.aspect_ratio || DEFAULT_ASPECT_RATIO;

    const actionsCell = row.insertCell();
    const openBtn = document.createElement("a");
    openBtn.className = "btn btn-primary btn-sm me-2 px-3";
    openBtn.innerHTML = `${gettext("Open")}`;
    openBtn.href = editorUrlFor(t.id);
    actionsCell.appendChild(openBtn);

    // The secondary actions live behind a kebab menu to keep the column narrow.
    const menuItems = [
      {
        icon: "visibility",
        label: gettext("Preview"),
        onClick: () => renderTemplatePreviewPanel(t, row),
      },
    ];
    // Inherited global templates are read-only: no duplicate/delete here.
    if (!isInheritedGlobal) {
      menuItems.push(
        {
          icon: "file_copy",
          label: gettext("Duplicate"),
          onClick: () => duplicateTemplate(t),
        },
        {
          icon: "delete",
          iconColor: "var(--error-red)",
          label: gettext("Delete"),
          onClick: () => openDeleteTemplateModal(t),
        },
      );
    }
    actionsCell.appendChild(buildActionsMenu(menuItems));
  });

  // After an action that may have re-sorted the selected row (e.g. rename),
  // bring it back into view.
  if (scrollToSelectedAfterRender) {
    scrollToSelectedAfterRender = false;
    const selectedRow = tableBody.querySelector("tr.template-selected");
    if (selectedRow) scrollRowIntoViewBelowHeader(selectedRow);
  }
}

function renderTemplatePreviewPanel(t, row) {
  selectedTemplateId = t.id;

  const namePreview = document.getElementById("templateNamePreview");
  const categoryPreview = document.getElementById("templateCategoryPreview");
  const tagsPreview = document.getElementById("templateTagsPreview");
  const aspectPreview = document.getElementById("templateAspectPreview");

  namePreview.textContent = t.name;
  categoryPreview.textContent = t.category?.name || gettext("(None)");
  tagsPreview.textContent = displayTagsFirst3(t.tags);
  aspectPreview.textContent = t.aspect_ratio || DEFAULT_ASPECT_RATIO;

  // Only re-render when the previewed template actually changes, so a re-render
  // that keeps the same selection (e.g. after a rename) doesn't flash the
  // spinner. The render iframe is mounted once (it boots the renderer a single
  // time); subsequent selections just postMessage the new content into it.
  if (previewedTemplateId !== t.id) {
    if (!templatePreviewHandle) {
      // Global templates use the global static-manifest fonts, not the org's
      // custom fonts; boot the render service in that font scope so previewed
      // text renders with the correct fonts (matches the editor's special_save).
      templatePreviewHandle = mountPersistentRenderPreview(
        document.getElementById("templatePreview"),
        { fontScope: scope === "global" ? "global" : "org" },
      );
    }
    templatePreviewHandle.show({ type: "template", scope, id: t.id });
    previewedTemplateId = t.id;
  }

  // Highlight the previewed row (clear any prior selection first).
  if (row) {
    tableBody
      .querySelectorAll("tr.template-selected")
      .forEach((r) => r.classList.remove("template-selected"));
    row.classList.add("template-selected");
  }
}

function handleSortClick(columnKey) {
  if (sortBy === columnKey) {
    sortDir = sortDir === "asc" ? "desc" : "asc";
  } else {
    sortBy = columnKey;
    sortDir = "asc";
  }
  updateSortIndicators();
  applySearchFilterSort();
}

function updateSortIndicators() {
  const indicators = {
    name: document.getElementById("sortIndicatorName"),
    category: document.getElementById("sortIndicatorCategory"),
    aspect: document.getElementById("sortIndicatorAspect"),
  };
  Object.entries(indicators).forEach(([key, el]) => {
    if (!el) return;
    el.textContent =
      key === sortBy
        ? sortDir === "asc"
          ? "arrow_upward"
          : "arrow_downward"
        : "";
  });
}

function setupSearchAndSortListeners() {
  searchInput?.addEventListener("input", applySearchFilterSort);
  document
    .getElementById("th-name")
    ?.addEventListener("click", () => handleSortClick("name"));
  document
    .getElementById("th-category")
    ?.addEventListener("click", () => handleSortClick("category"));
  document
    .getElementById("th-aspect")
    ?.addEventListener("click", () => handleSortClick("aspect"));
}

// ---------------------------------------------------------------------------
// Duplicate and delete
// ---------------------------------------------------------------------------

async function duplicateTemplate(t) {
  try {
    const original = await genericFetch(templateEndpoint(t.id));
    const copyName = `${gettext("Copy of ")}${original.name}`;

    if (scope === "suborg") {
      // Two-step: instantiate from the parent global template, then overlay
      // the customised slide data (mirrors the suborg template REST flow).
      if (!original.parent_template?.id) {
        showToast(
          gettext(
            "Cannot duplicate this template because the parent template reference is missing.",
          ),
          "Error",
        );
        return;
      }
      const created = await genericFetch(
        `${BASE_URL}/api/suborg-templates/`,
        "POST",
        {
          suborg_id: parseInt(suborgId, 10),
          parent_template_id: original.parent_template.id,
          name: copyName,
        },
      );
      await genericFetch(
        `${BASE_URL}/api/suborg-templates/${created.id}/`,
        "PATCH",
        {
          slide_data: original.slide_data,
          aspect_ratio: original.aspect_ratio || DEFAULT_ASPECT_RATIO,
          ...(original.category?.id && { category_id: original.category.id }),
          ...(original.tags?.length && {
            tag_ids: original.tags.map((tag) => tag.id),
          }),
        },
      );
    } else if (scope === "global") {
      await genericFetch(`${BASE_URL}/api/global-templates/`, "POST", {
        name: copyName,
        slide_data: original.slide_data,
        preview_width: original.preview_width,
        preview_height: original.preview_height,
        aspect_ratio: original.aspect_ratio || DEFAULT_ASPECT_RATIO,
        thumbnail_url: original.thumbnail_url || null,
      });
    } else {
      // GET returns nested read-only category/tags; the writable keys are
      // category_id/tag_ids. (SlideTemplate has no preview_* fields.)
      await genericFetch(
        `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
        "POST",
        {
          name: copyName,
          slide_data: original.slide_data,
          aspect_ratio: original.aspect_ratio || DEFAULT_ASPECT_RATIO,
          category_id: original.category?.id ?? null,
          tag_ids: (original.tags || []).map((tag) => tag.id),
        },
      );
    }

    showToast(gettext("Template duplicated successfully."), "Success");
    await fetchAllTemplates();
    applySearchFilterSort();
  } catch (err) {
    console.error("Error duplicating template:", err);
    showToast(
      `${gettext("Failed to duplicate template: ")}${err.message}`,
      "Error",
    );
  }
}

const deleteModalEl = document.getElementById("deleteTemplateModal");
const deleteModal = deleteModalEl ? new bootstrap.Modal(deleteModalEl) : null;
let templateToDelete = null;

function openDeleteTemplateModal(t) {
  templateToDelete = t;
  const nameEl = document.getElementById("templateToDeleteName");
  if (nameEl) {
    nameEl.textContent = t.name;
  }
  deleteModal?.show();
}

document
  .getElementById("confirmDeleteTemplateButton")
  ?.addEventListener("click", async () => {
    if (!templateToDelete) return;
    try {
      await genericFetch(templateEndpoint(templateToDelete.id), "DELETE");
      showToast(gettext("Template deleted successfully."), "Success");
      await fetchAllTemplates();
      applySearchFilterSort();
    } catch (err) {
      console.error("Error deleting template:", err);
      showToast(
        `${gettext("Failed to delete template: ")}${err.message}`,
        "Error",
      );
    } finally {
      templateToDelete = null;
      deleteModal?.hide();
    }
  });

// ---------------------------------------------------------------------------
// Edit category / tags (org and suborg scopes)
// ---------------------------------------------------------------------------

const categoryModalEl = document.getElementById("categoryModal");
const categoryModal = categoryModalEl
  ? new bootstrap.Modal(categoryModalEl)
  : null;
const categoryForm = document.getElementById("categoryForm");
const categorySelect = document.getElementById("categorySelect");

const tagsModalEl = document.getElementById("tagsModal");
const tagsModal = tagsModalEl ? new bootstrap.Modal(tagsModalEl) : null;
const tagsForm = document.getElementById("tagsForm");
const tagsCheckboxContainer = document.getElementById("tagsCheckboxContainer");

let editingTemplateId = null;
let editingTagIds = [];

async function patchTemplate(id, partialData) {
  try {
    await genericFetch(templateEndpoint(id), "PATCH", partialData);
    showToast(gettext("Template updated."), "Success");
    await fetchAllTemplates();
    applySearchFilterSort();
  } catch (err) {
    console.error("Error updating template:", err);
    showToast(gettext("Failed to update template: ") + err.message, "Error");
  }
}

const renameModalEl = document.getElementById("renameModal");
const renameModal = renameModalEl ? new bootstrap.Modal(renameModalEl) : null;
const renameForm = document.getElementById("renameForm");
const renameInput = document.getElementById("renameInput");

let renamingTemplateId = null;
let currentNameForRename = "";

function renameTemplate(id, currentName) {
  if (!renameModal || !renameInput) return;
  renamingTemplateId = id;
  currentNameForRename = currentName;
  renameInput.value = currentName;
  renameModal.show();
}

renameForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const newName = renameInput.value.trim();
  if (!newName || newName === currentNameForRename) {
    renameModal.hide();
    return;
  }
  // Select the renamed template so the re-render previews it and the scroll
  // below lands on it (renaming via the pencil doesn't otherwise select a row).
  selectedTemplateId = renamingTemplateId;
  scrollToSelectedAfterRender = true;
  patchTemplate(renamingTemplateId, { name: newName });
  renameModal.hide();
});

function showCategoryModal(templateId, categoryObj) {
  if (!categoryModal || !categorySelect) return;
  editingTemplateId = templateId;

  categorySelect.innerHTML = "";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = gettext("(No Category)");
  categorySelect.appendChild(noneOpt);

  categoriesList.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    categorySelect.appendChild(opt);
  });

  categorySelect.value = categoryObj ? String(categoryObj.id) : "";
  categoryModal.show();
}

function handleCategoryFormSubmit(e) {
  e.preventDefault();
  if (!editingTemplateId) return;
  const category_id = categorySelect.value
    ? parseInt(categorySelect.value, 10)
    : null;
  categoryModal?.hide();
  patchTemplate(editingTemplateId, { category_id });
}

function renderTagsCheckboxList() {
  if (!tagsCheckboxContainer) return;
  tagsCheckboxContainer.innerHTML = "";

  if (tagsList.length === 0) {
    tagsCheckboxContainer.classList.remove("border");
    tagsCheckboxContainer.insertAdjacentHTML(
      "beforeend",
      `<div class="alert alert-primary text-center mx-0" role="alert">${gettext(
        "No tags found",
      )}</div>`,
    );
    return;
  }
  tagsCheckboxContainer.classList.add("border");

  tagsList.forEach((tag) => {
    const div = document.createElement("div");
    div.className = "form-check mb-1";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "form-check-input";
    input.id = `templateTag_${tag.id}`;
    input.value = tag.id;
    input.checked = editingTagIds.includes(tag.id);
    input.addEventListener("change", () => {
      const val = parseInt(input.value, 10);
      if (input.checked) {
        if (!editingTagIds.includes(val)) editingTagIds.push(val);
      } else {
        editingTagIds = editingTagIds.filter((x) => x !== val);
      }
    });

    const label = document.createElement("label");
    label.className = "form-check-label ms-2";
    label.htmlFor = input.id;
    label.textContent = tag.name;

    div.appendChild(input);
    div.appendChild(label);
    tagsCheckboxContainer.appendChild(div);
  });
}

function showTagsModal(templateId, tagsArr) {
  if (!tagsModal) return;
  editingTemplateId = templateId;
  editingTagIds = (tagsArr || []).map((t) => t.id);
  renderTagsCheckboxList();
  tagsModal.show();
}

function handleTagsFormSubmit(e) {
  e.preventDefault();
  if (!editingTemplateId) return;
  tagsModal?.hide();
  patchTemplate(editingTemplateId, { tag_ids: editingTagIds });
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

function blankSlideData(name) {
  return {
    elements: [],
    redoStack: [],
    undoStack: [],
    backgroundColor: "#ffffff",
    name,
    duration: 5,
  };
}

const createModalEl = document.getElementById("createTemplateModal");
const createModal = createModalEl ? new bootstrap.Modal(createModalEl) : null;

function populateCreateModalOptions() {
  const aspectSelect = document.getElementById("createTemplateAspectRatio");
  if (aspectSelect) {
    aspectSelect.innerHTML = "";
    DISPLAYABLE_ASPECT_RATIOS.forEach((ratio) => {
      const option = document.createElement("option");
      option.value = ratio.value;
      option.textContent = ratio.label || ratio.value;
      if (ratio.value === DEFAULT_ASPECT_RATIO) {
        option.selected = true;
      }
      aspectSelect.appendChild(option);
    });
  }

  // Suborg templates are instantiated from a global parent template; the
  // aspect ratio comes from the parent.
  if (scope === "suborg") {
    // Reveal the base-template browser, its preview and the "New template"
    // heading; the aspect ratio is inherited from the parent, so it's hidden.
    document
      .getElementById("createTemplateBrowserPanel")
      ?.classList.remove("d-none");
    document
      .getElementById("createTemplatePreviewWrapper")
      ?.classList.remove("d-none");
    document.getElementById("newTemplateHeading")?.classList.remove("d-none");
    document
      .getElementById("createTemplateAspectWrapper")
      ?.classList.add("d-none");
    // The browser + preview needs a large modal (90vw x 90vh).
    createModalEl
      ?.querySelector(".modal-dialog")
      ?.classList.add("create-template-dialog-lg");
    setupParentTemplateBrowser();
    // Tear down the preview iframe whenever the modal closes.
    createModalEl?.addEventListener("hidden.bs.modal", clearParentSelection);
  }

  // Category/tags are not available for global templates.
  if (!supportsCategoriesTags) {
    document
      .getElementById("createTemplateCategoryTagsWrapper")
      ?.classList.add("d-none");
  } else {
    populateCreateCategoryOptions();
  }
}

function populateCreateCategoryOptions() {
  const catSelect = document.getElementById("createTemplateCategory");
  if (!catSelect) return;
  catSelect.innerHTML = "";
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "(" + gettext("Nothing selected") + ")";
  catSelect.appendChild(noneOpt);
  categoriesList.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    catSelect.appendChild(opt);
  });
}

// Wire the static parts of the parent-template browser once: the search box and
// the sortable column headers. Filter checkboxes and table rows are (re)built
// per modal open in loadParentTemplates().
function setupParentTemplateBrowser() {
  const searchEl = document.getElementById("parentTemplateSearch");
  if (searchEl) {
    searchEl.placeholder = gettext("Search templates...");
    searchEl.addEventListener("input", applyParentFilters);
  }
  attachSortHandlers(
    document,
    parentSort,
    (newSort) => {
      // Mutate in place so attachSortHandlers keeps reading the live sort state.
      parentSort.column = newSort.column;
      parentSort.order = newSort.order;
      renderParentTemplateTable();
    },
    "#parentTemplateTable th[data-sort]",
  );
}

// Fetch the global templates a suborg template can be based on and render the
// search index, category/tag filters and table. Suborg templates are
// instantiated from the ORGANISATION's templates ("global" from the suborg's
// perspective) — not from GlobalSlideTemplate, which only super-admins may list.
async function loadParentTemplates() {
  parentTemplates =
    (await genericFetch(
      `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
    )) || [];

  clearParentSelection();

  if (parentTemplates.length === 0) {
    showToast(
      gettext("No global templates available to create from."),
      "Warning",
    );
  }

  buildTemplateSearchIndex(parentMiniSearcher, parentTemplates);
  renderCategoryFilters(document, parentTemplates, {
    sidebarSelector: "#parentTemplateCategoryFilter",
    checkboxClass: "parent-category-filter",
    idPrefix: "parent-cat-",
    onChangeCallback: applyParentFilters,
  });
  renderTagsFilters(document, parentTemplates, {
    containerSelector: "#parentTemplateTagFilter",
    checkboxClass: "parent-tag-filter",
    idPrefix: "parent-tag-",
    onChangeCallback: applyParentFilters,
  });

  // Render the (unfiltered) list and reset the filter-button labels.
  applyParentFilters();
}

// Apply the search query + category/tag filters, refresh the filter-button
// counts, then re-render the table.
function applyParentFilters() {
  const query =
    document.getElementById("parentTemplateSearch")?.value.toLowerCase() || "";
  const searchResults = searchItems(query, parentTemplates, parentMiniSearcher);
  const selectedCats = getSelectedCategoryFilterIds(
    document,
    "parent-category-filter",
  );
  const selectedTags = getSelectedTagFilters(document, "parent-tag-filter");

  updateFilterButtonLabel("parentCategoryFilterBtn", selectedCats.length);
  updateFilterButtonLabel("parentTagFilterBtn", selectedTags.length);

  filteredParentTemplates = searchResults.filter(
    (t) =>
      (selectedCats.length === 0 || selectedCats.includes(t.category?.id)) &&
      templateMatchesTags(t, selectedTags),
  );
  renderParentTemplateTable();
}

// Show how many filters are active on a filter dropdown button, e.g.
// "Category" -> "Category (2)". The base label sits in a .parent-filter-label
// span so the dropdown caret is preserved.
function updateFilterButtonLabel(btnId, count) {
  const labelEl = document.querySelector(`#${btnId} .parent-filter-label`);
  if (!labelEl) return;
  const base = labelEl.dataset.baseLabel || labelEl.textContent.trim();
  labelEl.dataset.baseLabel = base;
  labelEl.textContent = count > 0 ? `${base} (${count})` : base;
}

function renderParentTemplateTable() {
  filteredParentTemplates = sortFilteredTemplates(
    filteredParentTemplates,
    parentSort,
  );
  renderTemplateTable(
    document,
    filteredParentTemplates,
    (template) => selectParentTemplate(template),
    {
      tableSelector: "#parentTemplateTable tbody",
      noResultsSelector: "#parentNoTemplates",
      noResultsMessage: gettext("No templates found."),
      showAspectRatio: true,
    },
  );
  // Keep the chosen row highlighted after a re-sort / re-filter.
  if (selectedParentTemplate) highlightParentRow(selectedParentTemplate.id);
}

// Select a parent template: highlight its row and show it in the iframe preview.
function selectParentTemplate(template) {
  selectedParentTemplate = template;
  highlightParentRow(template.id);

  if (parentPreviewHandle) parentPreviewHandle.destroy();
  parentPreviewHandle = mountRenderPreview(
    document.getElementById("parentTemplatePreview"),
    buildRenderUrl({ type: "template", scope: "org", id: template.id }),
  );
}

function highlightParentRow(id) {
  document
    .querySelectorAll("#parentTemplateTable tbody tr")
    .forEach((row) =>
      row.classList.toggle(
        "table-active",
        row.getAttribute("data-template-id") === String(id),
      ),
    );
}

function clearParentSelection() {
  selectedParentTemplate = null;
  if (parentPreviewHandle) {
    parentPreviewHandle.destroy();
    parentPreviewHandle = null;
  }
  const previewEl = document.getElementById("parentTemplatePreview");
  if (previewEl) previewEl.innerHTML = "";
}

document
  .getElementById("create-template-button")
  ?.addEventListener("click", async () => {
    const form = document.getElementById("createTemplateForm");
    form?.reset();
    if (scope === "suborg") {
      try {
        await loadParentTemplates();
      } catch (err) {
        console.error("Error loading global templates:", err);
        showToast(gettext("Error loading templates: ") + err.message, "Error");
        return;
      }
    }
    if (supportsCategoriesTags) {
      // Re-initialize the tags dropdown so its selection and label reset.
      initializeMultiSelectDropdown(
        tagsList,
        "tagsDropdownBtn",
        "tagsDropdownMenu",
      );
    }
    createModal?.show();
  });

document
  .getElementById("createTemplateForm")
  ?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("createTemplateName")?.value.trim();
    if (!name) return;

    // Category/tags chosen in the modal (org and suborg scopes only).
    let categoryId = null;
    let tagIds = [];
    if (supportsCategoriesTags) {
      const catValue = document.getElementById("createTemplateCategory")?.value;
      categoryId = catValue ? parseInt(catValue, 10) : null;
      tagIds = getSelectedTagIds();
    }

    try {
      let created;
      if (scope === "suborg") {
        if (!selectedParentTemplate) {
          showToast(gettext("Please select a global template."), "Warning");
          return;
        }
        created = await genericFetch(
          `${BASE_URL}/api/suborg-templates/`,
          "POST",
          {
            suborg_id: parseInt(suborgId, 10),
            parent_template_id: selectedParentTemplate.id,
            name,
          },
        );
        // The suborg create endpoint copies category/tags from the parent and
        // ignores any sent in the body, so apply the chosen ones via PATCH.
        if (categoryId !== null || tagIds.length > 0) {
          await genericFetch(
            `${BASE_URL}/api/suborg-templates/${created.id}/`,
            "PATCH",
            { category_id: categoryId, tag_ids: tagIds },
          );
        }
      } else {
        const aspectRatio =
          document.getElementById("createTemplateAspectRatio")?.value ||
          DEFAULT_ASPECT_RATIO;
        const resolution = getResolutionForAspectRatio(aspectRatio);
        const payload = {
          name,
          slide_data: blankSlideData(name),
          aspect_ratio: aspectRatio,
        };
        // Only GlobalSlideTemplate has preview_* fields; SlideTemplate
        // derives its resolution from aspect_ratio.
        created =
          scope === "global"
            ? await genericFetch(`${BASE_URL}/api/global-templates/`, "POST", {
                ...payload,
                preview_width: resolution?.width || 1920,
                preview_height: resolution?.height || 1080,
                thumbnail_url: null,
              })
            : await genericFetch(
                `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
                "POST",
                {
                  ...payload,
                  category_id: categoryId,
                  tag_ids: tagIds,
                },
              );
      }

      showToast(gettext("Template saved: ") + created.name, "Success");
      // Open the new template in its own editor right away.
      window.location.href = editorUrlFor(created.id);
    } catch (err) {
      console.error("Error creating template:", err);
      showToast(gettext("Error: ") + err.message, "Error");
    }
  });

// ---------------------------------------------------------------------------
// Suborg page chrome (mirrors the old suborg template editor entry)
// ---------------------------------------------------------------------------

async function initSuborgChrome() {
  // Show the shared suborg-settings navbar (Templates / Tags & Categories /
  // Media Files), with this page's link active.
  await applySuborgSettingsNav("templates");

  try {
    const suborgData = await genericFetch(
      `${BASE_URL}/api/suborganisations/${suborgId}/`,
    );
    const branchNameEl = document.getElementById("branch-name");
    if (branchNameEl) {
      branchNameEl.innerText = suborgData?.name || "SubOrg";
    }
  } catch (err) {
    console.error("Error fetching suborg data:", err);
  }
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function init() {
  if (scope === "global") {
    document
      .querySelectorAll(".js-org-only-column")
      .forEach((th) => th.classList.add("d-none"));
  }
  if (scope === "suborg") {
    if (!suborgId) {
      showToast(
        gettext(
          "SubOrganisation ID is missing. Cannot initialize suborg template editor.",
        ),
        "Error",
      );
      return;
    }
    await initSuborgChrome();
  }

  await fetchCategoriesAndTags();

  populateCreateModalOptions();
  setupSearchAndSortListeners();
  updateSortIndicators();

  renderSidebarFilters();
  injectGlobalTemplatesToggle();
  categoryForm?.addEventListener("submit", handleCategoryFormSubmit);
  tagsForm?.addEventListener("submit", handleTagsFormSubmit);

  try {
    await fetchAllTemplates();
  } catch (err) {
    console.error("Error loading templates:", err);
    showToast(gettext("Error loading templates: ") + err.message, "Error");
    allTemplates = [];
  }
  applySearchFilterSort();
  initOrgUrlRouting();
}

init();
