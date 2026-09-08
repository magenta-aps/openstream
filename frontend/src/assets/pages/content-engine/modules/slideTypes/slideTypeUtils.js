import {
  escapeHTML,
  genericFetch,
  parentOrgID,
  queryParams,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";

async function loadFormTemplate(templatePath, errorContext = "Form") {
  try {
    const templateResponse = await fetch(templatePath);

    if (!templateResponse.ok) {
      throw new Error(
        `Failed to fetch form template: ${templateResponse.statusText}`,
      );
    }

    const html = await templateResponse.text();
    // If the response is a full HTML document, extract only the body content
    // to prevent <link>/<style> tags in <head> from leaking into the page DOM.
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    return bodyMatch ? bodyMatch[1] : html;
  } catch (error) {
    console.error(`Error loading ${errorContext} template:`, error);
    throw error;
  }
}

/**
 * Fetch JSON from a slide-type backend endpoint. Thin wrapper over the
 * shared authenticated `genericFetch` helper that prepends BASE_URL and
 * gives a slide-type-friendly error message. Throws on failure so callers
 * can apply their own fallback/caching in a surrounding try/catch.
 *
 * @param {string} path Path appended to BASE_URL (e.g. "/api/...").
 * @param {string} errorLabel Used in the thrown error message
 *   (e.g. "schools data" -> "Failed to fetch schools data").
 * @returns {Promise<any>} Parsed JSON response body.
 */
export async function fetchSlideTypeJson(path, errorLabel) {
  try {
    return await genericFetch(`${BASE_URL}${path}`, "GET");
  } catch (error) {
    throw new Error(`Failed to fetch ${errorLabel}`, { cause: error });
  }
}

export async function loadFormTemplateWithCallback(
  templatePath,
  errorContext,
  populateCallback,
  delay = 100,
) {
  try {
    const formHtml = await loadFormTemplate(templatePath, errorContext);

    if (populateCallback && typeof populateCallback === "function") {
      setTimeout(populateCallback, delay);
    }

    return formHtml;
  } catch (error) {
    console.error(`Error setting up ${errorContext}:`, error);
    return getErrorTemplate(
      `Could not setup ${errorContext.toLowerCase()}: ${error.message}`,
      errorContext,
    );
  }
}

export function getErrorTemplate(errorMessage, slideTypeName = "Slide") {
  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8">
        <title>${escapeHTML(slideTypeName)} - Error</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100vh;
            margin: 0;
            background-color: #f8f9fa;
          }
          .error-container {
            text-align: center;
            padding: 2rem;
            background: white;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            max-width: 400px;
          }
          .error-title {
            color: #dc3545;
            margin-bottom: 1rem;
          }
          .error-message {
            color: #6c757d;
          }
        </style>
      </head>
      <body>
        <div class="error-container">
          <h2 class="error-title">Template Loading Error</h2>
          <p class="error-message">${escapeHTML(errorMessage)}</p>
        </div>
      </body>
    </html>
  `;
}

export function generateSlideUrl(
  templatePath,
  params = {},
  slideTypeName = "Slide",
) {
  try {
    const urlParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      // Array values are appended as repeated parameters rather than joined,
      // so entries containing a comma survive the round trip.
      if (Array.isArray(value)) {
        value.forEach((item) => urlParams.append(key, String(item)));
      } else {
        urlParams.append(key, String(value));
      }
    }
    // Every slide iframe is told which mode the page around it is in, so a
    // slide can tell an editor preview from a display. Forwarded here rather
    // than by each slide type: two of them used to do it and the rest did not,
    // which is why videos played unmuted while you were editing them.
    if (queryParams.mode) urlParams.set("mode", queryParams.mode);

    // And which organisation it is rendering for, for the same reason. A
    // slide-type page is served without one — see the `/slide-types/` route in
    // frontend/server/main.js, which sets `orgName: null` so a single build of
    // a slide serves every tenant — but a slide set to an organisation theme
    // has to fetch that theme, and this is the only thing that can tell it
    // whose. No credential travels with it: the token and the API key are read
    // from the storage this same-origin iframe already shares with its parent.
    if (parentOrgID) urlParams.set("orgId", parentOrgID);
    if (queryParams.displayWebsiteId) {
      urlParams.set("displayWebsiteId", queryParams.displayWebsiteId);
    }

    return `${templatePath}?${urlParams.toString()}`;
  } catch (error) {
    console.error(`Error generating ${slideTypeName} slide URL:`, error);
    return `data:text/html,${encodeURIComponent(getErrorTemplate(error.message, slideTypeName))}`;
  }
}

export function getElementValue(id) {
  return document.getElementById(id)?.value || "";
}

export function getElementChecked(id) {
  return document.getElementById(id)?.checked || false;
}

/**
 * Shared DOM setter methods for slide-type form objects. Spread into the
 * slide type definition to provide setElementValue/setElementChecked.
 */
export const elementValueSetters = {
  setElementValue(selector, value) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    // `?? ""` because assigning undefined to an input puts the *string*
    // "undefined" in the field. A spec may legitimately declare a parameter
    // with no default, and the form must show that as a blank.
    if (element) element.value = value ?? "";
  },

  setElementChecked(selector, checked) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.checked = checked;
  },
};

export function validateRequired(fields, fieldLabels) {
  for (const [fieldName, value] of Object.entries(fields)) {
    if (!value || value.toString().trim() === "") {
      const label = fieldLabels[fieldName] || fieldName;
      alert(`Please provide a ${label}.`);
      return false;
    }
  }
  return true;
}

export function getDefaultSlideSettings() {
  return {
    gridWidth: 150,
    gridHeight: 150,
    gridX: 25,
    gridY: 25,
    backgroundColor: "transparent",
  };
}
