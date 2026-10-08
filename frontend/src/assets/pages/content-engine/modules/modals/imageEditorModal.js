import FilerobotImageEditor from "filerobot-image-editor";
import * as bootstrap from "bootstrap";
import { BASE_URL } from "../../../../utils/constants.js";
import {
  genericFetch,
  parentOrgID,
  queryParams,
  selectedBranchID,
  showToast,
} from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { getEditorLocale } from "./imageEditorTranslations.js";

const { TABS } = FilerobotImageEditor;

let modalEl = null;
let bsModal = null;
let editorRoot = null;
let loadingOverlay = null;
let loadingTextEl = null;
let editorInstance = null;
let currentElementContext = null;
let currentDocumentMeta = null;

export function initImageEditorModal() {
  // Idempotent: openImageEditorForElement calls this lazily on first use, so it
  // may run more than once. bsModal is only set on a successful wire-up, so use
  // it as the guard — re-running would stack another hidden.bs.modal listener.
  if (bsModal) {
    return;
  }

  modalEl = document.getElementById("imageEditorModal");
  if (!modalEl) {
    return;
  }

  bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
  editorRoot = modalEl.querySelector("#filerobot-image-editor-root");
  loadingOverlay = modalEl.querySelector("#image-editor-loading");
  loadingTextEl = modalEl.querySelector("#image-editor-loading-text");

  modalEl.addEventListener("hidden.bs.modal", () => {
    destroyEditor();
    currentElementContext = null;
    currentDocumentMeta = null;
    setLoadingState(false);
  });
}

export async function openImageEditorForElement(elementContext) {
  // Wire up the modal on first use. This module is dynamically imported by
  // imageElement.js only when the editor button is clicked (it carries the
  // heavy react/filerobot deps), so initialization happens here rather than at
  // editor startup.
  initImageEditorModal();

  if (!modalEl || !bsModal) {
    showToast(gettext("Image editor is not available."), "Error");
    return;
  }

  const contentId = elementContext?.element?.content;
  if (!contentId) {
    showToast(
      gettext("Please select an image with uploaded media first."),
      "Warning",
    );
    return;
  }

  currentElementContext = elementContext;

  try {
    setLoadingState(true, gettext("Preparing editor..."));
    bsModal.show();

    const [documentMeta, base64Result] = await Promise.all([
      fetchDocumentMeta(contentId),
      fetchDocumentBase64(contentId),
    ]);

    if (!base64Result?.base64) {
      throw new Error("Failed to fetch image data");
    }

    currentDocumentMeta = documentMeta;
    const imageName = documentMeta?.title || `image-${contentId}`;

    createEditorInstance(base64Result.base64, imageName);
    setLoadingState(false);
  } catch (error) {
    console.error("Failed to open image editor", error);
    showToast(gettext("Failed to open image editor."), "Error");
    setLoadingState(false);
    bsModal.hide();
  }
}

function createEditorInstance(base64Image, imageName) {
  destroyEditor();

  if (!editorRoot) {
    return;
  }

  editorInstance = new FilerobotImageEditor(editorRoot, {
    ...getEditorLocale(),
    source: base64Image,
    defaultSavedImageName: imageName || "image",
    defaultSavedImageType: "png",
    savingPixelRatio: 1,
    onBeforeSave: () => false,
    onSave: (editedImageObject) => {
      handleSaveEditedImage(editedImageObject);
    },
    onClose: () => {
      bsModal?.hide();
    },
    tabsIds: [TABS.ADJUST, TABS.FINETUNE, TABS.FILTERS, TABS.ANNOTATE],
    defaultTabId: TABS.ADJUST,
    showBackButton: false,
    avoidChangesNotSavedAlertOnLeave: true,
  });

  editorInstance.render();
}

async function handleSaveEditedImage(editedImageObject) {
  if (!currentElementContext) {
    return;
  }

  try {
    setLoadingState(true, gettext("Saving edited image..."));

    const blob = await fetch(editedImageObject.imageBase64).then((r) =>
      r.blob(),
    );
    if (!blob) {
      throw new Error("Failed to generate image blob");
    }

    const savedDocument = await uploadEditedImage(blob);
    if (!savedDocument?.id) {
      throw new Error("Missing edited image id");
    }

    pushCurrentSlideState();
    await updateElementContent(savedDocument.id);
    showToast(gettext("Image updated"), "Success");
    bsModal.hide();
  } catch (error) {
    console.error("Failed to save edited image", error);
    showToast(gettext("Failed to save edited image."), "Error");
  } finally {
    setLoadingState(false);
  }
}

function destroyEditor() {
  if (editorInstance) {
    editorInstance.terminate();
    editorInstance = null;
  }
  if (editorRoot) {
    editorRoot.innerHTML = "";
  }
}

async function fetchDocumentBase64(documentId) {
  return genericFetch(
    `${BASE_URL}/api/documents/base64/${documentId}/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
    "GET",
  );
}

async function fetchDocumentMeta(documentId) {
  try {
    return await genericFetch(
      `${BASE_URL}/api/documents/${documentId}/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}&title_only=true`,
      "GET",
    );
  } catch (error) {
    if (error?.status && [404, 405].includes(error.status)) {
      return null;
    }
    console.warn("Failed to fetch document metadata", error);
    return null;
  }
}

async function uploadEditedImage(blob) {
  const suffix = `-edited-${Date.now()}`;
  // Editing an edited image replaces its suffix instead of adding another,
  // and the title can be at most 255 characters long.
  const titleBase = sanitizeTitle(currentDocumentMeta?.title)
    .replace(/-edited-\d+$/, "")
    .slice(0, 255 - suffix.length);
  const finalTitle = `${titleBase}${suffix}`;
  const formData = new FormData();
  formData.append("branch_id", selectedBranchID);
  formData.append("title", finalTitle);

  const fileName = `${finalTitle}.png`;
  const mimeType = blob.type || "image/png";
  const file = new File([blob], fileName, { type: mimeType });
  formData.append("file", file);

  return genericFetch(
    `${BASE_URL}/api/documents/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
    "POST",
    formData,
  );
}

async function fetchImageFileUrl(documentId) {
  const data = await genericFetch(
    `${BASE_URL}/api/documents/file-token/${documentId}/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}&id=${queryParams.displayWebsiteId || ""}`,
    "GET",
  );
  return data?.file_url;
}

async function updateElementContent(newDocumentId) {
  if (!currentElementContext) {
    return;
  }
  currentElementContext.element.content = newDocumentId;
  const img = currentElementContext.container?.querySelector("img");
  try {
    const newUrl = await fetchImageFileUrl(newDocumentId);
    if (img) {
      img.src = newUrl;
    }
  } catch (error) {
    console.warn("Failed to refresh edited image preview", error);
  }
}

function setLoadingState(isActive, message) {
  if (!loadingOverlay) {
    return;
  }
  if (message && loadingTextEl) {
    loadingTextEl.textContent = message;
  }
  loadingOverlay.classList.toggle("d-none", !isActive);
}

function sanitizeTitle(rawTitle) {
  const fallback = gettext("edited-image");
  const trimmed = (rawTitle || fallback).trim();
  const cleaned = trimmed.replace(/[^a-zA-Z0-9-_ ]/g, "").trim();
  return cleaned || fallback;
}
