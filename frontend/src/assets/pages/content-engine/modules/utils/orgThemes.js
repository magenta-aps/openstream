// The content-engine's view of the organisation's slide themes.
//
// Fetched once when the editor or the player starts, exactly as the
// organisation's fonts are (fetchAndInitializeFonts, editorMain.js), and for
// the same reason: the theme form is populated synchronously from ten different
// slide types, and a picker that had to await a request would have to make all
// ten of them async.
//
// Two consumers:
//   * appearanceControls.js, for which themes to offer, and
//   * iframeElement.js, which resolves a slide's saved theme through the
//     organisation's policy before building the iframe URL.
//
// The colour values never enter either of them. They are injected as a
// stylesheet block per theme, keyed on `data-slide-theme` just like the
// built-ins, so a swatch and a slide read the same declarations.

import { parentOrgID, queryParams, token } from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { fetchOrgThemes } from "../../../../slide-types/shared/orgThemeSource.js";
import {
  resolveThemeValue,
  themeCssText,
} from "../../../../slide-types/shared/orgTheme.js";

const STYLE_ID = "org-slide-themes";

let orgThemes = { mode: "additive", defaultThemeId: null, themes: [] };

function requestOptions() {
  const isPlayer = queryParams.mode === "slideshow-player";

  return {
    baseUrl: BASE_URL,
    organisationId: parentOrgID,
    displayWebsiteId: isPlayer ? queryParams.displayWebsiteId : undefined,
    token: isPlayer ? undefined : token,
    apiKey: isPlayer
      ? queryParams.apiKey || localStorage.getItem("apiKey")
      : undefined,
  };
}

/**
 * Put one `[data-slide-theme="org-<id>"]` block per theme into the page.
 *
 * This is what lets everything downstream stay ignorant of colour values: the
 * theme picker's swatches, and any preview rendered in this document, resolve
 * `var(--st-…)` through the attribute exactly as they do for a built-in theme,
 * so neither needs a code path for custom themes at all.
 */
function injectThemeStyles(themes) {
  let styleEl = document.getElementById(STYLE_ID);

  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = themes.map(themeCssText).join("\n");
}

/**
 * Load the organisation's themes into the module cache and the page.
 *
 * Never rejects: an editor that would not open because a settings request
 * failed is worse than one showing the built-in themes only.
 *
 * @returns {Promise<void>}
 */
export async function initializeOrgThemes() {
  orgThemes = await fetchOrgThemes(requestOptions());
  injectThemeStyles(orgThemes.themes);
}

/** The organisation's themes, as loaded. Empty until initializeOrgThemes runs. */
export function getOrgThemes() {
  return orgThemes.themes;
}

/** True when the organisation has turned the built-in themes off. */
export function isOrgThemesOnly() {
  return orgThemes.mode === "only" && orgThemes.themes.length > 0;
}

/**
 * The theme a slide should actually render with, given what it has saved and
 * what the organisation allows. See resolveThemeValue in orgTheme.js.
 */
export function resolveTheme(themeValue) {
  return resolveThemeValue(themeValue, orgThemes);
}
