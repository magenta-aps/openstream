// Logic behind the media modal that does not depend on the modal's own state.
//
// mediaModal.js looks up its modals and wires bootstrap at import time, so
// nothing in it can be imported without a page around it. Everything here
// takes its inputs as arguments and touches no module-level state, which keeps
// it importable — and testable — on its own. It is shared with
// manage-media-files, which drives the same upload and edit modals.
import { addTagToDisplay } from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";

const mimeTypeMap = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  gif: "image/gif",
  webp: "image/webp",
  webm: "video/webm",
};

export const validExtensions = [
  { value: "PNG" },
  { value: "JPEG" },
  { value: "SVG" },
  { value: "PDF" },
  { value: "MP4" },
  { value: "GIF" },
  { value: "WebP" },
  { value: "WebM" },
];

export const IMAGE_EXTENSIONS = ["PNG", "JPEG", "SVG", "PDF", "WebP", "GIF"];
export const VIDEO_EXTENSIONS = ["MP4", "WebM"];

const isImageType = (type) =>
  IMAGE_EXTENSIONS.map((e) => e.toLowerCase()).includes(type.toLowerCase());
/**
 * Whether a file type is one of the video extensions, ignoring case.
 * A missing type is not a video.
 * @param {string} [type]
 * @returns {boolean}
 */
export const isVideoType = (type) =>
  VIDEO_EXTENSIONS.map((e) => e.toLowerCase()).includes(type?.toLowerCase());

// Lowercase extension -> the casing the backend's file type enum expects.
const backendFileTypes = {
  pdf: "pdf",
  png: "png",
  jpeg: "jpeg",
  jpg: "jpeg",
  svg: "svg",
  gif: "gif",
  mp4: "mp4",
  webp: "WebP",
  webm: "WebM",
};

// ============ FILE TYPES ============

/**
 * Build the file input's accept string for the requested file types.
 * Falls back to all known MIME types when no specific type is requested.
 * @param {string[]} [fileTypes]
 * @returns {string}
 */
export function acceptStringFor(fileTypes) {
  if (fileTypes && Array.isArray(fileTypes) && fileTypes.length > 0) {
    return fileTypes
      .map((ext) => mimeTypeMap[ext.toLowerCase()] || `.${ext.toLowerCase()}`)
      .join(",");
  }
  // Default: accept all known types if no specific filter is passed
  return Object.values(mimeTypeMap).join(",");
}

/**
 * Decide what the file extension filter offers for the requested file types.
 * @param {string[]} [fileTypes]
 * @returns {{extensions: {value: string}[], uncheckAll: boolean, showSectionHeaders: boolean}}
 *   extensions: the options to show; images only, videos only, or all of them.
 *   uncheckAll: start with nothing checked, so the user picks specific ones.
 *   showSectionHeaders: label the image and video groups, when both are shown.
 */
export function extensionOptionsFor(fileTypes) {
  const hasFileTypes = Boolean(fileTypes && fileTypes.length > 0);
  const isVideoRequest = hasFileTypes && fileTypes.some(isVideoType);
  const isImageRequest = hasFileTypes && fileTypes.some(isImageType);

  let extensions = [...validExtensions];
  if (isVideoRequest && !isImageRequest) {
    extensions = validExtensions.filter((ext) =>
      VIDEO_EXTENSIONS.includes(ext.value),
    );
  } else if (isImageRequest && !isVideoRequest) {
    extensions = validExtensions.filter((ext) =>
      IMAGE_EXTENSIONS.includes(ext.value),
    );
  }

  return {
    extensions,
    uncheckAll: hasFileTypes,
    showSectionHeaders: !fileTypes || (isImageRequest && isVideoRequest),
  };
}

/**
 * Whether two requested file type lists differ, ignoring order and case.
 * @param {string[]} [previousTypes]
 * @param {string[]} [nextTypes]
 * @returns {boolean}
 */
export function fileTypesChanged(previousTypes, nextTypes) {
  if (previousTypes && nextTypes) {
    if (previousTypes.length !== nextTypes.length) {
      return true;
    }

    const previous = new Set(previousTypes.map((type) => type.toLowerCase()));
    const next = new Set(nextTypes.map((type) => type.toLowerCase()));

    for (const type of previous) {
      if (!next.has(type)) return true;
    }
    for (const type of next) {
      if (!previous.has(type)) return true;
    }

    return false;
  }

  // If one has file types and the other doesn't, they're different
  return !!previousTypes !== !!nextTypes;
}

/**
 * Map a file type to the casing the backend expects; unknown types pass through.
 * @param {string} type
 * @returns {string}
 */
export function toBackendFileType(type) {
  return backendFileTypes[String(type).toLowerCase()] || type;
}

/**
 * Build the body for the media list request.
 * Extensions the user picked take precedence over the types the caller
 * requested; file_types is left out entirely when there are neither.
 * @param {Object} selection
 * @param {string[]} selection.categories
 * @param {string[]} selection.branches
 * @param {string[]} selection.tags
 * @param {string} selection.title
 * @param {string[]} selection.selectedExtensions - checked in the extension filter
 * @param {string[]} [selection.initialFileTypes] - requested by the caller
 */
export function buildMediaFilters({
  categories,
  branches,
  tags,
  title,
  selectedExtensions,
  initialFileTypes,
}) {
  let file_types = [];
  if (selectedExtensions.length > 0) {
    file_types = selectedExtensions.map((value) =>
      toBackendFileType(value.toLowerCase()),
    );
  } else if (initialFileTypes && initialFileTypes.length > 0) {
    file_types = initialFileTypes.map(toBackendFileType);
  }

  const filters = { categories, branches, tags, title };
  if (file_types.length > 0) {
    filters.file_types = file_types;
  }
  return filters;
}

// ============ BRANCHES ============

/**
 * Order the branches offered in the "Uploaded by" filter.
 *
 * Only branches in the current suborganisation are offered, plus the
 * organisation-wide Global branch. Other suborgs' branches are never shown —
 * listing them only cluttered the picker (and made the shared-assets branches
 * of every suborg appear identical).
 *
 * The priority branches are Global (org logos), the current suborg's "<Suborg>
 * - Shared Assets" branch (suborg logos and shared template media) and the
 * current branch (branch-specific media), in that order. They are selected by
 * default so the common sources are immediately available.
 *
 * @param {any[]} branches
 * @param {string|number} selectedBranchID
 * @returns {{priorityBranches: any[], otherBranches: any[]}}
 */
export function orderBranches(branches, selectedBranchID) {
  const globalBranch = branches.find((b) => b.name.toLowerCase() === "global");
  const currentBranch = branches.find(
    (b) => String(b.id) === String(selectedBranchID),
  );
  const currentSuborgId = currentBranch?.suborganisation?.id;

  // Identified by the is_shared_assets flag, not by name.
  const sharedAssetsBranch = branches.find(
    (b) =>
      b.is_shared_assets &&
      currentSuborgId &&
      String(b.suborganisation?.id) === String(currentSuborgId),
  );

  const inScope = (b) =>
    (globalBranch && String(b.id) === String(globalBranch.id)) ||
    (currentSuborgId &&
      String(b.suborganisation?.id) === String(currentSuborgId));

  const priorityBranches = [];
  if (globalBranch) {
    priorityBranches.push(globalBranch);
  }
  if (
    sharedAssetsBranch &&
    (!globalBranch || String(sharedAssetsBranch.id) !== String(globalBranch.id))
  ) {
    priorityBranches.push(sharedAssetsBranch);
  }
  if (
    currentBranch &&
    !priorityBranches.some((b) => String(b.id) === String(currentBranch.id))
  ) {
    priorityBranches.push(currentBranch);
  }

  const otherBranches = branches
    .filter(inScope)
    .filter(
      (branch) =>
        !priorityBranches.some((b) => String(b.id) === String(branch.id)),
    );

  return { priorityBranches, otherBranches };
}

// ============ UPLOAD & EDIT ============

/**
 * @typedef {Object} MediaSubmitQueryParams
 * @property {string} branch_id
 * @property {string} [organisation_id]
 */

/**
 * @param {MediaSubmitQueryParams} queryParams
 * @param {string} [mediaID] - used for editing existing media
 * @returns {string}
 */
export function createMediaSubmitURL(queryParams, mediaID) {
  const url = new URL(`${BASE_URL}/api/documents/`);
  if (mediaID) {
    url.pathname = `${url.pathname}${mediaID}/`;
  }

  Object.entries(queryParams).forEach(([key, value]) =>
    url.searchParams.append(key, value),
  );

  return url.toString();
}

/**
 * Split a file name into the title the user edits and the extension shown
 * beside it. A name without a dot is all title.
 * @param {string} fileName
 * @returns {{title: string, extension: string}}
 */
export function splitFileName(fileName) {
  const lastDotIndex = fileName.lastIndexOf(".");
  if (lastDotIndex === -1) {
    return { title: fileName, extension: "" };
  }
  return {
    title: fileName.substring(0, lastDotIndex),
    extension: fileName.substring(lastDotIndex),
  };
}

/**
 * The title a file gets when several are uploaded at once and the user has no
 * title field to fill in: its name without the extension.
 * @param {string} fileName
 * @returns {string}
 */
export function uploadTitleFromFileName(fileName) {
  // The title can be at most 255 characters long.
  return (fileName.substring(0, fileName.lastIndexOf(".")) || fileName).slice(
    0,
    255,
  );
}

/**
 * Turn the settled upload promises into the toast to show.
 * @param {PromiseSettledResult<void>[]} uploadResults
 * @returns {{type: "Success" | "Error", msg: string}}
 */
export function summariseUploadResults(uploadResults) {
  const rejectedUploads = uploadResults.filter(
    (result) => result.status === "rejected",
  );
  if (rejectedUploads.length === 0) {
    return { type: "Success", msg: gettext("Media successfully uploaded") };
  }
  return {
    type: "Error",
    msg:
      rejectedUploads[0].reason["message"] ||
      `${gettext("Failed to upload files")}: ${rejectedUploads.length}`,
  };
}

// ============ TAGS ============

/**
 * @description
 * Redisplay tagsContainer based on currentMediaTags IDs.
 * @param {import("./mediaModal.js").MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {any[]} tags
 */
function refreshTagListDisplay(mediaModal, currentMediaTags, tags) {
  const tagsContainer = mediaModal.formElements.selectedTagsContainer;
  tagsContainer.innerHTML = "";

  currentMediaTags.forEach((tagId) => {
    const tagObj = tags.find((t) => String(t.id) === tagId);
    if (tagObj) {
      addTagToDisplay(tagsContainer, tagObj.name, (tag) =>
        removeTagFromMedia(mediaModal, currentMediaTags, tag, tags),
      );
    }
  });
}

/**
 * @description
 * Remove a tag by name: find its ID, remove ID, refresh display and dropdown.
 * @param {import("./mediaModal.js").MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {*} tagName
 * @param {any[]} tags
 */
export function removeTagFromMedia(
  mediaModal,
  currentMediaTags,
  tagName,
  tags,
) {
  const tagObj = tags.find((t) => t.name === tagName);
  if (tagObj) {
    currentMediaTags.delete(String(tagObj.id));
  }
  // Uncheck in dropdown if present
  const tagsSelectEl = mediaModal.formElements.tagsContainer;
  if (tagsSelectEl && tagObj) {
    const cbElem = tagsSelectEl.querySelector(`input[value="${tagObj.id}"]`);
    if (cbElem) cbElem.checked = false;
  }
  refreshTagListDisplay(mediaModal, currentMediaTags, tags);
}

/**
 * @description
 * Sync selected checkboxes in submit modal to currentMediaTags
 * @param {import("./mediaModal.js").MediaModalUnion} mediaModal
 * @param {Set<any>} currentMediaTags
 * @param {any[]} tags
 */
export function updateSelectedMediaTags(mediaModal, currentMediaTags, tags) {
  // Clear the current set of tags
  currentMediaTags.clear();

  // Get all checked checkboxes (except the toggle all checkbox)
  const checkedBoxes = mediaModal.formElements.tagsContainer.querySelectorAll(
    'input[type="checkbox"]:checked:not(#toggleAll)',
  );

  // Add each checked tag to the currentMediaTags set
  checkedBoxes.forEach((checkbox) => {
    currentMediaTags.add(checkbox.value);
  });

  // Update the visual display of tags
  refreshTagListDisplay(mediaModal, currentMediaTags, tags);
}
