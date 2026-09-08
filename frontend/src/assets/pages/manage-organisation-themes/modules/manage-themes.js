// ---------------------------------------------------------------------------
// Manage Organisation Themes
// ---------------------------------------------------------------------------
//
// The organisation's own slide themes: a name, one colour per role, and a font
// per kind of text drawn from the organisation's uploaded fonts.
//
// Two things here are worth knowing before reading the rest.
//
// No colour value is ever written into the markup. Every swatch and the modal's
// preview carry `data-slide-theme`, which is what the per-theme blocks in
// slide-types/shared/_slideTheme.scss key on, and injectThemeStyles() puts a
// matching block in the page for each theme. So the same declarations paint the
// list here, the preview in the modal, the picker in the editor and the slide
// itself — there is no second implementation of what a theme looks like.
//
// And the roles come from the slide theme system rather than from a list of
// their own: COLOUR_ROLES mirrors the SCSS $themes map and the backend's
// THEME_COLOR_ROLES, so a role added there appears in this form without an edit.

import Sortable from "sortablejs";
import * as bootstrap from "bootstrap";

import {
  genericFetch,
  parentOrgID,
  showToast,
  comparePositionThenName,
} from "../../../utils/utils.js";
import { BASE_URL } from "../../../utils/constants.js";
import { gettext } from "../../../utils/locales.js";
import {
  buildReorderUpdates,
  applyReorderUpdates,
} from "../../../utils/sortingUtils.js";
import { showColorPalette } from "../../content-engine/modules/utils/colorUtils.js";
import {
  FONT_ROLES,
  orgThemeId,
  themeCssText,
} from "../../../slide-types/shared/orgTheme.js";

// The colour roles, in the order the form asks for them — grouped into the
// surfaces a slide paints and the inks it writes on them, because that grouping
// is the thing an administrator has to get right. Every ink is readable on one
// particular surface, and `hint` says which, so the pairing is on screen rather
// than something you have to already know.
//
// `ink` is absent: it is pure black or white derived from `surface` by the
// backend, for the QR code ddf-events draws onto a canvas. See derive_ink.
const COLOUR_ROLES = [
  {
    group: () => gettext("The page"),
    roles: [
      {
        id: "bg",
        label: () => gettext("Page background"),
        hint: () => gettext("The colour behind the whole slide."),
      },
      {
        id: "surface",
        label: () => gettext("Surface"),
        hint: () => gettext("Cards and rows sitting on the page."),
      },
      {
        id: "surface-alt",
        label: () => gettext("Alternate surface"),
        hint: () => gettext("Every other row, to separate them."),
      },
      {
        id: "border",
        label: () => gettext("Border"),
        hint: () => gettext("Lines between rows and under the header."),
      },
    ],
  },
  {
    group: () => gettext("Text on the page"),
    roles: [
      {
        id: "text",
        label: () => gettext("Text"),
        hint: () => gettext("Must be readable on the page and surfaces."),
      },
      {
        id: "text-muted",
        label: () => gettext("Muted text"),
        hint: () =>
          gettext("Quieter second lines. Still readable on the surfaces."),
      },
      {
        id: "text-accent",
        label: () => gettext("Highlighted text"),
        hint: () =>
          gettext("Times and prices. Must stand out on the page and surfaces."),
      },
      {
        id: "text-alt",
        label: () => gettext("Alternate highlighted text"),
        hint: () =>
          gettext("A second highlight, to tell two lines apart. Same again."),
      },
    ],
  },
  {
    group: () => gettext("Header and sections"),
    roles: [
      {
        id: "header-bg",
        label: () => gettext("Header background"),
        hint: () => gettext("The bar across the top."),
      },
      {
        id: "header-text",
        label: () => gettext("Header text"),
        hint: () => gettext("Must be readable on the header background."),
      },
      {
        id: "section-bg",
        label: () => gettext("Section background"),
        hint: () => gettext("The band that labels a group of rows."),
      },
      {
        id: "section-text",
        label: () => gettext("Section text"),
        hint: () => gettext("Must be readable on the section background."),
      },
    ],
  },
  {
    group: () => gettext("Accent"),
    roles: [
      {
        id: "accent",
        label: () => gettext("Accent background"),
        hint: () =>
          gettext("Badges and bars. A background, not a text colour."),
      },
      {
        id: "accent-text",
        label: () => gettext("Text on accent"),
        hint: () => gettext("Must be readable on the accent background."),
      },
    ],
  },
];

/** The roles as one flat list, for the places that do not care about grouping. */
const ALL_COLOUR_ROLES = COLOUR_ROLES.flatMap((group) => group.roles);

// One per entry of FONT_ROLES, which is the list the backend and the stylesheet
// both work from — so the labels are here and the roles are not.
const FONT_ROLE_LABELS = {
  text: () => gettext("Text"),
  "text-muted": () => gettext("Muted text"),
  "text-accent": () => gettext("Highlighted text"),
  "text-alt": () => gettext("Alternate highlighted text"),
  "header-text": () => gettext("Header text"),
  "section-text": () => gettext("Section text"),
  "accent-text": () => gettext("Text on accent"),
};

// The colour a new theme's roles start on. Mid-grey rather than white or black:
// it is visibly "not chosen yet" against either, so an unset role stands out in
// the preview instead of quietly looking like a decision.
const UNSET_COLOUR = "#808080";

const STYLE_ID = "org-theme-styles";

const el = {};
let modals = {};

let themes = [];
let fonts = [];
let mode = "additive";
let defaultThemeId = null;
let themeBeingEdited = null;
let deleteId = null;
let sortable = null;

// The colours the modal is currently showing, role -> hex. Kept here rather than
// read back out of the DOM so the preview and the save path cannot disagree.
let draftColours = {};

const themesUrl = `${BASE_URL}/api/slide-themes/?organisation_id=${parentOrgID}`;
const themeUrl = (id) =>
  `${BASE_URL}/api/slide-themes/${id}/?organisation_id=${parentOrgID}`;

export default async function initializeManageThemes() {
  cacheElements();
  setupEventListeners();

  await Promise.all([loadThemes(), loadFonts()]);
}

function cacheElements() {
  el.tableBody = document.getElementById("themes-table-body");
  el.spinner = document.getElementById("loading-spinner-themes");
  el.noThemes = document.getElementById("no-themes-message");
  el.adminRequired = document.getElementById("admin-required-message");
  el.addBtn = document.getElementById("add-theme-btn");

  el.modalForm = document.getElementById("theme-modal-form");
  el.modalId = document.getElementById("modal-edit-theme-id");
  el.modalName = document.getElementById("modal-theme-name");
  el.modalTitle = document.getElementById("themeModalLabel");
  el.colourRoles = document.getElementById("theme-colour-roles");
  el.fontRoles = document.getElementById("theme-font-roles");
  el.preview = document.getElementById("theme-preview");
  el.noFontsWarning = document.getElementById("no-fonts-warning");
  el.saveBtn = document.getElementById("modal-save-theme-btn");

  el.deleteName = document.getElementById("delete-theme-name");
  el.confirmDeleteBtn = document.getElementById("confirm-delete-theme-btn");

  el.modeForm = document.getElementById("theme-mode-form");
  el.modeLoading = document.getElementById("theme-mode-loading");
  el.defaultSelect = document.getElementById("default-theme-select");

  modals = {
    theme: new bootstrap.Modal(document.getElementById("themeModal")),
    delete: new bootstrap.Modal(document.getElementById("deleteThemeModal")),
  };
}

function setupEventListeners() {
  el.addBtn?.addEventListener("click", openAddModal);
  el.saveBtn?.addEventListener("click", handleSave);
  el.confirmDeleteBtn?.addEventListener("click", handleDelete);

  for (const radio of el.modeForm?.querySelectorAll('[name="theme-mode"]') ??
    []) {
    radio.addEventListener("change", handleModeChange);
  }
  el.defaultSelect?.addEventListener("change", handleModeChange);
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

async function loadThemes() {
  show(el.spinner);

  try {
    const data = await genericFetch(themesUrl, "GET");

    themes = (data?.themes ?? []).sort(comparePositionThenName);
    mode = data?.mode ?? "additive";
    defaultThemeId = data?.default_theme_id ?? null;

    injectThemeStyles();
    renderThemes();
    renderModeForm();
  } catch (err) {
    // The read gate is organisation membership and the write gate is being an
    // admin, so a 403 here means neither — the page has nothing to show and
    // says why, which is how every settings page in this app handles it.
    if (err.status === 403) {
      show(el.adminRequired);
    } else {
      showToast(
        gettext("Failed to load themes: ") + (err.detail || err.message),
        "Error",
      );
    }
  } finally {
    hide(el.spinner);
  }
}

async function loadFonts() {
  try {
    fonts = await genericFetch(
      `${BASE_URL}/api/fonts/?organisation_id=${parentOrgID}`,
      "GET",
    );
    fonts = Array.isArray(fonts) ? fonts : [];
  } catch {
    // Not fatal: a theme is still perfectly usable with colours alone, so the
    // font rows just come up empty rather than the page failing to open.
    fonts = [];
  }
}

/**
 * A `[data-slide-theme="org-<id>"]` block per theme, so everything on this page
 * that shows a theme's colours can do it through the same custom properties a
 * slide renders with.
 */
function injectThemeStyles() {
  let styleEl = document.getElementById(STYLE_ID);

  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = themes.map(themeCssText).join("\n");
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

function renderThemes() {
  el.tableBody.replaceChildren();
  el.noThemes.classList.toggle("d-none", themes.length > 0);

  for (const theme of themes) {
    el.tableBody.appendChild(themeRow(theme));
  }

  setupSortable();
}

function themeRow(theme) {
  const row = document.createElement("tr");
  row.dataset.id = theme.id;
  row.dataset.position = theme.position ?? "";

  const handle = document.createElement("td");
  handle.innerHTML =
    '<span class="material-symbols-outlined drag-handle">drag_indicator</span>';

  const name = document.createElement("td");
  name.textContent = theme.name;

  const colours = document.createElement("td");
  colours.appendChild(themeSwatch(theme));

  const fontNames = document.createElement("td");
  fontNames.className = "small text-muted";
  fontNames.textContent = describeFonts(theme);

  row.append(handle, name, colours, fontNames, actionsCell(theme));

  return row;
}

/**
 * The colour chips for one theme.
 *
 * Deliberately the same construction as the editor's theme picker
 * (createThemeSwatch in appearanceControls.js): the element carries
 * `data-slide-theme` and each chip names one role as a `var()`, so what an
 * administrator sees here is resolved from the same declarations that will
 * paint the slide.
 */
function themeSwatch(theme) {
  const swatch = document.createElement("span");
  swatch.className = "theme-swatch";
  swatch.dataset.slideTheme = orgThemeId(theme.id);
  swatch.setAttribute("aria-hidden", "true");

  for (const role of [
    "bg",
    "header-bg",
    "section-bg",
    "surface-alt",
    "accent",
    "text",
  ]) {
    const chip = document.createElement("span");
    chip.className = "theme-swatch-chip";
    chip.style.backgroundImage = `linear-gradient(var(--st-${role}), var(--st-${role}))`;
    swatch.appendChild(chip);
  }

  return swatch;
}

function describeFonts(theme) {
  const names = Object.values(theme.fonts ?? {}).map((font) => font.name);
  const unique = [...new Set(names)];

  return unique.length ? unique.join(", ") : gettext("Default font");
}

function actionsCell(theme) {
  const cell = document.createElement("td");

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "btn btn-sm btn-outline-secondary me-2";
  edit.innerHTML =
    '<span class="material-symbols-outlined align-middle">edit</span>';
  edit.setAttribute("aria-label", gettext("Edit"));
  edit.addEventListener("click", () => openEditModal(theme));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-sm btn-outline-danger";
  remove.innerHTML =
    '<span class="material-symbols-outlined align-middle">delete</span>';
  remove.setAttribute("aria-label", gettext("Delete"));
  remove.addEventListener("click", () => openDeleteModal(theme));

  cell.append(edit, remove);

  return cell;
}

function setupSortable() {
  sortable?.destroy();

  sortable = Sortable.create(el.tableBody, {
    handle: ".drag-handle",
    animation: 150,
    onEnd: handleReorder,
  });
}

async function handleReorder() {
  const updates = buildReorderUpdates(el.tableBody);

  try {
    await Promise.all(
      updates.map(({ id, position }) =>
        genericFetch(themeUrl(id), "PATCH", { position }),
      ),
    );

    themes = applyReorderUpdates(themes, updates).sort(comparePositionThenName);
    renderThemes();
    renderModeForm();
    showToast(gettext("Theme order updated"), "Success");
  } catch (err) {
    showToast(
      gettext("Failed to reorder themes: ") + (err.detail || err.message),
      "Error",
    );
    await loadThemes();
  }
}

// ---------------------------------------------------------------------------
// The theme modal
// ---------------------------------------------------------------------------

function openAddModal() {
  themeBeingEdited = null;
  el.modalId.value = "";
  el.modalName.value = "";
  el.modalTitle.textContent = gettext("Add Theme");

  // Every role starts on the same placeholder rather than on a built-in theme's
  // values: a theme is self-contained, and pre-filling it from `dark` would
  // make half-finished themes look finished.
  draftColours = Object.fromEntries(
    ALL_COLOUR_ROLES.map(({ id }) => [id, UNSET_COLOUR]),
  );

  renderRoleRows({});
  modals.theme.show();
}

function openEditModal(theme) {
  themeBeingEdited = theme;
  el.modalId.value = theme.id;
  el.modalName.value = theme.name;
  el.modalTitle.textContent = gettext("Edit Theme");

  draftColours = Object.fromEntries(
    ALL_COLOUR_ROLES.map(({ id }) => [id, theme.colors?.[id] ?? UNSET_COLOUR]),
  );

  renderRoleRows(theme);
  modals.theme.show();
}

function renderRoleRows(theme) {
  el.colourRoles.replaceChildren();
  for (const { group, roles } of COLOUR_ROLES) {
    const heading = document.createElement("h6");
    heading.className = "theme-role-group";
    heading.textContent = group();
    el.colourRoles.appendChild(heading);

    const grid = document.createElement("div");
    grid.className = "theme-role-grid";
    for (const role of roles) {
      grid.appendChild(colourRoleRow(role));
    }
    el.colourRoles.appendChild(grid);
  }

  el.fontRoles.replaceChildren();
  el.fontRoles.appendChild(
    fontRoleRow("default", gettext("Default font"), theme),
  );
  for (const role of FONT_ROLES) {
    el.fontRoles.appendChild(
      fontRoleRow(role, FONT_ROLE_LABELS[role]?.() ?? role, theme),
    );
  }

  el.noFontsWarning.classList.toggle("d-none", fonts.length > 0);
  updatePreview();
}

function colourRoleRow({ id, label, hint }) {
  const row = document.createElement("div");
  row.className = "theme-role-row";

  const name = document.createElement("label");
  name.className = "theme-role-label";
  name.setAttribute("for", `theme-role-${id}`);

  const title = document.createElement("span");
  title.textContent = label();
  name.appendChild(title);

  // What this colour has to work against. An administrator picking colours has
  // no way to know that `accent-text` is read on `accent` and not on the page,
  // and getting that pairing wrong is the one mistake that makes a theme
  // unreadable rather than merely ugly.
  const note = document.createElement("small");
  note.className = "theme-role-hint";
  note.textContent = hint();
  name.appendChild(note);

  // The palette button and a hex field, so a colour can come from the
  // organisation's own palette (the same popover the editor's element toolbars
  // open) or be typed in for a brand colour that is not in it yet.
  const swatch = document.createElement("button");
  swatch.type = "button";
  swatch.className = "theme-role-swatch";
  swatch.setAttribute("aria-label", label());

  const hex = document.createElement("input");
  hex.type = "text";
  hex.id = `theme-role-${id}`;
  hex.className = "form-control form-control-sm theme-role-hex";
  hex.pattern = "^#[0-9A-Fa-f]{6}$";
  hex.maxLength = 7;
  hex.required = true;

  const setColour = (value) => {
    draftColours[id] = value;
    swatch.style.backgroundColor = value;
    hex.value = value;
    updatePreview();
  };

  setColour(draftColours[id]);

  swatch.addEventListener("click", () => {
    // Read at click time, not at build time: the row's colour changes while the
    // modal is open, and the palette has to open on whatever it shows now.
    showColorPalette(
      swatch,
      (chosen) => {
        if (chosen) setColour(chosen);
      },
      { selected: draftColours[id] },
    );
  });

  hex.addEventListener("input", () => {
    if (/^#[0-9A-Fa-f]{6}$/.test(hex.value)) {
      draftColours[id] = hex.value;
      swatch.style.backgroundColor = hex.value;
      updatePreview();
    }
  });

  row.append(name, swatch, hex);

  return row;
}

function fontRoleRow(role, label, theme) {
  const row = document.createElement("div");
  row.className = "theme-role-row";

  const fieldId = `theme-font-${role.replace(/-/g, "_")}`;

  const name = document.createElement("label");
  name.className = "theme-role-label";
  name.textContent = label;
  name.setAttribute("for", fieldId);

  const select = document.createElement("select");
  select.id = fieldId;
  select.className = "form-select form-select-sm";
  select.dataset.fontRole = role;

  const none = document.createElement("option");
  none.value = "";
  none.textContent =
    role === "default"
      ? gettext("OpenStream default")
      : gettext("Theme default");
  select.appendChild(none);

  const current = theme?.[`font_${role.replace(/-/g, "_")}`] ?? "";

  for (const font of fonts) {
    const option = document.createElement("option");
    option.value = String(font.id);
    option.textContent = font.name;
    option.selected = String(font.id) === String(current);
    select.appendChild(option);
  }

  row.append(name, select);

  return row;
}

/**
 * Repaint the preview from the draft colours.
 *
 * Written as inline custom properties rather than by rebuilding the injected
 * stylesheet: the theme being edited may not exist yet, and this has to follow
 * every keystroke.
 */
function updatePreview() {
  for (const [role, value] of Object.entries(draftColours)) {
    el.preview.style.setProperty(`--st-${role}`, value);
  }
}

async function handleSave() {
  const name = el.modalName.value.trim();

  if (!name) {
    el.modalName.classList.add("is-invalid");
    return;
  }
  el.modalName.classList.remove("is-invalid");

  const payload = { name, colors: { ...draftColours } };

  for (const select of el.fontRoles.querySelectorAll("select")) {
    const field = `font_${select.dataset.fontRole.replace(/-/g, "_")}`;
    payload[field] = select.value ? Number(select.value) : null;
  }

  try {
    if (themeBeingEdited) {
      await genericFetch(themeUrl(themeBeingEdited.id), "PATCH", payload);
    } else {
      await genericFetch(themesUrl, "POST", payload);
    }

    modals.theme.hide();
    showToast(
      themeBeingEdited ? gettext("Theme updated") : gettext("Theme created"),
      "Success",
    );
    await loadThemes();
  } catch (err) {
    showToast(
      gettext("Failed to save theme: ") +
        (err.message || err.detail || JSON.stringify(err)),
      "Error",
    );
  }
}

// ---------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------

function openDeleteModal(theme) {
  deleteId = theme.id;
  el.deleteName.textContent = theme.name;
  modals.delete.show();
}

async function handleDelete() {
  try {
    await genericFetch(themeUrl(deleteId), "DELETE");

    modals.delete.hide();
    showToast(gettext("Theme deleted"), "Success");
    await loadThemes();
  } catch (err) {
    showToast(
      gettext("Failed to delete theme: ") + (err.detail || err.message),
      "Error",
    );
  } finally {
    deleteId = null;
  }
}

// ---------------------------------------------------------------------------
// Which themes may be used
// ---------------------------------------------------------------------------

function renderModeForm() {
  el.defaultSelect.replaceChildren();

  const none = document.createElement("option");
  none.value = "";
  none.textContent = gettext("First theme in the list");
  el.defaultSelect.appendChild(none);

  for (const theme of themes) {
    const option = document.createElement("option");
    option.value = String(theme.id);
    option.textContent = theme.name;
    option.selected = String(theme.id) === String(defaultThemeId);
    el.defaultSelect.appendChild(option);
  }

  const radio = el.modeForm.querySelector(`[value="${mode}"]`);
  if (radio) radio.checked = true;

  // Offering "only your own themes" with none defined would be a way to leave
  // every slide with nothing to fall back to, so it stays disabled until there
  // is at least one.
  const onlyRadio = document.getElementById("theme-mode-only");
  onlyRadio.disabled = themes.length === 0;

  hide(el.modeLoading);
  el.modeForm.classList.remove("d-none");
}

async function handleModeChange() {
  const selected = el.modeForm.querySelector('[name="theme-mode"]:checked');
  const payload = {
    mode: selected?.value ?? "additive",
    default_theme_id: el.defaultSelect.value
      ? Number(el.defaultSelect.value)
      : null,
  };

  try {
    const saved = await genericFetch(themesUrl, "PATCH", payload);

    mode = saved?.mode ?? payload.mode;
    defaultThemeId = saved?.default_theme_id ?? null;
    showToast(gettext("Theme settings saved"), "Success");
  } catch (err) {
    if (err.status === 403) {
      show(el.adminRequired);
    } else {
      showToast(
        gettext("Failed to save theme settings: ") +
          (err.detail || err.message),
        "Error",
      );
    }
    await loadThemes();
  }
}

// ---------------------------------------------------------------------------

function show(element) {
  element?.classList.remove("d-none");
}

function hide(element) {
  element?.classList.add("d-none");
}
