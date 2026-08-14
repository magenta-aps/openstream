import { store } from "../core/slideStore.js";
import { getCurrentAspectRatio } from "../core/resolutionController.js";
import { buildRenderUrl, mountRenderPreview } from "../utils/renderPreview.js";
import {
  createMiniSearchInstance,
  searchItems,
  token,
  parentOrgID,
  selectedSubOrgID,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import * as bootstrap from "bootstrap";
import {
  customTagsExtractField,
  buildTemplateSearchIndex,
  renderCategoryFilters,
  getSelectedCategoryFilterIds,
  renderTagsFilters,
  getSelectedTagFilters,
  sortFilteredTemplates,
  renderTemplateTable,
  attachSortHandlers,
  templateMatchesTags,
} from "./unifiedModalHelpers.js";

let unifiedTemplates = [];
let selectedUnifiedTemplate = null;
let filteredTemplates = [];
let currentSort = { column: null, order: "asc" };

// MiniSearch instance using shared custom extractor
const templateMiniSearcher = createMiniSearchInstance(
  ["name", "category", "tags"],
  { extractField: customTagsExtractField },
);

export function getSelectedUnifiedTemplate() {
  return selectedUnifiedTemplate;
}

export function setSelectedUnifiedTemplate(template) {
  selectedUnifiedTemplate = template;
}

export function clearSelectedUnifiedTemplate() {
  selectedUnifiedTemplate = null;
}

export function getFilteredTemplates() {
  return filteredTemplates;
}

/**
 * Determine if we're in suborg branch content creation mode
 * (as opposed to suborg template management mode)
 */
function isSuborgContentCreationMode() {
  // If we're managing templates, allow global templates
  if (
    store.editorMode === "template_editor" ||
    store.editorMode === "suborg_templates"
  ) {
    return false;
  }

  // If we have a suborg selected but we're not managing templates,
  // then we're creating content for the suborg branch
  return true;
}

export async function fetchUnifiedTemplates() {
  const orgId = parentOrgID;
  const suborgId = selectedSubOrgID;

  try {
    let url;
    // If we have a suborgId, fetch suborg-specific templates (includes global + suborg templates)
    // Otherwise, fetch only global templates for the org
    if (suborgId) {
      url = `${BASE_URL}/api/suborg-templates/?suborg_id=${suborgId}`;
    } else {
      url = `${BASE_URL}/api/slide-templates/?organisation_id=${orgId}`;
    }

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) {
      console.error("Failed to fetch templates", resp.status);
      return;
    }
    unifiedTemplates = await resp.json();

    // Filter out global templates when creating content for suborg branches
    // Only allow global templates when managing suborg templates (editorMode = "suborg_templates")
    if (suborgId && isSuborgContentCreationMode()) {
      // Filter to only suborg-specific templates (suborganisation is not null)
      // Global templates have suborganisation === null
      unifiedTemplates = unifiedTemplates.filter(
        (template) => template.suborganisation !== null,
      );
    }

    // Filter templates by aspect ratio to match current slideshow aspect ratio
    const currentAspectRatio = getCurrentAspectRatio();
    if (currentAspectRatio) {
      unifiedTemplates = unifiedTemplates.filter(
        (template) => template.aspect_ratio === currentAspectRatio,
      );
    }

    // Templates now set their own aspect ratio automatically, so no filtering needed
    document.getElementById("aspect-ratio").innerText = getCurrentAspectRatio();

    buildTemplateSearchIndex(templateMiniSearcher, unifiedTemplates);

    renderCategoryFilters(document, unifiedTemplates, {
      checkboxClass: "category-filter",
      idPrefix: "cat-",
      onChangeCallback: () => {
        filterTemplates();
        sortAndRenderTemplates();
      },
    });

    renderTagsFilters(document, unifiedTemplates, {
      checkboxClass: "tag-filter",
      idPrefix: "tag-",
      onChangeCallback: () => {
        filterTemplates();
        sortAndRenderTemplates();
      },
    });

    filteredTemplates = unifiedTemplates;
    sortAndRenderTemplates();
  } catch (err) {
    console.error("Error fetching templates:", err);
  }
}

function filterTemplates() {
  const query = document.getElementById("templateSearch").value.toLowerCase();
  const searchResults = searchItems(
    query,
    unifiedTemplates,
    templateMiniSearcher,
  );
  const selectedCategoryIds = getSelectedCategoryFilterIds(
    document,
    "category-filter",
  );
  const selectedTags = getSelectedTagFilters(document, "tag-filter");

  // Get the current aspect ratio for filtering
  const currentAspectRatio = getCurrentAspectRatio();

  filteredTemplates = searchResults.filter((t) => {
    const categoryMatch =
      selectedCategoryIds.length === 0 ||
      selectedCategoryIds.includes(t.category?.id);

    if (!categoryMatch) {
      return false;
    }

    const passesTagFilter = templateMatchesTags(t, selectedTags);

    if (!passesTagFilter) {
      return false;
    }

    // Filter by aspect ratio - template must match current aspect ratio
    const aspectRatioMatch = t.aspect_ratio === currentAspectRatio;
    return aspectRatioMatch;
  });
}

function sortAndRenderTemplates() {
  const sorted = sortFilteredTemplates(filteredTemplates, currentSort);
  filteredTemplates = sorted;

  renderTemplateTable(
    document,
    filteredTemplates,
    (template) => {
      document
        .querySelectorAll("#unifiedTemplateTable tbody tr")
        .forEach((row) => row.classList.remove("table-active"));
      const clickedRow = document.querySelector(
        `#unifiedTemplateTable tbody tr[data-template-id="${template.id}"]`,
      );
      if (clickedRow) {
        clickedRow.classList.add("table-active");
      }
      selectedUnifiedTemplate = template;
      loadUnifiedTemplatePreview(template);
    },
    {
      noResultsMessage: gettext("No templates found."),
    },
  );
}

let currentTemplatePreview = null;

export function loadUnifiedTemplatePreview(template) {
  const previewContainer = document.getElementById("unifiedTemplatePreview");

  // Render the template through the standalone render route in an <iframe>.
  // Previously this called loadSlide() directly in the editor's document, which
  // shared the editor's store (emulated size), font registry and background-
  // colour toolbar icon — so previewing a template corrupted the slideshow
  // being edited. The iframe gives the preview its own isolated document, with a
  // spinner until it reports the first slide is painted.
  //
  // Every picker template is a SlideTemplate row, so all of them — suborg-
  // specific ones included — load through the org-scope detail endpoint: it
  // authorizes per row scope rather than per URL (user_can_read_template), and
  // the scopes it admits are exactly the ones the list above returned.
  if (currentTemplatePreview) currentTemplatePreview.destroy();
  currentTemplatePreview = mountRenderPreview(
    previewContainer,
    buildRenderUrl({ type: "template", scope: "org", id: template.id }),
  );
}

// Function to open the add slide modal programmatically
export function openAddSlideModal() {
  const modalElement = document.getElementById("unifiedSlideModal");
  if (modalElement) {
    const unifiedModal = new bootstrap.Modal(modalElement);
    unifiedModal.show();
  } else {
    console.warn(
      "Add slide modal not found. Please check if the modal DOM element exists.",
    );
  }
}

/**
 * Wire up the search input and column sort handlers for the unified
 * template table.
 */
export function initUnifiedTemplateBrowser() {
  document
    .getElementById("templateSearch")
    .addEventListener("input", function () {
      filterTemplates();
      sortAndRenderTemplates();
    });

  attachSortHandlers(document, currentSort, (newSortState) => {
    currentSort = newSortState;
    sortAndRenderTemplates();
  });
}
