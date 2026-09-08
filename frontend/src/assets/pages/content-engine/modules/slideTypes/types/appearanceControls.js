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
import { orgThemeId } from "../../../../../slide-types/shared/orgTheme.js";
import { getOrgThemes, isOrgThemesOnly } from "../../utils/orgThemes.js";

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
const THEME_TOGGLE_ID = "slide-theme-toggle";
const THEME_MENU_ID = "slide-theme-menu";
const TEXT_SIZE_SELECT_ID = "slide-text-size";
const TEXT_COLOR_BUTTON_ID = "slide-text-color";

// The roles a swatch shows, in the order the chips are drawn. Six of the
// fourteen: enough that two themes are told apart at a glance, few enough that
// the row still fits beside a label in a dropdown.
//
// `bg` leads, as its own chip rather than as a wash behind the others — painted
// behind them it took the contrast out of every colour in the row. `surface` is
// left out instead: most themes set it to the same value as `bg`, so it would
// spend a chip repeating the one beside it.
const SWATCH_ROLES = [
  "bg",
  "header-bg",
  "section-bg",
  "surface-alt",
  "accent",
  "text",
];

/**
 * Every theme this organisation may set a slide to, built-ins and its own.
 *
 * THEMES keeps meaning "the themes this build ships"; an organisation's are
 * merged in here rather than pushed into that list, because the built-ins are
 * matched against the compiled stylesheet by a test and a database row has no
 * business in that comparison.
 *
 * With the organisation set to its own themes only, the built-ins are dropped —
 * except that an organisation with no themes at all still gets them, since the
 * alternative is a picker with nothing in it.
 *
 * @returns {Array<{id: string, label: string}>}
 */
function selectableThemes() {
  const custom = getOrgThemes().map((theme) => ({
    id: orgThemeId(theme.id),
    // The organisation named it, so it is shown as typed rather than looked up
    // in THEME_LABELS — there is nothing to translate.
    label: theme.name,
  }));

  const builtIn = THEMES.map(({ id }) => ({
    id,
    label: THEME_LABELS[id]?.() ?? id,
  }));

  return isOrgThemesOnly() ? custom : [...builtIn, ...custom];
}

/**
 * Pair each entry with its label. Falls back to the raw id when a label is
 * missing, so an entry added to THEMES or TEXT_SIZES without one still works
 * (and is obvious in the UI) rather than rendering a blank row.
 */
function labelled(entries, labels) {
  return entries.map(({ id }) => ({ id, label: labels[id]?.() ?? id }));
}

/** Fill a <select> with one <option> per option. */
function fillSelect(select, options, selected) {
  if (!select) return;

  select.innerHTML = "";

  for (const { id, label } of options) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = label;
    option.selected = id === selected;
    select.appendChild(option);
  }
}

/**
 * The colour squares for one theme.
 *
 * The element carries `data-slide-theme`, which is what the per-theme blocks in
 * _slideTheme.scss key on, so the chips inside resolve `var(--st-…)` to that
 * theme's roles and not to whatever theme the document is otherwise showing.
 * No colour value is read or written here; the stylesheet stays the only place
 * a theme's palette is written down.
 *
 * @param {string} themeId
 * @returns {HTMLElement}
 */
function createThemeSwatch(themeId) {
  const swatch = document.createElement("span");
  swatch.className = "theme-swatch";
  swatch.dataset.slideTheme = themeId;
  swatch.setAttribute("aria-hidden", "true");

  for (const role of SWATCH_ROLES) {
    const chip = document.createElement("span");
    chip.className = "theme-swatch-chip";
    // Layered over the chip's own `--st-bg` (see theme-select.scss) rather than
    // set as its background-colour: several roles are translucent, and one of
    // those has to composite against the theme's page colour to come out the
    // shade it is on a slide.
    chip.style.backgroundImage = `linear-gradient(var(--st-${role}), var(--st-${role}))`;
    swatch.appendChild(chip);
  }

  return swatch;
}

/** A swatch followed by the theme's name, for the toggle and for a menu row. */
function fillWithTheme(element, { id, label }) {
  element.replaceChildren(createThemeSwatch(id));

  const name = document.createElement("span");
  name.className = "text-truncate";
  name.textContent = label;
  element.appendChild(name);
}

/**
 * Build the visible half of the theme control: a dropdown listing every theme
 * with its own colours, since a native <option> cannot render any.
 *
 * The hidden <select> filled by fillSelect() stays the value — this only shows
 * it and writes back to it — so extractAppearanceConfig, and the tests that
 * render the select on its own, are unaffected. A form that has no dropdown
 * markup (the plain-select forms, and those tests) simply gets nothing here.
 *
 * @param {HTMLSelectElement|null} select
 */
function renderThemeDropdown(select, options) {
  const toggle = document.getElementById(THEME_TOGGLE_ID);
  const menu = document.getElementById(THEME_MENU_ID);
  if (!select || !toggle || !menu) return;

  const byId = new Map(options.map((option) => [option.id, option]));

  const showSelected = () => {
    // Always present: populate resolves the selection to something on the list
    // before this runs, and a menu click can only pick from the list.
    fillWithTheme(toggle, byId.get(select.value));

    for (const item of menu.querySelectorAll(".dropdown-item")) {
      const isSelected = item.dataset.themeId === select.value;
      item.classList.toggle("active", isSelected);
      if (isSelected) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
  };

  menu.replaceChildren();

  for (const option of options) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "dropdown-item";
    item.dataset.themeId = option.id;
    fillWithTheme(item, option);

    const row = document.createElement("li");
    row.appendChild(item);
    menu.appendChild(row);
  }

  // Assigned rather than added: the form markup is rebuilt every time a slide
  // type's form opens, but populate can be called twice against the same DOM,
  // and an assignment cannot stack up duplicate handlers.
  menu.onclick = (event) => {
    const item = event.target.closest(".dropdown-item");
    if (!item) return;

    select.value = item.dataset.themeId;
    showSelected();
    // For a form that previews the theme it is set to; nothing listens today.
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  showSelected();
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
  const themeSelect = document.getElementById(THEME_SELECT_ID);
  const themeOptions = selectableThemes();

  // A new slide opens on its spec's default, but that is a built-in name, and
  // an organisation showing only its own themes does not offer it. Falling back
  // to the first theme on offer keeps the form showing something it can
  // actually save.
  const wanted = config.theme ?? spec.theme?.default ?? DEFAULT_THEME;
  const selected = themeOptions.some((option) => option.id === wanted)
    ? wanted
    : (themeOptions[0]?.id ?? wanted);

  fillSelect(themeSelect, themeOptions, selected);
  renderThemeDropdown(themeSelect, themeOptions);

  fillSelect(
    document.getElementById(TEXT_SIZE_SELECT_ID),
    labelled(TEXT_SIZES, TEXT_SIZE_LABELS),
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
// one of ten themes that would reach it as a single value anyway.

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
 * @param {string} [fallback] The colour to show when the config carries none —
 *   the slide's own spec default, since white suits the clock and black the
 *   date.
 */
export function populateTextColorControl(config = {}, fallback = "#000000") {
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
