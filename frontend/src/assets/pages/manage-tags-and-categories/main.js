import "./style.scss";
import * as bootstrap from "bootstrap";
import { gettext, translateHTML } from "../../utils/locales";

const CANNOT_DELETE_MSGS = {
  tag: gettext("This tag cannot be deleted because it is being used"),
  category: gettext("This category cannot be deleted because it is being used"),
};

const ITEM_TYPE_LABELS = {
  tag: gettext("Tag"),
  category: gettext("Category"),
};
import {
  validateToken,
  makeActiveInNav,
  updateNavbarBranchName,
  updateNavbarUsername,
  showToast,
  genericFetch,
  parentOrgID,
  selectedSubOrgID,
  getSubOrgName,
  initSignOutButton,
  initOrgUrlRouting,
  queryParams,
} from "../../utils/utils";
import { applySuborgSettingsNav } from "../../utils/suborgSettingsNav";
import { BASE_URL } from "../../utils/constants";

/**
 * Manage Tags and Categories Page
 * Allows administrators to create, edit, and delete tags and categories
 */

// DOM Elements - Categories
const categoryTableBody = document.getElementById("cateogry-table-body");
const categoriesLoading = document.getElementById("categories-loading");
const noCategoriesAlert = document.getElementById("no-categories-alert");
const addCategoryBtn = document.getElementById("add-category-btn");
// Category Modal
const categoryModal = new bootstrap.Modal(
  document.getElementById("category-modal"),
);
const categoryModalLabel = document.getElementById("categoryModalLabel");
const categoryIdInput = document.getElementById("category-id");
const categoryNameInput = document.getElementById("category-name");
const saveCategoryBtn = document.getElementById("save-category-btn");

// DOM Elements - Tags
const tagsTableBody = document.getElementById("tags-table-body");
const tagsLoading = document.getElementById("tags-loading");
const noTagsAlert = document.getElementById("no-tags-alert");
const addTagBtn = document.getElementById("add-tag-btn");
// Tags Modal
const tagModal = new bootstrap.Modal(document.getElementById("tag-modal"));
const tagModalLabel = document.getElementById("tagModalLabel");
const tagIdInput = document.getElementById("tag-id");
const tagNameInput = document.getElementById("tag-name");
const saveTagBtn = document.getElementById("save-tag-btn");

// DOM Elements - Confirm Delete Modal
const deleteConfirmModal = new bootstrap.Modal(
  document.getElementById("delete-confirm-modal"),
);
const deleteItemName = document.getElementById("delete-item-name");
const confirmDeleteBtn = document.getElementById("confirm-delete-btn");

// DOM Elements - Domain Tabs
const domainTabButtons = document.querySelectorAll(
  "#domain-tabs [data-domain]",
);

// Data and State
let itemToDelete = null;
let deleteType = null; // "category" or "tag"
// The taxonomy domain currently shown. Tags and categories are scoped per
// domain, so every fetch/create/delete is qualified with this value.
let activeDomain = "slideshow";

// When opened in a suborganisation context (e.g. via the "Manage Tags &
// Categories" button on the select-sub-org page) we manage that suborg's own
// vocabulary and show inherited organisation-level rows read-only.
// Suborg scope is entered only from the Suborg Settings area (scope=suborg),
// not merely when a suborg is in the URL — Global Settings runs in the "Global"
// suborg's context and must stay organisation-level here.
const isSuborgScope =
  queryParams.scope === "suborg" && Boolean(selectedSubOrgID);
// Suffix appended to every taxonomy request. In suborg scope the API returns
// organisation-level rows plus this suborg's own rows.
const scopeQuery = isSuborgScope ? `&suborg_id=${selectedSubOrgID}` : "";

// Initialize the page
document.addEventListener("DOMContentLoaded", async () => {
  initSignOutButton();
  translateHTML();
  makeActiveInNav("/manage-categories-and-tags");
  initOrgUrlRouting();
  await validateToken();
  // In suborg scope applySuborgChrome() labels the switcher with the suborg
  // name; skip the branch-name fetch so it doesn't race and overwrite it.
  if (!selectedSubOrgID) {
    updateNavbarBranchName();
  }
  updateNavbarUsername();
  await applySuborgChrome();
  // Fetch data
  await Promise.all([fetchCategories(), fetchTags()]);

  // Set up event listeners
  setupEventListeners();
});

// In suborg scope this page is reached from the select-sub-org screen, so the
// org-level global-settings navbar doesn't fit. Mirror manage-templates'
// suborg chrome: keep only the relevant nav links, show the suborganisation
// name instead of a branch, and retitle the page.
async function applySuborgChrome() {
  if (!isSuborgScope) return;

  // Show the shared suborg-settings navbar (Templates / Tags & Categories /
  // Media Files), with this page's link active.
  await applySuborgSettingsNav("tags");

  const subtitle = document.getElementById("page-subtitle");
  if (subtitle) {
    subtitle.textContent = gettext(
      "Manage this suborganisation's own tags and categories. Organisation-level entries are shown for reference and can only be edited from the organisation page.",
    );
  }

  try {
    const suborgName = await getSubOrgName(selectedSubOrgID);
    if (suborgName) {
      const title = document.getElementById("page-title");
      if (title) {
        title.textContent = `${gettext("Manage Categories and Tags")} – ${suborgName}`;
      }
      // The global-settings navbar shows a branch switcher; in suborg scope
      // repurpose its label to the suborganisation name.
      const branchNameEl = document.getElementById("branch-name");
      if (branchNameEl) {
        branchNameEl.innerText = suborgName;
      }
    }
  } catch (error) {
    console.error("Failed to load suborganisation name:", error);
  }
}

// Fetch all categories from the API
async function fetchCategories() {
  try {
    // Check if organisation ID is available
    if (!parentOrgID) {
      showToast(
        gettext("Organization ID not found. Please refresh the page."),
        "Error",
      );
      return;
    }

    const categories = await genericFetch(
      `${BASE_URL}/api/categories/?organisation_id=${parentOrgID}&domain=${activeDomain}${scopeQuery}`,
    );
    renderCategories(categories);
  } catch (error) {
    console.error("Error fetching categories:", error);
    showToast(gettext("Failed to load categories"), "Error");
    categoriesLoading.classList.add("d-none");
    noCategoriesAlert.classList.remove("d-none");
  }
}

// Fetch all tags from the API
async function fetchTags() {
  try {
    // Check if organisation ID is available
    if (!parentOrgID) {
      showToast(
        gettext("Organization ID not found. Please refresh the page."),
        "Error",
      );
      return;
    }

    const tags = await genericFetch(
      `${BASE_URL}/api/tags/?organisation_id=${parentOrgID}&domain=${activeDomain}${scopeQuery}`,
    );
    renderTags(tags);
  } catch (error) {
    console.error("Error fetching tags:", error);
    showToast(gettext("Failed to load tags"), "Error");
    tagsLoading.classList.add("d-none");
    noTagsAlert.classList.remove("d-none");
  }
}

// Setup all event listeners
function setupEventListeners() {
  // Category modal events
  addCategoryBtn.addEventListener("click", () => showAddCategoryModal());
  saveCategoryBtn.addEventListener("click", saveCategory);

  // Tag modal events
  addTagBtn.addEventListener("click", () => showAddTagModal());
  saveTagBtn.addEventListener("click", saveTag);

  // Delete confirmation
  confirmDeleteBtn.addEventListener("click", confirmDelete);

  // Domain tabs: switch the active domain and reload both lists
  domainTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const domain = btn.dataset.domain;
      if (domain === activeDomain) return;
      activeDomain = domain;
      domainTabButtons.forEach((b) => b.classList.toggle("active", b === btn));
      // Reset the loading/empty state before refetching
      categoriesLoading.classList.remove("d-none");
      noCategoriesAlert.classList.add("d-none");
      tagsLoading.classList.remove("d-none");
      noTagsAlert.classList.add("d-none");
      Promise.all([fetchCategories(), fetchTags()]);
    });
  });
}

// Show the add category modal
function showAddCategoryModal() {
  categoryIdInput.value = "";
  categoryNameInput.value = "";
  categoryModalLabel.textContent = gettext("Add Category");
  categoryModal.show();
}

// Show the edit category modal
function showEditCategoryModal(category) {
  categoryIdInput.value = category.id;
  categoryNameInput.value = category.name;
  categoryModalLabel.textContent = gettext("Edit Category");
  categoryModal.show();
}

// Show the add tag modal
function showAddTagModal() {
  tagIdInput.value = "";
  tagNameInput.value = "";
  tagModalLabel.textContent = gettext("Add Tag");
  tagModal.show();
}

// Show the edit tag modal
function showEditTagModal(tag) {
  tagIdInput.value = tag.id;
  tagNameInput.value = tag.name;
  tagModalLabel.textContent = gettext("Edit Tag");
  tagModal.show();
}

// Save a category (create or update)
async function saveCategory() {
  const categoryId = categoryIdInput.value;
  const categoryName = categoryNameInput.value.trim();

  if (!categoryName) {
    showToast(gettext("Category name is required"), "Warning");
    return;
  }

  try {
    if (categoryId) {
      // Update existing category
      await genericFetch(
        `${BASE_URL}/api/categories/${categoryId}/?organisation_id=${parentOrgID}`,
        "PATCH",
        JSON.stringify({ name: categoryName }),
      );
      showToast(gettext("Category updated successfully"), "Success");
    } else {
      // Create new category
      await genericFetch(
        `${BASE_URL}/api/categories/?organisation_id=${parentOrgID}&domain=${activeDomain}${scopeQuery}`,
        "POST",
        JSON.stringify({ name: categoryName, organisation_id: parentOrgID }),
      );
      showToast(gettext("Category created successfully"), "Success");
    }

    // Update the list of categories
    await fetchCategories();
    categoryModal.hide();
  } catch (error) {
    console.error("Error saving category:", error);
    const errorCode = error.name?.[0];
    if (errorCode === "unique_in_scope") {
      showToast(
        gettext("A category with this name already exists in this scope."),
        "Error",
      );
    } else if (errorCode) {
      showToast(errorCode, "Error");
    } else {
      showToast(error.detail || gettext("Failed to save category"), "Error");
    }
  }
}

// Save a tag (create or update)
async function saveTag() {
  const tagId = tagIdInput.value;
  const tagName = tagNameInput.value.trim();

  if (!tagName) {
    showToast(gettext("Tag name is required"), "Warning");
    return;
  }

  try {
    if (tagId) {
      await genericFetch(
        `${BASE_URL}/api/tags/${tagId}/?organisation_id=${parentOrgID}`,
        "PATCH",
        JSON.stringify({ name: tagName }),
      );
      showToast(gettext("Tag updated successfully"), "Success");
    } else {
      await genericFetch(
        `${BASE_URL}/api/tags/?organisation_id=${parentOrgID}&domain=${activeDomain}${scopeQuery}`,
        "POST",
        JSON.stringify({ name: tagName, organisation_id: parentOrgID }),
      );
      showToast(gettext("Tag created successfully"), "Success");
    }
    await fetchTags();
    tagModal.hide();
  } catch (error) {
    console.error("Error saving tag:", error);
    const errorCode = error.name?.[0];
    if (errorCode === "unique_in_scope") {
      showToast(
        gettext("A tag with this name already exists in this scope."),
        "Error",
      );
    } else if (errorCode) {
      showToast(errorCode, "Error");
    } else {
      showToast(error.detail || gettext("Failed to save tag"), "Error");
    }
  }
}

// Show delete confirmation modal
function showDeleteConfirmation(item, type) {
  itemToDelete = item;
  deleteType = type;
  deleteItemName.textContent = `${item.name} (${ITEM_TYPE_LABELS[type] || type})`;
  deleteConfirmModal.show();
}

// Handle delete confirmation
async function confirmDelete() {
  if (!itemToDelete || !deleteType) return;

  try {
    if (deleteType === "category") {
      await genericFetch(
        `${BASE_URL}/api/categories/${itemToDelete.id}/?organisation_id=${parentOrgID}`,
        "DELETE",
      );
      await fetchCategories();
      showToast(gettext("Category deleted successfully"), "Success");
    } else if (deleteType === "tag") {
      await genericFetch(
        `${BASE_URL}/api/tags/${itemToDelete.id}/?organisation_id=${parentOrgID}`,
        "DELETE",
      );
      await fetchTags();
      showToast(gettext("Tag deleted successfully"), "Success");
    }
    deleteConfirmModal.hide();
  } catch (error) {
    console.error(`Error deleting ${deleteType}:`, error);
    showToast(
      error.detail ||
        CANNOT_DELETE_MSGS[deleteType] ||
        gettext("This item cannot be deleted because it is being used"),
      "Error",
    );
  } finally {
    itemToDelete = null;
    deleteType = null;
  }
}

// Build a table row for an item (tag or category) with a name cell and an
// actions cell containing edit/delete buttons wired to the given handlers.
function createItemRow(item, onEdit, onDelete, readOnly = false) {
  const row = document.createElement("tr");

  const nameCell = document.createElement("td");
  nameCell.textContent = item.name;

  const actionsCell = document.createElement("td");
  actionsCell.className = "action-cell-td";

  // Inherited organisation-level rows are shown for context but managed only
  // from the organisation-level page, so they get a badge instead of actions.
  if (readOnly) {
    const badge = document.createElement("span");
    badge.className = "badge bg-light text-secondary border";
    badge.textContent = gettext("Organisation");
    actionsCell.appendChild(badge);
    row.appendChild(nameCell);
    row.appendChild(actionsCell);
    return row;
  }

  const editBtn = document.createElement("button");
  editBtn.className =
    "btn btn-sm btn-outline-secondary-light me-2 text-secondary";
  editBtn.innerHTML = `<span class="material-symbols-outlined text-secondary-hover">edit</span> ${gettext("Edit")}`;
  editBtn.title = gettext("Edit");
  editBtn.addEventListener("click", onEdit);

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "btn btn-sm btn-outline-secondary-light text-secondary";
  deleteBtn.innerHTML = `<span class="material-symbols-outlined text-secondary-hover">delete_forever</span> ${gettext("Delete")}`;
  deleteBtn.title = gettext("Delete");
  deleteBtn.addEventListener("click", onDelete);

  actionsCell.appendChild(editBtn);
  actionsCell.appendChild(deleteBtn);

  row.appendChild(nameCell);
  row.appendChild(actionsCell);

  return row;
}

// Render categories to the DOM
function renderCategories(categories) {
  categoriesLoading.classList.add("d-none");

  // Clear the table
  categoryTableBody.innerHTML = "";

  if (!categories || categories.length === 0) {
    // Show no categories message
    noCategoriesAlert.classList.remove("d-none");
    return;
  }

  // Hide no categories message
  noCategoriesAlert.classList.add("d-none");

  categories.forEach((category) => {
    const inherited = isSuborgScope && !category.suborganisation;
    const row = createItemRow(
      category,
      () => showEditCategoryModal(category),
      () => showDeleteConfirmation(category, "category"),
      inherited,
    );

    // Add row to table
    categoryTableBody.appendChild(row);
  });
}

// Render tags to the DOM
function renderTags(tags) {
  tagsLoading.classList.add("d-none");

  // Clear the table
  tagsTableBody.innerHTML = "";

  if (!tags || tags.length === 0) {
    // Show no tags message
    noTagsAlert.classList.remove("d-none");
    return;
  }

  // Hide no tags message
  noTagsAlert.classList.add("d-none");

  tags.forEach((tag) => {
    const inherited = isSuborgScope && !tag.suborganisation;
    const row = createItemRow(
      tag,
      () => showEditTagModal(tag),
      () => showDeleteConfirmation(tag, "tag"),
      inherited,
    );

    // Add row to table
    tagsTableBody.appendChild(row);
  });
}
