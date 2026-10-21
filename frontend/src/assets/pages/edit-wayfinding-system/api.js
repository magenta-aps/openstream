import {
  genericFetch,
  parentOrgID,
  selectedBranchID,
  token,
} from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";

export const systemId = new URLSearchParams(window.location.search).get("id");

const url = (path = "", query = "") =>
  `${BASE_URL}/api/wayfinding-systems/${path}?branch_id=${selectedBranchID}${query}`;

export const loadSystem = () => genericFetch(url(`${systemId}/`), "GET");

export const saveSystem = (payload, force = false) =>
  genericFetch(url(`${systemId}/`, force ? "&force=true" : ""), "PUT", payload);

export const loadExceptions = () =>
  genericFetch(url(`${systemId}/hours-exceptions/`), "GET");

export const createException = (payload) =>
  genericFetch(url(`${systemId}/hours-exceptions/`), "POST", payload);

export const updateException = (id, payload) =>
  genericFetch(url(`${systemId}/hours-exceptions/${id}/`), "PUT", payload);

export const deleteException = (id) =>
  genericFetch(url(`${systemId}/hours-exceptions/${id}/`), "DELETE");

/** Upload a PDF: without pages, returns {page_count, pages: [{index, thumbnail}]}. */
export function pdfPages(file, pages = null, title = "") {
  const form = new FormData();
  form.append("file", file);
  if (pages) form.append("pages", pages.join(","));
  if (title) form.append("title", title);
  return genericFetch(url("pdf-pages/"), "POST", form);
}

/** The URL of a media library document. */
export async function documentUrl(documentId) {
  const response = await fetch(
    `${BASE_URL}/api/documents/file-token/${documentId}/?branch_id=${selectedBranchID}&organisation_id=${parentOrgID}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) throw new Error(`Document ${documentId} not found`);
  return (await response.json()).file_url;
}

export const loadDisplays = () =>
  genericFetch(
    `${BASE_URL}/api/display-websites/?branch_id=${selectedBranchID}`,
    "GET",
  );

export const loadCustomColors = () =>
  genericFetch(
    `${BASE_URL}/api/custom-colors/?organisation_id=${parentOrgID}`,
    "GET",
  );

export const loadCustomFonts = () =>
  genericFetch(`${BASE_URL}/api/fonts/?organisation_id=${parentOrgID}`, "GET");

export const playerData = (screenId) =>
  genericFetch(
    `${BASE_URL}/api/wayfinding-systems/${systemId}/player/${screenId ? `?screen=${screenId}` : ""}`,
    "GET",
  );
