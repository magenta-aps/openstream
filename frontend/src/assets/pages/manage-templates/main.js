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
  createUrl,
  genericFetch,
  initOrgUrlRouting,
  initSignOutButton,
  makeActiveInNav,
  parentOrgID,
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
  if (scope === "suborg") {
    // The suborg endpoint also returns the global parents; list only the
    // suborg's own templates (same filter the editor used).
    templates = templates.filter((t) => t.suborganisation !== null);
  }
  allTemplates = templates;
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

  templates.forEach((t) => {
    const row = tableBody.insertRow();

    const nameCell = row.insertCell();
    const nameLink = document.createElement("a");
    nameLink.className = "text-decoration-none text-reset";
    nameLink.href = editorUrlFor(t.id);
    nameLink.innerHTML = autoHyphenate(t.name);
    nameCell.appendChild(nameLink);

    if (scope !== "global") {
      const catCell = row.insertCell();
      catCell.textContent = t.category?.name || gettext("(None)");

      const tagsCell = row.insertCell();
      tagsCell.textContent = displayTagsFirst3(t.tags);
    }

    const aspectCell = row.insertCell();
    aspectCell.textContent = t.aspect_ratio || DEFAULT_ASPECT_RATIO;

    const actionsCell = row.insertCell();
    const openBtn = document.createElement("a");
    openBtn.className = "btn btn-primary btn-sm me-2 px-3";
    openBtn.textContent = gettext("Open");
    openBtn.href = editorUrlFor(t.id);
    actionsCell.appendChild(openBtn);

    const duplicateBtn = document.createElement("button");
    duplicateBtn.className = "btn btn-secondary btn-sm me-2";
    duplicateBtn.innerHTML = `<i class="material-symbols-outlined">file_copy</i> ${gettext("Duplicate")}`;
    duplicateBtn.addEventListener("click", () => duplicateTemplate(t));
    actionsCell.appendChild(duplicateBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn btn-secondary btn-sm";
    deleteBtn.innerHTML = `<i class="material-symbols-outlined" style="color: var(--error-red)">delete</i> ${gettext(
      "Delete",
    )}`;
    deleteBtn.addEventListener("click", () => openDeleteTemplateModal(t));
    actionsCell.appendChild(deleteBtn);
  });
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
    document
      .getElementById("createTemplateParentWrapper")
      ?.classList.remove("d-none");
    document
      .getElementById("createTemplateAspectWrapper")
      ?.classList.add("d-none");
  }
}

async function populateParentTemplateOptions() {
  const parentSelect = document.getElementById("createTemplateParent");
  if (!parentSelect) return;
  // Suborg templates are instantiated from the ORGANISATION's templates
  // ("global" from the suborg's perspective) — not from GlobalSlideTemplate,
  // which only super-admins may list.
  const parentTemplates =
    (await genericFetch(
      `${BASE_URL}/api/slide-templates/?organisation_id=${parentOrgID}`,
    )) || [];
  parentSelect.innerHTML = "";
  parentTemplates.forEach((t) => {
    const option = document.createElement("option");
    option.value = t.id;
    option.textContent = t.name;
    parentSelect.appendChild(option);
  });
  if (parentTemplates.length === 0) {
    showToast(
      gettext("No global templates available to create from."),
      "Warning",
    );
  }
}

document
  .getElementById("create-template-button")
  ?.addEventListener("click", async () => {
    const form = document.getElementById("createTemplateForm");
    form?.reset();
    if (scope === "suborg") {
      try {
        await populateParentTemplateOptions();
      } catch (err) {
        console.error("Error loading global templates:", err);
        showToast(gettext("Error loading templates: ") + err.message, "Error");
        return;
      }
    }
    createModal?.show();
  });

document
  .getElementById("createTemplateForm")
  ?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("createTemplateName")?.value.trim();
    if (!name) return;

    try {
      let created;
      if (scope === "suborg") {
        const parentId = document.getElementById("createTemplateParent")?.value;
        if (!parentId) {
          showToast(gettext("Please select a global template."), "Warning");
          return;
        }
        created = await genericFetch(
          `${BASE_URL}/api/suborg-templates/`,
          "POST",
          {
            suborg_id: parseInt(suborgId, 10),
            parent_template_id: parseInt(parentId, 10),
            name,
          },
        );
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
                payload,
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
  // Suborg admins only get the templates + documentation links.
  document.querySelectorAll(".navbar-nav .nav-link").forEach((link) => {
    const href = link.getAttribute("href") || "";
    if (!href.includes("manage-templates") && !href.includes("documentation")) {
      link.parentElement.style.display = "none";
    }
  });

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

  populateCreateModalOptions();
  setupSearchAndSortListeners();
  updateSortIndicators();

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
