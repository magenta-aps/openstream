import * as bootstrap from "bootstrap";
import "./style.scss";
import { gettext } from "../../utils/locales";

const ROLE_LABELS = {
  employee: gettext("Employee"),
  suborg_admin: gettext("Suborg Admin"),
  org_admin: gettext("Org Admin"),
};
import {
  parentOrgID,
  showToast,
  createUrl,
  escapeHTML,
} from "../../utils/utils";
import { token } from "../../utils/utils";
import { myUserId } from "../../utils/utils";
import { signOut } from "../../utils/utils";
import { validateToken } from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";
import { makeActiveInNav } from "../../utils/utils";
import { setupDeleteConfirmation } from "../../utils/utils";

let subOrgsData = [];
let isActingUserOrgAdmin = false;
let currentSelectedUserId = null;
let isSuborgAdmin = false;
const organisationIdCache = new Map();

// Hide each suborg's "<Suborg> - Shared Assets" branch from the branch lists on
// this page (the card branch table, employee branch-assignment selects, etc.).
// It's an asset bucket managed via Suborg Settings, not a branch you make
// slideshows in.
function filterVisibleBranches(branches) {
  return branches.filter((branch) => !branch.is_shared_assets);
}

// Mark an input invalid and show an inline error message, creating the
// invalid-feedback element next to the input if it does not already exist.
function setInlineValidationError(inputId, errorId, message) {
  const input = document.getElementById(inputId);
  input.classList.add("is-invalid");
  let err = document.getElementById(errorId);
  if (!err) {
    err = document.createElement("div");
    err.id = errorId;
    err.className = "invalid-feedback d-block";
    input.parentElement.appendChild(err);
  }
  err.textContent = message;
}

// Returns the suborgs belonging to the current organisation (or all suborgs
// when no organisation is selected).
function getSubOrgsForCurrentOrg() {
  const currentOrgId = parentOrgID;
  return currentOrgId
    ? subOrgsData.filter((s) =>
        organisationMatches(
          s.organisation,
          s.organisation_uri_name,
          s.organisation_name,
          currentOrgId,
        ),
      )
    : subOrgsData;
}

// Shows/hides the branch select in the manage-membership UI based on whether
// the selected role is "employee", populating it when shown.
function syncManageBranchSelectVisibility() {
  const roleVal = document.getElementById("suborgRoleManage").value;
  const branchSelectManage = document.getElementById("branchSelectManage");
  if (roleVal === "employee") {
    branchSelectManage.style.display = "block";
    populateBranchSelectManage();
  } else {
    branchSelectManage.style.display = "none";
  }
}

// Creates a clickable user list item that selects the user when clicked.
function createUserListItem(u) {
  const item = document.createElement("button");
  item.className = "list-group-item list-group-item-action";
  item.textContent = u.display_name;
  item.addEventListener("click", () => {
    currentSelectedUserId = u.id;
    displayUserDetails(u);
    const items = document.querySelectorAll(
      "#userListContainer button.list-group-item-action",
    );
    items.forEach((btn) => btn.classList.remove("active"));
    item.classList.add("active");
  });
  return item;
}

function normaliseOrgIdentifier(identifier) {
  if (identifier === null || identifier === undefined) {
    return { numeric: null, text: null };
  }

  const raw = String(identifier).trim();
  if (!raw) {
    return { numeric: null, text: null };
  }

  const numeric = /^\d+$/.test(raw) ? Number(raw) : null;
  return { numeric, text: raw.toLowerCase() };
}

function organisationMatches(
  orgIdValue,
  orgUriValue,
  orgNameValue,
  identifier,
) {
  const { numeric, text } = normaliseOrgIdentifier(identifier);

  if (numeric !== null && String(orgIdValue) === String(numeric)) {
    return true;
  }

  if (text) {
    if (orgUriValue && String(orgUriValue).toLowerCase() === text) {
      return true;
    }

    if (orgNameValue && String(orgNameValue).toLowerCase() === text) {
      return true;
    }
  }

  return false;
}

function resolveOrganisationId(identifier) {
  const { numeric } = normaliseOrgIdentifier(identifier);
  if (numeric !== null) {
    return numeric;
  }

  const match = subOrgsData.find((suborg) =>
    organisationMatches(
      suborg.organisation,
      suborg.organisation_uri_name,
      suborg.organisation_name,
      identifier,
    ),
  );
  return match ? match.organisation : null;
}

async function ensureOrganisationId(identifier) {
  const cacheKey = String(identifier ?? "");
  if (organisationIdCache.has(cacheKey)) {
    return organisationIdCache.get(cacheKey);
  }

  const localResolution = resolveOrganisationId(identifier);
  if (localResolution !== null) {
    organisationIdCache.set(cacheKey, localResolution);
    return localResolution;
  }

  try {
    const resp = await fetch(`${BASE_URL}/api/organisations/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const organisations = await resp.json();
      const match = organisations.find((org) =>
        organisationMatches(org.id, org.uri_name, org.name, identifier),
      );
      const resolved = match ? match.id : null;
      organisationIdCache.set(cacheKey, resolved);
      return resolved;
    }
    console.error(
      gettext("Failed to resolve organisation identifier via API."),
      resp.status,
    );
  } catch (error) {
    console.error(gettext("Error resolving organisation identifier:"), error);
  }

  organisationIdCache.set(cacheKey, null);
  return null;
}

function showAddSuborgModal() {
  document.getElementById("suborgNameInput").value = "";
  // Clear previous validation state
  const input = document.getElementById("suborgNameInput");
  input.classList.remove("is-invalid");
  const err = document.getElementById("suborgNameError");
  if (err) err.textContent = "";
  const modal = new bootstrap.Modal(document.getElementById("addSuborgModal"));
  modal.show();
}

async function createSuborg(orgId, suborgName) {
  // Guard against creating reserved suborg names
  if (String(suborgName).trim().toLowerCase() === "global_templates") {
    showToast(gettext("The name 'global_templates' is reserved."), "Warning");
    return null;
  }

  try {
    const resp = await fetch(`${BASE_URL}/api/suborganisations/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        organisation_id: orgId,
        name: suborgName,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      showToast(
        gettext("Error creating suborg: ") + JSON.stringify(err),
        "Error",
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    showToast(gettext("Error creating suborg: ") + err, "Error");
    return null;
  }
}

async function onSubmitAddSuborg() {
  const orgId = parentOrgID;
  if (!orgId) {
    showToast(gettext("Organisation id missing"), "Error");
    return;
  }
  const suborgName = document.getElementById("suborgNameInput").value.trim();
  if (!suborgName) {
    showToast(gettext("Please enter a suborg name."), "Warning");
    return;
  }
  // Prevent creating reserved suborg name
  if (String(suborgName).toLowerCase() === "global_templates") {
    setInlineValidationError(
      "suborgNameInput",
      "suborgNameError",
      gettext("The name 'global_templates' is reserved and cannot be used."),
    );
    return;
  }
  // Client-side duplicate-name validation within the same organisation
  if (isDuplicateSuborgName(orgId, suborgName)) {
    setInlineValidationError(
      "suborgNameInput",
      "suborgNameError",
      gettext(
        "A suborganisation with this name already exists in this organisation.",
      ),
    );
    return;
  }
  const createdSuborg = await createSuborg(orgId, suborgName);
  if (createdSuborg) {
    showToast(gettext("Suborganisation created successfully!"), "Success");
    // Close the modal after successful creation
    const modal = bootstrap.Modal.getInstance(
      document.getElementById("addSuborgModal"),
    );
    if (modal) {
      modal.hide();
    }
    fetchSubOrgs();
  }
}

function showAddBranchModalFor(suborgId) {
  document.getElementById("branchNameInput").value = "";
  document.getElementById("selectedSuborgIdForBranch").value = suborgId;
  // Clear previous validation state for branch input
  const input = document.getElementById("branchNameInput");
  input.classList.remove("is-invalid");
  const err = document.getElementById("branchNameError");
  if (err) err.textContent = "";
  const modal = new bootstrap.Modal(document.getElementById("addBranchModal"));
  modal.show();
}

async function createBranch(suborgId, branchName) {
  // Guard against creating reserved branch names
  if (String(branchName).trim().toLowerCase() === "global_templates") {
    showToast(gettext("The name 'global_templates' is reserved."), "Warning");
    return null;
  }

  try {
    const resp = await fetch(
      `${BASE_URL}/api/branches/?suborg_id=${suborgId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: branchName,
        }),
      },
    );
    if (!resp.ok) {
      const err = await resp.json();
      showToast(
        gettext("Error creating branch: ") + JSON.stringify(err),
        "Error",
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    showToast(gettext("Error creating branch: ") + err, "Error");
    return null;
  }
}

async function onSubmitAddBranch() {
  const suborgId = document.getElementById("selectedSuborgIdForBranch").value;
  if (!suborgId) {
    showToast(gettext("No suborg selected for branch creation!"), "Error");
    return;
  }
  const branchName = document.getElementById("branchNameInput").value.trim();
  if (!branchName) {
    showToast(gettext("Please enter a branch name."), "Warning");
    return;
  }
  // Prevent creating reserved branch name
  if (String(branchName).toLowerCase() === "global_templates") {
    setInlineValidationError(
      "branchNameInput",
      "branchNameError",
      gettext("The name 'global_templates' is reserved and cannot be used."),
    );
    return;
  }
  // Client-side duplicate branch validation within the same suborganisation
  if (isDuplicateBranchName(suborgId, branchName)) {
    setInlineValidationError(
      "branchNameInput",
      "branchNameError",
      gettext(
        "A branch with this name already exists in this suborganisation.",
      ),
    );
    return;
  }
  const createdBranch = await createBranch(suborgId, branchName);
  if (createdBranch) {
    showToast(gettext("Branch created successfully!"), "Success");
    // Close the modal after successful creation
    const modal = bootstrap.Modal.getInstance(
      document.getElementById("addBranchModal"),
    );
    if (modal) {
      modal.hide();
    }
    fetchSubOrgs();
  }
}

async function deleteBranch(branchObj) {
  // Set up the delete branch modal
  const messageEl = document.getElementById("deleteBranchMessage");
  const textToTypeEl = document.getElementById("deleteBranchTextToType");

  // Store branch info
  document.getElementById("deleteBranchId").value = branchObj.id;
  document.getElementById("deleteBranchName").value = branchObj.name;

  // Set up modal content
  const requiredText = `${gettext("Delete branch")} ${branchObj.name}`;
  messageEl.textContent = `${gettext(
    "Are you sure you want to delete branch",
  )} '${branchObj.name}'?`;
  textToTypeEl.textContent = requiredText;

  // Use the utility function for delete confirmation setup
  setupDeleteConfirmation(
    "deleteBranchInput",
    "deleteBranchConfirmBtn",
    "deleteBranchError",
    "deleteBranchTextToType",
    requiredText,
  );

  // Show modal
  const modal = new bootstrap.Modal(
    document.getElementById("deleteBranchModal"),
  );
  modal.show();

  // Focus input after modal is shown
  setTimeout(() => document.getElementById("deleteBranchInput").focus(), 200);
}

function showManageUsersModal() {
  document.getElementById("selectedUserDetails").style.display = "none";
  document.getElementById("userListContainer").innerHTML = "";
  const modal = new bootstrap.Modal(
    document.getElementById("manageUsersModal"),
  );
  modal.show();
  const orgId = parentOrgID;
  if (!orgId) {
    showToast(gettext("Organisation id missing"), "Warning");
    return;
  }
  fetchOrgUsers(orgId);
  showContextHandlerRolesWarning(orgId);
}

// Roles of FK Adgangsstyring users belong in FK Administration, so admins of a
// Context Handler managed organisation are warned before adding any here.
async function showContextHandlerRolesWarning(orgId) {
  const warning = document.getElementById("contextHandlerRolesWarning");
  warning.classList.add("d-none");
  try {
    const resp = await fetch(`${BASE_URL}/api/organisations/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return;
    const organisations = await resp.json();
    const org = organisations.find((o) =>
      organisationMatches(o.id, o.uri_name, o.name, orgId),
    );
    warning.classList.toggle("d-none", !org?.context_handler_managed);
  } catch (error) {
    console.error("Failed to load organisation:", error);
  }
}

async function fetchOrgUsers(orgId) {
  try {
    const resp = await fetch(`${BASE_URL}/api/organisations/${orgId}/users/`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) {
      console.error(gettext("Failed to fetch org users:"), resp.status);
      return;
    }
    const users = await resp.json();
    const resolvedOrgId = (await ensureOrganisationId(orgId)) ?? orgId;

    // For each user, fetch their membership details
    const userPromises = users.map(async (user) => {
      const membershipResp = await fetch(
        `${BASE_URL}/api/memberships/?user=${user.id}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!membershipResp.ok) {
        console.error(gettext("Failed to fetch memberships for user"), user.id);
        return { ...user, role: null };
      }
      const memberships = await membershipResp.json();
      const orgMembership = memberships.find((m) =>
        organisationMatches(
          m.organisation,
          m.organisation_uri_name,
          m.organisation_name,
          resolvedOrgId,
        ),
      );
      return { ...user, role: orgMembership ? orgMembership.role : null };
    });

    const usersWithRoles = await Promise.all(userPromises);

    const orgAdmins = usersWithRoles.filter((u) => u.role === "org_admin");
    const normalUsers = usersWithRoles.filter((u) => u.role !== "org_admin");

    const container = document.getElementById("userListContainer");
    container.innerHTML = "";

    if (orgAdmins.length > 0) {
      const header = document.createElement("div");
      header.className = "list-group-item bg-light text-dark fw-bold";
      header.textContent = gettext("Organisation Admins");
      container.appendChild(header);
      orgAdmins.forEach((u) => {
        container.appendChild(createUserListItem(u));
      });
    }

    if (orgAdmins.length > 0 && normalUsers.length > 0) {
      const divider = document.createElement("div");
      divider.className =
        "list-group-item bg-light text-dark text-center fw-bold";
      divider.textContent = gettext("Users");
      container.appendChild(divider);
    }

    normalUsers.forEach((u) => {
      container.appendChild(createUserListItem(u));
    });
  } catch (err) {
    console.error("Error fetching org users:", err);
  }
}

function displayUserDetails(userObj) {
  document.getElementById("selectedUserDetails").style.display = "block";
  document.getElementById("detailUsername").textContent = userObj.username;
  document.getElementById("detailEmail").textContent = userObj.email;
  const addSuborgMembershipContainer = document.getElementById(
    "addSuborgMembershipContainer",
  );
  if (isActingUserOrgAdmin && String(userObj.id) === String(myUserId)) {
    addSuborgMembershipContainer.style.display = "none";
  } else {
    addSuborgMembershipContainer.style.display = "block";
    // Initialize branch dropdown based on current role
    syncManageBranchSelectVisibility();
  }
  const deleteUserBtn = document.getElementById("deleteUserBtn");
  if (isActingUserOrgAdmin && String(userObj.id) !== String(myUserId)) {
    deleteUserBtn.style.display = "inline-block";
    deleteUserBtn.onclick = () => confirmDeleteUser(userObj);
  } else {
    deleteUserBtn.style.display = "none";
    deleteUserBtn.onclick = null;
  }
  fetchUserMemberships(userObj.id);
}

async function confirmDeleteUser(userObj) {
  // Set up the delete user modal
  const messageEl = document.getElementById("deleteUserMessage");
  const textToTypeEl = document.getElementById("deleteUserTextToType");

  // Store user info
  document.getElementById("deleteUserId").value = userObj.id;
  document.getElementById("deleteUserName").value = userObj.username;

  // Set up modal content
  const requiredText = `${gettext("Remove")} ${userObj.display_name}`;
  messageEl.textContent = `${gettext(
    "Are you sure you want to remove user",
  )} '${userObj.display_name}' ${gettext("from the organization")}?`;
  textToTypeEl.textContent = requiredText;

  // Use the utility function for delete confirmation setup
  setupDeleteConfirmation(
    "deleteUserInput",
    "deleteUserConfirmBtn",
    "deleteUserError",
    "deleteUserTextToType",
    requiredText,
  );

  // Show modal
  const modal = new bootstrap.Modal(document.getElementById("deleteUserModal"));
  modal.show();

  // Focus input after modal is shown
  setTimeout(() => document.getElementById("deleteUserInput").focus(), 200);
}

async function fetchUserMemberships(userId) {
  try {
    const resp = await fetch(`${BASE_URL}/api/memberships/?user=${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) {
      console.error("Failed to fetch user memberships:", resp.status);
      return;
    }
    const memberships = await resp.json();
    const container = document.getElementById("membershipListContainer");
    container.innerHTML = "";
    // Only manual memberships can be removed; KOMBIT ones are managed by the
    // municipality and come back on the next FK Adgangsstyring sign-in.
    if (!memberships.some((m) => !isKombitMembership(m))) {
      document.getElementById("deleteUserBtn").style.display = "none";
    }
    const orgAdminMemberships = memberships.filter(
      (m) => m.role === "org_admin",
    );
    if (orgAdminMemberships.length > 0) {
      container.innerHTML = `<div class="fw-bold mt-2">${gettext(
        "Organisation Admin",
      )}${orgAdminMemberships.some(isKombitMembership) ? kombitBadge() : ""}</div>`;
      document.getElementById("addSuborgMembershipContainer").style.display =
        "none";
      return;
    } else {
      document.getElementById("addSuborgMembershipContainer").style.display =
        "block";
    }
    if (memberships.length > 0) {
      memberships.forEach((m) => {
        const row = document.createElement("div");
        row.className =
          "d-flex justify-content-between align-items-center mb-1 border-bottom border p-2 bg-light rounded";
        row.style.borderColor = "darkgrey";
        let displayText = "";
        displayText += m.suborganisation_name
          ? escapeHTML(m.suborganisation_name)
          : gettext("No Suborganisation");
        displayText += " - " + (ROLE_LABELS[m.role] || m.role);
        if (m.role === "employee" && m.branch_name) {
          displayText += " - " + escapeHTML(m.branch_name);
        }
        const label = document.createElement("span");
        label.textContent = displayText;
        row.appendChild(label);
        if (isKombitMembership(m)) {
          label.insertAdjacentHTML("beforeend", kombitBadge());
          row.insertAdjacentHTML(
            "beforeend",
            `<span class="text-muted d-flex align-items-center"><span class="material-symbols-outlined me-1">lock</span>${gettext(
              "Managed in KOMBIT",
            )}</span>`,
          );
        } else {
          row.insertAdjacentHTML(
            "beforeend",
            `<button class="btn btn-sm btn-warning d-flex align-items-center"><span class="material-symbols-outlined">cancel</span>&nbsp;${gettext(
              "Remove Access",
            )}</button>`,
          );
          row.querySelector("button").addEventListener("click", () => {
            removeMembership(m.id, userId);
          });
        }
        container.appendChild(row);
      });
    } else {
      const noMembershipRow = document.createElement("div");
      noMembershipRow.className = "text-muted";
      noMembershipRow.textContent = "No memberships found.";
      container.appendChild(noMembershipRow);
    }
    const subSelect = document.getElementById("suborgSelectManage");
    subSelect.innerHTML = `<option disabled selected value="">-- ${gettext(
      "Select a Suborganisation",
    )} --</option>`;

    // Filter subOrgsData to only show suborgs from the current organization
    const filteredSubOrgs = getSubOrgsForCurrentOrg();

    filteredSubOrgs.forEach((s) => {
      // Allow the suborg if the user has no membership at all
      // OR if the user has an employee membership (and thus may add another branch)
      let membershipForSuborg = memberships.filter(
        (m) => String(m.suborganisation) === String(s.id),
      );
      let allowOption =
        membershipForSuborg.length === 0 ||
        membershipForSuborg.every((m) => m.role === "employee");

      // Don't allow selecting "Global" suborganizations
      if (allowOption && s.name !== "Global") {
        const opt = document.createElement("option");
        opt.value = s.id;
        opt.textContent = s.name;
        subSelect.appendChild(opt);
      }
    });
  } catch (error) {
    console.error(gettext("Error fetching memberships:"), error);
  }
}

const isKombitMembership = (m) => m.source === "context_handler";

const kombitBadge = () =>
  `<span class="badge bg-info text-dark ms-2" title="${gettext(
    "This role comes from FK Adgangsstyring and is managed by the municipality in KOMBIT.",
  )}">KOMBIT</span>`;

async function removeMembership(membershipId, userId) {
  try {
    const resp = await fetch(`${BASE_URL}/api/memberships/${membershipId}/`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      fetchUserMemberships(userId);
    } else {
      console.error(
        gettext("Failed to remove membership, status:"),
        resp.status,
      );
    }
  } catch (err) {
    console.error(gettext("Error removing membership:"), err);
  }
}

function populateBranchSelectManage() {
  const chosenSuborgId = document.getElementById("suborgSelectManage").value;
  const branchSelectManage = document.getElementById("branchSelectManage");
  branchSelectManage.innerHTML = `<option disabled selected value="">-- ${gettext(
    "Select a Branch",
  )} --</option>`;
  const suborgObj = subOrgsData.find(
    (s) => String(s.id) === String(chosenSuborgId),
  );
  if (!suborgObj || !suborgObj.branches) return;
  filterVisibleBranches(suborgObj.branches).forEach((b) => {
    const opt = document.createElement("option");
    opt.value = b.id;
    opt.textContent = b.name;
    branchSelectManage.appendChild(opt);
  });
}

async function fetchSubOrgs() {
  try {
    const response = await fetch(`${BASE_URL}/api/user/suborganisations/`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) {
      console.error(
        gettext("Failed to fetch suborganisations"),
        response.status,
      );
      return;
    }
    const data = await response.json();

    // Get the locale from the global variable set in base.html
    const locale = document.documentElement.lang;

    // 1. Sort the main array by the 'name' property
    data.sort((a, b) => a.name.localeCompare(b.name, locale));

    // 2. Sort the nested 'branches' array in each object
    data.forEach((item) => {
      if (item.branches && item.branches.length > 0) {
        item.branches.sort((a, b) => a.name.localeCompare(b.name, locale));
      }
    });

    if (data.length === 1) {
      // intentional
    }

    isActingUserOrgAdmin = data.some((d) => d.user_role === "org_admin");

    data.forEach((d) => {
      if (d.user_role === "suborg_admin") {
        isSuborgAdmin = true;
      }
    });

    let isAnyTypeOfAdmin = isActingUserOrgAdmin || isSuborgAdmin;

    subOrgsData = data;
    organisationIdCache.clear();

    renderSuborgsAndBranches(data, isAnyTypeOfAdmin);
  } catch (error) {
    console.error(gettext("Error fetching suborganisations:"), error);
  }
}

// Show the org-admin-only controls, or hide them. One place rather than two:
// this used to be decided inside fetchSubOrgs for the "Manage Users" toggle and
// again in the load handler for the buttons, by two different mechanisms, so a
// read that returned early hid the item inside the dropdown while leaving the
// dropdown itself on screen. Driven purely by isActingUserOrgAdmin, so the
// caller can run it on the failure path too.
//
// Two elements, not three: "Manage Existing Users" is the dropdown's only item,
// so hiding the dropdown takes it with it.
//
// d-none rather than an inline style, which cannot win here: both buttons carry
// Bootstrap's .d-flex, and an important author declaration outranks a
// non-important inline one, so `style.display = "none"` left them on screen.
// .d-none is the one thing that beats .d-flex — same specificity, later in
// Bootstrap's sheet. It also replaces the older `className = "d-none"`, which
// hid the button only by wiping every other class off it.
function applyAdminVisibility() {
  const isAdmin = isActingUserOrgAdmin;

  document
    .getElementById("manageUsersDropdown")
    .parentElement.classList.toggle("d-none", !isAdmin);
  document
    .getElementById("add-suborg-btn")
    .classList.toggle("d-none", !isAdmin);
}

// Remove any stale admin shortcut buttons (Global Settings, Global Templates)
// to prevent duplication before re-rendering.
function removeStaleAdminButtons() {
  document.querySelector(".global-settings-btn")?.remove();
  document.querySelector(".global-templates-btn")?.remove();
}

// Filter the full suborg list down to those belonging to the current org.
// Falls back to the full list when no parent org context is present.
function filterSuborgsToRender(suborgList) {
  const parentOrgName = window.ORG_NAME || "";
  const parentOrgIdentifier = parentOrgID ? String(parentOrgID) : null;

  const matchingSuborgs = suborgList.filter((suborg) => {
    const organisationId = String(suborg.organisation ?? "");
    const organisationName = suborg.organisation_name || "";
    const organisationSlug = suborg.organisation_uri_name || "";
    const matchesById = parentOrgIdentifier
      ? organisationMatches(
          organisationId,
          organisationSlug,
          organisationName,
          parentOrgIdentifier,
        )
      : false;
    const matchesByName = parentOrgName
      ? organisationMatches(
          organisationId,
          organisationSlug,
          organisationName,
          parentOrgName,
        )
      : false;
    return matchesById || matchesByName;
  });

  return matchingSuborgs.length ? matchingSuborgs : suborgList;
}

// When there is exactly one visible branch and the user is not an admin,
// skip the selection UI and navigate directly into that branch.
// Returns true if auto-selection happened (caller should stop rendering).
function maybeAutoSelectSingleBranch(suborgsToRender, isAnyTypeOfAdmin) {
  if (isAnyTypeOfAdmin) return false;

  let branchCount = 0;
  suborgsToRender.forEach((suborg) => {
    branchCount += filterVisibleBranches(suborg.branches || []).length;
  });

  if (branchCount === 1) {
    const [firstSuborg] = suborgsToRender;
    const [singleBranch] = filterVisibleBranches(firstSuborg.branches || []);
    if (singleBranch) {
      selectBranch(singleBranch.id, firstSuborg.id);
      return true;
    }
  }
  return false;
}

// Append the "Global Settings" admin shortcut button for the Global suborg.
// The suborg is created with a single visible branch ("Global") — that branch is
// the context the button enters, so without one there is nothing to select and
// the button is left off rather than appended dead.
function appendGlobalSettingsButton(suborg) {
  const [globalBranch] = filterVisibleBranches(suborg.branches ?? []);
  if (!globalBranch) return;

  const selectBtn = document.createElement("button");
  selectBtn.innerHTML = `<span class="material-symbols-outlined">build_circle</span>${gettext(
    "Global Settings",
  )}`;
  selectBtn.className =
    "btn btn-tertiary btn-sm ms-2 d-flex align-items-center justify-content-center global-settings-btn";

  selectBtn.onclick = function () {
    // The Global suborg lands directly on Font & Color Scheme instead of the
    // dashboard, which only redirects the Global suborg straight back here
    // anyway (see dashboard/main.js) — a wasted page load. That redirect stays
    // as a fallback for other ways of reaching the Global dashboard.
    selectBranch(
      globalBranch.id,
      suborg.id,
      "global-settings/manage-fonts-and-color-scheme",
    );
  };

  document.getElementById("admin-buttons").appendChild(selectBtn);
}

// Append the "Global Templates" admin shortcut button for the global_templates suborg.
// Returns true when the button was appended (caller should skip normal card rendering).
function appendGlobalTemplatesButton(suborg) {
  const globalTemplatesBranch = suborg.branches?.find(
    (branch) => branch.name === "global_templates",
  );
  if (!globalTemplatesBranch) return false;

  const globalTemplatesBtn = document.createElement("button");
  globalTemplatesBtn.innerHTML = `<span class="material-symbols-outlined">dashboard_customize</span>${gettext(
    "Global Templates",
  )}`;
  globalTemplatesBtn.className =
    "btn btn-tertiary btn-sm ms-2 d-flex align-items-center justify-content-center global-templates-btn";
  globalTemplatesBtn.onclick = function () {
    window.location.href = `/${window.ORG_NAME}/suborg/${suborg.id}/branch/${globalTemplatesBranch.id}/global-templates?template_scope=global&special_save=true`;
  };
  document.getElementById("admin-buttons").appendChild(globalTemplatesBtn);
  return true;
}

// The suborg's shared-assets branch id (created with the suborganisation, so it
// is normally always present in the branch list).
function getSharedAssetsBranchId(suborg) {
  return suborg.branches?.find((branch) => branch.is_shared_assets)?.id ?? null;
}

// A small icon button that copies `value` to the clipboard, for the suborg and
// branch UUIDs someone configuring an IdP has to paste into its privileges.
// The icon turns into a check mark for a moment as confirmation.
function buildCopyIdButton(value) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-link copy-id-btn text-muted";
  btn.title = gettext("Copy");
  btn.setAttribute("aria-label", gettext("Copy"));

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.textContent = "content_copy";
  btn.appendChild(icon);

  btn.onclick = async function (e) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
    } catch (err) {
      console.error("Failed to copy: ", err);
      showToast(gettext("Failed to copy ID."), gettext("Error"));
      return;
    }
    icon.textContent = "check";
    btn.title = gettext("Copied!");
    setTimeout(() => {
      icon.textContent = "content_copy";
      btn.title = gettext("Copy");
    }, 1500);
  };

  return btn;
}

// `label` followed by a copy button for `value`, kept on one line with the
// button centred on the text.
function buildCopyableId(label, value, extraClasses = "") {
  const wrapper = document.createElement("span");
  wrapper.className = `copyable-id text-muted ${extraClasses}`;

  const text = document.createElement("span");
  text.className = "font-monospace";
  text.textContent = label;
  wrapper.appendChild(text);
  wrapper.appendChild(buildCopyIdButton(value));

  return wrapper;
}

// Build the card header element containing the suborg title and action buttons.
function buildSuborgCardHeader(suborg, sharedBranchId) {
  const isAdmin = isActingUserOrgAdmin || suborg.user_role === "suborg_admin";

  const cardHeader = document.createElement("div");
  cardHeader.className = "d-flex align-items-center mx-1 mb-3";

  // Name and UUID stacked, so the UUID gets a line of its own instead of
  // pushing the header past the action buttons.
  const titleBlock = document.createElement("div");
  titleBlock.className = "d-flex flex-column me-3";

  const headerContent = document.createElement("h3");
  headerContent.className = "mb-0 text-secondary";
  headerContent.innerHTML = `${escapeHTML(suborg.name)}`;
  titleBlock.appendChild(headerContent);

  // The UUID is shown because an identity provider will name suborgs by it in
  // the privileges it asserts, so whoever configures the IdP needs to read it
  // off here.
  titleBlock.appendChild(
    buildCopyableId(`${gettext("ID")}: ${suborg.uuid}`, suborg.uuid, "small"),
  );
  cardHeader.appendChild(titleBlock);

  const suborgButtonsContainer = document.createElement("div");
  suborgButtonsContainer.className = "d-flex align-items-center ms-auto";

  // Suborg Settings button (for org_admin or suborg_admin). Opens the suborg
  // settings area: the reused manage-templates / tags & categories / media-files
  // pages behind a shared three-item navbar. We land on the Templates tab. Both
  // Templates and Media operate on the suborg's single "<Suborg> - Shared
  // Assets" branch (sharedBranchId).
  if (isAdmin) {
    const suborgSettingsBtn = document.createElement("button");
    suborgSettingsBtn.className =
      "btn btn-sm btn-secondary me-2 d-flex align-items-center";
    suborgSettingsBtn.innerHTML = `<span class="material-symbols-outlined">settings</span>&nbsp;${gettext(
      "Suborg Settings",
    )}`;
    suborgSettingsBtn.onclick = function (e) {
      e.stopPropagation();
      // Open the suborg settings area on its Templates tab, operating on the
      // suborg's shared-assets branch. The suborg-settings/ segment is what puts
      // the page in suborg scope (see the server's SETTINGS_AREAS).
      selectBranch(
        sharedBranchId,
        suborg.id,
        "suborg-settings/manage-templates",
      );
    };
    suborgButtonsContainer.appendChild(suborgSettingsBtn);
  }

  // Add branch button (for org_admin or suborg_admin)
  if (isAdmin) {
    const addBranchBtn = document.createElement("button");
    addBranchBtn.className =
      "btn btn-sm btn-primary me-2 d-flex align-items-center";
    addBranchBtn.innerHTML = `<span class="material-symbols-outlined">add</span>&nbsp;${gettext(
      "Add Branch",
    )}`;
    addBranchBtn.onclick = function (e) {
      e.stopPropagation();
      showAddBranchModalFor(suborg.id);
    };
    suborgButtonsContainer.appendChild(addBranchBtn);
  }

  // Edit suborg button (for org_admin or suborg_admin)
  if (isAdmin) {
    const editSuborgBtn = document.createElement("button");
    editSuborgBtn.className =
      "btn btn-sm btn-outline-secondary me-2 d-flex align-items-center";
    editSuborgBtn.innerHTML = `<span class="material-symbols-outlined">edit</span>&nbsp;${gettext(
      "Edit",
    )}`;
    editSuborgBtn.onclick = function (e) {
      e.stopPropagation();
      showEditSuborgModal(suborg.id, suborg.name);
    };
    suborgButtonsContainer.appendChild(editSuborgBtn);
  }

  // Delete suborg button (only for org_admin)
  if (isActingUserOrgAdmin) {
    const deleteSuborgBtn = document.createElement("button");
    deleteSuborgBtn.className =
      "btn btn-sm btn-outline-danger d-flex align-items-center";
    deleteSuborgBtn.innerHTML = `<span class="material-symbols-outlined">delete_forever</span>&nbsp;${gettext(
      "Delete",
    )}`;
    deleteSuborgBtn.onclick = function (e) {
      e.stopPropagation();
      deleteSuborg({ id: suborg.id, name: suborg.name });
    };
    suborgButtonsContainer.appendChild(deleteSuborgBtn);
  }

  cardHeader.appendChild(suborgButtonsContainer);
  return cardHeader;
}

// Build the <thead> element for the branch table.
function buildBranchTableHeader() {
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");

  function makeHeaderCell(text, width) {
    const th = document.createElement("th");
    if (text) {
      th.textContent = text;
      th.style.fontWeight = "bold";
      th.style.fontSize = "1rem";
    }
    th.style.backgroundColor = "white";
    th.style.border = "none";
    th.style.borderBottom = "1px solid #dee2e6";
    th.style.padding = "12px 16px";
    th.style.width = width;
    return th;
  }

  headerRow.appendChild(makeHeaderCell(gettext("Branch"), "25%"));
  headerRow.appendChild(makeHeaderCell(gettext("ID"), "30%"));
  headerRow.appendChild(makeHeaderCell(gettext("Actions"), "25%"));
  headerRow.appendChild(makeHeaderCell("", "20%"));
  thead.appendChild(headerRow);
  return thead;
}

// Build a single branch table row.
function buildBranchTableRow(branch, index, totalCount, suborg) {
  const isLastRow = index >= totalCount - 1;
  const isAdmin = isActingUserOrgAdmin || suborg.user_role === "suborg_admin";

  function applyTableCellStyle(cell, width) {
    cell.style.backgroundColor = "white";
    cell.style.verticalAlign = "middle";
    cell.style.border = "none";
    cell.style.padding = "12px 16px";
    cell.style.width = width;
    if (!isLastRow) {
      cell.style.borderBottom = "1px solid #dee2e6";
    }
  }

  const row = document.createElement("tr");

  const branchCell = document.createElement("td");
  branchCell.innerHTML = `${escapeHTML(branch.name)}`;
  branchCell.style.fontSize = "1rem";
  applyTableCellStyle(branchCell, "25%");

  // Shown for the same reason as the suborg UUID in the card header: an IdP
  // will grant access to a branch by it.
  const idCell = document.createElement("td");
  idCell.appendChild(buildCopyableId(branch.uuid, branch.uuid));
  applyTableCellStyle(idCell, "30%");

  const actionsCell = document.createElement("td");
  applyTableCellStyle(actionsCell, "25%");

  const actionDiv = document.createElement("div");
  actionDiv.className = "d-flex align-items-center";

  const selectBtn = document.createElement("button");
  selectBtn.className =
    "btn btn-sm btn-tertiary me-2 d-flex align-items-center justify-content-center";
  selectBtn.innerHTML = `${gettext(
    "Select",
  )}&nbsp;<span class="material-symbols-outlined">
arrow_outward
</span>`;
  selectBtn.onclick = function () {
    selectBranch(branch.id, suborg.id);
  };
  actionDiv.appendChild(selectBtn);

  if (isAdmin) {
    const editBranchBtn = document.createElement("button");
    editBranchBtn.className =
      "btn btn-sm btn-outline-secondary me-2 d-flex align-items-center justify-content-center";
    editBranchBtn.innerHTML = `<span class="material-symbols-outlined">edit</span>&nbsp;${gettext(
      "Edit",
    )}`;
    editBranchBtn.onclick = function () {
      showEditBranchModal(branch.id, branch.name);
    };
    actionDiv.appendChild(editBranchBtn);
  }

  if (isAdmin) {
    const deleteBtn = document.createElement("button");
    deleteBtn.className =
      "btn btn-sm btn-outline-danger d-flex align-items-center justify-content-center";
    deleteBtn.innerHTML = `<span class="material-symbols-outlined">delete_forever</span>&nbsp;${gettext(
      "Delete",
    )}`;
    deleteBtn.onclick = function () {
      deleteBranch({ id: branch.id, name: branch.name });
    };
    actionDiv.appendChild(deleteBtn);
  }

  actionsCell.appendChild(actionDiv);

  const fillerCell = document.createElement("td");
  applyTableCellStyle(fillerCell, "20%");

  row.appendChild(branchCell);
  row.appendChild(idCell);
  row.appendChild(actionsCell);
  row.appendChild(fillerCell);
  return row;
}

// Build the card body containing the branch table (or a no-branches message).
function buildSuborgCardBody(suborg) {
  const cardBody = document.createElement("div");
  cardBody.style.borderRadius = "8px";
  cardBody.style.boxShadow = "1px 1px 10px 5px rgba(72, 99, 115, 0.12)";
  cardBody.style.overflow = "hidden";

  const visibleBranches = filterVisibleBranches(suborg.branches || []);
  if (visibleBranches.length > 0) {
    const table = document.createElement("table");
    table.className = "table table-sm mb-0";
    table.style.border = "none";

    table.appendChild(buildBranchTableHeader());

    const tbody = document.createElement("tbody");
    visibleBranches.forEach((branch, index) => {
      tbody.appendChild(
        buildBranchTableRow(branch, index, visibleBranches.length, suborg),
      );
    });
    table.appendChild(tbody);
    cardBody.appendChild(table);
  } else {
    const noBranchMsg = document.createElement("p");
    noBranchMsg.className = "text-muted";
    noBranchMsg.textContent = gettext("No branches found.");
    cardBody.appendChild(noBranchMsg);
  }

  return cardBody;
}

// Render a single suborg as a full card and append it to the container.
function renderSuborgCard(suborg, container) {
  const sharedBranchId = getSharedAssetsBranchId(suborg);

  const card = document.createElement("div");
  card.className = "mb-4";
  card.appendChild(buildSuborgCardHeader(suborg, sharedBranchId));
  card.appendChild(buildSuborgCardBody(suborg));
  container.appendChild(card);
}

function renderSuborgsAndBranches(suborgList, isAnyTypeOfAdmin) {
  const container = document.getElementById("suborgAccordion");
  container.innerHTML = "";

  removeStaleAdminButtons();

  const suborgsToRender = filterSuborgsToRender(suborgList);

  if (maybeAutoSelectSingleBranch(suborgsToRender, isAnyTypeOfAdmin)) {
    return;
  }

  suborgsToRender.forEach((suborg) => {
    if (suborg.name === "Global") {
      appendGlobalSettingsButton(suborg);
      // Do not render the Global suborganisation as a normal card/list item.
      return;
    }
    if (suborg.name === "global_templates") {
      if (appendGlobalTemplatesButton(suborg)) {
        // Do not render the global_templates suborganisation as a normal card/list item.
        return;
      }
    }
    renderSuborgCard(suborg, container);
  });
}

// Selects a suborg/branch context and navigates into it. `page` defaults to the
// dashboard; entry points with a dedicated landing pass their own — the Global
// suborg goes straight to Font & Color Scheme, and the Suborg Settings entry
// opens the Templates tab in suborg scope. A page needing query params can carry
// them in the string; createUrl splits the path from the query itself.
function selectBranch(branchId, suborgId, page = "dashboard") {
  window.SUB_ORG = suborgId;
  window.BRANCH = branchId;
  window.location.href = createUrl(page, true, true);
}

async function addMembership(membershipData) {
  try {
    const resp = await fetch(`${BASE_URL}/api/memberships/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(membershipData),
    });
    if (!resp.ok) {
      const err = await resp.json();
      showToast(
        gettext("Error creating membership: ") + JSON.stringify(err),
        "Error",
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    showToast(gettext("Error creating membership: ") + err, "Error");
    return null;
  }
}

function showEditSuborgModal(suborgId, suborgName) {
  document.getElementById("editSuborgNameInput").value = suborgName;
  document.getElementById("editSuborgId").value = suborgId;
  // Clear previous validation state
  const input = document.getElementById("editSuborgNameInput");
  input.classList.remove("is-invalid");
  const err = document.getElementById("editSuborgNameError");
  if (err) err.textContent = "";
  const modal = new bootstrap.Modal(document.getElementById("editSuborgModal"));
  modal.show();
}

async function updateSuborg(suborgId, suborgName) {
  try {
    const resp = await fetch(`${BASE_URL}/api/suborganisations/${suborgId}/`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: suborgName,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      showToast(
        gettext("Error updating suborg: ") + JSON.stringify(err),
        "Error",
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    showToast(gettext("Error updating suborg: ") + err, "Error");
    return null;
  }
}

async function onSubmitEditSuborg() {
  const suborgId = document.getElementById("editSuborgId").value;
  if (!suborgId) {
    showToast(gettext("No suborg ID found!"), "Error");
    return;
  }
  const suborgName = document
    .getElementById("editSuborgNameInput")
    .value.trim();
  if (!suborgName) {
    showToast(gettext("Please enter a suborg name."), "Warning");
    return;
  }
  // Client-side duplicate-name validation (allow same name if it's the suborg being edited)
  const orgId = parentOrgID;
  if (isDuplicateSuborgName(orgId, suborgName, suborgId)) {
    setInlineValidationError(
      "editSuborgNameInput",
      "editSuborgNameError",
      gettext(
        "A suborganisation with this name already exists in this organisation.",
      ),
    );
    return;
  }
  const updatedSuborg = await updateSuborg(suborgId, suborgName);
  if (updatedSuborg) {
    showToast(gettext("Suborganisation updated successfully!"), "Success");
    // Close the modal after successful update
    const modal = bootstrap.Modal.getInstance(
      document.getElementById("editSuborgModal"),
    );
    if (modal) {
      modal.hide();
    }
    fetchSubOrgs();
  }
}

// Helper: check for duplicate suborg name within an organisation
// If excludeId is provided, ignore that suborg (used for edit flow)
function isDuplicateSuborgName(orgId, name, excludeId = null) {
  if (!orgId || !name || !subOrgsData) return false;
  const lower = name.toLowerCase();
  return subOrgsData.some((s) => {
    if (excludeId && String(s.id) === String(excludeId)) return false;
    return (
      organisationMatches(
        s.organisation,
        s.organisation_uri_name,
        s.organisation_name,
        orgId,
      ) && String(s.name).toLowerCase() === lower
    );
  });
}

// Clear validation when user edits the inputs
document.addEventListener("input", (e) => {
  if (e.target && e.target.id === "suborgNameInput") {
    e.target.classList.remove("is-invalid");
    const err = document.getElementById("suborgNameError");
    if (err) err.textContent = "";
  }
  if (e.target && e.target.id === "editSuborgNameInput") {
    e.target.classList.remove("is-invalid");
    const err = document.getElementById("editSuborgNameError");
    if (err) err.textContent = "";
  }
});

async function deleteSuborg(suborgObj) {
  // Set up the delete suborg modal
  const messageEl = document.getElementById("deleteSuborgMessage");
  const textToTypeEl = document.getElementById("deleteSuborgTextToType");

  // Store suborg info
  document.getElementById("deleteSuborgId").value = suborgObj.id;
  document.getElementById("deleteSuborgName").value = suborgObj.name;

  // Set up modal content
  const requiredText = `${gettext("Delete suborg")} ${suborgObj.name}`;
  messageEl.textContent = `${gettext(
    "Are you sure you want to delete suborganisation",
  )} '${suborgObj.name}'?`;
  textToTypeEl.textContent = requiredText;

  // Use the utility function for delete confirmation setup
  setupDeleteConfirmation(
    "deleteSuborgInput",
    "deleteSuborgConfirmBtn",
    "deleteSuborgError",
    "deleteSuborgTextToType",
    requiredText,
  );

  // Show modal
  const modal = new bootstrap.Modal(
    document.getElementById("deleteSuborgModal"),
  );
  modal.show();

  // Focus input after modal is shown
  setTimeout(() => document.getElementById("deleteSuborgInput").focus(), 200);
}

function showEditBranchModal(branchId, branchName) {
  document.getElementById("editBranchNameInput").value = branchName;
  document.getElementById("editBranchId").value = branchId;
  // Clear previous validation state
  const input = document.getElementById("editBranchNameInput");
  input.classList.remove("is-invalid");
  const err = document.getElementById("editBranchNameError");
  if (err) err.textContent = "";
  const modal = new bootstrap.Modal(document.getElementById("editBranchModal"));
  modal.show();
}

async function updateBranch(branchId, branchName) {
  try {
    const resp = await fetch(`${BASE_URL}/api/branches/${branchId}/`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: branchName,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      showToast(
        gettext("Error updating branch: ") + JSON.stringify(err),
        "Error",
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    showToast(gettext("Error updating branch: ") + err, "Error");
    return null;
  }
}

async function onSubmitEditBranch() {
  const branchId = document.getElementById("editBranchId").value;
  if (!branchId) {
    showToast(gettext("No branch ID found!"), "Error");
    return;
  }
  const branchName = document
    .getElementById("editBranchNameInput")
    .value.trim();
  if (!branchName) {
    showToast(gettext("Please enter a branch name."), "Warning");
    return;
  }
  // Client-side duplicate branch validation (allow same name if editing that branch)
  // Need to find the suborg id for this branch from subOrgsData
  let parentSuborgId = null;
  for (const s of subOrgsData) {
    if (
      s.branches &&
      s.branches.some((b) => String(b.id) === String(branchId))
    ) {
      parentSuborgId = s.id;
      break;
    }
  }
  if (
    parentSuborgId &&
    isDuplicateBranchName(parentSuborgId, branchName, branchId)
  ) {
    setInlineValidationError(
      "editBranchNameInput",
      "editBranchNameError",
      gettext(
        "A branch with this name already exists in this suborganisation.",
      ),
    );
    return;
  }
  const updatedBranch = await updateBranch(branchId, branchName);
  if (updatedBranch) {
    showToast(gettext("Branch updated successfully!"), "Success");
    // Close the modal after successful update
    const modal = bootstrap.Modal.getInstance(
      document.getElementById("editBranchModal"),
    );
    if (modal) {
      modal.hide();
    }
    fetchSubOrgs();
  }
}

// Helper: check for duplicate branch name within a suborganisation
// If excludeId is provided, ignore that branch (used for edit flow)
function isDuplicateBranchName(suborgId, name, excludeId = null) {
  if (!suborgId || !name || !subOrgsData) return false;
  const lower = name.toLowerCase();
  const sub = subOrgsData.find((s) => String(s.id) === String(suborgId));
  if (!sub || !sub.branches) return false;
  return sub.branches.some((b) => {
    if (excludeId && String(b.id) === String(excludeId)) return false;
    return String(b.name).toLowerCase() === lower;
  });
}

// Clear branch validation when user edits the inputs
document.addEventListener("input", (e) => {
  if (e.target && e.target.id === "branchNameInput") {
    e.target.classList.remove("is-invalid");
    const err = document.getElementById("branchNameError");
    if (err) err.textContent = "";
  }
  if (e.target && e.target.id === "editBranchNameInput") {
    e.target.classList.remove("is-invalid");
    const err = document.getElementById("editBranchNameError");
    if (err) err.textContent = "";
  }
});

// Wire up the "Add Membership" button and the related role/suborg-select listeners
// inside the manage-users modal.
function bindManageMembershipListeners() {
  document
    .getElementById("addSuborgMembershipBtn")
    .addEventListener("click", async () => {
      if (!currentSelectedUserId) {
        showToast(gettext("No user selected."));
        return;
      }
      const subId = document.getElementById("suborgSelectManage").value;
      const role = document.getElementById("suborgRoleManage").value;
      let branchId = null;
      // Require a selected suborganisation for suborg_admin and employee roles
      if ((role === "suborg_admin" || role === "employee") && !subId) {
        showToast(
          gettext("Please select a suborganisation for this role."),
          "Warning",
        );
        return;
      }
      if (role === "employee") {
        branchId = document.getElementById("branchSelectManage").value;
        if (!branchId) {
          showToast(gettext("Please select a branch for the employee."));
          return;
        }
      }
      const orgId = parentOrgID;
      if (!orgId) {
        showToast(gettext("Organisation id missing"), "Error");
        return;
      }
      const payload = {
        user: currentSelectedUserId,
        organisation: orgId,
        role: role,
        suborganisation: subId,
      };
      if (role === "employee") {
        payload.branch = branchId;
      } else {
        payload.branch = "";
      }
      await addMembership(payload);
      fetchUserMemberships(currentSelectedUserId);
    });

  document
    .getElementById("suborgRoleManage")
    .addEventListener("change", syncManageBranchSelectVisibility);

  document
    .getElementById("suborgSelectManage")
    .addEventListener("change", () => {
      const roleVal = document.getElementById("suborgRoleManage").value;
      if (roleVal === "employee") {
        populateBranchSelectManage();
      }
    });
}

// Wire up all static action buttons (sign-out, add-user, manage-users, etc.).
function bindActionButtons() {
  document.getElementById("sign-out-btn").addEventListener("click", signOut);
  document
    .getElementById("manage-users-btn")
    .addEventListener("click", showManageUsersModal);
  document
    .getElementById("add-suborg-btn")
    .addEventListener("click", showAddSuborgModal);
  document
    .getElementById("submitAddSuborgBtn")
    .addEventListener("click", onSubmitAddSuborg);
  document
    .getElementById("submitAddBranchBtn")
    .addEventListener("click", onSubmitAddBranch);
  document
    .getElementById("submitEditSuborgBtn")
    .addEventListener("click", onSubmitEditSuborg);
  document
    .getElementById("submitEditBranchBtn")
    .addEventListener("click", onSubmitEditBranch);
}

// Ensure pressing Enter inside modal forms triggers JS handlers instead of a full page reload.
function bindModalFormSubmits() {
  const modalFormBindings = [
    ["add-suborg-form", onSubmitAddSuborg],
    ["edit-suborg-form", onSubmitEditSuborg],
    ["add-branch-form", onSubmitAddBranch],
    ["edit-branch-form", onSubmitEditBranch],
  ];

  modalFormBindings.forEach(([formId, handler]) => {
    const formEl = document.getElementById(formId);
    if (!formEl || typeof handler !== "function") {
      return;
    }
    formEl.addEventListener("submit", (event) => {
      event.preventDefault();
      void handler();
    });
  });
}

// Wire up the delete-branch confirm button.
function bindDeleteBranchConfirm() {
  document
    .getElementById("deleteBranchConfirmBtn")
    ?.addEventListener("click", async () => {
      const branchId = document.getElementById("deleteBranchId").value;
      try {
        const resp = await fetch(`${BASE_URL}/api/branches/${branchId}/`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) {
          const err = await resp.json();
          await showToast(
            gettext("Error deleting branch: ") + JSON.stringify(err),
          );
        } else {
          await showToast(gettext("Branch deleted successfully!"));
          fetchSubOrgs();
          // Close modal
          const modal = bootstrap.Modal.getInstance(
            document.getElementById("deleteBranchModal"),
          );
          modal?.hide();
        }
      } catch (err) {
        console.error("Error deleting branch:", err);
        await showToast(gettext("Error deleting branch: ") + err);
      }
    });
}

// Wire up the delete-user confirm button.
function bindDeleteUserConfirm() {
  document
    .getElementById("deleteUserConfirmBtn")
    ?.addEventListener("click", async () => {
      const userId = document.getElementById("deleteUserId").value;
      try {
        const resp = await fetch(`${BASE_URL}/api/users/${userId}/`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) {
          const err = await resp.json();
          await showToast(
            gettext("Error removing user from organization: ") +
              JSON.stringify(err),
          );
        } else {
          await showToast(
            gettext("User removed from organization successfully!"),
          );
          const orgId = parentOrgID;
          if (orgId) {
            fetchOrgUsers(orgId);
          }
          document.getElementById("selectedUserDetails").style.display = "none";
          // Close modal
          const modal = bootstrap.Modal.getInstance(
            document.getElementById("deleteUserModal"),
          );
          modal?.hide();
        }
      } catch (err) {
        console.error(gettext("Error deleting user:"), err);
        await showToast(gettext("Error deleting user: ") + err);
      }
    });
}

// Wire up the delete-suborg confirm button.
function bindDeleteSuborgConfirm() {
  document
    .getElementById("deleteSuborgConfirmBtn")
    ?.addEventListener("click", async () => {
      const suborgId = document.getElementById("deleteSuborgId").value;
      try {
        const resp = await fetch(
          `${BASE_URL}/api/suborganisations/${suborgId}/`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!resp.ok) {
          const err = await resp.json();
          await showToast(
            gettext("Error deleting suborg: ") + JSON.stringify(err),
          );
        } else {
          await showToast(gettext("Suborganisation deleted successfully!"));
          fetchSubOrgs();
          // Close modal
          const modal = bootstrap.Modal.getInstance(
            document.getElementById("deleteSuborgModal"),
          );
          modal?.hide();
        }
      } catch (err) {
        console.error("Error deleting suborg:", err);
        await showToast(gettext("Error deleting suborg: ") + err);
      }
    });
}

document.addEventListener("DOMContentLoaded", async () => {
  makeActiveInNav("/select-sub-org");

  await validateToken();

  try {
    await fetchSubOrgs();

    bindManageMembershipListeners();
    bindActionButtons();
    bindModalFormSubmits();
  } finally {
    // Both of these run on every path, which is the point of the finally.
    //
    // fetchSubOrgs swallows its own errors and returns early, so a failed read
    // is indistinguishable here from a successful one that found no org_admin
    // role — and that is the safe reading: isActingUserOrgAdmin defaults to
    // false, so not knowing gates the row shut instead of leaving it as the
    // markup shipped it.
    applyAdminVisibility();

    // Reveal the row only once its contents have settled. Which buttons this
    // user gets is an API answer, and the Global shortcuts are appended from the
    // same one, so revealing any earlier means showing buttons that are about to
    // be hidden and shifting in ones that are about to appear. A row that ends
    // up empty still beats a permanently blank corner of the page.
    document.getElementById("admin-buttons")?.classList.remove("invisible");
  }

  bindDeleteBranchConfirm();
  bindDeleteUserConfirm();
  bindDeleteSuborgConfirm();
});
