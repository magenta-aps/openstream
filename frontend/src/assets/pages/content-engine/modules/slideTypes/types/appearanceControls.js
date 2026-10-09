/************************************************************
 * appearanceControls.js
 * The shared theme / text-size form controls, used by every
 * themed slide type.
 *
 * This replaced nine bespoke appearance controls: two theme
 * selects with different ids ("calendar-events-theme" and
 * "themeSelect"), a "light mode" checkbox, two preset-colour
 * selects whose option lists differed in order and default,
 * two <input type="color"> pickers, and seven font-size inputs
 * spread across three units and two conflicting px scales that
 * used the *same* labels for different sizes.
 *
 * Mirrors createSkippedEventsControls in skippedEventsControls.js:
 * the slide type spreads or calls these from its own
 * populateFormData / extractFormData.
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import { showColorPalette } from "../../utils/colorUtils.js";
import { appearanceSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  THEMES,
  TEXT_SIZES,
  DEFAULT_THEME,
  DEFAULT_TEXT_SIZE,
} from "../../../../../slide-types/shared/slideTheme.js";

// The human-readable half of THEMES / TEXT_SIZES. It lives here rather than
// beside the lists because only the editor ever renders a label — a slide-type
// iframe has no use for one, and importing gettext there would pull
// translations.json into every display bundle.
//
// The literal gettext calls below are also what checktranslations.js scans
// for; a label looked up through a variable would be invisible to it.
const THEME_LABELS = {
  dark: () => gettext("Dark"),
  light: () => gettext("Light"),
  frost: () => gettext("Frost"),
  graphite: () => gettext("Graphite"),
  paper: () => gettext("Paper"),
  midnight: () => gettext("Midnight"),
  mist: () => gettext("Mist"),
  onyx: () => gettext("Onyx"),
  cyberpunk: () => gettext("Cyberpunk"),
  nordic: () => gettext("Nordic"),
  emerald: () => gettext("Emerald"),
  sunset: () => gettext("Sunset"),
  "catppuccin-mocha": () => gettext("Catppuccin Mocha"),
  "catppuccin-latte": () => gettext("Catppuccin Latte"),
  mocca: () => gettext("Mocca"),
};

const TEXT_SIZE_LABELS = {
  xs: () => gettext("Extra small"),
  sm: () => gettext("Small"),
  md: () => gettext("Default"),
  lg: () => gettext("Large"),
  xl: () => gettext("Extra large"),
  "2xl": () => gettext("Huge"),
};

const THEME_SELECT_ID = "slide-theme";
const TEXT_SIZE_SELECT_ID = "slide-text-size";
const TEXT_COLOR_BUTTON_ID = "slide-text-color";

/**
 * Fill a <select> with one <option> per entry. Falls back to the raw id when a
 * label is missing, so a theme added to THEMES without a label still works
 * (and is obvious in the UI) rather than rendering a blank row.
 */
function fillSelect(select, entries, labels, selected) {
  if (!select) return;

  select.innerHTML = "";

  for (const { id } of entries) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = labels[id]?.() ?? id;
    option.selected = id === selected;
    select.appendChild(option);
  }
}

/**
 * Populate the appearance controls from a slide's config. Safe to call for a
 * form that omits the text-size field (see the `hide-text-size` partial
 * parameter in appearance-fields.hbs).
 *
 * The slide's own param spec supplies what an empty config falls back to, so a
 * new slide opens on the theme its spec declares rather than the one the
 * system as a whole defaults to. Reading that from a module-level constant
 * instead is what had ddf-opening-hours — a spec that declares `light` — open
 * every new slide on `dark`, and then save it, since the form is what
 * extractAppearanceConfig reads back.
 *
 * @param {{theme?: string, textSize?: string}} [config]
 * @param {Object} [options]
 * @param {{theme?: {default?: string}, textSize?: {default?: string}}} [options.spec]
 *   The slide type's spec from paramSpecs.js. Defaults to the shared
 *   appearance block, which is right for a slide that overrides neither.
 */
export function populateAppearanceControls(
  config = {},
  { spec = appearanceSpec } = {},
) {
  fillSelect(
    document.getElementById(THEME_SELECT_ID),
    THEMES,
    THEME_LABELS,
    config.theme ?? spec.theme?.default ?? DEFAULT_THEME,
  );

  fillSelect(
    document.getElementById(TEXT_SIZE_SELECT_ID),
    TEXT_SIZES,
    TEXT_SIZE_LABELS,
    config.textSize ?? spec.textSize?.default ?? DEFAULT_TEXT_SIZE,
  );
}

/**
 * Read the appearance controls back out. Returns only the keys whose control is
 * actually on the form, so spreading the result into a slide's config never
 * introduces a textSize for a slide that does not have one.
 *
 * @returns {{theme?: string, textSize?: string}}
 */
export function extractAppearanceConfig() {
  const appearance = {};

  const theme = document.getElementById(THEME_SELECT_ID);
  if (theme) appearance.theme = theme.value || DEFAULT_THEME;

  const textSize = document.getElementById(TEXT_SIZE_SELECT_ID);
  if (textSize) appearance.textSize = textSize.value || DEFAULT_TEXT_SIZE;

  return appearance;
}

// ---------------------------------------------------------------------------
// Text colour
// ---------------------------------------------------------------------------
//
// For the widgets that take a colour rather than a theme — the clock and the
// date, which are a line of text over the slideshow's own background. The
// palette is the organisation's, the same one the element toolbars open, so a
// widget can be set to a colour the organisation has already defined instead of
// any of the themes that would reach it as a single value anyway.

/** Show a colour on the button, and keep it where extract can read it back. */
function setButtonColor(button, color) {
  button.dataset.color = color;
  button.style.backgroundColor = color;

  const name = document.getElementById(`${TEXT_COLOR_BUTTON_ID}-name`);
  if (name) name.textContent = color;
}

/**
 * Fill the text-colour control from a slide's config. Safe to call on a form
 * that has no colour field.
 *
 * @param {{color?: string}} [config]
 * @param {string} fallback The colour to show when the config carries none —
 * the slide's own spec default, since white suits the clock and black the
 * date.
 */
export function populateTextColorControl(config = {}, fallback) {
  const button = document.getElementById(TEXT_COLOR_BUTTON_ID);
  if (!button) return;

  setButtonColor(button, config.color || fallback);
}

/**
 * Open the organisation palette from the colour button.
 *
 * @param {Object} [options]
 * @param {AbortSignal} [options.signal] Removes the listener with the form.
 * @param {(color: string) => void} [options.onChange] Called with the chosen
 *   colour, for a form that previews it.
 */
export function setupTextColorControl({ signal, onChange } = {}) {
  const button = document.getElementById(TEXT_COLOR_BUTTON_ID);
  if (!button) return;

  button.addEventListener(
    "click",
    () => {
      showColorPalette(button, (chosen) => {
        // The palette hands back null for its "remove" entry, which these
        // widgets have no use for — text with no colour is not a state.
        if (!chosen) return;

        setButtonColor(button, chosen);
        onChange?.(chosen);
      });
    },
    { signal },
  );
}

/**
 * Read the text colour back out, or nothing when the form has no colour field.
 *
 * @returns {{color?: string}}
 */
export function extractTextColorConfig() {
  const color = document.getElementById(TEXT_COLOR_BUTTON_ID)?.dataset.color;

  return color ? { color } : {};
}
