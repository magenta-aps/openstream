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

/**
 * Every theme a slide can be set to, in the order the form offers them. `id`
 * matches a key of $themes in _slideTheme.scss.
 *
 * Each is a scheme that already existed and used to belong to one slide type:
 * `dark` and `light` are the booking and marquee pair, `frost` and `graphite`
 * are the ICS calendar's own light and dark schemes, `paper` is what
 * ddf-opening-hours hardcoded, `midnight` is newsfeed-with-image's black
 * page and red ticker, and `mist` and `onyx` are the newsticker's light and
 * dark modes. What they have in common is that each fills all
 * fourteen roles — a theme is a whole look,
 * not a colour, which is why the widgets that only need a colour take one
 * directly instead (applyTextColor).
 */
export const THEMES = [
  { id: "dark" },
  { id: "light" },
  { id: "frost" },
  { id: "graphite" },
  { id: "paper" },
  { id: "midnight" },
  { id: "mist" },
  { id: "onyx" },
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
export function textSizeScale(id) {
  return TEXT_SIZE_SCALES.get(id) ?? TEXT_SIZE_SCALES.get(DEFAULT_TEXT_SIZE);
}

/**
 * Read a font size saved before the text-size step as the closest step.
 *
 * Each slide type used to store its own size, in its own unit — rem on the
 * newsticker and newsfeed, px on the calendar, opening hours and date — under
 * a key its spec no longer declares, so encodeParams dropped it and every old
 * slide came back at its default step. `base` is the old value that renders
 * as the `md` step today, so `value / base` is the scale it was drawn at; the
 * step nearest that scale, as a ratio, is the one it gets. Past the largest
 * step it is capped there.
 *
 * Applied on read, like the newsticker's lightMode migration: a config that
 * already carries a textSize is left alone, and once the slide is saved again
 * it carries one and this stops mattering.
 *
 * @param {Object} [config]
 * @param {string} legacyKey The key the old size was saved under.
 * @param {number} base The old value that matches the `md` step.
 * @returns {Object}
 */
export function migrateTextSize(config, legacyKey, base) {
  const source = config || {};
  if (source.textSize) return source;

  const value = Number(source[legacyKey]);
  if (source[legacyKey] === "" || !(value > 0)) return source;

  const scale = value / base;
  const closest = TEXT_SIZES.reduce((best, size) =>
    Math.abs(Math.log(size.scale / scale)) <
    Math.abs(Math.log(best.scale / scale))
      ? size
      : best,
  );

  return { ...source, textSize: closest.id };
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
  const theme = isKnownTheme(config.theme) ? config.theme : DEFAULT_THEME;
  document.documentElement.setAttribute("data-slide-theme", theme);

  applyTextSize(config);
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
