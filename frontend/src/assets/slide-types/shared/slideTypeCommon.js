// Helpers common to all slide-type iframes.
import {
  queryParams,
  shouldUseApiKeyInSlideTypeIframe,
} from "../../utils/utils";

/**
 * The modes in which a slide is shown inside an editor, rather than on a
 * display: the slideshow editor and the two template editors. A slide uses
 * this to stay silent and to re-measure itself when the element is resized.
 */
const EDITOR_MODES = new Set(["edit", "template_editor", "suborg_templates"]);

/**
 * True when this iframe is a preview inside one of the editors. generateSlideUrl
 * forwards the surrounding page's mode to every slide type.
 */
export function isEditorPreview() {
  return EDITOR_MODES.has(queryParams.mode);
}

/**
 * Build the auth headers used by slide-type iframes (API key when running
 * on a display, bearer token in the editor preview).
 */
export function buildSlideTypeAuthHeaders() {
  const token = localStorage.getItem("accessToken");
  const apiKey = localStorage.getItem("apiKey");

  const headers = { "Content-Type": "application/json" };
  if (shouldUseApiKeyInSlideTypeIframe() && apiKey) {
    headers["X-API-KEY"] = apiKey;
  } else if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Render today's date as e.g. "MANDAG 01-06-26" into #formatted-date-header.
 */
export function updateDateHeader() {
  const header = document.querySelector("#formatted-date-header");
  if (!header) return;

  const currentDate = new Date();
  const dayNames = [
    "SØNDAG",
    "MANDAG",
    "TIRSDAG",
    "ONSDAG",
    "TORSDAG",
    "FREDAG",
    "LØRDAG",
  ];

  const day = String(currentDate.getDate()).padStart(2, "0");
  const month = String(currentDate.getMonth() + 1).padStart(2, "0");
  const year = String(currentDate.getFullYear()).slice(-2);
  const formattedDate = `${dayNames[currentDate.getDay()]} ${day}-${month}-${year}`;

  header.textContent = formattedDate;
}
