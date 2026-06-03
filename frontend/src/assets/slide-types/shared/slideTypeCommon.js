// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helpers common to all slide-type iframes.
import {
  queryParams,
  shouldUseApiKeyInSlideTypeIframe,
} from "../../utils/utils";

/**
 * Parse the manually selected event IDs from the query parameters, accepting
 * either the `eventIds` or `event_ids` spelling. Returns a trimmed list with
 * empty entries removed (empty array when neither parameter is set).
 */
export function parseSelectedEventIds() {
  const source = queryParams.eventIds || queryParams.event_ids;
  if (!source) return [];

  return source
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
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
