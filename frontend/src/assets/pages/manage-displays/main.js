import * as bootstrap from "bootstrap";
import "./style.scss";
import {
  makeActiveInNav,
  token,
  selectedBranchID,
  showToast,
  autoHyphenate,
  initSignOutButton,
} from "../../utils/utils";
import { gettext } from "../../utils/locales";
import Sortable from "sortablejs";
import {
  DEFAULT_ASPECT_RATIO,
  DISPLAYABLE_ASPECT_RATIOS,
  getAspectRatioDefinition,
} from "../../utils/availableAspectRatios";

makeActiveInNav("/manage-displays");

import { Calendar } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import { BASE_URL, createLiveReloadEventSource } from "../../utils/constants";
import { mountPersistentRenderPreview } from "../content-engine/modules/utils/renderPreview.js";

// -------------------------
// LOCALE SETUP
// -------------------------
const calendarLocale = document.documentElement.lang || "da";

// -------------------------
// GLOBAL STATE & MODALS
// -------------------------
let groupsData = [];
let displaysData = [];
let scheduledEvents = [];
let recurringEvents = [];
let slideshowPlaylists = [];
let slideshows = [];
let calendar = null;
let selectedGroupIds = [];
let ungroupedDisplays = [];
let currentView = "calendar";
let registrationUrlModal;
let addGroupModal,
  editGroupModal,
  editDisplayModal,
  addScheduledModal,
  editScheduledModal,
  addRecurringScheduledModal,
  editRecurringScheduledModal;
let apiKey = null;
// Handle for the live "currently playing" preview iframe in the edit-display
// modal; torn down when the modal closes so its video/network activity stops.
let displayPreviewHandle = null;

// Multi-select state for displays
let selectedDisplayIds = new Set();
let lastClickedDisplayInfo = null;

// Tracks which group IDs are currently collapsed, so state survives refreshData
const collapsedGroupIds = new Set();

// Drag tracking
let globalIsDragging = false;
let currentlyDraggingDisplayId = null;
let currentlyDraggingFromGroupId = null;
let headerDropHandled = false;
let dragOverTimer = null;
let dragOverGroupEl = null;

const combineToggleCreate = document.getElementById("combineWithDefaultToggle");
const combineToggleEdit = document.getElementById(
  "editCombineWithDefaultToggle",
);
const combineToggleRecurringCreate = document.getElementById(
  "recurringCombineWithDefaultToggle",
);
const combineToggleRecurringEdit = document.getElementById(
  "editRecurringCombineWithDefaultToggle",
);

const combineInputMappings = [
  {
    toggleInput: combineToggleCreate,
    slideDropdownId: "scheduledSlideshowSelect",
    groupDropdownId: "scheduledGroup",
    toggleWarningContainerId: "toggleWarningCreate",
  },
  {
    toggleInput: combineToggleEdit,
    slideDropdownId: "editScheduledSlideshowSelect",
    groupDropdownId: "editScheduledGroup",
    toggleWarningContainerId: "toggleWarningEdit",
  },
  {
    toggleInput: combineToggleRecurringCreate,
    slideDropdownId: "recurringScheduledSlideshowSelect",
    groupDropdownId: "recurringScheduledGroup",
    toggleWarningContainerId: "recurringToggleWarningCreate",
  },
  {
    toggleInput: combineToggleRecurringEdit,
    slideDropdownId: "editRecurringScheduledSlideshowSelect",
    groupDropdownId: "editRecurringScheduledGroup",
    toggleWarningContainerId: "editRecurringToggleWarning",
  },
];

async function fetchAPIKey() {
  try {
    // Fetch the API key from your endpoint.
    const response = await fetch(
      `${BASE_URL}/api/branch-api-key?branch_id=${selectedBranchID}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (!response.ok) {
      console.error("Failed to fetch API key:", response.statusText);
      alert(gettext("Failed to fetch API key."));
      document.getElementById("copy-api-key-btn").style.display = "none";
    }

    const data = await response.json();
    apiKey = data.api_key;
  } catch (error) {
    console.error("Error fetching registration URL:", error);
    alert(gettext("Error fetching registration URL."));
  }
}

function ensureAspectRatioOption(selectElement, ratioValue) {
  if (!selectElement || !ratioValue) {
    return;
  }

  const existingOption = Array.from(selectElement.options).find(
    (option) => option.value === ratioValue,
  );
  if (existingOption) {
    return;
  }

  const definition = getAspectRatioDefinition(ratioValue);
  const option = document.createElement("option");
  option.value = ratioValue;
  option.textContent = definition?.label || ratioValue;
  selectElement.appendChild(option);
}

function populateAspectRatioSelect(
  selectElement,
  {
    includePlaceholder = true,
    selectedValue = null,
    placeholderText = gettext("Select aspect ratio"),
    placeholderValue = "",
    placeholderSelectedWhenEmpty = true,
    placeholderDisabled = true,
  } = {},
) {
  if (!selectElement) {
    return;
  }

  const resolvedSelected = selectedValue ?? selectElement.value ?? "";

  selectElement.innerHTML = "";

  if (includePlaceholder) {
    const placeholderOption = document.createElement("option");
    placeholderOption.value = placeholderValue;
    placeholderOption.textContent = placeholderText;
    placeholderOption.disabled = placeholderDisabled;
    placeholderOption.selected =
      placeholderSelectedWhenEmpty && !resolvedSelected;
    selectElement.appendChild(placeholderOption);
  }

  DISPLAYABLE_ASPECT_RATIOS.forEach((ratio) => {
    const option = document.createElement("option");
    option.value = ratio.value;
    option.textContent = ratio.label;
    selectElement.appendChild(option);
  });

  if (resolvedSelected) {
    ensureAspectRatioOption(selectElement, resolvedSelected);
    selectElement.value = resolvedSelected;
  } else if (!includePlaceholder) {
    selectElement.value = DEFAULT_ASPECT_RATIO;
  }
}

function setAspectRatioSelectValue(selectElement, ratioValue) {
  if (!selectElement) {
    return;
  }

  const resolvedValue = ratioValue || DEFAULT_ASPECT_RATIO;
  ensureAspectRatioOption(selectElement, resolvedValue);
  selectElement.value = resolvedValue;
}
[
  {
    element: document.getElementById("addGroupAspectRatio"),
  },
  {
    element: document.getElementById("editGroupAspectRatio"),
  },
  {
    element: document.getElementById("editDisplayAspectRatio"),
  },
  {
    element: document.getElementById("registrationAspectRatio"),
    options: {
      placeholderText: gettext("Default (16:9)"),
      placeholderValue: "",
      placeholderSelectedWhenEmpty: true,
      placeholderDisabled: false,
    },
  },
].forEach(({ element, options }) =>
  populateAspectRatioSelect(element, options),
);

/**
 * Creates a user-friendly error message based on the backend error response.
 * @param {*} errorData - The error response data
 * @param {*} fallback - Fallback message to use if the error message from the backend is not recognized or missing.
 * @return {string} - The user-friendly error message to display
 */
function createErrorMessage(
  errorData,
  fallback = gettext("An error occurred during scheduling"),
) {
  const knownMessages = {
    "Cannot schedule an override as other recurring content is already present":
      gettext(
        "Cannot schedule an override as other recurring content is already present",
      ),
    "Cannot schedule content as a recurring override is already present":
      gettext(
        "Cannot schedule content as a recurring override is already present",
      ),
    "Cannot schedule an override as other content is present": gettext(
      "Cannot schedule an override as other content is present",
    ),
    "Cannot schedule content as an override is present": gettext(
      "Cannot schedule content as an override is present",
    ),
  };

  let message = fallback;
  if (errorData["message"] && errorData["message"][0] in knownMessages) {
    message = knownMessages[errorData["message"][0]];
  }

  const conflict = errorData["conflict"]
    ? ": '" + errorData["conflict"][0] + "'"
    : "";

  const currentOccurrenceInfo = errorData["current_occurrence"]
    ? `${gettext("on")} ${errorData["current_occurrence"][0]}`
    : "";
  return `${message} ${conflict} ${currentOccurrenceInfo}`;
}

function showConfirmModal(message, onConfirm) {
  const confirmModalEl = document.getElementById("confirmModal");
  const confirmModal = new bootstrap.Modal(confirmModalEl);

  // Force a higher z-index on the modal element.
  confirmModalEl.style.zIndex = "2000"; // Adjust as needed

  // When the modal is shown, adjust the backdrop's z-index too.
  confirmModalEl.addEventListener(
    "shown.bs.modal",
    function () {
      const backdrops = document.getElementsByClassName("modal-backdrop");
      if (backdrops.length > 0) {
        // Set the last added backdrop to a lower z-index than our modal.
        backdrops[backdrops.length - 1].style.zIndex = "1999";
      }
    },
    { once: true },
  );

  // Set the custom message.
  document.getElementById("confirmModalMessage").textContent = message;

  // Replace previous click listeners by cloning the button.
  const oldOkButton = document.getElementById("confirmOkButton");
  const newOkButton = oldOkButton.cloneNode(true);
  oldOkButton.parentNode.replaceChild(newOkButton, oldOkButton);

  newOkButton.addEventListener("click", function () {
    onConfirm();
    confirmModal.hide();
  });

  confirmModal.show();
}

async function deleteDisplay() {
  const displayIdEl = document.getElementById("editDisplayId");
  if (!displayIdEl) {
    console.error("deleteDisplay: editDisplayId element not found");
    showToast(gettext("Internal error: missing display id."), gettext("Error"));
    return;
  }
  const displayId = displayIdEl.value;
  showConfirmModal(
    gettext("Are you sure you want to delete this display?"),
    async () => {
      try {
        const res = await fetch(
          `${BASE_URL}/api/display-websites/${displayId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (res.ok) {
          // Drop the deleted display from the selection so it can't linger as
          // a ghost id (wrong context-menu count / false "could not delete").
          selectedDisplayIds.delete(Number(displayId));
          await refreshData();
          if (editDisplayModal) {
            editDisplayModal.hide();
          }
        } else {
          console.error("Failed to delete display");
        }
      } catch (error) {
        console.error("Error deleting display:", error);
      }
    },
  );
}

function getDistinctColor(id) {
  const hue = (id * 137) % 360;
  return `hsl(${hue}, 70%, 50%)`;
}

function validateDisplayGroupAspectRatio(displayId, targetGroupId) {
  const display = displaysData.find((d) => d.id === displayId);
  if (!display) return false;

  if (
    targetGroupId === null ||
    targetGroupId === undefined ||
    Number.isNaN(targetGroupId)
  ) {
    return true;
  }

  const targetGroup = groupsData.find((g) => g.id === targetGroupId);
  if (!targetGroup) return false;

  const displayAspectRatio = display.aspect_ratio || DEFAULT_ASPECT_RATIO;
  const groupAspectRatio = targetGroup.aspect_ratio || DEFAULT_ASPECT_RATIO;

  return displayAspectRatio === groupAspectRatio;
}

function getGroupIdFromElement(groupEl) {
  if (!groupEl) return null;
  const groupIdAttr = groupEl.getAttribute("data-group-id");
  if (!groupIdAttr || groupIdAttr === "inactive") {
    return null;
  }
  const parsedId = parseInt(groupIdAttr, 10);
  return Number.isNaN(parsedId) ? null : parsedId;
}

function populateSlideshowPlaylistDropdown(
  dropdownId,
  selectedValue = null,
  placeholder = gettext("Please select a default slideshow playlist..."),
  aspectRatioFilter = null,
) {
  let filteredPlaylists = slideshowPlaylists;
  if (aspectRatioFilter) {
    filteredPlaylists = slideshowPlaylists.filter(
      (playlist) => playlist.aspect_ratio === aspectRatioFilter,
    );
  }
  populateDropdown(dropdownId, filteredPlaylists, placeholder, selectedValue);
}

async function loadGroups() {
  try {
    const res = await fetch(
      `${BASE_URL}/api/display-website-groups/?branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      groupsData = await res.json();

      // On first load, select all groups by default.
      if (selectedGroupIds.length === 0) {
        selectedGroupIds = groupsData.map((g) => g.id);
      }
    } else {
      console.error("Failed to load groups:", res.statusText);
    }
  } catch (error) {
    console.error("Error loading groups:", error);
  }
}
function openAddGroupModal() {
  document.getElementById("addGroupName").value = "";

  // Check which default content type is selected.
  const defaultContentType = document.querySelector(
    'input[name="defaultContentType"]:checked',
  ).value;

  if (defaultContentType === "slideshow") {
    // Show slideshow container, hide playlist container.
    document.getElementById("addDefaultSlideshowContainer").style.display =
      "block";
    document.getElementById("addDefaultPlaylistContainer").style.display =
      "none";
    // Populate the slideshow dropdown.
    populateSlideshowsDropdown(
      "addGroupDefaultSlideshow",
      null,
      gettext("Select a default slideshow"),
      DEFAULT_ASPECT_RATIO,
    );
  } else {
    // Show playlist container, hide slideshow container.
    document.getElementById("addDefaultSlideshowContainer").style.display =
      "none";
    document.getElementById("addDefaultPlaylistContainer").style.display =
      "block";
    // Populate the playlist dropdown.
    populateSlideshowPlaylistDropdown(
      "addGroupDefaultPlaylist",
      null,
      gettext("Select a default slideshow playlist"),
      DEFAULT_ASPECT_RATIO,
    );
  }

  if (addGroupModal) {
    addGroupModal.show();
  }
}

function openEditGroupModal(groupId) {
  const group = groupsData.find((g) => g.id === groupId);
  if (!group) return;
  document.getElementById("editGroupId").value = group.id;
  document.getElementById("editGroupName").value = group.name;
  const editGroupAspectRatioSelect = document.getElementById(
    "editGroupAspectRatio",
  );
  setAspectRatioSelectValue(editGroupAspectRatioSelect, group.aspect_ratio);

  // Check which default content is set
  if (group.default_slideshow) {
    // Set the radio button for slideshow
    document.getElementById("editDefaultSlideshow").checked = true;
    // Show slideshow container, hide playlist container
    document.getElementById("editDefaultSlideshowContainer").style.display =
      "block";
    document.getElementById("editDefaultPlaylistContainer").style.display =
      "none";
    // Populate the slideshow dropdown with manage_content and set the current selection
    populateSlideshowsDropdown(
      "editGroupDefaultSlideshow",
      group.default_slideshow.id,
      gettext("Select a default slideshow"),
      group.aspect_ratio || DEFAULT_ASPECT_RATIO,
    );
  } else if (group.default_playlist) {
    // Set the radio button for playlist
    document.getElementById("editDefaultPlaylist").checked = true;
    // Show playlist container, hide slideshow container
    document.getElementById("editDefaultSlideshowContainer").style.display =
      "none";
    document.getElementById("editDefaultPlaylistContainer").style.display =
      "block";
    // Populate the playlist dropdown with slideshowPlaylists and set the current selection
    populateSlideshowPlaylistDropdown(
      "editGroupDefaultPlaylist",
      group.default_playlist.id,
      gettext("Select a default slideshow playlist"),
      group.aspect_ratio || DEFAULT_ASPECT_RATIO,
    );
  }
  if (editGroupModal) {
    editGroupModal.show();
  }
}

async function saveGroupChanges() {
  const groupId = document.getElementById("editGroupId").value;
  const groupName = document.getElementById("editGroupName").value.trim();
  const aspectRatio = document.getElementById("editGroupAspectRatio").value;

  if (!groupName) {
    alert(gettext("Group name cannot be empty!"));
    return;
  }
  if (!aspectRatio) {
    alert(gettext("Please select an aspect ratio."));
    return;
  }

  let payload = { name: groupName, aspect_ratio: aspectRatio };

  // Check which default content type is selected
  const defaultContentType = document.querySelector(
    'input[name="editDefaultContentType"]:checked',
  ).value;
  if (defaultContentType === "slideshow") {
    const slideshowId = document.getElementById(
      "editGroupDefaultSlideshow",
    ).value;
    if (!slideshowId) {
      alert(gettext("Please select a default slideshow."));
      return;
    }
    payload.default_slideshow_id = parseInt(slideshowId);
    payload.default_playlist_id = null; // Clear playlist
  } else if (defaultContentType === "playlist") {
    const playlistId = document.getElementById(
      "editGroupDefaultPlaylist",
    ).value;
    if (!playlistId) {
      alert(gettext("Please select a default playlist."));
      return;
    }
    payload.default_playlist_id = parseInt(playlistId);
    payload.default_slideshow_id = null; // Clear slideshow
  }

  try {
    const res = await fetch(
      `${BASE_URL}/api/display-website-groups/${groupId}/?branch_id=${selectedBranchID}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
    );
    if (res.ok) {
      await refreshData();
      await refreshCalendarEvents();
      if (editGroupModal) {
        editGroupModal.hide();
      }
    } else {
      console.error("Failed to update group");
    }
  } catch (error) {
    console.error("Error updating group:", error);
  }
}

async function deleteGroup() {
  const groupId = document.getElementById("editGroupId").value;
  if (!groupId) return;

  showConfirmModal(
    gettext("Are you sure you want to delete this group?"),
    async () => {
      try {
        const res = await fetch(
          `${BASE_URL}/api/display-website-groups/${groupId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (res.ok) {
          // Drop the deleted group from the selection before refetching:
          // the scheduled/recurring-content endpoints 404 when asked for a
          // group id that no longer exists, which would silently leave the
          // calendar showing the deleted group's events as "Unknown Group".
          selectedGroupIds = selectedGroupIds.filter(
            (id) => id !== Number(groupId),
          );
          await refreshData();
          await refreshCalendarEvents();
          if (editGroupModal) {
            editGroupModal.hide();
          }
          showToast(gettext("Group deleted"), gettext("Success"));
        } else {
          let err = null;
          try {
            err = await res.json();
          } catch {
            err = { status: res.status, statusText: res.statusText };
          }
          console.error("Failed to delete group", err);
          showToast(JSON.stringify(err), gettext("Error"));
        }
      } catch (error) {
        console.error("Error deleting group:", error);
        showToast(String(error), gettext("Error"));
      }
    },
  );
}

/** Resolve the display being edited from its group/display ids, or null if missing. */
function resolveDisplayForEdit(groupId, displayId) {
  let group;

  // Handle ungrouped displays (inactive screens)
  if (groupId === "inactive") {
    group = { displays: ungroupedDisplays };
  } else {
    // Check if group exist
    group = groupsData.find((g) => g.id === groupId);
    if (!group) {
      console.warn("openEditDisplayModal: group not found", groupId);
      return null;
    }
  }

  // Check if display exist in the group
  const display =
    group.displays && group.displays.find((d) => d.id === displayId);
  if (!display) {
    console.warn("openEditDisplayModal: display not found", displayId);
    return null;
  }
  return display;
}

/** Set the aspect-ratio select + notice; the field is locked when the display is in a group. */
function populateEditAspectRatioField(display, groupId) {
  const editDisplayAspectRatioEl = document.getElementById(
    "editDisplayAspectRatio",
  );
  const aspectRatioNoticeEl = document.getElementById(
    "editDisplayAspectRatioNotice",
  );

  if (editDisplayAspectRatioEl) {
    setAspectRatioSelectValue(editDisplayAspectRatioEl, display.aspect_ratio);

    const isInGroup =
      groupId !== "inactive" && groupId !== null && groupId !== undefined;

    editDisplayAspectRatioEl.disabled = isInGroup;

    if (aspectRatioNoticeEl) {
      if (isInGroup) {
        aspectRatioNoticeEl.removeAttribute("hidden");
      } else {
        aspectRatioNoticeEl.setAttribute("hidden", "true");
      }
    }
  } else if (aspectRatioNoticeEl) {
    aspectRatioNoticeEl.setAttribute("hidden", "true");
  }
}

/**
 * Populate the group select, disabling groups whose aspect ratio is incompatible,
 * and wire the group/aspect-ratio change handlers that keep the two in sync.
 */
function populateEditDisplayGroupSelect(display, groupId) {
  const editDisplayGroupSelectEl = document.getElementById("editDisplayGroup");
  if (!editDisplayGroupSelectEl) return;

  const editDisplayAspectRatioEl = document.getElementById(
    "editDisplayAspectRatio",
  );
  const aspectRatioNoticeEl = document.getElementById(
    "editDisplayAspectRatioNotice",
  );

  editDisplayGroupSelectEl.innerHTML = "";

  const inactiveOpt = document.createElement("option");
  inactiveOpt.value = "";
  inactiveOpt.textContent = gettext("Inactive (No Group)");
  editDisplayGroupSelectEl.appendChild(inactiveOpt);

  groupsData.forEach((g) => {
    const opt = document.createElement("option");
    opt.value = g.id;
    opt.textContent = g.aspect_ratio ? `${g.name} (${g.aspect_ratio})` : g.name;
    editDisplayGroupSelectEl.appendChild(opt);
  });

  const syncGroupOptions = (currentAspectRatio) => {
    const resolved = currentAspectRatio || DEFAULT_ASPECT_RATIO;
    for (const opt of editDisplayGroupSelectEl.options) {
      if (!opt.value) continue;
      const g = groupsData.find((grp) => String(grp.id) === opt.value);
      opt.disabled = !!(g?.aspect_ratio && g.aspect_ratio !== resolved);
    }
  };

  syncGroupOptions(display.aspect_ratio);

  if (groupId === "inactive" || groupId === null || groupId === undefined) {
    editDisplayGroupSelectEl.value = "";
  } else {
    editDisplayGroupSelectEl.value = groupId;
  }

  editDisplayGroupSelectEl.onchange = (e) => {
    const newGroupIdVal = e.target.value;
    const newGroupIdNum = newGroupIdVal ? parseInt(newGroupIdVal, 10) : null;
    const isNowInGroup = newGroupIdNum !== null;

    if (editDisplayAspectRatioEl) {
      if (isNowInGroup) {
        const targetGroup = groupsData.find((g) => g.id === newGroupIdNum);
        if (targetGroup) {
          setAspectRatioSelectValue(
            editDisplayAspectRatioEl,
            targetGroup.aspect_ratio,
          );
        }
        editDisplayAspectRatioEl.disabled = true;
      } else {
        editDisplayAspectRatioEl.disabled = false;
      }
    }

    if (aspectRatioNoticeEl) {
      if (isNowInGroup) {
        aspectRatioNoticeEl.removeAttribute("hidden");
      } else {
        aspectRatioNoticeEl.setAttribute("hidden", "true");
      }
    }
  };

  if (editDisplayAspectRatioEl) {
    editDisplayAspectRatioEl.onchange = () => {
      syncGroupOptions(editDisplayAspectRatioEl.value);
    };
  }
}

/** Build and set the open-screen URL field for the display. */
function populateEditDisplayUrlField(display) {
  const editDisplayUrlInputEl = document.getElementById("editDisplayUrlInput");
  // Build URL dynamically using current domain
  const urlPath =
    "/open-screen?displayWebsiteId=" +
    display.id +
    "&apiKey=" +
    (apiKey || "") +
    "&mode=slideshow-player";
  const fullUrl = window.location.origin + urlPath;
  if (editDisplayUrlInputEl) editDisplayUrlInputEl.value = fullUrl;
}

function openEditDisplayModal(groupId, displayId) {
  const copyNotification = document.getElementById("copyNotification");
  if (copyNotification) copyNotification.style.display = "none";

  const display = resolveDisplayForEdit(groupId, displayId);
  if (!display) return;

  const editDisplayGroupIdEl = document.getElementById("editDisplayGroupId");
  const editDisplayIdEl = document.getElementById("editDisplayId");
  const editDisplayNameEl = document.getElementById("editDisplayName");

  if (editDisplayGroupIdEl) editDisplayGroupIdEl.value = groupId;
  if (editDisplayIdEl) editDisplayIdEl.value = displayId;
  if (editDisplayNameEl) editDisplayNameEl.value = display.name || "";

  populateEditAspectRatioField(display, groupId);
  populateEditDisplayGroupSelect(display, groupId);
  populateEditDisplayUrlField(display);

  // Show a live, read-only preview of what the display is currently playing in
  // the persistent render iframe (booted once, then driven by postMessage, so
  // reopening the modal doesn't re-bootstrap the renderer). Runs as the
  // logged-in user (no apiKey) so it authenticates with the bearer token and
  // never writes to the shared localStorage.
  const previewContainer = document.getElementById("displayPreview");
  if (previewContainer) {
    if (!displayPreviewHandle) {
      displayPreviewHandle = mountPersistentRenderPreview(previewContainer);
    }
    displayPreviewHandle.show({
      kind: "screen-preview",
      displayWebsiteId: display.id,
    });
  }

  if (editDisplayModal) {
    editDisplayModal.show();
  }
}

function copyDisplayUrl() {
  const inputEl = document.getElementById("editDisplayUrlInput");
  if (!inputEl) {
    console.warn("copyDisplayUrl: editDisplayUrlInput not found");
    showToast(gettext("No URL to copy."), gettext("Error"));
    return;
  }
  const url = inputEl.value || "";
  navigator.clipboard
    .writeText(url)
    .then(() => {
      const note = document.getElementById("copyNotification");
      if (note) note.style.display = "block";
    })
    .catch((err) => {
      console.error("Failed to copy: ", err);
      showToast(gettext("Failed to copy URL."), gettext("Error"));
    });
}

/**
 * Read and validate the edit-display form. Returns the field values, or null
 * (after surfacing the relevant message) when required fields are missing.
 */
function readDisplayEditForm() {
  const displayIdEl = document.getElementById("editDisplayId");
  const displayNameEl = document.getElementById("editDisplayName");
  const aspectRatioEl = document.getElementById("editDisplayAspectRatio");

  if (!displayIdEl) {
    console.error("saveDisplayChanges: editDisplayId element not found");
    showToast(gettext("Internal error: missing display id."), gettext("Error"));
    return null;
  }
  const displayId = displayIdEl.value;
  const displayName = displayNameEl ? displayNameEl.value.trim() : "";
  const aspectRatioLocked = aspectRatioEl ? aspectRatioEl.disabled : false;
  const aspectRatio = aspectRatioEl ? aspectRatioEl.value : "";

  if (!displayName) {
    alert(gettext("Display name cannot be empty!"));
    return null;
  }
  if (!aspectRatioLocked && !aspectRatio) {
    alert(gettext("Please select an aspect ratio."));
    return null;
  }

  return { displayId, displayName, aspectRatioLocked, aspectRatio };
}

/**
 * If the group selection changed, validate aspect-ratio compatibility and write
 * the new group onto the payload. Returns false (after a toast) when the move is
 * blocked, true otherwise.
 */
function applyDisplayGroupChange(displayId, payload) {
  const editDisplayGroupSelectEl = document.getElementById("editDisplayGroup");
  if (!editDisplayGroupSelectEl) return true;

  const currentDisplay = displaysData.find(
    (d) => d.id === parseInt(displayId, 10),
  );
  const originalGroupId = currentDisplay
    ? currentDisplay.display_website_group
    : null;
  const newGroupIdValue = editDisplayGroupSelectEl.value;
  const newGroupId = newGroupIdValue ? parseInt(newGroupIdValue, 10) : null;

  if (originalGroupId === newGroupId) {
    return true;
  }

  if (
    newGroupId !== null &&
    !validateDisplayGroupAspectRatio(parseInt(displayId, 10), newGroupId)
  ) {
    const targetGroup = groupsData.find((g) => g.id === newGroupId);
    const displayObj = displaysData.find(
      (d) => d.id === parseInt(displayId, 10),
    );
    if (targetGroup) {
      showToast(
        gettext(
          'Cannot move display to group "%(groupName)s" — aspect ratios must match. (%(displayAR)s vs %(groupAR)s)',
        )
          .replace("%(groupName)s", targetGroup.name)
          .replace(
            "%(displayAR)s",
            displayObj?.aspect_ratio || DEFAULT_ASPECT_RATIO,
          )
          .replace(
            "%(groupAR)s",
            targetGroup.aspect_ratio || DEFAULT_ASPECT_RATIO,
          ),
        "Error",
      );
    }
    return false;
  }

  payload.display_website_group = newGroupId;
  return true;
}

async function saveDisplayChanges() {
  const form = readDisplayEditForm();
  if (!form) return;

  try {
    const payload = { name: form.displayName };
    if (!form.aspectRatioLocked) {
      payload.aspect_ratio = form.aspectRatio;
    }

    if (!applyDisplayGroupChange(form.displayId, payload)) {
      return;
    }

    const res = await fetch(
      `${BASE_URL}/api/display-websites/${form.displayId}/?branch_id=${selectedBranchID}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
    );
    if (res.ok) {
      await refreshData();
      if (editDisplayModal) {
        editDisplayModal.hide();
      }
    } else {
      console.error("Failed to update display");
    }
  } catch (error) {
    console.error("Error updating display:", error);
  }
}

function clearDragOverTimer() {
  if (dragOverTimer) {
    clearTimeout(dragOverTimer);
    dragOverTimer = null;
  }
  if (dragOverGroupEl) {
    dragOverGroupEl.classList.remove("drag-over-target");
    dragOverGroupEl = null;
  }
}

function warnIfAspectRatioMismatch(idsToMove, targetGroupId) {
  const invalidId = idsToMove.find(
    (id) => !validateDisplayGroupAspectRatio(id, targetGroupId),
  );
  if (invalidId === undefined) return false;
  const display = displaysData.find((d) => d.id === invalidId);
  const targetGroup = groupsData.find((g) => g.id === targetGroupId);
  if (targetGroup) {
    showToast(
      gettext(
        'Cannot move display "%(displayName)s" (%(displayAR)s) to group "%(groupName)s" (%(groupAR)s). Aspect ratios must match.',
      )
        .replace("%(displayName)s", display?.name)
        .replace("%(displayAR)s", display?.aspect_ratio || DEFAULT_ASPECT_RATIO)
        .replace("%(groupName)s", targetGroup.name)
        .replace(
          "%(groupAR)s",
          targetGroup.aspect_ratio || DEFAULT_ASPECT_RATIO,
        ),
      "Error",
    );
  }
  return true;
}

async function batchMoveDisplays(idsToMove, targetGroupId) {
  const results = await Promise.all(
    idsToMove.map((id) =>
      fetch(
        `${BASE_URL}/api/display-websites/${id}/?branch_id=${selectedBranchID}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ display_website_group: targetGroupId }),
        },
      ),
    ),
  );
  if (!results.every((r) => r.ok)) {
    showToast(gettext("Error moving one or more displays"), "Error");
  }
  idsToMove.forEach((id, i) => {
    if (results[i].ok) selectedDisplayIds.delete(id);
  });
  await refreshData();
}

function attachCollapsedGroupDropHandlers(
  groupDiv,
  getDisplaysEl,
  targetGroupId,
) {
  const isCollapsed = () => {
    const el = getDisplaysEl();
    return !el || el.style.display === "none";
  };

  groupDiv.addEventListener("dragleave", (e) => {
    if (e.relatedTarget && groupDiv.contains(e.relatedTarget)) return;
    groupDiv.classList.remove("drag-over-target");
    dragOverGroupEl = null;
  });

  groupDiv.addEventListener("dragover", (e) => {
    if (!globalIsDragging) return;
    if (!isCollapsed()) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (dragOverGroupEl !== groupDiv) {
      dragOverGroupEl = groupDiv;
      groupDiv.classList.add("drag-over-target");
    }
  });

  groupDiv.addEventListener("drop", async (e) => {
    if (!isCollapsed()) return;
    e.preventDefault();
    groupDiv.classList.remove("drag-over-target");
    dragOverGroupEl = null;
    if (!currentlyDraggingDisplayId || Number.isNaN(currentlyDraggingDisplayId))
      return;
    if (targetGroupId === currentlyDraggingFromGroupId) {
      await refreshData();
      return;
    }
    const isMultiMove =
      selectedDisplayIds.size > 1 &&
      selectedDisplayIds.has(currentlyDraggingDisplayId);
    const idsToMove = isMultiMove
      ? [...selectedDisplayIds]
      : [currentlyDraggingDisplayId];

    if (warnIfAspectRatioMismatch(idsToMove, targetGroupId)) {
      await refreshData();
      return;
    }

    collapsedGroupIds.delete(targetGroupId);
    headerDropHandled = true;
    try {
      await batchMoveDisplays(idsToMove, targetGroupId);
    } catch (error) {
      collapsedGroupIds.add(targetGroupId);
      headerDropHandled = false;
      console.error("Error moving display to collapsed group:", error);
      showToast(gettext("Error moving display"), "Error");
      await refreshData();
    }
  });
}

function updateDisplaySelectionVisuals() {
  document.querySelectorAll(".display-item").forEach((item) => {
    const id = parseInt(item.getAttribute("data-display-id"), 10);
    if (selectedDisplayIds.has(id)) {
      item.classList.add("selected");
    } else {
      item.classList.remove("selected");
    }
  });
}

function toggleDisplaySelection(displayId, groupId, ctrlKey, shiftKey) {
  if (
    shiftKey &&
    lastClickedDisplayInfo &&
    lastClickedDisplayInfo.groupId === groupId
  ) {
    const group =
      groupId === "inactive" || groupId === null
        ? { displays: ungroupedDisplays }
        : groupsData.find((g) => g.id === groupId);
    if (group) {
      const displays = group.displays || [];
      const lastIdx = displays.findIndex(
        (d) => d.id === lastClickedDisplayInfo.displayId,
      );
      const currentIdx = displays.findIndex((d) => d.id === displayId);
      if (lastIdx !== -1 && currentIdx !== -1) {
        const start = Math.min(lastIdx, currentIdx);
        const end = Math.max(lastIdx, currentIdx);
        for (let i = start; i <= end; i++) {
          selectedDisplayIds.add(displays[i].id);
        }
      }
    }
  } else if (shiftKey || ctrlKey) {
    if (selectedDisplayIds.has(displayId)) {
      selectedDisplayIds.delete(displayId);
    } else {
      selectedDisplayIds.add(displayId);
    }
    lastClickedDisplayInfo = { displayId, groupId };
  } else {
    selectedDisplayIds.clear();
    selectedDisplayIds.add(displayId);
    lastClickedDisplayInfo = { displayId, groupId };
  }
  updateDisplaySelectionVisuals();
}

function createContextMenu() {
  const existing = document.getElementById("display-context-menu");
  if (existing) return existing;

  const menu = document.createElement("div");
  menu.id = "display-context-menu";
  menu.setAttribute("popover", "manual");
  document.body.appendChild(menu);

  // Light-dismiss: pointerdown outside the menu closes it
  document.addEventListener("pointerdown", (e) => {
    if (menu.matches(":popover-open") && !menu.contains(e.target)) {
      menu.hidePopover();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") menu.hidePopover();
  });

  document.addEventListener(
    "scroll",
    () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
    },
    true,
  );

  // Clean up anchor-name on the display item when the popover closes
  menu.addEventListener("toggle", (e) => {
    if (e.newState === "closed") {
      const anchored = document.querySelector(
        ".display-item[style*='anchor-name']",
      );
      if (anchored) anchored.style.removeProperty("anchor-name");
    }
  });

  return menu;
}

function showContextMenu(e) {
  e.preventDefault();

  const menu = document.getElementById("display-context-menu");
  if (!menu) return;

  const anchorEl = e.target.closest(".display-item");
  if (!anchorEl) return;

  const prev = document.querySelector(".display-item[style*='anchor-name']");
  if (prev && prev !== anchorEl) prev.style.removeProperty("anchor-name");
  anchorEl.style.setProperty("anchor-name", "--display-context-anchor");

  menu.innerHTML = "";

  const count = selectedDisplayIds.size;
  const deleteItem = document.createElement("div");
  deleteItem.className = "context-menu-item danger";
  deleteItem.innerHTML =
    `<span class="material-symbols-outlined me-2" style="font-size: 18px; vertical-align: middle;">delete</span>` +
    (count > 1
      ? `${gettext("Delete selected")} (${count})`
      : gettext("Delete"));
  deleteItem.addEventListener("click", () => {
    menu.hidePopover();
    deleteSelectedDisplays();
  });
  menu.appendChild(deleteItem);

  menu.showPopover();
}

async function deleteSelectedDisplays() {
  if (selectedDisplayIds.size === 0) return;

  const idsToDelete = [...selectedDisplayIds];
  const count = idsToDelete.length;

  showConfirmModal(
    count === 1
      ? gettext("Are you sure you want to delete this display?")
      : gettext("Are you sure you want to delete %(count)s displays?").replace(
          "%(count)s",
          count,
        ),
    async () => {
      try {
        const results = await Promise.all(
          idsToDelete.map((id) =>
            fetch(
              `${BASE_URL}/api/display-websites/${id}/?branch_id=${selectedBranchID}`,
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
              },
            ),
          ),
        );
        const allOk = results.every((r) => r.ok);
        if (allOk) {
          showToast(
            count === 1
              ? gettext("Display deleted")
              : gettext("%(count)s displays deleted").replace(
                  "%(count)s",
                  count,
                ),
            "Success",
          );
        } else {
          showToast(gettext("Some displays could not be deleted"), "Error");
        }
        idsToDelete.forEach((id, i) => {
          if (results[i].ok) selectedDisplayIds.delete(id);
        });
        await refreshData();
      } catch (error) {
        console.error("Error deleting displays:", error);
        showToast(gettext("Error deleting displays"), "Error");
      }
    },
  );
}

function initSidebarResize() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;

  const minWidth = Math.max(sidebar.offsetWidth, 380);
  sidebar.style.flexBasis = `${minWidth}px`;
  sidebar.style.setProperty("--sidebar-width", `${minWidth}px`);

  const handle = document.createElement("div");
  handle.id = "sidebar-resize-handle";
  sidebar.after(handle);

  let isResizing = false;
  let calendarResizeTimer = null;

  handle.addEventListener("mousedown", (e) => {
    isResizing = true;
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const maxWidth = 700;
    const sidebarLeft = sidebar.getBoundingClientRect().left;
    const newWidth = e.clientX - sidebarLeft;
    if (newWidth >= minWidth && newWidth <= maxWidth) {
      sidebar.style.flexBasis = `${newWidth}px`;
      sidebar.style.setProperty("--sidebar-width", `${newWidth}px`);
      clearTimeout(calendarResizeTimer);
      calendarResizeTimer = setTimeout(() => calendar?.updateSize(), 100);
    }
  });

  document.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
  });
}

async function loadDisplays() {
  try {
    const res = await fetch(
      `${BASE_URL}/api/display-websites/?branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      displaysData = await res.json();
    } else {
      console.error("Failed to load displays:", res.statusText);
    }
  } catch (error) {
    console.error("Error loading displays:", error);
  }
}

async function loadSlideshowPlaylists() {
  try {
    const res = await fetch(
      `${BASE_URL}/api/slideshow-playlists/?branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      slideshowPlaylists = await res.json();
    } else {
      console.error("Failed to load slideshow playlists:", res.statusText);
    }
  } catch (error) {
    console.error("Error loading slideshow playlists:", error);
  }
}

async function loadScheduledEvents() {
  if (selectedGroupIds.length === 0) {
    scheduledEvents = [];
    return;
  }
  const idsParam = selectedGroupIds.join(",");
  try {
    const res = await fetch(
      `${BASE_URL}/api/scheduled-contents/?ids=${idsParam}&branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      scheduledEvents = await res.json();
    } else {
      console.error("Failed to load scheduled events:", res.statusText);
    }
  } catch (error) {
    console.error("Error loading scheduled events:", error);
  }
}

async function loadRecurringScheduledEvents() {
  if (selectedGroupIds.length === 0) {
    recurringEvents = [];
    return;
  }
  const idsParam = selectedGroupIds.join(",");
  try {
    const res = await fetch(
      `${BASE_URL}/api/recurring-scheduled-contents/?ids=${idsParam}&branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      recurringEvents = await res.json();
    } else {
      console.error(
        "Failed to load recurring scheduled events:",
        res.statusText,
      );
    }
  } catch (error) {
    console.error("Error loading recurring scheduled events:", error);
  }
}

async function saveNewGroup() {
  const groupName = document.getElementById("addGroupName").value.trim();
  const aspectRatio = document.getElementById("addGroupAspectRatio").value;

  if (!groupName) {
    alert(gettext("Please enter a group name."));
    return;
  }
  if (!aspectRatio) {
    alert(gettext("Please select an aspect ratio."));
    return;
  }

  // Determine selected default content type
  const contentType = document.querySelector(
    'input[name="defaultContentType"]:checked',
  ).value;
  let payload = { name: groupName, aspect_ratio: aspectRatio };
  if (contentType === "slideshow") {
    const slideshowId = document.getElementById(
      "addGroupDefaultSlideshow",
    ).value;
    if (!slideshowId) {
      alert(gettext("Please select a slideshow."));
      return;
    }
    payload.default_slideshow_id = parseInt(slideshowId);
  } else {
    const playlistId = document.getElementById("addGroupDefaultPlaylist").value;
    if (!playlistId) {
      alert(gettext("Please select a playlist."));
      return;
    }
    payload.default_playlist_id = parseInt(playlistId);
  }
  try {
    const res = await fetch(
      `${BASE_URL}/api/display-website-groups/?branch_id=${selectedBranchID}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
    );
    if (res.ok) {
      await refreshData();
      if (addGroupModal) {
        addGroupModal.hide();
      }
    } else {
      console.error("Failed to create group");
    }
  } catch (error) {
    console.error("Error creating group:", error);
  }
}

function combineGroupsAndDisplays() {
  // One pass over displaysData instead of one filter() per group (was
  // O(groups x displays)).
  const displaysByGroupId = new Map();
  ungroupedDisplays = [];
  displaysData.forEach((display) => {
    const groupId = display.display_website_group;
    if (groupId === null) {
      ungroupedDisplays.push(display);
      return;
    }
    if (!displaysByGroupId.has(groupId)) {
      displaysByGroupId.set(groupId, []);
    }
    displaysByGroupId.get(groupId).push(display);
  });

  groupsData.forEach((group) => {
    group.displays = displaysByGroupId.get(group.id) || [];
  });
}

/**
 * Create the expand/collapse icon used in group headers.
 */
function createGroupExpandIcon() {
  const expandIcon = document.createElement("span");
  expandIcon.classList.add("expand-icon", "material-symbols-outlined");
  expandIcon.textContent = "expand_less";
  expandIcon.style.cursor = "pointer";
  expandIcon.onclick = (e) => {
    // Prevent the header click from firing again
    e.stopPropagation();
    toggleGroup(expandIcon);
  };
  return expandIcon;
}

/**
 * Create a display row (drag handle, tv icon, name, aspect ratio badge, edit
 * icon) with selection and context menu wiring. `groupId` is the id of the
 * group the display belongs to, or "inactive" for ungrouped displays.
 */
function createDisplayItem(display, groupId) {
  const displayDiv = document.createElement("div");
  displayDiv.classList.add("display-item");
  displayDiv.setAttribute("data-display-id", display.id);

  const dragIndicator = document.createElement("span");
  dragIndicator.classList.add("material-symbols-outlined", "me-2");
  dragIndicator.textContent = "drag_indicator";
  dragIndicator.style.color = "var(--gray)";
  displayDiv.appendChild(dragIndicator);

  const tvIcon = document.createElement("span");
  tvIcon.classList.add("material-symbols-outlined", "me-2");
  tvIcon.textContent = "tv";
  tvIcon.style.color = "var(--dark-gray)";
  displayDiv.appendChild(tvIcon);

  const displayTitle = document.createElement("span");
  displayTitle.classList.add("text-truncate");
  displayTitle.textContent = display.name;
  displayTitle.title = display.name;
  displayDiv.appendChild(displayTitle);

  const displayAspectRatioBadge = document.createElement("span");
  displayAspectRatioBadge.classList.add("badge", "bg-info", "ms-2");
  displayAspectRatioBadge.style.fontSize = "0.6rem";
  displayAspectRatioBadge.textContent =
    display.aspect_ratio || DEFAULT_ASPECT_RATIO;
  displayDiv.appendChild(displayAspectRatioBadge);

  const displayEditIcon = document.createElement("span");
  displayEditIcon.classList.add("material-symbols-outlined", "edit-icon-btn");
  displayEditIcon.textContent = "edit";
  displayEditIcon.onclick = (e) => {
    e.stopPropagation();
    openEditDisplayModal(groupId, display.id);
  };
  displayDiv.appendChild(displayEditIcon);

  displayDiv.addEventListener("click", (e) => {
    toggleDisplaySelection(
      display.id,
      groupId,
      e.ctrlKey || e.metaKey,
      e.shiftKey,
    );
  });
  displayDiv.addEventListener("contextmenu", (e) => {
    if (!selectedDisplayIds.has(display.id)) {
      selectedDisplayIds.clear();
      selectedDisplayIds.add(display.id);
      lastClickedDisplayInfo = { displayId: display.id, groupId };
      updateDisplaySelectionVisuals();
    }
    showContextMenu(e);
  });

  return displayDiv;
}

/**
 * Populate a group <select> with the current groups. Optionally prepends a
 * disabled "Select Group" placeholder and appends each group's aspect ratio
 * to its label.
 */
function populateGroupSelect(
  selectEl,
  { includePlaceholder = false, includeAspectRatio = false } = {},
) {
  selectEl.innerHTML = "";

  if (includePlaceholder) {
    const placeholderOpt = document.createElement("option");
    placeholderOpt.value = "";
    placeholderOpt.textContent = gettext("Select Group");
    placeholderOpt.disabled = true;
    placeholderOpt.selected = true;
    selectEl.appendChild(placeholderOpt);
  }

  groupsData.forEach((g) => {
    const opt = document.createElement("option");
    opt.value = g.id;
    opt.textContent =
      includeAspectRatio && g.aspect_ratio
        ? `${g.name} (${g.aspect_ratio})`
        : g.name;
    selectEl.appendChild(opt);
  });
}

/**
 * Show the slideshow or playlist container of a scheduled-content form
 * depending on the selected content type.
 */
function setScheduledContentContainers(
  slideshowContainerId,
  playlistContainerId,
  contentType,
) {
  const isSlideshow = contentType === "slideshow";
  document.getElementById(slideshowContainerId).style.display = isSlideshow
    ? "block"
    : "none";
  document.getElementById(playlistContainerId).style.display = isSlideshow
    ? "none"
    : "block";
}

/**
 * Read the selected slideshow/playlist from a scheduled-content form and set
 * it on the payload. Alerts and returns false when nothing is selected.
 * `clearOther` also nulls out the non-selected content field (for PATCHes).
 */
function applyContentSelectionToPayload(
  payload,
  contentType,
  slideshowSelectId,
  playlistSelectId,
  { clearOther = false } = {},
) {
  if (contentType === "slideshow") {
    const slideshowId = document.getElementById(slideshowSelectId).value;
    if (!slideshowId) {
      alert(gettext("Select Content."));
      return false;
    }
    payload.slideshow_id = parseInt(slideshowId);
    if (clearOther) payload.playlist_id = null;
  } else {
    const playlistId = document.getElementById(playlistSelectId).value;
    if (!playlistId) {
      alert(gettext("Please select a playlist."));
      return false;
    }
    payload.playlist_id = parseInt(playlistId);
    if (clearOther) payload.slideshow_id = null;
  }
  return true;
}

/**
 * Submit a scheduled-content create/update request, refresh the calendar and
 * hide the modal on success, and surface API errors as toasts.
 */
async function submitScheduledContentRequest(
  url,
  method,
  payload,
  { modal, failureMessage, successMessage } = {},
) {
  try {
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await refreshCalendarEvents();
      modal.hide();
      if (successMessage) {
        showToast(successMessage, gettext("Success"));
      }
    } else {
      console.error(failureMessage);
      const data = await res.json();

      const errorMessage = createErrorMessage(data, failureMessage);
      showToast(errorMessage, gettext("Error"));
    }
  } catch (error) {
    console.error(`${failureMessage}:`, error);
    showToast(error, gettext("Error"));
  }
}

function renderUngroupedDisplays() {
  const groupsContainer = document.getElementById("groupsContainer");
  if (!groupsContainer) return;

  const groupDiv = document.createElement("div");
  groupDiv.classList.add("group", "group-ungrouped");
  groupDiv.setAttribute("data-group-id", "inactive");

  const headerDiv = document.createElement("div");
  headerDiv.classList.add("group-header");

  const leftDiv = document.createElement("div");
  leftDiv.classList.add("d-flex", "align-items-center");

  const warningEmoji = document.createElement("span");
  warningEmoji.classList.add("me-2", "ms-1");
  warningEmoji.style.fontSize = "1.3em";
  warningEmoji.innerHTML = '<i class="material-symbols-outlined">warning</i>';
  leftDiv.appendChild(warningEmoji);

  const titleSpan = document.createElement("span");
  titleSpan.classList.add("text-truncate", "fw-bolder");
  titleSpan.textContent = gettext("Inactive Displays");
  titleSpan.title = gettext("Inactive Displays");
  leftDiv.appendChild(titleSpan);

  headerDiv.appendChild(leftDiv);

  const rightDiv = document.createElement("div");
  rightDiv.classList.add("d-flex", "align-items-center");

  const expandIcon = createGroupExpandIcon();
  rightDiv.appendChild(expandIcon);

  headerDiv.appendChild(rightDiv);

  headerDiv.addEventListener("click", () => {
    toggleGroup(expandIcon);
  });

  groupDiv.appendChild(headerDiv);

  const ungroupedDisplaysDiv = document.createElement("div");
  ungroupedDisplaysDiv.classList.add("group-displays");
  ungroupedDisplaysDiv.style.display = "block";

  if (!ungroupedDisplays || ungroupedDisplays.length === 0) {
    const emptyState = document.createElement("div");
    emptyState.classList.add(
      "inactive-empty",
      "text-muted",
      "fst-italic",
      "py-2",
    );
    emptyState.textContent = gettext("No inactive displays");
    ungroupedDisplaysDiv.appendChild(emptyState);
  } else {
    ungroupedDisplays.forEach((display) => {
      ungroupedDisplaysDiv.appendChild(createDisplayItem(display, "inactive"));
    });
  }

  groupDiv.appendChild(ungroupedDisplaysDiv);

  attachCollapsedGroupDropHandlers(groupDiv, () => ungroupedDisplaysDiv, null);

  groupsContainer.appendChild(groupDiv);

  Sortable.create(ungroupedDisplaysDiv, {
    group: { name: "shared", pull: true, put: true },
    animation: 150,
    draggable: ".display-item",
    onStart: function (evt) {
      globalIsDragging = true;
      currentlyDraggingDisplayId = parseInt(
        evt.item.getAttribute("data-display-id"),
        10,
      );
      currentlyDraggingFromGroupId = null;
    },
    onEnd: async function (evt) {
      globalIsDragging = false;
      clearDragOverTimer();
      currentlyDraggingDisplayId = null;
      currentlyDraggingFromGroupId = null;

      if (headerDropHandled) {
        headerDropHandled = false;
        return;
      }

      if (!evt.to || !evt.from) {
        await refreshData();
        return;
      }

      const movedEl = evt.item;
      const movedDisplayId = parseInt(
        movedEl.getAttribute("data-display-id"),
        10,
      );
      if (Number.isNaN(movedDisplayId)) {
        await refreshData();
        return;
      }

      const destinationGroupEl = evt.to.closest(".group");
      if (!destinationGroupEl) {
        await refreshData();
        return;
      }
      const destinationGroupId = getGroupIdFromElement(destinationGroupEl);
      const originGroupId = getGroupIdFromElement(evt.from.closest(".group"));

      if (destinationGroupId === originGroupId) {
        await refreshData();
        return;
      }

      const isMultiMove =
        selectedDisplayIds.size > 1 && selectedDisplayIds.has(movedDisplayId);
      const idsToMove = isMultiMove
        ? [...selectedDisplayIds]
        : [movedDisplayId];

      if (warnIfAspectRatioMismatch(idsToMove, destinationGroupId)) {
        await refreshData();
        return;
      }

      if (destinationGroupId === null) {
        const emptyStateEl =
          destinationGroupEl.querySelector(".inactive-empty");
        if (emptyStateEl) {
          emptyStateEl.remove();
        }
      }

      try {
        await batchMoveDisplays(idsToMove, destinationGroupId);
      } catch (error) {
        console.error("Error updating display group:", error);
        showToast(gettext("Error updating display group"), "Error");
        await refreshData();
      }
    },
  });
  updateDisplaySelectionVisuals();
}

async function loadSlideshows() {
  try {
    const res = await fetch(
      `${BASE_URL}/api/manage_content/?includeSlideshowData=false&branch_id=${selectedBranchID}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok) {
      slideshows = await res.json();
    } else {
      console.error("Failed to load manage_content:", res.statusText);
    }
  } catch (error) {
    console.error("Error loading manage_content:", error);
  }
}

async function copyAPIKey() {
  // Build the full registration URL. Adjust the base URL if needed.
  let registrationUrl = `${window.location.origin}/connect-screen?apiKey=${apiKey}`;
  const selector = document.getElementById("registrationAspectRatio");
  if (selector && selector.value) {
    registrationUrl += `&aspect_ratio=${encodeURIComponent(selector.value)}`;
  }

  // Set the URL into the modal's input.
  const regUrlInputEl = document.getElementById("registrationUrlInput");
  if (regUrlInputEl) {
    regUrlInputEl.value = registrationUrl;
  }

  // Also set the API key into the dedicated API key field (read-only)
  const regApiKeyInputEl = document.getElementById("registrationApiKeyInput");
  if (regApiKeyInputEl) {
    regApiKeyInputEl.value = apiKey || "";
  }

  // If the user changes the aspect ratio in the modal, update the input live.
  const aspectSelector = document.getElementById("registrationAspectRatio");
  const updateRegistrationUrlInput = () => {
    const inputEl = document.getElementById("registrationUrlInput");
    if (!inputEl) return;
    let url = inputEl.value || "";
    try {
      const u = new URL(url);
      // remove any existing aspect_ratio param
      u.searchParams.delete("aspect_ratio");
      if (aspectSelector && aspectSelector.value) {
        u.searchParams.set("aspect_ratio", aspectSelector.value);
      }
      inputEl.value = u.toString();
    } catch {
      // fallback: simple append/remove
      url = url.replace(/([?&])aspect_ratio=[^&]*&?/, "$1");
      url = url.replace(/[?&]$/, "");
      if (aspectSelector && aspectSelector.value) {
        url +=
          (url.includes("?") ? "&" : "?") +
          `aspect_ratio=${encodeURIComponent(aspectSelector.value)}`;
      }
      inputEl.value = url;
    }
  };

  if (aspectSelector) {
    // Make sure we don't attach multiple listeners if modal opened repeatedly
    aspectSelector.removeEventListener("change", updateRegistrationUrlInput);
    aspectSelector.addEventListener("change", updateRegistrationUrlInput);
  }

  // Show the modal.
  if (registrationUrlModal) {
    registrationUrlModal.show();
  }
}

// ---------------------------------------------------------------------------
// initEventListeners helpers
// ---------------------------------------------------------------------------

function wireMultiDragBadge() {
  document
    .getElementById("groupsContainer")
    ?.addEventListener("mousedown", (e) => {
      const item = e.target.closest(".display-item");
      if (!item) return;
      const id = parseInt(item.getAttribute("data-display-id"), 10);
      if (selectedDisplayIds.has(id) && selectedDisplayIds.size > 1) {
        item.dataset.multiDragCount = selectedDisplayIds.size;
      }
    });
  document.addEventListener("mouseup", () => {
    document
      .querySelectorAll(".display-item[data-multi-drag-count]")
      .forEach((el) => delete el.dataset.multiDragCount);
  });
}

function wireGroupContainerDeselect() {
  document.getElementById("groupsContainer")?.addEventListener("click", (e) => {
    if (!e.target.closest(".display-item")) {
      selectedDisplayIds.clear();
      lastClickedDisplayInfo = null;
      updateDisplaySelectionVisuals();
    }
  });
}

function wireButtonListeners() {
  document
    .getElementById("open-add-group-modal-btn")
    ?.addEventListener("click", () => {
      openAddGroupModal();
    });
  document.getElementById("deleteDisplayBtn")?.addEventListener("click", () => {
    deleteDisplay();
  });
  document
    .getElementById("saveGroupChangesBtn")
    ?.addEventListener("click", () => {
      saveGroupChanges();
    });
  document
    .getElementById("save-new-group-btn")
    ?.addEventListener("click", () => {
      saveNewGroup();
    });
  document.getElementById("copy-api-key-btn")?.addEventListener("click", () => {
    copyAPIKey();
  });
  document.getElementById("toggleExpand")?.addEventListener("click", () => {
    toggleExpandAll();
  });
  document.getElementById("toggleCheckAll")?.addEventListener("click", () => {
    toggleCheckAll();
  });
  document
    .getElementById("save-display-changes-btn")
    ?.addEventListener("click", () => {
      saveDisplayChanges();
    });
  document
    .getElementById("copy-registration-url-btn")
    ?.addEventListener("click", () => {
      copyRegistrationUrl();
    });
  document.getElementById("copyUrlBtn")?.addEventListener("click", () => {
    copyDisplayUrl();
  });

  // Delete group button (with safety check)
  const deleteGroupBtn = document.getElementById("deleteGroupBtn");
  if (deleteGroupBtn) {
    deleteGroupBtn.addEventListener("click", () => {
      deleteGroup();
    });
  }
}

function wireCopyRegistrationApiKey() {
  document
    .getElementById("copy-registration-api-key-btn")
    ?.addEventListener("click", async () => {
      const inputEl = document.getElementById("registrationApiKeyInput");
      const notifId = "registrationApiKeyCopyNotification";
      if (!inputEl) {
        console.warn("registrationApiKeyInput not found");
        return;
      }
      try {
        await navigator.clipboard.writeText(inputEl.value || "");
        const notif = document.getElementById(notifId);
        if (notif) {
          notif.style.display = "inline-block";
          setTimeout(() => {
            notif.style.display = "none";
          }, 1500);
        }
      } catch (e) {
        console.error("Failed to copy API key:", e);
        alert(gettext("Failed to copy API key to clipboard."));
      }
    });
}

function wireScheduledContentButtons() {
  document
    .getElementById("save-scheduled-content-btn")
    ?.addEventListener("click", async () => {
      await saveScheduledContent();
    });
  document
    .getElementById("save-recurring-scheduled-content-btn")
    ?.addEventListener("click", async () => {
      await saveRecurringScheduledContent();
    });
  document
    .getElementById("updateRecurringScheduledContentBtn")
    ?.addEventListener("click", async () => {
      await updateRecurringScheduledContent();
    });
  document
    .getElementById("deleteRecurringScheduledContentBtn")
    ?.addEventListener("click", () => {
      deleteRecurringScheduledContent();
    });
  document
    .getElementById("deleteScheduledContentBtn")
    ?.addEventListener("click", () => {
      deleteScheduledContent();
    });
  document
    .getElementById("updateScheduledContentBtn")
    ?.addEventListener("click", async () => {
      await updateScheduledContent();
    });
}

function refreshEditGroupContentDropdowns() {
  const aspectRatio = document.getElementById("editGroupAspectRatio").value;
  const contentType = document.querySelector(
    'input[name="editDefaultContentType"]:checked',
  )?.value;

  if (contentType === "slideshow") {
    populateSlideshowsDropdown(
      "editGroupDefaultSlideshow",
      null,
      gettext("Select a default slideshow"),
      aspectRatio,
    );
  } else if (contentType === "playlist") {
    populateSlideshowPlaylistDropdown(
      "editGroupDefaultPlaylist",
      null,
      gettext("Select a default slideshow playlist"),
      aspectRatio,
    );
  }
}

function wireEditGroupAspectRatioListener() {
  document
    .getElementById("editGroupAspectRatio")
    ?.addEventListener("change", refreshEditGroupContentDropdowns);

  document.getElementsByName("editDefaultContentType").forEach((elem) => {
    elem.addEventListener("change", function () {
      if (this.value === "slideshow") {
        document.getElementById("editDefaultSlideshowContainer").style.display =
          "block";
        document.getElementById("editDefaultPlaylistContainer").style.display =
          "none";
        refreshEditGroupContentDropdowns();
      } else {
        document.getElementById("editDefaultPlaylistContainer").style.display =
          "block";
        document.getElementById("editDefaultSlideshowContainer").style.display =
          "none";
        refreshEditGroupContentDropdowns();
      }
    });
  });
}

function wireScheduledGroupListeners() {
  document
    .getElementById("scheduledGroup")
    ?.addEventListener("change", refreshScheduledContentDropdowns);
  document
    .getElementById("editScheduledGroup")
    ?.addEventListener("change", refreshEditScheduledContentDropdowns);
  document
    .getElementById("recurringScheduledGroup")
    ?.addEventListener("change", refreshRecurringScheduledContentDropdowns);
  document
    .getElementById("editRecurringScheduledGroup")
    ?.addEventListener("change", refreshEditRecurringScheduledContentDropdowns);
}

function refreshAddGroupContentDropdowns() {
  const aspectRatio = document.getElementById("addGroupAspectRatio").value;
  const contentType = document.querySelector(
    'input[name="defaultContentType"]:checked',
  )?.value;

  if (contentType === "slideshow") {
    populateSlideshowsDropdown(
      "addGroupDefaultSlideshow",
      null,
      gettext("Select a default slideshow"),
      aspectRatio,
    );
  } else if (contentType === "playlist") {
    populateSlideshowPlaylistDropdown(
      "addGroupDefaultPlaylist",
      null,
      gettext("Select a default slideshow playlist"),
      aspectRatio,
    );
  }
}

function wireAddGroupListeners() {
  document
    .getElementById("addGroupAspectRatio")
    ?.addEventListener("change", refreshAddGroupContentDropdowns);

  document
    .getElementById("addDefaultSlideshow")
    ?.addEventListener("change", function () {
      document.getElementById("addDefaultSlideshowContainer").style.display =
        "block";
      document.getElementById("addDefaultPlaylistContainer").style.display =
        "none";
      refreshAddGroupContentDropdowns();
    });

  document
    .getElementById("addDefaultPlaylist")
    ?.addEventListener("change", function () {
      document.getElementById("addDefaultSlideshowContainer").style.display =
        "none";
      document.getElementById("addDefaultPlaylistContainer").style.display =
        "block";
      refreshAddGroupContentDropdowns();
    });
}

function wireScheduledContentTypeToggles() {
  document.getElementsByName("scheduledContentType").forEach((elem) => {
    elem.addEventListener("change", function () {
      if (this.value === "slideshow") {
        document.getElementById("scheduledSlideshowContainer").style.display =
          "block";
        document.getElementById("scheduledPlaylistContainer").style.display =
          "none";
        refreshScheduledContentDropdowns();
      } else {
        document.getElementById("scheduledSlideshowContainer").style.display =
          "none";
        document.getElementById("scheduledPlaylistContainer").style.display =
          "block";
        refreshScheduledContentDropdowns();
      }
    });
  });

  document
    .getElementsByName("recurringScheduledContentType")
    .forEach((elem) => {
      elem.addEventListener("change", function () {
        if (this.value === "slideshow") {
          document.getElementById(
            "recurringScheduledSlideshowContainer",
          ).style.display = "block";
          document.getElementById(
            "recurringScheduledPlaylistContainer",
          ).style.display = "none";
          refreshRecurringScheduledContentDropdowns();
        } else {
          document.getElementById(
            "recurringScheduledSlideshowContainer",
          ).style.display = "none";
          document.getElementById(
            "recurringScheduledPlaylistContainer",
          ).style.display = "block";
          refreshRecurringScheduledContentDropdowns();
        }
      });
    });

  document
    .getElementsByName("editRecurringScheduledContentType")
    .forEach((elem) => {
      elem.addEventListener("change", function () {
        if (this.value === "slideshow") {
          document.getElementById(
            "editRecurringScheduledSlideshowContainer",
          ).style.display = "block";
          document.getElementById(
            "editRecurringScheduledPlaylistContainer",
          ).style.display = "none";
          refreshEditRecurringScheduledContentDropdowns();
        } else {
          document.getElementById(
            "editRecurringScheduledSlideshowContainer",
          ).style.display = "none";
          document.getElementById(
            "editRecurringScheduledPlaylistContainer",
          ).style.display = "block";
          refreshEditRecurringScheduledContentDropdowns();
        }
      });
    });
}

function wireCombineInputMappings() {
  combineInputMappings.forEach((entry) => {
    entry.toggleInput.addEventListener("input", (e) => {
      const slides = e.target.checked ? filteredSlideshows() : slideshows;
      populateSlidesWrapper({
        dropdownId: entry.slideDropdownId,
        slideshows: slides,
      });
    });
    document
      .getElementById(entry.groupDropdownId)
      .addEventListener("input", () => {
        syncDefaultToggleAndGroup();
      });
  });
}

function initEventListeners() {
  wireMultiDragBadge();
  wireGroupContainerDeselect();
  wireButtonListeners();
  wireCopyRegistrationApiKey();
  wireScheduledContentButtons();
  wireEditGroupAspectRatioListener();
  wireScheduledGroupListeners();
  wireAddGroupListeners();
  wireScheduledContentTypeToggles();
  wireCombineInputMappings();
}

function copyRegistrationUrl() {
  const input = document.getElementById("registrationUrlInput");
  const selector = document.getElementById("registrationAspectRatio");

  if (!input) return;

  // If user changed selector after the modal opened, update the URL.
  let url = input.value || "";
  if (selector && selector.value) {
    try {
      const u = new URL(url);
      u.searchParams.delete("aspect_ratio");
      u.searchParams.set("aspect_ratio", selector.value);
      url = u.toString();
    } catch {
      // fallback: append
      url = url.replace(/([?&])aspect_ratio=[^&]*&?/, "$1");
      url = url.replace(/[?&]$/, "");
      url +=
        (url.includes("?") ? "&" : "?") +
        `aspect_ratio=${encodeURIComponent(selector.value)}`;
    }
  }

  input.value = url;

  // Programmatic copy: copy the input value to clipboard and show notification if present
  try {
    navigator.clipboard.writeText(url);
    const note = document.getElementById("registrationCopyNotification");
    if (note) {
      note.textContent = gettext("Copied!");
      note.classList.add("show");
      setTimeout(() => note.classList.remove("show"), 1200);
    }
  } catch (err) {
    console.warn("Clipboard API failed, falling back to execCommand:", err);
    input.select();
    document.execCommand("copy");
  }
}

/**
 * Refresh the slideshow/playlist dropdowns (and aspect-ratio indicators,
 * when present) for a scheduled-content modal. All four modals use the same
 * element ID scheme: `${prefix}Group`, `${prefix}SlideshowSelect`,
 * `${prefix}ContentType`, etc. The edit modals have no aspect-ratio
 * indicator elements, so those updates are skipped via the null checks.
 */
function refreshContentDropdownsByPrefix(prefix) {
  const groupId = document.getElementById(`${prefix}Group`)?.value;
  const slideshowSelect = document.getElementById(`${prefix}SlideshowSelect`);
  const playlistSelect = document.getElementById(`${prefix}PlaylistSelect`);

  // Group aspect ratio indicator
  const groupAspectRatioIndicator = document.getElementById(
    `${prefix}GroupAspectRatio`,
  );
  const groupAspectRatioValue = document.getElementById(
    `${prefix}GroupAspectRatioValue`,
  );

  // Content aspect ratio indicators
  const slideshowAspectRatioIndicator = document.getElementById(
    `${prefix}SlideshowAspectRatio`,
  );
  const slideshowAspectRatioValue = document.getElementById(
    `${prefix}SlideshowAspectRatioValue`,
  );
  const playlistAspectRatioIndicator = document.getElementById(
    `${prefix}PlaylistAspectRatio`,
  );
  const playlistAspectRatioValue = document.getElementById(
    `${prefix}PlaylistAspectRatioValue`,
  );

  const hideIndicator = (indicator) => {
    if (indicator) indicator.style.display = "none";
  };
  const showIndicator = (indicator, valueElement, value) => {
    if (!indicator) return;
    if (value) {
      if (valueElement) valueElement.textContent = value;
      indicator.style.display = "block";
    } else {
      indicator.style.display = "none";
    }
  };

  if (!groupId || groupId === "") {
    // Disable content dropdowns if no group selected
    slideshowSelect.disabled = true;
    playlistSelect.disabled = true;
    slideshowSelect.innerHTML = `<option value="" disabled selected>${gettext("Select Group First")}</option>`;
    playlistSelect.innerHTML = `<option value="" disabled selected>${gettext("Select Group First")}</option>`;

    // Hide aspect ratio indicators
    hideIndicator(groupAspectRatioIndicator);
    hideIndicator(slideshowAspectRatioIndicator);
    hideIndicator(playlistAspectRatioIndicator);
    return;
  }

  // Enable content dropdowns
  slideshowSelect.disabled = false;
  playlistSelect.disabled = false;

  const group = groupsData.find((g) => g.id == groupId);
  const aspectRatio = group ? group.aspect_ratio : null;

  // Show group aspect ratio
  showIndicator(groupAspectRatioIndicator, groupAspectRatioValue, aspectRatio);

  const contentType = document.querySelector(
    `input[name="${prefix}ContentType"]:checked`,
  )?.value;

  if (contentType === "slideshow") {
    populateSlideshowsDropdown(
      `${prefix}SlideshowSelect`,
      null,
      gettext("Select a slideshow"),
      aspectRatio,
    );
    showIndicator(
      slideshowAspectRatioIndicator,
      slideshowAspectRatioValue,
      aspectRatio,
    );
    hideIndicator(playlistAspectRatioIndicator);
  } else if (contentType === "playlist") {
    populateSlideshowPlaylistDropdown(
      `${prefix}PlaylistSelect`,
      null,
      gettext("Select a slideshow playlist"),
      aspectRatio,
    );
    showIndicator(
      playlistAspectRatioIndicator,
      playlistAspectRatioValue,
      aspectRatio,
    );
    hideIndicator(slideshowAspectRatioIndicator);
  }
}

function refreshScheduledContentDropdowns() {
  refreshContentDropdownsByPrefix("scheduled");
}

function refreshEditScheduledContentDropdowns() {
  refreshContentDropdownsByPrefix("editScheduled");
}

function refreshRecurringScheduledContentDropdowns() {
  refreshContentDropdownsByPrefix("recurringScheduled");
}

function refreshEditRecurringScheduledContentDropdowns() {
  refreshContentDropdownsByPrefix("editRecurringScheduled");
}

function populateDropdown(
  dropdownId,
  items,
  placeholder,
  selectedValue = null,
) {
  const dropdown = document.getElementById(dropdownId);
  dropdown.innerHTML = "";

  const placeholderOption = document.createElement("option");
  placeholderOption.value = "";
  placeholderOption.textContent = placeholder;
  placeholderOption.disabled = true;
  placeholderOption.selected = selectedValue == null;
  dropdown.appendChild(placeholderOption);

  // 2) group by mode IF the items have a mode. Playlists aren't categorised like this.

  if (items.length > 0) {
    if (items[0].mode) {
      const byMode = items.reduce((acc, item) => {
        if (!acc[item.mode]) acc[item.mode] = [];
        acc[item.mode].push(item);
        return acc;
      }, {});

      Object.keys(byMode).forEach((mode) => {
        // 3) for each mode, emit an optgroup
        const group = document.createElement("optgroup");
        group.label = mode;

        byMode[mode].forEach((item) => {
          const option = document.createElement("option");
          option.value = item.id;
          option.textContent =
            item.is_published === false
              ? `${item.name} (${gettext("not published")})`
              : item.name;
          group.appendChild(option);
        });

        dropdown.appendChild(group);
      });
    } else {
      items.forEach((item) => {
        dropdown.insertAdjacentHTML(
          "beforeend",
          `<option value="${item.id}">${item.name}</option>`,
        );
      });
    }

    // 4) restore selection if needed
    if (selectedValue !== null) {
      dropdown.value = selectedValue;
    }
  }
}

function populateSlideshowsDropdown(
  dropdownId,
  selectedValue = null,
  placeholder = gettext("Select Content"),
  aspectRatioFilter = null,
) {
  let filteredSlideshows = slideshows;
  if (aspectRatioFilter) {
    filteredSlideshows = slideshows.filter(
      (slideshow) => slideshow.aspect_ratio === aspectRatioFilter,
    );
  }
  populateDropdown(dropdownId, filteredSlideshows, placeholder, selectedValue);
}

async function refreshData() {
  await Promise.all([
    loadGroups(),
    loadDisplays(),
    loadSlideshowPlaylists(),
    loadSlideshows(),
  ]);
  combineGroupsAndDisplays();
  // Render as soon as the group/display data is in — the calendar's events
  // don't gate the group list, so fetching them shouldn't either. Still
  // awaited before this resolves, since callers that then init/refresh the
  // calendar (e.g. initCalendar() right after) need scheduledEvents/
  // recurringEvents populated by the time they run.
  renderGroups();
  renderUngroupedDisplays();
  await Promise.all([loadScheduledEvents(), loadRecurringScheduledEvents()]);
}

function renderGroups() {
  const groupsContainer = document.getElementById("groupsContainer");
  groupsContainer.innerHTML = "";
  groupsData.sort((a, b) => a.name.localeCompare(b.name));

  groupsData.forEach((group) => {
    if (!group.color) {
      group.color = getDistinctColor(group.id);
    }
    const groupDiv = buildGroupElement(group);
    groupsContainer.appendChild(groupDiv);
  });

  updateSelectAllCheckbox();
  updateDisplaySelectionVisuals();
}

// ---------------------------------------------------------------------------
// renderGroups helpers (per-group DOM builders)
// ---------------------------------------------------------------------------

function buildGroupCheckbox(group) {
  const checkboxDiv = document.createElement("div");
  checkboxDiv.classList.add("group-checkbox");
  checkboxDiv.style.borderColor = group.color;
  checkboxDiv.style.color = group.color;
  if (selectedGroupIds.includes(group.id)) {
    checkboxDiv.classList.add("checkbox-checked");
    checkboxDiv.classList.add("me-2");
    const chk = document.createElement("span");
    chk.classList.add("material-symbols-outlined", "checkbox-checkmark");
    chk.textContent = "check";
    checkboxDiv.appendChild(chk);
  }
  // This is our existing checkbox logic
  checkboxDiv.onclick = (e) => {
    e.stopPropagation(); // Don’t let headerDiv’s click also fire
    const gid = group.id;
    if (selectedGroupIds.includes(gid)) {
      selectedGroupIds = selectedGroupIds.filter((id) => id !== gid);
    } else {
      selectedGroupIds.push(gid);
    }
    refreshCalendarEvents();
    updateSelectAllCheckbox();

    if (checkboxDiv.classList.contains("checkbox-checked")) {
      checkboxDiv.classList.remove("checkbox-checked");
      const chk = checkboxDiv.querySelector(".checkbox-checkmark");
      if (chk) checkboxDiv.removeChild(chk);
    } else {
      checkboxDiv.classList.add("checkbox-checked");
      const span = document.createElement("span");
      span.classList.add("material-symbols-outlined", "checkbox-checkmark");
      span.textContent = "check";
      checkboxDiv.appendChild(span);
    }
  };
  return checkboxDiv;
}

function buildGroupHeader(group) {
  const headerDiv = document.createElement("div");
  headerDiv.classList.add("group-header");
  // Give the entire header a pointer cursor so users see it’s clickable.

  const leftDiv = document.createElement("div");
  leftDiv.classList.add("d-flex", "align-items-center");

  const checkboxDiv = buildGroupCheckbox(group);
  leftDiv.appendChild(checkboxDiv);

  const titleSpan = document.createElement("span");
  titleSpan.classList.add("group-title", "text-truncate");
  titleSpan.innerHTML = autoHyphenate(group.name);
  titleSpan.title = group.name;
  leftDiv.appendChild(titleSpan);

  // Add aspect ratio badge
  const aspectRatioBadge = document.createElement("span");
  aspectRatioBadge.classList.add("badge", "bg-secondary", "ms-2");
  aspectRatioBadge.style.fontSize = "0.65rem";
  aspectRatioBadge.textContent = group.aspect_ratio || DEFAULT_ASPECT_RATIO;
  leftDiv.appendChild(aspectRatioBadge);

  const editIcon = document.createElement("span");
  editIcon.classList.add("material-symbols-outlined", "edit-icon-btn");
  editIcon.textContent = "edit";
  editIcon.onclick = (e) => {
    e.stopPropagation();
    openEditGroupModal(group.id);
  };
  leftDiv.appendChild(editIcon);

  const rightDiv = document.createElement("div");
  rightDiv.classList.add("d-flex", "align-items-center");

  const expandIcon = createGroupExpandIcon();
  rightDiv.appendChild(expandIcon);

  headerDiv.appendChild(leftDiv);
  headerDiv.appendChild(rightDiv);

  // When clicking the header (except on checkbox or edit icon), toggle expand/collapse.
  headerDiv.addEventListener("click", (e) => {
    // If click is on the checkboxDiv or the edit icon, do nothing:
    if (checkboxDiv.contains(e.target) || editIcon.contains(e.target)) {
      return;
    }
    toggleGroup(expandIcon);
  });

  return { headerDiv, expandIcon };
}

function buildGroupDisplaysSection(group, expandIcon) {
  const displaysDiv = document.createElement("div");
  displaysDiv.classList.add("group-displays");
  const isCollapsedGroup = collapsedGroupIds.has(group.id);
  displaysDiv.style.display = isCollapsedGroup ? "none" : "block";
  if (isCollapsedGroup) expandIcon.textContent = "expand_more";

  const subtitleSpan = document.createElement("span");
  subtitleSpan.classList.add("group-default");
  subtitleSpan.style.color = "var(--darker-gray)";
  if (group.default_slideshow) {
    subtitleSpan.innerHTML =
      gettext("Default: ") + autoHyphenate(group.default_slideshow.name);
  } else if (group.default_playlist) {
    subtitleSpan.textContent =
      gettext("Default: ") + group.default_playlist.name;
  } else {
    subtitleSpan.textContent = "";
  }
  displaysDiv.appendChild(subtitleSpan);

  group.displays.forEach((display) => {
    displaysDiv.appendChild(createDisplayItem(display, group.id));
  });

  return displaysDiv;
}

function createGroupSortable(displaysDiv, groupId) {
  Sortable.create(displaysDiv, {
    group: { name: "shared", pull: true, put: true },
    animation: 150,
    draggable: ".display-item",
    onStart: function (evt) {
      globalIsDragging = true;
      currentlyDraggingDisplayId = parseInt(
        evt.item.getAttribute("data-display-id"),
        10,
      );
      currentlyDraggingFromGroupId = groupId;
    },
    onEnd: async function (evt) {
      globalIsDragging = false;
      clearDragOverTimer();
      currentlyDraggingDisplayId = null;
      currentlyDraggingFromGroupId = null;

      if (headerDropHandled) {
        headerDropHandled = false;
        return;
      }

      if (!evt.to || !evt.from) {
        await refreshData();
        return;
      }
      const movedEl = evt.item;
      const movedDisplayId = parseInt(
        movedEl.getAttribute("data-display-id"),
        10,
      );
      if (Number.isNaN(movedDisplayId)) {
        await refreshData();
        return;
      }

      const destinationGroupEl = evt.to.closest(".group");
      if (!destinationGroupEl) {
        await refreshData();
        return;
      }
      const newGroupId = getGroupIdFromElement(destinationGroupEl);
      const originGroupId = getGroupIdFromElement(evt.from.closest(".group"));

      if (newGroupId === originGroupId) {
        await refreshData();
        return;
      }

      const isMultiMove =
        selectedDisplayIds.size > 1 && selectedDisplayIds.has(movedDisplayId);
      const idsToMove = isMultiMove
        ? [...selectedDisplayIds]
        : [movedDisplayId];

      if (warnIfAspectRatioMismatch(idsToMove, newGroupId)) {
        await refreshData();
        return;
      }

      try {
        await batchMoveDisplays(idsToMove, newGroupId);
      } catch (error) {
        console.error("Error updating display group:", error);
        showToast(gettext("Error updating display group"), "Error");
        await refreshData();
      }
    },
  });
}

function buildGroupElement(group) {
  const groupDiv = document.createElement("div");
  groupDiv.classList.add("group");
  groupDiv.setAttribute("data-group-id", group.id);

  const { headerDiv, expandIcon } = buildGroupHeader(group);
  groupDiv.appendChild(headerDiv);

  const displaysDiv = buildGroupDisplaysSection(group, expandIcon);
  groupDiv.appendChild(displaysDiv);

  attachCollapsedGroupDropHandlers(
    groupDiv,
    () => groupDiv.querySelector(".group-displays"),
    group.id,
  );

  // Sortable for drag-and-drop
  createGroupSortable(displaysDiv, group.id);

  return groupDiv;
}

function toggleGroup(iconEl) {
  const groupEl = iconEl.closest(".group");
  const displaysEl = groupEl.querySelector(".group-displays");
  if (!displaysEl) return;
  const groupId = Number(groupEl.dataset.groupId);
  if (displaysEl.style.display === "none" || displaysEl.style.display === "") {
    displaysEl.style.display = "block";
    iconEl.textContent = "expand_less";
    collapsedGroupIds.delete(groupId);
  } else {
    displaysEl.style.display = "none";
    iconEl.textContent = "expand_more";
    collapsedGroupIds.add(groupId);
  }
}

// ---------------------------------------------------------------------------
// initCalendar helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Timezone helpers
// ---------------------------------------------------------------------------

// Fallback list used only if Intl.supportedValuesOf("timeZone") is unavailable.
const TZ_FALLBACK_LIST = [
  "UTC",
  "Europe/Copenhagen",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Helsinki",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function getAvailableTimezones() {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      return Intl.supportedValuesOf("timeZone");
    }
  } catch {
    /* ignore and fall back */
  }
  return [...TZ_FALLBACK_LIST];
}

function getClientTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

// Current UTC offset of a timezone, formatted as "UTC+02:00".
// Cached per zone for the session (offsets only shift at DST boundaries).
const tzOffsetLabelCache = new Map();
function formatUTCOffset(tz) {
  if (tzOffsetLabelCache.has(tz)) return tzOffsetLabelCache.get(tz);
  let label;
  try {
    const offsetMin = Math.round(tzOffsetMillis(Date.now(), tz) / 60000);
    const sign = offsetMin >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMin);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    label = `UTC${sign}${hh}:${mm}`;
  } catch {
    label = "";
  }
  tzOffsetLabelCache.set(tz, label);
  return label;
}

// Populate a <select> with IANA timezones, defaulting to `selected`
// (or the client's timezone when not given). Each option shows the zone's
// current UTC offset, e.g. "Europe/Copenhagen (UTC+02:00)".
function populateTimezoneSelect(select, selected) {
  if (!select) return;
  const sel = selected || getClientTimezone();
  const zones = getAvailableTimezones();
  if (sel && !zones.includes(sel)) zones.unshift(sel);
  select.innerHTML = "";
  zones.forEach((tz) => {
    const opt = document.createElement("option");
    opt.value = tz;
    const offset = formatUTCOffset(tz);
    const name = tz.replace(/_/g, " ");
    opt.textContent = offset ? `${name} (${offset})` : name;
    if (tz === sel) opt.selected = true;
    select.appendChild(opt);
  });
}

// Short label for a tz badge, e.g. "America/New_York" -> "New York".
function tzBadgeLabel(tz) {
  if (!tz) return "";
  const parts = tz.split("/");
  return parts[parts.length - 1].replace(/_/g, " ");
}

// Format a Date's time-of-day as it appears in `tz` (24h HH:MM).
function formatTimeInTz(date, tz) {
  const opts = { hour: "2-digit", minute: "2-digit", hour12: false };
  if (tz) opts.timeZone = tz;
  return date.toLocaleTimeString("en-GB", opts);
}

// Format an absolute instant as a datetime-local value (YYYY-MM-DDTHH:mm)
// expressed in `tz` (for populating edit inputs with the saved wall-clock).
function formatForDatetimeLocalInTz(dateString, tz) {
  if (!tz) return formatForDatetimeLocal(dateString);
  const date = new Date(dateString);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  let hour = get("hour");
  if (hour === "24") hour = "00";
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

// generateRecurringInstances calls this (via zonedTimeToUTC, twice each) for
// every weekly instance of every recurring event in the generated window —
// caching the formatter per timezone instead of constructing one on every
// call cut that cost ~10x in testing (measured with 20 recurring events:
// 315ms -> 25ms).
const tzOffsetFormatters = new Map();

function tzOffsetFormatter(tz) {
  let formatter = tzOffsetFormatters.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    tzOffsetFormatters.set(tz, formatter);
  }
  return formatter;
}

// Offset (tz minus UTC) in milliseconds at the given instant.
function tzOffsetMillis(utcMillis, tz) {
  const parts = tzOffsetFormatter(tz).formatToParts(new Date(utcMillis));
  const map = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  const hour = map.hour === "24" ? "00" : map.hour;
  const asUTC = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUTC - utcMillis;
}

// Convert a wall-clock time in `tz` to the true absolute instant (Date).
function zonedTimeToUTC(year, month, day, hour, minute, tz) {
  if (!tz) {
    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset = tzOffsetMillis(utcGuess, tz);
  let result = new Date(utcGuess - offset);
  // Refine once to handle DST boundaries.
  const offset2 = tzOffsetMillis(result.getTime(), tz);
  if (offset2 !== offset) {
    result = new Date(utcGuess - offset2);
  }
  return result;
}

function buildCalendarEventTimeDisplay(startDate, endDate, tz) {
  const isSameDay = startDate.toDateString() === endDate.toDateString();
  const startTime = formatTimeInTz(startDate, tz);
  const endTime = formatTimeInTz(endDate, tz);

  if (isSameDay) {
    // Single day: show only time with colon format
    return `${startTime} — ${endTime}`;
  }

  // Multi-day: show date and time with numeric format (without year)
  const dateOpts = { month: "2-digit", day: "2-digit" };
  if (tz) dateOpts.timeZone = tz;
  return `${startDate.toLocaleDateString(calendarLocale, dateOpts)} ${startTime} — ${endDate.toLocaleDateString(calendarLocale, dateOpts)} ${endTime}`;
}

function buildCalendarEventContent(arg) {
  const backgroundColor = "darkgrey";
  const groupColor =
    arg.event.extendedProps?.groupColor || arg.event.backgroundColor || "#888";

  // Check if this is a recurring event
  const isRecurring = arg.event.extendedProps?.isRecurring || false;
  const eventIcon = isRecurring
    ? '<span class="material-symbols-outlined recurring-icon text-white mx-1" style="font-size: 24px; opacity: 0.9;">autorenew</span>'
    : '<span class="material-symbols-outlined event-icon text-white mx-1" style="font-size: 24px; opacity: 0.9;">event</span>';

  // Split title by newline to separate group name and content
  const titleParts = arg.event.title.split("\n");
  const groupName = titleParts[0] || "";
  const contentName = titleParts[1] || "";

  const eventTz = arg.event.extendedProps?.timezone || null;
  const timeDisplay = buildCalendarEventTimeDisplay(
    new Date(arg.event.start),
    new Date(arg.event.end),
    eventTz,
  );
  const tzBadge = eventTz
    ? `<span style="white-space: nowrap; opacity: 0.9;"><span class="material-symbols-outlined" style="font-size: 13px; vertical-align: middle;">public</span> ${tzBadgeLabel(eventTz)}</span>`
    : "";

  // Format the title with group on first line and content on second line
  const formattedTitle =
    groupName && contentName
      ? `
          <div style="flex: 1;" >
    <div style="font-weight: bold;line-height: 1.1; margin-bottom: 1px; background-color: ${groupColor}" class="p-1">
                  <span class="material-symbols-outlined ms-1">

</span> &nbsp; <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: inline-block; max-width: calc(100% - 15px);">${groupName}</span>
                </div>
                <div class="bg-light-gray text-black p-1" style="line-height: 1.1; opacity: 0.9;">
                  <span class="material-symbols-outlined ms-1">
</span> &nbsp; <span style="max-width: calc(100% - 15px); display: inline-block;"> ${contentName}</span>
                </div>
                <div style="line-height: 1.1; background-color: rgba(0,0,0,0.3); display: flex; justify-content: space-between; align-items: center;" class="p-1">
                  <div style="display: flex; align-items: center;">
                    ${eventIcon}
                  </div>
                  <div style="font-size: 13px; opacity: 0.8; max-width: calc(100% - 60px) !important; word-break: normal !important;">
                    ${timeDisplay}
                  </div>
                </div>
                ${tzBadge ? `<div class="px-1 pb-1" style="line-height: 1.1; text-align: left; font-size: 12px; opacity: 0.85;">${tzBadge}</div>` : ""}
          </div>      `
      : `<div style="line-height: 1.2;">${arg.event.title}</div>`;

  // Add a subtle striped pattern for recurring events
  const backgroundStyle = isRecurring
    ? `background: linear-gradient(135deg, ${backgroundColor} 25%, transparent 25%, transparent 50%, ${backgroundColor} 50%, ${backgroundColor} 75%, transparent 75%, transparent), ${backgroundColor}; background-size: 8px 8px;`
    : `background-color: ${backgroundColor};`;

  // Create continuation content for non-start segments
  const continuationTitle =
    groupName && contentName
      ? `
          <div style="flex: 1;" >
    <div style="font-weight: bold;line-height: 1.1; margin-bottom: 1px; background-color: ${groupColor}" class="p-1">
</span> &nbsp; <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: inline-block; max-width: calc(100% - 15px);">${groupName}</span>
                </div>
                <div style="line-height: 1.1; opacity: 0.9; color: black; background-color: lightgrey" class="p-1">
</span> &nbsp; <span style="max-width: calc(100% - 15px); display: inline-block;"> ${contentName}</span>
                </div>
                <div style="line-height: 1.1; background-color: rgba(0,0,0,0.3); display: flex; justify-content: space-between; align-items: center;" class="p-1">
                  <div style="display: flex;  align-items: center;">
                    ${eventIcon}
                  </div>
                   <div style="font-size: 13px; opacity: 0.8; max-width: calc(100% - 60px) !important; word-break: normal !important;">
                    ${timeDisplay}
                  </div>
                </div>
                ${tzBadge ? `<div class="px-1 pb-1" style="line-height: 1.1; text-align: left; font-size: 12px; opacity: 0.85;">${tzBadge}</div>` : ""}
          </div>      `
      : `<div style="line-height: 1.2;">${arg.event.title}</div>`;

  const html = `
          <div class="fc-custom-event-block" style="${backgroundStyle} color: white; border-radius: 15px; border: 1.5px solid ${
            isRecurring ? "#fff" : "white"
          }; position: relative;">
              ${
                !arg.isStart
                  ? '<span class="material-symbols-outlined arrow">arrow_forward</span>'
                  : ""
              }
              ${arg.isStart ? `${formattedTitle}` : `${continuationTitle}`}
              ${
                !arg.isEnd
                  ? '<span class="material-symbols-outlined arrow">arrow_forward</span>'
                  : ""
              }
          </div>
      `;
  return { html: html };
}

function buildCalendarOptions() {
  return {
    // Only dayGrid (initialView: dayGridMonth) and interaction (select/drag)
    // are used. The list view on this page is hand-rolled in initListView()/
    // toggleView(), not @fullcalendar/list, and no timeGrid* or list* view is
    // ever activated — registering those plugins cost ~40 kB for nothing.
    plugins: [dayGridPlugin, interactionPlugin],
    initialView: "dayGridMonth",
    selectable: true,
    selectMirror: true,
    dayMaxEvents: 3,
    firstDay: 1,
    weekNumbers: true,
    weekText: gettext("Week "),
    buttonText: {
      today: gettext("Today"),
    },
    locale: calendarLocale,
    headerToolbar: {
      left: "viewSelectorButton,prev,next today",
      center: "title",
      right: "addScheduledButton,addRecurringButton",
    },
    customButtons: {
      viewSelectorButton: {
        text: "",
        click: () => {}, // We'll handle this with Bootstrap dropdown
      },
      addScheduledButton: {
        text: "",
        click: () => openAddScheduledModal(),
      },
      addRecurringButton: {
        text: "",
        click: () => openAddRecurringScheduledModal(),
      },
    },
    eventContent: buildCalendarEventContent,
    select: function (info) {
      openAddScheduledModal(info.startStr, info.endStr);
      calendar.unselect();
    },
    events: getFilteredEvents(),
    datesSet: function () {
      // Refresh events when calendar view changes (to regenerate recurring instances)
      calendar.removeAllEvents();
      calendar.addEventSource(getFilteredEvents());
    },
    eventClick: function (info) {
      const eventId = info.event.id;
      if (eventId.startsWith("recurring_")) {
        // Handle recurring event click
        const parts = eventId.split("_");
        const recurringId = parts[1];
        openEditRecurringScheduledModal(recurringId);
      } else {
        // Handle regular scheduled event click
        openEditScheduledModal(eventId);
      }
    },
  };
}

function styleCalendarButtons() {
  const addBtn = document.querySelector(".fc-addScheduledButton-button");
  if (addBtn) {
    addBtn.innerHTML = `<span class="material-symbols-outlined">event</span>&nbsp;${gettext(
      "Add Scheduled Content",
    )}`;
    addBtn.classList.remove("fc-button-primary");
    addBtn.classList.remove("fc-button");
    addBtn.classList.add("btn", "btn-primary");
    addBtn.setAttribute("title", gettext("Add a one-time scheduled event"));
  }

  const addRecurringBtn = document.querySelector(
    ".fc-addRecurringButton-button",
  );
  if (addRecurringBtn) {
    addRecurringBtn.innerHTML = `<span class="material-symbols-outlined">autorenew</span>${gettext(
      "Add Recurring Content",
    )}`;
    addRecurringBtn.classList.remove("fc-button-primary");
    addRecurringBtn.classList.remove("fc-button");
    addRecurringBtn.classList.add("btn", "btn-secondary", "ms-2");
    addRecurringBtn.setAttribute(
      "title",
      gettext("Add a repeating weekly event"),
    );
  }
}

function setupViewSelectorDropdown() {
  const viewSelectorBtn = document.querySelector(
    ".fc-viewSelectorButton-button",
  );
  if (!viewSelectorBtn) return;

  // Create dropdown structure
  viewSelectorBtn.innerHTML = `
        <span class="material-symbols-outlined">calendar_month</span>
        ${gettext("Calendar View")}
        <span class="material-symbols-outlined ms-1">expand_more</span>
      `;
  viewSelectorBtn.classList.remove("fc-button-primary", "fc-button");
  viewSelectorBtn.classList.add(
    "btn",
    "btn-outline-secondary",
    "dropdown-toggle",
    "me-2",
  );
  viewSelectorBtn.setAttribute("data-bs-toggle", "dropdown");
  viewSelectorBtn.setAttribute("aria-expanded", "false");
  viewSelectorBtn.setAttribute("id", "viewSelectorDropdown");

  // Create dropdown menu
  const dropdownMenu = document.createElement("ul");
  dropdownMenu.className = "dropdown-menu";
  dropdownMenu.setAttribute("aria-labelledby", "viewSelectorDropdown");

  dropdownMenu.innerHTML = `
        <li><a class="dropdown-item active" href="#" data-view="calendar">
          <span class="material-symbols-outlined me-2">calendar_month</span>
          ${gettext("Calendar View")}
          <span class="material-symbols-outlined float-end">check</span>
        </a></li>
        <li><a class="dropdown-item" href="#" data-view="list">
          <span class="material-symbols-outlined me-2">view_list</span>
          ${gettext("List View")}
        </a></li>
      `;

  // Insert dropdown menu after the button
  viewSelectorBtn.parentNode.insertBefore(
    dropdownMenu,
    viewSelectorBtn.nextSibling,
  );

  // Add click handlers to dropdown items
  dropdownMenu.addEventListener("click", handleViewDropdownClick);
}

async function initCalendar() {
  const calendarEl = document.getElementById("calendar");

  try {
    // Use the imported Calendar class directly
    calendar = new Calendar(calendarEl, buildCalendarOptions());

    calendar.render();

    styleCalendarButtons();
    setupViewSelectorDropdown();

    // Initialize list view container
    initListView();
  } catch (error) {
    console.error("Error initializing calendar:", error);
  }
}

/**
 * Toggle the view when a view-selector dropdown item is clicked.
 */
function handleViewDropdownClick(e) {
  if (e.target.closest(".dropdown-item")) {
    e.preventDefault();
    const selectedView = e.target
      .closest(".dropdown-item")
      .getAttribute("data-view");

    if (selectedView !== currentView) {
      toggleView();
    }
  }
}

function viewSelectorButtonHTML() {
  return currentView === "calendar"
    ? `
        <span class="material-symbols-outlined">calendar_month</span>
        ${gettext("Calendar View")}
        <span class="material-symbols-outlined ms-1">expand_more</span>
      `
    : `
        <span class="material-symbols-outlined">view_list</span>
        ${gettext("List View")}
        <span class="material-symbols-outlined ms-1">expand_more</span>
      `;
}

/**
 * Mark the dropdown item matching the current view as active (with a check
 * icon) and clear the others.
 */
function updateViewDropdownItems(items) {
  items.forEach((item) => {
    const itemView = item.getAttribute("data-view");
    const checkIcon = item.querySelector(".float-end");

    if (itemView === currentView) {
      item.classList.add("active");
      if (!checkIcon) {
        const check = document.createElement("span");
        check.className = "material-symbols-outlined float-end";
        check.textContent = "check";
        item.appendChild(check);
      }
    } else {
      item.classList.remove("active");
      if (checkIcon) {
        checkIcon.remove();
      }
    }
  });
}

function updateViewSelectorDropdown() {
  // Update calendar view dropdown
  const viewSelectorBtn = document.querySelector("#viewSelectorDropdown");
  const dropdownItems = document.querySelectorAll("[data-view]");

  if (viewSelectorBtn && dropdownItems.length > 0) {
    viewSelectorBtn.innerHTML = viewSelectorButtonHTML();
    updateViewDropdownItems(dropdownItems);
  }

  // Update list view dropdown
  const listViewSelectorBtn = document.querySelector(
    "#listViewSelectorDropdown",
  );
  const listDropdownItems = document.querySelectorAll(
    "#listViewSelectorDropdown + .dropdown-menu [data-view]",
  );

  if (listViewSelectorBtn) {
    listViewSelectorBtn.innerHTML = viewSelectorButtonHTML();
    updateViewDropdownItems(listDropdownItems);
  }
}

function toggleView() {
  const calendarContainer = document.getElementById("calendar");
  const listContainer = document.getElementById("list-view-container");

  if (currentView === "calendar") {
    // Switch to list view
    currentView = "list";
    calendarContainer.style.display = "none";
    listContainer.style.display = "block";

    renderListView();
  } else {
    // Switch to calendar view
    currentView = "calendar";
    // Clear the inline display instead of forcing "block" so FullCalendar's
    // own ".fc { display: flex }" root styling is restored (an inline "block"
    // would override it and break the liquid-height flex column).
    calendarContainer.style.display = "";
    listContainer.style.display = "none";
    if (calendar) {
      // FullCalendar needs an explicit re-render after being hidden
      calendar.render();
      calendar.updateSize();
    }
  }

  // Update the dropdown to reflect the current view
  updateViewSelectorDropdown();
}

function initListView() {
  // Find the container that holds the calendar
  const calendarEl = document.getElementById("calendar");
  const contentArea = calendarEl ? calendarEl.parentElement : null;

  if (!contentArea) {
    console.error("Could not find content area for list view");
    return;
  }

  // Create list view container
  const listContainer = document.createElement("div");
  listContainer.id = "list-view-container";
  listContainer.className = "list-view-container";
  listContainer.style.display = "none";

  // Add header
  const listHeader = document.createElement("div");
  listHeader.className = "list-view-header";
  listHeader.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <div class="d-flex align-items-center">
        <div class="dropdown me-3">
          <button class="btn btn-outline-secondary dropdown-toggle" type="button" id="listViewSelectorDropdown" data-bs-toggle="dropdown" aria-expanded="false">
            <span class="material-symbols-outlined">view_list</span>
            ${gettext("List View")}
            <span class="material-symbols-outlined ms-1">expand_more</span>
          </button>
          <ul class="dropdown-menu" aria-labelledby="listViewSelectorDropdown">
            <li><a class="dropdown-item" href="#" data-view="calendar">
              <span class="material-symbols-outlined me-2">calendar_month</span>
              ${gettext("Calendar View")}
            </a></li>
            <li><a class="dropdown-item active" href="#" data-view="list">
              <span class="material-symbols-outlined me-2">view_list</span>
              ${gettext("List View")}
              <span class="material-symbols-outlined float-end">check</span>
            </a></li>
          </ul>
        </div>
        <h4 class="d-inline mb-0">${gettext("Scheduled Events")}</h4>
      </div>
      <div>
        <button class="btn btn-primary me-2" id="list-add-event-btn">
          <span class="material-symbols-outlined">add</span>
          ${gettext("Add Scheduled Content")}
        </button>
        <button class="btn btn-secondary" id="list-add-recurring-btn">
          <span class="material-symbols-outlined">autorenew</span>
          ${gettext("Add Recurring Content")}
        </button>
      </div>
    </div>
  `;

  // Add events container
  const eventsContainer = document.createElement("div");
  eventsContainer.id = "list-events-container";
  eventsContainer.className = "list-events-container";

  listContainer.appendChild(listHeader);
  listContainer.appendChild(eventsContainer);
  contentArea.appendChild(listContainer);

  // Add event listeners for buttons
  const addEventBtn = listContainer.querySelector("#list-add-event-btn");
  if (addEventBtn) {
    addEventBtn.addEventListener("click", () => openAddScheduledModal());
  }

  const addRecurringBtn = listContainer.querySelector(
    "#list-add-recurring-btn",
  );
  if (addRecurringBtn) {
    addRecurringBtn.addEventListener("click", () =>
      openAddRecurringScheduledModal(),
    );
  }

  // Add event listener for the list view selector dropdown
  const listViewDropdown = listContainer.querySelector(".dropdown-menu");
  if (listViewDropdown) {
    listViewDropdown.addEventListener("click", handleViewDropdownClick);
  }
}

function renderListView() {
  const eventsContainer = document.getElementById("list-events-container");
  if (!eventsContainer) return;

  // Get all events and sort them by date
  const allEvents = getFilteredEvents();
  const sortedEvents = allEvents.sort(
    (a, b) => new Date(a.start) - new Date(b.start),
  );

  // Group events by date, including multi-day events on each day they span
  const eventsByDate = {};
  sortedEvents.forEach((event) => {
    const startDate = new Date(event.start);
    const endDate = new Date(event.end);

    // Create a date for each day the event spans
    const currentDate = new Date(startDate);

    // If event spans multiple days, add it to each day
    while (currentDate <= endDate) {
      const dateKey = currentDate.toDateString();

      if (!eventsByDate[dateKey]) {
        eventsByDate[dateKey] = [];
      }

      // Create a copy of the event with information about which day we're showing
      const eventCopy = {
        ...event,
        _displayDate: new Date(currentDate),
        _isFirstDay: currentDate.toDateString() === startDate.toDateString(),
        _isLastDay: currentDate.toDateString() === endDate.toDateString(),
        _isMultiDay: startDate.toDateString() !== endDate.toDateString(),
      };

      eventsByDate[dateKey].push(eventCopy);

      // Move to next day
      currentDate.setDate(currentDate.getDate() + 1);
    }
  });

  // Clear container
  eventsContainer.innerHTML = "";

  // Render events grouped by date
  const sortedDateKeys = Object.keys(eventsByDate).sort(
    (a, b) => new Date(a) - new Date(b),
  );

  sortedDateKeys.forEach((dateKey) => {
    const date = new Date(dateKey);
    const events = eventsByDate[dateKey];

    // Create date header
    const dateHeader = document.createElement("div");
    dateHeader.className = "list-date-header";
    dateHeader.innerHTML = `
      <h5 class="mb-0">${date.toLocaleDateString(calendarLocale, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      })}</h5>
    `;
    eventsContainer.appendChild(dateHeader);

    // Create events for this date
    events.forEach((event) => {
      const eventElement = createListEventElement(event);
      eventsContainer.appendChild(eventElement);
    });
  });

  // Show message if no events
  if (sortedEvents.length === 0) {
    eventsContainer.innerHTML = `
      <div class="text-center text-muted py-5">
        <span class="material-symbols-outlined" style="font-size: 48px;">event_busy</span>
        <p class="mt-2">${gettext("No scheduled events found")}</p>
      </div>
    `;
  }
}

function createListEventElement(event) {
  const eventDiv = document.createElement("div");
  eventDiv.className = "list-event-item";

  const startDate = new Date(event.start);
  const endDate = new Date(event.end);
  const isRecurring = event.extendedProps?.isRecurring || false;
  const eventTz = event.extendedProps?.timezone || null;

  // Check if this is a multi-day event and which day we're showing
  const isMultiDay = event._isMultiDay || false;
  const isFirstDay = event._isFirstDay !== undefined ? event._isFirstDay : true;
  const isLastDay = event._isLastDay !== undefined ? event._isLastDay : true;

  // Add multi-day data attribute for CSS styling
  if (isMultiDay) {
    eventDiv.setAttribute("data-multi-day", "true");
  }

  // Date formatting options, expressed in the event's timezone when available.
  const tzDateOpts = { month: "2-digit", day: "2-digit" };
  if (eventTz) tzDateOpts.timeZone = eventTz;

  // Format time based on multi-day status (times shown in the event's timezone)
  let timeString;
  if (isMultiDay) {
    if (isFirstDay && isLastDay) {
      // Single occurrence spanning multiple days - show full range
      const startTime = formatTimeInTz(startDate, eventTz);
      const endTime = formatTimeInTz(endDate, eventTz);
      timeString = `${startDate.toLocaleDateString(
        calendarLocale,
        tzDateOpts,
      )} ${startTime} — ${endDate.toLocaleDateString(
        calendarLocale,
        tzDateOpts,
      )} ${endTime}`;
    } else if (isFirstDay) {
      // First day of multi-day event
      const startTime = formatTimeInTz(startDate, eventTz);
      timeString = `${startTime} — 23:59 (${gettext("continues")})`;
    } else if (isLastDay) {
      // Last day of multi-day event
      const endTime = formatTimeInTz(endDate, eventTz);
      timeString = `00:00 — ${endTime} (${gettext("ends")})`;
    } else {
      // Middle day of multi-day event
      timeString = `${gettext("All day")} (${gettext("continues")})`;
    }
  } else {
    // Single day event
    const startTime = formatTimeInTz(startDate, eventTz);
    const endTime = formatTimeInTz(endDate, eventTz);
    timeString = `${startTime} — ${endTime}`;
  }

  // Split title by newline to separate group name and content
  const titleParts = event.title.split("\n");
  const groupName = titleParts[0] || "";
  const contentName = titleParts[1] || "";

  // Add visual indicator for multi-day events
  const multiDayIndicator = isMultiDay
    ? `<span class="badge bg-primary me-1">
      <span class="material-symbols-outlined">date_range</span> 
      ${
        isFirstDay
          ? gettext("Starts")
          : isLastDay
            ? gettext("Ends")
            : gettext("Continues")
      }
    </span>`
    : "";

  // Use dashed border for multi-day events
  const borderStyle = isMultiDay
    ? "border-left: 4px dashed"
    : "border-left: 4px solid";

  eventDiv.innerHTML = `
    <div class="list-event-content" style="${borderStyle} ${
      event.backgroundColor
    };">
      <div class="list-event-header">
        <div class="list-event-title">
          <span class="material-symbols-outlined me-2">tv_displays</span>
          <strong>${groupName}</strong>
        </div>
        <div class="list-event-time">${timeString}</div>
      </div>
      <div class="list-event-body">
        <div class="list-event-content-name">
          <span class="material-symbols-outlined me-2">play_circle</span>
          ${contentName}
        </div>
        <div class="list-event-badges">
          ${multiDayIndicator}
          ${
            isRecurring
              ? `<span class="badge bg-secondary me-1"><span class="material-symbols-outlined">autorenew</span> ${gettext(
                  "Recurring",
                )}</span>`
              : ""
          }
          ${
            eventTz
              ? `<span class="badge bg-info text-dark me-1"><span class="material-symbols-outlined">public</span> ${tzBadgeLabel(
                  eventTz,
                )}</span>`
              : ""
          }
        </div>
      </div>
    </div>
  `;

  // Add click handler
  eventDiv.addEventListener("click", () => {
    const eventId = String(event.id || "");
    if (eventId.startsWith("recurring_")) {
      const parts = eventId.split("_");
      const recurringId = parts[1];
      openEditRecurringScheduledModal(recurringId);
    } else {
      openEditScheduledModal(eventId);
    }
  });

  return eventDiv;
}

function generateRecurringInstances(recurringEvent, startDate, endDate) {
  /**
   * Generate virtual instances of a recurring event for calendar display
   * @param {Object} recurringEvent - The recurring event definition
   * @param {Date} startDate - Start date for generating instances
   * @param {Date} endDate - End date for generating instances
   * @returns {Array} Array of virtual event instances
   */
  const instances = [];
  let currentDate = new Date(startDate);

  // Convert backend weekday (0=Monday) to JavaScript weekday (0=Sunday)
  // Backend: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun
  // JS: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  const targetWeekday = (recurringEvent.weekday + 1) % 7;

  // Find the first occurrence of the weekday on or after start_date
  const currentWeekday = currentDate.getDay();
  let daysAhead = (targetWeekday - currentWeekday + 7) % 7;
  currentDate.setDate(currentDate.getDate() + daysAhead);

  const activeFrom = new Date(recurringEvent.active_from);
  activeFrom.setHours(0, 0, 0, 0); // Set to beginning of day for accurate comparison
  const activeUntil = recurringEvent.active_until
    ? new Date(recurringEvent.active_until)
    : null;

  while (currentDate <= endDate) {
    // Check if this date falls within the active range
    if (
      currentDate >= activeFrom &&
      (!activeUntil || currentDate <= activeUntil)
    ) {
      // Create start and end datetime for this instance
      const [startHour, startMinute] = recurringEvent.start_time
        .split(":")
        .map(Number);
      const [endHour, endMinute] = recurringEvent.end_time
        .split(":")
        .map(Number);

      // Interpret the recurring wall-clock times in the entry's saved timezone
      // so the calendar block lands at the true instant.
      const tz = recurringEvent.timezone || null;
      const startDateTime = zonedTimeToUTC(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        currentDate.getDate(),
        startHour,
        startMinute,
        tz,
      );
      const endDateTime = zonedTimeToUTC(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        currentDate.getDate(),
        endHour,
        endMinute,
        tz,
      );

      // Find the group name for this recurring event
      const group = groupsData.find(
        (g) => g.id === recurringEvent.display_website_group,
      );
      const groupName = group?.name || gettext("Unknown Group");
      const contentTitle =
        recurringEvent.slideshow?.name ||
        recurringEvent.playlist?.name ||
        gettext("Recurring Event");

      const instance = {
        id: `recurring_${recurringEvent.id}_${
          currentDate.toISOString().split("T")[0]
        }`,
        recurring_id: recurringEvent.id,
        title: `${groupName}\n${contentTitle}`,
        start_time: startDateTime.toISOString(),
        end_time: endDateTime.toISOString(),
        display_website_group: recurringEvent.display_website_group,
        slideshow: recurringEvent.slideshow,
        playlist: recurringEvent.playlist,
        combine_with_default: recurringEvent.combine_with_default,
        description: recurringEvent.description,
        is_recurring: true,
        weekday: recurringEvent.weekday,
        weekday_display: recurringEvent.weekday_display,
        timezone: recurringEvent.timezone,
      };
      instances.push(instance);
    }

    // Move to next week
    currentDate.setDate(currentDate.getDate() + 7);
  }

  return instances;
}

function getFilteredEvents() {
  // Combine regular scheduled events and dynamically generated recurring instances
  const regularEvents = scheduledEvents.map((ev) => {
    let contentTitle = gettext("Scheduled Content");
    // If a playlist is set, use its name; otherwise, if a slideshow is set, use its name.
    if (ev.playlist && ev.playlist.name) {
      contentTitle = ev.playlist.name;
    } else if (ev.slideshow && ev.slideshow.name) {
      contentTitle = ev.slideshow.name;
    }

    // Find the group name for this event
    const group = groupsData.find((g) => g.id === ev.display_website_group);
    const groupName = group?.name || gettext("Unknown Group");

    // Put group name and content title on separate lines
    const title = `${groupName}\n${contentTitle}`;

    return {
      id: ev.id,
      title: title,
      start: ev.start_time,
      end: ev.end_time,
      // Avoid using FullCalendar backgroundColor so our custom content controls visuals
      borderColor: "transparent", // Disable FullCalendar's default borders
      extendedProps: {
        isRecurring: false,
        eventData: ev,
        groupColor: group?.color || "#0000ff",
        timezone: ev.timezone || null,
      },
    };
  });

  // Generate virtual recurring instances dynamically
  const recurringInstanceEvents = [];
  if (calendar) {
    // Get the current calendar view dates
    const calendarView = calendar.view;
    const viewStart = calendarView.activeStart;
    const viewEnd = calendarView.activeEnd;

    // Generate instances for each recurring event within the calendar viewport.
    // The grid (month/week/day) only ever shows activeStart..activeEnd, so
    // there's nothing to gain from generating further out — but renderListView
    // calls getFilteredEvents() to show everything sorted by date regardless of
    // the grid's current page, so *that* still needs the wide net (a month
    // before, a year after) to surface an indefinite recurring event's future
    // occurrences.
    const extendedStart = new Date(viewStart);
    const extendedEnd = new Date(viewEnd);
    if (currentView === "list") {
      extendedStart.setDate(extendedStart.getDate() - 30); // 1 month before
      extendedEnd.setDate(extendedEnd.getDate() + 365); // 1 year after for infinite events
    } else {
      // One day of slack on the leading edge: an instance is dated by the
      // wall-clock calendar day in the *event's* timezone, but the grid places
      // it by the resulting instant in the *browser's*. When the event's zone
      // is far enough behind the browser's, the occurrence dated viewStart - 1
      // lands inside the viewport and would otherwise never be generated. The
      // trailing edge needs no equivalent: the loop in
      // generateRecurringInstances runs while currentDate <= endDate, so it
      // already emits one day past the exclusive viewEnd.
      extendedStart.setDate(extendedStart.getDate() - 1);
    }

    recurringEvents.forEach((recurringEvent) => {
      const instances = generateRecurringInstances(
        recurringEvent,
        extendedStart,
        extendedEnd,
      );
      instances.forEach((instance) => {
        // Get the base color for the group and make it slightly different for recurring events
        const baseColor =
          groupsData.find((g) => g.id === instance.display_website_group)
            ?.color || "#00aa00";

        recurringInstanceEvents.push({
          id: instance.id,
          title: instance.title,
          start: instance.start_time,
          end: instance.end_time,
          borderColor: "transparent",
          extendedProps: {
            isRecurring: true,
            recurringId: instance.recurring_id,
            eventData: instance,
            groupColor: baseColor,
            timezone: instance.timezone || null,
          },
        });
      });
    });
  }

  return [...regularEvents, ...recurringInstanceEvents];
}

async function refreshCalendarEvents() {
  await Promise.all([loadScheduledEvents(), loadRecurringScheduledEvents()]);
  if (!calendar) return;
  calendar.removeAllEvents();
  calendar.addEventSource(getFilteredEvents());

  // Also refresh list view if it's currently active
  if (currentView === "list") {
    renderListView();
  }
}

async function saveScheduledContent() {
  const groupId = document.getElementById("scheduledGroup").value;
  const start = document.getElementById("scheduledStart").value;
  const end = document.getElementById("scheduledEnd").value;
  const description = document
    .getElementById("scheduledDescription")
    .value.trim();
  if (!groupId || !start || !end) {
    alert(gettext("Please fill in Group, Start, and End time!"));
    return;
  }
  // Determine scheduled content type
  const scheduledType = document.querySelector(
    'input[name="scheduledContentType"]:checked',
  ).value;
  let payload = {
    start_time: start,
    end_time: end,
    timezone: document.getElementById("scheduledTimezone").value,
    display_website_group: parseInt(groupId),
    description: description,
    combine_with_default: combineToggleCreate.checked,
  };
  if (
    !applyContentSelectionToPayload(
      payload,
      scheduledType,
      "scheduledSlideshowSelect",
      "scheduledPlaylistSelect",
    )
  ) {
    return;
  }

  await submitScheduledContentRequest(
    `${BASE_URL}/api/scheduled-contents/?branch_id=${selectedBranchID}`,
    "POST",
    payload,
    {
      modal: addScheduledModal,
      failureMessage: gettext("Failed to add scheduled content"),
    },
  );
}

function openAddScheduledModal(startStr = "", endStr = "") {
  // Set minimum dates before opening modal
  setMinimumDatesForInputs();

  // Populate the group dropdown with placeholder.
  populateGroupSelect(document.getElementById("scheduledGroup"), {
    includePlaceholder: true,
    includeAspectRatio: true,
  });

  // Determine which content type is selected by default.
  const scheduledType = document.querySelector(
    'input[name="scheduledContentType"]:checked',
  ).value;
  setScheduledContentContainers(
    "scheduledSlideshowContainer",
    "scheduledPlaylistContainer",
    scheduledType,
  );

  // Initialize content dropdowns as disabled (they will be enabled when group is selected)
  refreshScheduledContentDropdowns();

  // Set start and end times.
  document.getElementById("scheduledStart").value = startStr
    ? startStr + "T00:00"
    : "";
  if (endStr) {
    let endDate = new Date(endStr);
    endDate.setDate(endDate.getDate() - 1);
    const yyyy = endDate.getFullYear();
    const mm = String(endDate.getMonth() + 1).padStart(2, "0");
    const dd = String(endDate.getDate()).padStart(2, "0");
    document.getElementById("scheduledEnd").value = `${yyyy}-${mm}-${dd}T23:59`;
  } else {
    document.getElementById("scheduledEnd").value = "";
  }
  document.getElementById("scheduledDescription").value = "";

  // Default the timezone picker to the manager's current timezone.
  populateTimezoneSelect(document.getElementById("scheduledTimezone"));

  syncDefaultToggleAndGroup();
  if (addScheduledModal) {
    addScheduledModal.show();
  }
}

function formatForDatetimeLocal(dateString) {
  const date = new Date(dateString);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function openEditScheduledModal(eventId) {
  // Set minimum dates before opening modal
  setMinimumDatesForInputs();

  const event = scheduledEvents.find((e) => e.id == eventId);
  if (!event) return;

  document.getElementById("editEventId").value = event.id;
  combineToggleEdit.checked = event.combine_with_default;

  // Populate group select dropdown
  const select = document.getElementById("editScheduledGroup");
  populateGroupSelect(select);
  select.value = event.display_website_group;

  // Determine scheduled content type based on event data.
  if (event.playlist) {
    // Set radio button for playlist and show playlist container
    document.getElementById("editScheduledPlaylistRadio").checked = true;
    document.getElementById("editScheduledSlideshowContainer").style.display =
      "none";
    document.getElementById("editScheduledPlaylistContainer").style.display =
      "block";
    // Populate playlist dropdown and set current selection
    populateSlideshowPlaylistDropdown(
      "editScheduledPlaylistSelect",
      event.playlist.id,
      "Select a slideshow playlist",
    );
  } else {
    // Set radio button for slideshow and show slideshow container
    document.getElementById("editScheduledSlideshowRadio").checked = true;
    document.getElementById("editScheduledSlideshowContainer").style.display =
      "block";
    document.getElementById("editScheduledPlaylistContainer").style.display =
      "none";
    // Populate slideshow dropdown and set current selection
    const shows = combineToggleEdit.checked ? filteredSlideshows() : slideshows;

    populateSlidesWrapper({
      dropdownId: "editScheduledSlideshowSelect",
      slideshows: shows,
      selectedValue: event.slideshow?.id || null,
    });
  }

  // Populate the timezone picker with the saved timezone, then format the
  // datetime values as the wall-clock in that timezone.
  populateTimezoneSelect(
    document.getElementById("editScheduledTimezone"),
    event.timezone,
  );
  const eventTz = event.timezone || getClientTimezone();
  document.getElementById("editScheduledStart").value =
    formatForDatetimeLocalInTz(event.start_time, eventTz);
  document.getElementById("editScheduledEnd").value =
    formatForDatetimeLocalInTz(event.end_time, eventTz);
  document.getElementById("editScheduledDescription").value =
    event.description || "";

  syncDefaultToggleAndGroup();
  editScheduledModal.show();
}

async function updateScheduledContent() {
  const eventId = document.getElementById("editEventId").value;
  const groupId = document.getElementById("editScheduledGroup").value;
  const start = document.getElementById("editScheduledStart").value;
  const end = document.getElementById("editScheduledEnd").value;
  const description = document
    .getElementById("editScheduledDescription")
    .value.trim();
  if (!groupId || !start || !end) {
    alert(gettext("Please fill in Group, Start, and End time!"));
    return;
  }

  // Determine the scheduled content type based on the selected radio button.
  const scheduledType = document.querySelector(
    'input[name="editScheduledContentType"]:checked',
  ).value;
  let payload = {
    start_time: start,
    end_time: end,
    timezone: document.getElementById("editScheduledTimezone").value,
    display_website_group: parseInt(groupId),
    description: description,
    combine_with_default: combineToggleEdit.checked,
  };

  if (
    !applyContentSelectionToPayload(
      payload,
      scheduledType,
      "editScheduledSlideshowSelect",
      "editScheduledPlaylistSelect",
      { clearOther: true },
    )
  ) {
    return;
  }

  await submitScheduledContentRequest(
    `${BASE_URL}/api/scheduled-contents/${eventId}/?branch_id=${selectedBranchID}`,
    "PATCH",
    payload,
    {
      modal: editScheduledModal,
      failureMessage: gettext("Failed to update scheduled content"),
    },
  );
}

async function deleteScheduledContent() {
  const eventId = document.getElementById("editEventId").value;
  showConfirmModal(
    gettext("Are you sure you want to delete this scheduled content?"),
    async () => {
      try {
        const res = await fetch(
          `${BASE_URL}/api/scheduled-contents/${eventId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (res.ok) {
          await refreshCalendarEvents();
          editScheduledModal.hide();
        } else {
          console.error("Failed to delete scheduled content");
        }
      } catch (error) {
        console.error("Error deleting scheduled content:", error);
      }
    },
  );
}

function openAddRecurringScheduledModal() {
  // Set minimum dates before opening modal
  setMinimumDatesForInputs();

  // Populate the group dropdown with placeholder.
  populateGroupSelect(document.getElementById("recurringScheduledGroup"), {
    includePlaceholder: true,
    includeAspectRatio: true,
  });

  // Determine which content type is selected by default.
  const recurringType = document.querySelector(
    'input[name="recurringScheduledContentType"]:checked',
  ).value;
  setScheduledContentContainers(
    "recurringScheduledSlideshowContainer",
    "recurringScheduledPlaylistContainer",
    recurringType,
  );

  // Initialize content dropdowns as disabled (they will be enabled when group is selected)
  refreshRecurringScheduledContentDropdowns();

  // Clear form fields
  document.getElementById("recurringStartTime").value = "";
  document.getElementById("recurringEndTime").value = "";
  document.getElementById("recurringActiveFrom").value = new Date()
    .toISOString()
    .split("T")[0];
  document.getElementById("recurringActiveUntil").value = "";
  document.getElementById("recurringScheduledDescription").value = "";
  document.getElementById("recurringWeekday").value = "0"; // Default to Monday

  // Default the timezone picker to the manager's current timezone.
  populateTimezoneSelect(document.getElementById("recurringTimezone"));

  syncDefaultToggleAndGroup();
  addRecurringScheduledModal.show();
}

async function saveRecurringScheduledContent() {
  const groupId = document.getElementById("recurringScheduledGroup").value;
  const weekday = document.getElementById("recurringWeekday").value;
  let startTime = document.getElementById("recurringStartTime").value;
  let endTime = document.getElementById("recurringEndTime").value;
  const activeFrom = document.getElementById("recurringActiveFrom").value;
  const activeUntil = document.getElementById("recurringActiveUntil").value;
  const description = document
    .getElementById("recurringScheduledDescription")
    .value.trim();

  // Apply default times when not set
  if (!startTime && !endTime) {
    // Both empty: default to whole day (00:00 - 23:59)
    startTime = "00:00";
    endTime = "23:59";
    // Update the form fields to show the applied defaults
    document.getElementById("recurringStartTime").value = startTime;
    document.getElementById("recurringEndTime").value = endTime;
  } else if (!startTime && endTime) {
    // Only end time set: assume start from 00:00
    startTime = "00:00";
    document.getElementById("recurringStartTime").value = startTime;
  } else if (startTime && !endTime) {
    // Only start time set: assume end at 23:59
    endTime = "23:59";
    document.getElementById("recurringEndTime").value = endTime;
  }

  if (!groupId || !activeFrom) {
    alert(gettext("Please fill in Group and Active From date!"));
    return;
  }

  // Determine scheduled content type
  const recurringType = document.querySelector(
    'input[name="recurringScheduledContentType"]:checked',
  ).value;

  let payload = {
    weekday: parseInt(weekday),
    start_time: startTime,
    end_time: endTime,
    active_from: activeFrom,
    timezone: document.getElementById("recurringTimezone").value,
    display_website_group: parseInt(groupId),
    description: description,
    combine_with_default: document.getElementById(
      "recurringCombineWithDefaultToggle",
    ).checked,
  };

  if (activeUntil) {
    payload.active_until = activeUntil;
  }

  if (
    !applyContentSelectionToPayload(
      payload,
      recurringType,
      "recurringScheduledSlideshowSelect",
      "recurringScheduledPlaylistSelect",
    )
  ) {
    return;
  }

  await submitScheduledContentRequest(
    `${BASE_URL}/api/recurring-scheduled-contents/?branch_id=${selectedBranchID}`,
    "POST",
    payload,
    {
      modal: addRecurringScheduledModal,
      failureMessage: gettext("Failed to add recurring scheduled content"),
      successMessage: gettext("Recurring event created successfully!"),
    },
  );
}

function openEditRecurringScheduledModal(recurringId) {
  // Set minimum dates before opening modal
  setMinimumDatesForInputs();

  const recurring = recurringEvents.find((r) => r.id == recurringId);
  if (!recurring) return;

  document.getElementById("editRecurringEventId").value = recurring.id;
  document.getElementById("editRecurringCombineWithDefaultToggle").checked =
    recurring.combine_with_default;

  // Populate group select dropdown
  const select = document.getElementById("editRecurringScheduledGroup");
  populateGroupSelect(select);
  select.value = recurring.display_website_group;

  // Set weekday and time values
  document.getElementById("editRecurringWeekday").value = recurring.weekday;
  document.getElementById("editRecurringStartTime").value =
    recurring.start_time;
  document.getElementById("editRecurringEndTime").value = recurring.end_time;
  document.getElementById("editRecurringActiveFrom").value =
    recurring.active_from;
  document.getElementById("editRecurringActiveUntil").value =
    recurring.active_until || "";
  populateTimezoneSelect(
    document.getElementById("editRecurringTimezone"),
    recurring.timezone,
  );
  document.getElementById("editRecurringScheduledDescription").value =
    recurring.description || "";

  // Determine scheduled content type based on event data
  if (recurring.playlist) {
    // Set radio button for playlist and show playlist container
    document.getElementById("editRecurringScheduledPlaylistRadio").checked =
      true;
    document.getElementById(
      "editRecurringScheduledSlideshowContainer",
    ).style.display = "none";
    document.getElementById(
      "editRecurringScheduledPlaylistContainer",
    ).style.display = "block";
    // Populate playlist dropdown and set current selection
    populateSlideshowPlaylistDropdown(
      "editRecurringScheduledPlaylistSelect",
      recurring.playlist.id,
      gettext("Select a playlist"),
    );
  } else {
    // Set radio button for slideshow and show slideshow container
    document.getElementById("editRecurringScheduledSlideshowRadio").checked =
      true;
    document.getElementById(
      "editRecurringScheduledSlideshowContainer",
    ).style.display = "block";
    document.getElementById(
      "editRecurringScheduledPlaylistContainer",
    ).style.display = "none";
    // Populate slideshow dropdown and set current selection
    const shows = document.getElementById(
      "editRecurringCombineWithDefaultToggle",
    ).checked
      ? filteredSlideshows()
      : slideshows;
    populateSlidesWrapper({
      dropdownId: "editRecurringScheduledSlideshowSelect",
      slideshows: shows,
    });
    // Set the current slideshow selection
    if (recurring.slideshow) {
      document.getElementById("editRecurringScheduledSlideshowSelect").value =
        recurring.slideshow.id;
    }
  }

  syncDefaultToggleAndGroup();
  editRecurringScheduledModal.show();
}

async function updateRecurringScheduledContent() {
  const recurringId = document.getElementById("editRecurringEventId").value;
  const groupId = document.getElementById("editRecurringScheduledGroup").value;
  const weekday = document.getElementById("editRecurringWeekday").value;
  let startTime = document.getElementById("editRecurringStartTime").value;
  let endTime = document.getElementById("editRecurringEndTime").value;
  const activeFrom = document.getElementById("editRecurringActiveFrom").value;
  const activeUntil = document.getElementById("editRecurringActiveUntil").value;
  const description = document
    .getElementById("editRecurringScheduledDescription")
    .value.trim();

  // Apply default times when not set
  if (!startTime && !endTime) {
    // Both empty: default to whole day (00:00 - 23:59)
    startTime = "00:00";
    endTime = "23:59";
    // Update the form fields to show the applied defaults
    document.getElementById("editRecurringStartTime").value = startTime;
    document.getElementById("editRecurringEndTime").value = endTime;
  } else if (!startTime && endTime) {
    // Only end time set: assume start from 00:00
    startTime = "00:00";
    document.getElementById("editRecurringStartTime").value = startTime;
  } else if (startTime && !endTime) {
    // Only start time set: assume end at 23:59
    endTime = "23:59";
    document.getElementById("editRecurringEndTime").value = endTime;
  }

  if (!groupId || !activeFrom) {
    alert(gettext("Please fill in Group and Active From date!"));
    return;
  }

  // Determine the scheduled content type based on the selected radio button.
  const recurringType = document.querySelector(
    'input[name="editRecurringScheduledContentType"]:checked',
  ).value;

  let payload = {
    weekday: parseInt(weekday),
    start_time: startTime,
    end_time: endTime,
    active_from: activeFrom,
    timezone: document.getElementById("editRecurringTimezone").value,
    display_website_group: parseInt(groupId),
    description: description,
    combine_with_default: document.getElementById(
      "editRecurringCombineWithDefaultToggle",
    ).checked,
  };

  if (activeUntil) {
    payload.active_until = activeUntil;
  }

  if (
    !applyContentSelectionToPayload(
      payload,
      recurringType,
      "editRecurringScheduledSlideshowSelect",
      "editRecurringScheduledPlaylistSelect",
      { clearOther: true },
    )
  ) {
    return;
  }

  await submitScheduledContentRequest(
    `${BASE_URL}/api/recurring-scheduled-contents/${recurringId}/?branch_id=${selectedBranchID}`,
    "PATCH",
    payload,
    {
      modal: editRecurringScheduledModal,
      failureMessage: gettext("Failed to update recurring scheduled content"),
      successMessage: gettext("Recurring event updated successfully!"),
    },
  );
}

async function deleteRecurringScheduledContent() {
  const recurringId = document.getElementById("editRecurringEventId").value;
  showConfirmModal(
    gettext("Are you sure you want to delete this recurring event?"),
    async () => {
      try {
        const res = await fetch(
          `${BASE_URL}/api/recurring-scheduled-contents/${recurringId}/?branch_id=${selectedBranchID}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (res.ok) {
          await refreshCalendarEvents();
          editRecurringScheduledModal.hide();
          showToast(
            gettext("Recurring event deleted successfully!"),
            gettext("Success"),
          );
        } else {
          console.error("Failed to delete recurring scheduled content");
        }
      } catch (error) {
        console.error("Error deleting recurring scheduled content:", error);
      }
    },
  );
}

function toggleExpandAll() {
  const groups = document.querySelectorAll(".group");

  // If the toggle is being unchecked, collapse all groups and exit early.
  if (document.getElementById("toggleExpand")?.checked === false) {
    groups.forEach((group) => {
      const displaysEl = group.querySelector(".group-displays");
      const iconEl = group.querySelector(".expand-icon");
      if (displaysEl) {
        displaysEl.style.display = "none";
        if (iconEl) iconEl.textContent = "expand_more";
      }
    });
    return;
  }
  // Determine if there is at least one collapsed group.
  let shouldExpand = false;
  groups.forEach((group) => {
    const displaysEl = group.querySelector(".group-displays");
    if (displaysEl && window.getComputedStyle(displaysEl).display === "none") {
      shouldExpand = true;
    }
  });
  groups.forEach((group) => {
    const displaysEl = group.querySelector(".group-displays");
    const iconEl = group.querySelector(".expand-icon");
    if (displaysEl) {
      if (shouldExpand) {
        displaysEl.style.display = "block";
        if (iconEl) iconEl.textContent = "expand_less";
      } else {
        displaysEl.style.display = "none";
        if (iconEl) iconEl.textContent = "expand_more";
      }
    }
  });
}

function updateSelectAllCheckbox() {
  const master = document.getElementById("toggleCheckAll");

  // valid IDs of all real groups currently rendered
  const allIds = groupsData.map((g) => g.id);

  const allSelected =
    allIds.length > 0 && allIds.every((id) => selectedGroupIds.includes(id));

  master.checked = allSelected; // keep UI in sync
}

function toggleCheckAll() {
  const groups = document.querySelectorAll(".group");
  if (!groups || groups.length === 0) {
    console.warn(gettext("No groups found to toggle"));
    return;
  }

  // Collect all valid group IDs from the data attribute
  const allGroupIds = [];
  groups.forEach((group) => {
    const groupIdAttr = group.getAttribute("data-group-id");
    if (groupIdAttr && groupIdAttr !== "inactive") {
      const groupId = parseInt(groupIdAttr);
      if (!isNaN(groupId)) {
        allGroupIds.push(groupId);
      }
    }
  });

  if (allGroupIds.length === 0) {
    console.warn(gettext("No valid group IDs found"));
    return;
  }

  // Check if every group is currently selected
  const allSelected = allGroupIds.every((id) => selectedGroupIds.includes(id));

  if (allSelected) {
    document.getElementById("toggleCheckAll").checked = false;
    // Unselect all groups
    selectedGroupIds = [];
    groups.forEach((group) => {
      const checkboxDiv = group.querySelector(".group-checkbox");
      if (checkboxDiv) {
        checkboxDiv.classList.remove("checkbox-checked");
        const checkmark = checkboxDiv.querySelector(".checkbox-checkmark");
        if (checkmark) {
          checkboxDiv.removeChild(checkmark);
        }
      }
    });
  } else {
    document.getElementById("toggleCheckAll").checked = true;
    // Select all groups
    selectedGroupIds = allGroupIds;
    groups.forEach((group) => {
      const checkboxDiv = group.querySelector(".group-checkbox");
      if (checkboxDiv && !checkboxDiv.classList.contains("checkbox-checked")) {
        checkboxDiv.classList.add("checkbox-checked");
        const span = document.createElement("span");
        span.classList.add("material-symbols-outlined", "checkbox-checkmark");
        span.textContent = "check";
        checkboxDiv.appendChild(span);
      }
    });
  }

  refreshCalendarEvents();
}

function setMinimumDatesForInputs() {
  const today = new Date();

  // For datetime-local inputs, we need the format: YYYY-MM-DDTHH:mm
  const todayDatetime =
    today.getFullYear() +
    "-" +
    String(today.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(today.getDate()).padStart(2, "0") +
    "T" +
    String(today.getHours()).padStart(2, "0") +
    ":" +
    String(today.getMinutes()).padStart(2, "0");

  // For date inputs, we need the format: YYYY-MM-DD
  const todayDate =
    today.getFullYear() +
    "-" +
    String(today.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(today.getDate()).padStart(2, "0");

  // Set minimum datetime for regular scheduled content
  const scheduledStartInput = document.getElementById("scheduledStart");
  const scheduledEndInput = document.getElementById("scheduledEnd");
  const editScheduledStartInput = document.getElementById("editScheduledStart");
  const editScheduledEndInput = document.getElementById("editScheduledEnd");

  if (scheduledStartInput) scheduledStartInput.min = todayDatetime;
  if (scheduledEndInput) scheduledEndInput.min = todayDatetime;
  if (editScheduledStartInput) editScheduledStartInput.min = todayDatetime;
  if (editScheduledEndInput) editScheduledEndInput.min = todayDatetime;

  // Set minimum date for recurring scheduled content
  const recurringActiveFromInput = document.getElementById(
    "recurringActiveFrom",
  );
  const recurringActiveUntilInput = document.getElementById(
    "recurringActiveUntil",
  );
  const editRecurringActiveFromInput = document.getElementById(
    "editRecurringActiveFrom",
  );
  const editRecurringActiveUntilInput = document.getElementById(
    "editRecurringActiveUntil",
  );

  if (recurringActiveFromInput) recurringActiveFromInput.min = todayDate;
  if (recurringActiveUntilInput) recurringActiveUntilInput.min = todayDate;
  if (editRecurringActiveFromInput)
    editRecurringActiveFromInput.min = todayDate;
  if (editRecurringActiveUntilInput)
    editRecurringActiveUntilInput.min = todayDate;

  // Add event listeners for start/end time validation
  setupDateTimeValidation();
}

function setupDateTimeValidation() {
  // Regular scheduled content validation
  const scheduledStart = document.getElementById("scheduledStart");
  const scheduledEnd = document.getElementById("scheduledEnd");

  if (scheduledStart && scheduledEnd) {
    scheduledStart.addEventListener("change", function () {
      if (this.value) {
        scheduledEnd.min = this.value;
        if (scheduledEnd.value && scheduledEnd.value < this.value) {
          scheduledEnd.value = this.value;
        }
      }
    });
  }

  // Edit scheduled content validation
  const editScheduledStart = document.getElementById("editScheduledStart");
  const editScheduledEnd = document.getElementById("editScheduledEnd");

  if (editScheduledStart && editScheduledEnd) {
    editScheduledStart.addEventListener("change", function () {
      if (this.value) {
        editScheduledEnd.min = this.value;
        if (editScheduledEnd.value && editScheduledEnd.value < this.value) {
          editScheduledEnd.value = this.value;
        }
      }
    });
  }

  // Recurring content validation
  const recurringActiveFrom = document.getElementById("recurringActiveFrom");
  const recurringActiveUntil = document.getElementById("recurringActiveUntil");

  if (recurringActiveFrom && recurringActiveUntil) {
    recurringActiveFrom.addEventListener("change", function () {
      if (this.value) {
        recurringActiveUntil.min = this.value;
        if (
          recurringActiveUntil.value &&
          recurringActiveUntil.value < this.value
        ) {
          recurringActiveUntil.value = this.value;
        }
      }
    });
  }

  // Edit recurring content validation
  const editRecurringActiveFrom = document.getElementById(
    "editRecurringActiveFrom",
  );
  const editRecurringActiveUntil = document.getElementById(
    "editRecurringActiveUntil",
  );

  if (editRecurringActiveFrom && editRecurringActiveUntil) {
    editRecurringActiveFrom.addEventListener("change", function () {
      if (this.value) {
        editRecurringActiveUntil.min = this.value;
        if (
          editRecurringActiveUntil.value &&
          editRecurringActiveUntil.value < this.value
        ) {
          editRecurringActiveUntil.value = this.value;
        }
      }
    });
  }
}

function populateSlidesWrapper(options) {
  populateDropdown(
    options.dropdownId,
    options.slideshows ?? slideshows,
    options.placeholder ?? gettext("Select Content"),
    options.selectedValue ?? null,
  );
}

function filteredSlideshows() {
  return slideshows.filter((show) => show.mode === "slideshow");
}

function syncDefaultToggleAndGroup() {
  combineInputMappings.forEach((entry) => {
    const group = groupsData.find(
      (gr) => gr.id == document.getElementById(entry.groupDropdownId).value,
    );
    const toggle = entry.toggleInput;
    const warningContainer = document.getElementById(
      entry.toggleWarningContainerId,
    );

    const isInteractive =
      group?.default_slideshow?.mode === "interactive" || false;

    toggle.disabled = isInteractive;
    toggle.checked = toggle.checked && !isInteractive; // Uncheck if it becomes disabled
    if (warningContainer) {
      if (isInteractive) {
        warningContainer.innerHTML = gettext(
          "You cannot combine with default content when the group has interactive slideshow as default",
        );
      } else {
        warningContainer.innerHTML = "";
      }
    }
  });
}

function initLiveReload() {
  const eventSource = createLiveReloadEventSource();

  // Listen for the "custom-event" sent by channel.broadcast()
  eventSource.addEventListener("custom-event", async (event) => {
    const data = JSON.parse(event.data);

    if (
      data.model === "DisplayWebsiteGroup" &&
      Number(data.branchId) === Number(selectedBranchID)
    ) {
      // New group added or existing group renamed — refetch groups and re-render
      await loadGroups();
      combineGroupsAndDisplays();
      renderGroups();
      renderUngroupedDisplays();
      return;
    }

    if (
      data.model === "DisplayWebsite" &&
      Number(data.branchId) === Number(selectedBranchID)
    ) {
      // Display added, removed, or updated — refetch displays and re-render
      await loadDisplays();
      combineGroupsAndDisplays();
      renderGroups();
      renderUngroupedDisplays();
      return;
    }

    if (
      (data.model === "ScheduledContent" ||
        data.model === "RecurringScheduledContent") &&
      groupsData.some((g) => g.id === Number(data.displayWebsiteGroupId))
    ) {
      // Scheduled or recurring content changed for a visible group — refresh calendar
      await refreshCalendarEvents();
    }
  });
}

// Init
document.addEventListener("DOMContentLoaded", async function () {
  initLiveReload();

  await fetchAPIKey();

  initSignOutButton();
  // Wait a bit to ensure all elements are fully rendered
  await new Promise((resolve) => setTimeout(resolve, 100));

  // Initialize modals with safety checks
  const registrationUrlEl = document.getElementById("registrationUrlModal");
  if (registrationUrlEl) {
    registrationUrlModal = new bootstrap.Modal(registrationUrlEl);
  }

  const addGroupEl = document.getElementById("addGroupModal");
  if (addGroupEl) {
    addGroupModal = new bootstrap.Modal(addGroupEl);
  }

  const editGroupEl = document.getElementById("editGroupModal");
  if (editGroupEl) {
    editGroupModal = new bootstrap.Modal(editGroupEl);
  }

  const editDisplayEl = document.getElementById("editDisplayModal");
  if (editDisplayEl) {
    editDisplayModal = new bootstrap.Modal(editDisplayEl);

    // Pre-mount the persistent preview iframe now (hidden inside the modal) so
    // the renderer boots in the background; by the time the user opens a
    // display's preview it's ready, making even the first open feel instant.
    const displayPreviewContainer = document.getElementById("displayPreview");
    if (displayPreviewContainer && !displayPreviewHandle) {
      displayPreviewHandle = mountPersistentRenderPreview(
        displayPreviewContainer,
      );
    }

    // Stop playback when the modal closes so its video / timers don't keep
    // running in the background — but keep the iframe mounted so reopening the
    // modal (for this or another display) doesn't re-bootstrap the renderer.
    editDisplayEl.addEventListener("hidden.bs.modal", () => {
      if (displayPreviewHandle) displayPreviewHandle.stop();
    });
  }

  const addScheduledEl = document.getElementById("addScheduledModal");
  if (addScheduledEl) {
    addScheduledModal = new bootstrap.Modal(addScheduledEl);
  }

  const editScheduledEl = document.getElementById("editScheduledModal");
  if (editScheduledEl) {
    editScheduledModal = new bootstrap.Modal(editScheduledEl);
  }

  const addRecurringScheduledEl = document.getElementById(
    "addRecurringScheduledModal",
  );
  if (addRecurringScheduledEl) {
    addRecurringScheduledModal = new bootstrap.Modal(addRecurringScheduledEl);
  }

  const editRecurringScheduledEl = document.getElementById(
    "editRecurringScheduledModal",
  );
  if (editRecurringScheduledEl) {
    editRecurringScheduledModal = new bootstrap.Modal(editRecurringScheduledEl);
  }

  setMinimumDatesForInputs();

  initEventListeners();

  await refreshData();
  createContextMenu();
  initSidebarResize();
  initCalendar();

  document.getElementsByName("editScheduledContentType").forEach((elem) => {
    elem.addEventListener("change", function () {
      if (this.value === "slideshow") {
        document.getElementById(
          "editScheduledSlideshowContainer",
        ).style.display = "block";
        document.getElementById(
          "editScheduledPlaylistContainer",
        ).style.display = "none";
        populateSlideshowsDropdown(
          "editScheduledSlideshowSelect",
          null,
          gettext("Select Content"),
        );
      } else {
        document.getElementById(
          "editScheduledSlideshowContainer",
        ).style.display = "none";
        document.getElementById(
          "editScheduledPlaylistContainer",
        ).style.display = "block";
        populateSlideshowPlaylistDropdown(
          "editScheduledPlaylistSelect",
          null,
          gettext("Select a playlist"),
        );
      }
    });
  });
  document.getElementById("toggleExpand").checked = true;
});
