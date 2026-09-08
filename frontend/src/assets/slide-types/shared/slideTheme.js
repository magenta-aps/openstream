// The canonical theme and text-size lists, and the one function that applies
// them to a slide-type iframe.
//
// These lists are the single source of truth for the *options*: the appearance
// form controls are populated from them (appearanceControls.js) and the param
// specs default to values from them (paramSpecs.js). The matching CSS lives in
// _slideTheme.scss, which emits one block per theme keyed on the
// `data-slide-theme` attribute set below.
//
// The SCSS map and THEMES are two files that have to agree; a test in
// tests/slide-types/slideTheme.test.js parses the map out of the stylesheet and
// asserts the names match, so adding a theme to one and forgetting the other is
// a test failure rather than a slide that renders unstyled.
//
// Deliberately free of `gettext`: this module is imported by every slide-type
// iframe, and the human-readable labels are only ever needed by the editor's
// appearance form. They live next to that form, in appearanceControls.js, which
// also keeps the literal gettext calls checktranslations.js scans for.

import { applyOrgTheme, isOrgThemeId, orgThemePk } from "./orgTheme.js";
import { fetchOrgTheme } from "./orgThemeSource.js";

/**
 * Every theme a slide can be set to, in the order the form offers them. `id`
 * matches a key of $themes in _slideTheme.scss.
 *
 * Each is a scheme that already existed and used to belong to one slide type:
 * `dark` and `light` are the booking and marquee pair, `frost` and `graphite`
 * are the ICS calendar's own light and dark schemes, `paper` is what
 * ddf-opening-hours hardcoded, and `midnight` is newsfeed-with-image's black
 * page and red ticker. What they have in common is that each fills all
 * fourteen roles — a theme is a whole look,
 * not a colour, which is why the widgets that only need a colour take one
 * directly instead (applyTextColor).
 */
/**
 * Set on <html> while an organisation theme is being fetched. _slideBase.scss
 * hides the slide behind it, so a custom theme never paints in the fallback
 * colours first.
 */
export const THEME_PENDING_ATTRIBUTE = "data-slide-theme-pending";

export const THEMES = [
  { id: "dark" },
  { id: "light" },
  { id: "frost" },
  { id: "graphite" },
  { id: "paper" },
  { id: "midnight" },
  { id: "cyberpunk" },
  { id: "nordic" },
  { id: "emerald" },
  { id: "sunset" },
  { id: "catppuccin-mocha" },
  { id: "catppuccin-latte" },
  { id: "mocca" },
];

/**
 * The text-size steps. `scale` matches $text-sizes in _slideTheme.scss and
 * multiplies the whole type ramp, so one step means the same proportional
 * change on every slide — which the two conflicting px scales this replaced
 * did not.
 */
export const TEXT_SIZES = [
  { id: "xs", scale: 0.75 },
  { id: "sm", scale: 0.875 },
  { id: "md", scale: 1 },
  { id: "lg", scale: 1.25 },
  { id: "xl", scale: 1.5 },
  { id: "2xl", scale: 2 },
];

/** The theme used when a config carries none, or one that no longer exists. */
export const DEFAULT_THEME = THEMES[0].id;

/** The text size used when a config carries none. */
export const DEFAULT_TEXT_SIZE = "md";

const THEME_IDS = new Set(THEMES.map((theme) => theme.id));
const TEXT_SIZE_SCALES = new Map(
  TEXT_SIZES.map((size) => [size.id, size.scale]),
);

/** True when `id` names a theme this build ships. */
export function isKnownTheme(id) {
  return THEME_IDS.has(id);
}

/**
 * True when `id` names a theme at all — one this build ships, or one an
 * organisation has defined for itself. The organisation's are not in THEMES,
 * which keeps meaning "the built-ins": there is no build-time list of them to
 * check against, only whether the shape of the id says where to look.
 */
export function isThemeName(id) {
  return isKnownTheme(id) || isOrgThemeId(id);
}

/**
 * The multiplier for a text-size step, falling back to the default step for an
 * unknown one — the same number applyTheme() writes into --st-scale.
 *
 * CSS gets the scale through that custom property and needs nothing else. This
 * is for the few things a stylesheet cannot size: a canvas has to be *drawn* at
 * its final size, not scaled after the fact, or it renders soft.
 *
 * @param {string} [id]
 * @returns {number}
 */
/**
 * The active theme's `ink` — pure black or pure white, whichever reads on its
 * surface. Read from the document, so it follows whatever applyTheme() last set.
 *
 * For the things that have to be drawn rather than styled, where a var() is not
 * an option: today that is ddf-events' QR code, which goes onto a canvas. A
 * canvas painted #000 disappears on every dark theme.
 *
 * @param {string} [fallback] Used when the stylesheet has not loaded, or in a
 *   test environment where custom properties do not resolve.
 * @returns {string}
 */
export function themeInk(fallback = "#000000") {
  const ink = getComputedStyle(document.documentElement)
    .getPropertyValue("--st-ink")
    .trim();

  return ink || fallback;
}

export function textSizeScale(id) {
  return TEXT_SIZE_SCALES.get(id) ?? TEXT_SIZE_SCALES.get(DEFAULT_TEXT_SIZE);
}

/**
 * Apply a slide's appearance config to its document. Sets the attribute
 * _slideTheme.scss keys its colour blocks off, and the scale its type ramp
 * multiplies by.
 *
 * Call this before rendering, from every slide type's main.js. It replaces the
 * three mechanisms that did this differently before: the `data-bs-theme`
 * attribute (calendar-events, ddf-events-marquee), a `body.light-mode` class
 * (newsticker), and per-element inline colours (clock, date, newsfeed).
 *
 * An unknown theme name — a config saved against a theme that has since been
 * removed — falls back rather than leaving every role unset.
 *
 * @param {{theme?: string, textSize?: string}} [config]
 */
export function applyTheme(config = {}) {
  const theme = isThemeName(config.theme) ? config.theme : DEFAULT_THEME;
  const root = document.documentElement;

  root.setAttribute("data-slide-theme", theme);
  applyTextSize(config);

  if (!isOrgThemeId(theme)) return;

  // An organisation theme is the one case the compiled stylesheet cannot
  // answer, so it costs a request. Until that lands the slide would paint in
  // the fallback theme and then jump — so it is held back, and only in this
  // case: a slide on a built-in theme never waits for anything.
  root.setAttribute(THEME_PENDING_ATTRIBUTE, "");

  return fetchOrgTheme(orgThemePk(theme), themeRequestOptions())
    .then((record) => {
      if (record) applyOrgTheme(record);
    })
    .finally(() => {
      root.removeAttribute(THEME_PENDING_ATTRIBUTE);
    });
}

/**
 * What this document can prove about itself when asking for the themes.
 *
 * A slide-type page is served without an organisation — see the `/slide-types/`
 * route in frontend/server/main.js, which sets `orgName: null` deliberately, so
 * one build of a slide serves every tenant. The organisation therefore arrives
 * in the query string, put there by the editor or player that built this
 * iframe's URL (generateSlideUrl in slideTypeUtils.js).
 *
 * The API key is read from localStorage rather than the URL: the iframe is
 * same-origin with the player page, so it shares that storage, and a key in a
 * query string would be a key in every log along the way.
 */
function themeRequestOptions() {
  const params = new URLSearchParams(window.location.search);

  return {
    baseUrl: window.OPENSTREAM_CONTEXT?.baseUrl,
    organisationId: params.get("orgId") || undefined,
    displayWebsiteId: params.get("displayWebsiteId") || undefined,
    token: localStorage.getItem("accessToken") || undefined,
    apiKey:
      params.get("mode") === "slideshow-player"
        ? localStorage.getItem("apiKey") || undefined
        : undefined,
  };
}

/**
 * Apply the text-size step alone, for a slide that takes a size but no theme.
 *
 * @param {{textSize?: string}} [config]
 */
export function applyTextSize(config = {}) {
  const scale = TEXT_SIZE_SCALES.get(config.textSize);

  document.documentElement.style.setProperty(
    "--st-scale",
    String(scale ?? TEXT_SIZE_SCALES.get(DEFAULT_TEXT_SIZE)),
  );
}

/**
 * Paint a widget's text in one colour, in place of a theme.
 *
 * The clock and the date are a single line of text over whatever the slideshow
 * put behind them. They paint no surface, no header, no rows — so of a theme's
 * thirteen roles they would use exactly one, and choosing between ten themes to
 * set one colour is a worse control than choosing the colour. They take a
 * colour from the organisation's palette instead, which is also what makes it
 * *their* colour rather than one of ten we picked.
 *
 * Overriding --st-text keeps them inside the same system: the stylesheet still
 * reads the token, and a slide with no colour saved still renders, on the
 * fallback the theme layer provides.
 *
 * @param {string} [color] A CSS colour. Ignored when absent.
 */
export function applyTextColor(color) {
  if (!color) return;

  document.documentElement.style.setProperty("--st-text", color);
}
