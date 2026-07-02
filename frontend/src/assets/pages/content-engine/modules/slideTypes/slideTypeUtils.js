import { escapeHTML } from "../../../../utils/utils.js";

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
    const urlParams = new URLSearchParams(params);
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
    if (element) element.value = value;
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
