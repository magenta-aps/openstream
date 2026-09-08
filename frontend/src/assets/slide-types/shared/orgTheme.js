// The half of the theme system that is not in the build: themes an organisation
// has defined for itself, served from the database.
//
// _slideTheme.scss says why this is possible at all — every colour a slide
// paints is a `--st-*` custom property rather than a compiled-in value, so a
// theme from the database overrides the very same names at runtime and no slide
// stylesheet has to know it happened.
//
// This module is imported by two very different documents. A slide-type iframe
// uses it to paint itself (applyOrgTheme), and the editor uses it to fill the
// theme picker and draw its swatches (themeCssText). Both go through the same
// token-building function, so a swatch cannot show one thing and the slide
// render another.

import { injectFontFaces } from "./fontFaces.js";

/**
 * How an organisation theme is named in a slide's saved config.
 *
 * A prefix rather than a bare id: `theme` has always been a name ("dark",
 * "frost"), it is stored in slideshow JSON that nothing validates server-side,
 * and both kinds have to travel through the same query parameter. The prefix is
 * what lets one string say which of the two spaces the rest of it belongs to.
 */
const ORG_THEME_PREFIX = "org-";

/** The roles that can carry a font of their own, matching the backend's list. */
export const FONT_ROLES = [
  "text",
  "text-muted",
  "text-accent",
  "text-alt",
  "header-text",
  "section-text",
  "accent-text",
];

/** The config value that selects the organisation theme with this primary key. */
export function orgThemeId(pk) {
  return `${ORG_THEME_PREFIX}${pk}`;
}

/** True when a saved theme value names an organisation theme rather than a built-in. */
export function isOrgThemeId(value) {
  return typeof value === "string" && value.startsWith(ORG_THEME_PREFIX);
}

/** The primary key inside an organisation theme id, or null. */
export function orgThemePk(value) {
  if (!isOrgThemeId(value)) return null;

  const pk = Number(value.slice(ORG_THEME_PREFIX.length));

  return Number.isFinite(pk) ? pk : null;
}

/**
 * The `--st-*` declarations one theme sets, as an object.
 *
 * Colours come straight from the record; the font tokens are only emitted for
 * the roles that actually name a font, so a role left blank keeps resolving to
 * `var(--st-font)` from the stylesheet and follows the theme's default font
 * without this having to repeat it.
 *
 * @param {Object} theme A theme record from the API.
 * @param {string} [fontFallback] Appended after each family, so a font that has
 *   not loaded (or an emoji the font does not cover) still has somewhere to go.
 * @returns {Object<string, string>} Custom property name -> value.
 */
export function themeTokens(theme, fontFallback = "sans-serif") {
  const tokens = {};

  for (const [role, value] of Object.entries(theme?.colors ?? {})) {
    tokens[`--st-${role}`] = value;
  }

  const fonts = theme?.fonts ?? {};
  const family = (font) => `'${font.name}', ${fontFallback}`;

  if (fonts.default) tokens["--st-font"] = family(fonts.default);

  for (const role of FONT_ROLES) {
    if (fonts[role]) tokens[`--st-font-${role}`] = family(fonts[role]);
  }

  return tokens;
}

/** Every distinct font a theme references, for @font-face injection. */
function themeFonts(theme) {
  const byName = new Map();

  for (const font of Object.values(theme?.fonts ?? {})) {
    if (font?.name && font?.font_url) byName.set(font.name, font);
  }

  return [...byName.values()];
}

/**
 * One theme as a CSS rule keyed on `data-slide-theme`, matching the shape
 * _slideTheme.scss emits for the built-ins.
 *
 * This is what lets the editor's theme picker treat both kinds alike: its
 * swatches carry `data-slide-theme` and read `var(--st-…)`, so an organisation
 * theme with a block of this shape in the page needs no special case, and no
 * colour value has to be read into the picker's JavaScript.
 *
 * @param {Object} theme
 * @returns {string}
 */
export function themeCssText(theme) {
  const declarations = Object.entries(themeTokens(theme))
    .map(([name, value]) => `${name}: ${value};`)
    .join("");

  return `[data-slide-theme="${orgThemeId(theme.id)}"]{${declarations}}`;
}

/**
 * Paint a document with an organisation theme.
 *
 * Written as inline custom properties on the root element rather than as a
 * stylesheet rule: `applyTheme` has already set `data-slide-theme` to this
 * theme's id, for which no compiled block exists, and an inline declaration
 * beats every one that does — including the `:root` fallback the slide would
 * otherwise render in.
 *
 * @param {Object} theme
 * @param {Document} [doc]
 */
export function applyOrgTheme(theme, doc = document) {
  if (!theme) return;

  const root = doc.documentElement;

  // Read before overriding, so an organisation font falls back to the slide's
  // own stack — which carries the emoji font — instead of to bare sans-serif.
  const fallback =
    getComputedStyle(root).getPropertyValue("--st-font").trim() || "sans-serif";

  injectFontFaces(themeFonts(theme), {
    doc,
    // Its own <style>, separate from the editor's "custom-fonts-stylesheet":
    // both can be present in one document, and each rewrites the whole of its
    // own sheet whenever it refreshes.
    styleId: "org-theme-fonts",
  });

  for (const [name, value] of Object.entries(themeTokens(theme, fallback))) {
    root.style.setProperty(name, value);
  }
}

/**
 * Resolve a saved theme value against an organisation's themes and its policy.
 *
 * Returns the theme id a slide should actually be rendered with. Under
 * `only` mode a built-in name resolves to the organisation's default theme:
 * turning that mode on is a statement that the built-in palettes are not this
 * organisation's, and leaving existing slides on them would make it a statement
 * about new slides only.
 *
 * Anything unresolvable is returned untouched, for `applyTheme` to fall back on
 * in the one place that decision already lives. An organisation with the mode
 * set but no themes at all therefore still renders the built-in — an empty
 * settings page must never blank a screen.
 *
 * @param {string} [themeValue] The slide's saved `config.theme`.
 * @param {{mode?: string, defaultThemeId?: number|null, themes?: Array}} [orgThemes]
 * @returns {string|undefined}
 */
export function resolveThemeValue(themeValue, orgThemes = {}) {
  const themes = orgThemes.themes ?? [];

  if (isOrgThemeId(themeValue)) {
    const pk = orgThemePk(themeValue);
    if (themes.some((theme) => theme.id === pk)) return themeValue;
    // A theme that has since been deleted. Fall through, so it is treated the
    // same as any other value the organisation does not offer.
  }

  if (orgThemes.mode !== "only" || themes.length === 0) return themeValue;

  const fallbackId =
    orgThemes.defaultThemeId ??
    themes.reduce((first, theme) =>
      (theme.position ?? 0) < (first.position ?? 0) ? theme : first,
    ).id;

  return orgThemeId(fallbackId);
}
