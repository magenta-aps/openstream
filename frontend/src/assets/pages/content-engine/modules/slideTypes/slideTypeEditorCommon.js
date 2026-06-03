// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * slideTypeEditorCommon.js
 * Small shared helpers used by several editor slide types
 * (Dreambroker, Newsfeed with Image, Newsticker, Frontdesk
 * LTK Borgerservice, Speed Admin, ...).
 ************************************************************/

import { BASE_URL } from "../../../../utils/constants.js";

/**
 * Fetch JSON from a slide-type backend endpoint using the stored access
 * token. Throws on a non-OK response so callers can apply their own
 * fallback/caching behaviour in a surrounding try/catch.
 *
 * @param {string} path Path appended to BASE_URL (e.g. "/api/...").
 * @param {string} errorLabel Used in the thrown error message
 *   (e.g. "weather locations" -> "Failed to fetch weather locations: ...").
 * @returns {Promise<any>} Parsed JSON response body.
 */
export async function fetchSlideTypeJson(path, errorLabel) {
  const token = localStorage.getItem("accessToken");
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${errorLabel}: ${response.statusText}`);
  }

  return response.json();
}

/**
 * Shared DOM setter methods for slide-type form objects. Spread into the
 * slide type definition to provide setElementValue/setElementChecked.
 */
export const elementValueSetters = {
  setElementValue(selector, value) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.value = value;
  },

  setElementChecked(selector, checked) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.checked = checked;
  },
};
