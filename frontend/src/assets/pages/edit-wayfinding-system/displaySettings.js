/**
 * Display settings and languages (WAYFINDING_SPEC.md §7.3, §7.7).
 */
import { displayMediaModal } from "../content-engine/modules/modals/mediaModalLazy.js";
import { gettext } from "../../utils/locales.js";
import { LANGUAGE_NAMES } from "../../utils/wayfinding/i18n.js";
import {
  DEFAULT_THEME_COLORS,
  contrastRatio,
  meetsAA,
} from "../../utils/wayfinding/theme.js";
import { documentUrl, loadCustomColors, loadCustomFonts } from "./api.js";
import { openDialog } from "./dialog.js";
import { addMenu } from "./menus.js";
import { addPoiSection } from "./places.js";
import { edit, state } from "./state.js";
import { registerModule } from "./toolRegistry.js";
import { addIssueProvider } from "./validation.js";
import {
  button,
  checkbox,
  element,
  field,
  numberInput,
  selectInput,
  textArea,
  textInput,
} from "./ui.js";

let customColors = [];
let customFonts = [];

export const getCustomColors = () => customColors;
export const getCustomFonts = () => customFonts;
// The display view registers a live preview here once it exists.
const previewHooks = [];
export function addSettingsPreview(render) {
  previewHooks.push(render);
}

function setSetting(key, value, merge = true) {
  edit(
    (system) => {
      system.display_settings = { ...system.display_settings, [key]: value };
    },
    merge ? { merge: `display-${key}` } : {},
  );
}

function setColor(role, value) {
  edit((system) => {
    const settings = system.display_settings;
    system.display_settings = {
      ...settings,
      colors: {
        ...settings.colors,
        [role]: value === "" ? null : Number(value),
      },
    };
  });
}

/** The hex value a role resolves to (custom colour or built-in default). */
function roleHex(role) {
  const id = state.system.display_settings?.colors?.[role];
  return (
    customColors.find((c) => c.id === id)?.hex_value ||
    DEFAULT_THEME_COLORS[role]
  );
}

const ROLE_LABELS = () => ({
  primary: gettext("Primary (You are here, route, buttons)"),
  accent: gettext("Accent (selected place, highlights)"),
  background: gettext("Panel background"),
  text: gettext("Panel text"),
});

export function openDisplaySettings() {
  openDialog({
    id: "wfDisplaySettingsModal",
    title: gettext("Display settings"),
    iconName: "palette",
    size: "modal-xl",
    render(body, dialog) {
      const settings = state.system.display_settings;
      const layout = element("div", "row g-4");
      const form = element("div", "col-lg-5");
      const preview = element("div", "col-lg-7");
      layout.append(form, preview);
      body.appendChild(layout);

      form.appendChild(
        field(
          gettext("Title"),
          textInput(settings.title, (value) => setSetting("title", value), {
            maxLength: 100,
            placeholder: gettext("Find your way"),
          }),
        ),
      );

      const logo = element("div", "d-flex align-items-center gap-2");
      if (state.system.logo_url) {
        const image = element("img", "wf-logo-preview");
        image.src = state.system.logo_url;
        image.alt = "";
        logo.appendChild(image);
      }
      logo.appendChild(
        button(
          state.system.logo ? gettext("Change") : gettext("Choose"),
          "image",
          () =>
            displayMediaModal(
              1,
              async (documentId) => {
                const url = await documentUrl(documentId);
                edit((system) => {
                  system.logo = Number(documentId);
                  system.logo_url = url;
                });
                dialog.refresh();
              },
              { file_types: ["png", "jpeg", "jpg", "svg", "webp"] },
              gettext("Logo"),
            ),
        ),
      );
      if (state.system.logo) {
        logo.appendChild(
          button("", "close", () => {
            edit((system) => {
              system.logo = null;
              system.logo_url = null;
            });
            dialog.refresh();
          }),
        );
      }
      form.appendChild(field(gettext("Logo"), logo));

      form.appendChild(
        field(
          gettext("Panel position on landscape screens"),
          selectInput(
            [
              ["left", gettext("Left")],
              ["right", gettext("Right")],
            ],
            settings.panel_side,
            (value) => {
              setSetting("panel_side", value, false);
              dialog.refresh();
            },
          ),
        ),
      );

      const dim = element("input", "form-range");
      dim.type = "range";
      dim.min = 0;
      dim.max = 0.6;
      dim.step = 0.05;
      dim.value = settings.map_dim;
      dim.addEventListener("input", () =>
        setSetting("map_dim", Number(dim.value)),
      );
      dim.addEventListener("change", () => dialog.refresh());
      form.appendChild(
        field(
          gettext("Dim the map image"),
          dim,
          gettext("A slightly dimmed map makes pins and routes stand out."),
        ),
      );

      const colorOptions = [
        ["", gettext("Default")],
        ...customColors.map((c) => [c.id, `${c.name} (${c.hex_value})`]),
      ];
      for (const [role, label] of Object.entries(ROLE_LABELS())) {
        const select = selectInput(
          colorOptions,
          settings.colors?.[role] ?? "",
          (value) => {
            setColor(role, value);
            dialog.refresh();
          },
        );
        const swatch = element("span", "wf-swatch");
        swatch.style.background = roleHex(role);
        const row = element("div", "d-flex gap-2 align-items-center");
        row.append(swatch, select);
        form.appendChild(field(label, row));
      }
      if (!meetsAA(roleHex("text"), roleHex("background"))) {
        form.appendChild(
          element(
            "div",
            "alert alert-warning small py-2",
            gettext(
              "The panel text is hard to read on its background (contrast %(ratio)s:1, at least 4.5:1 is recommended).",
            ).replace(
              "%(ratio)s",
              contrastRatio(roleHex("text"), roleHex("background")).toFixed(1),
            ),
          ),
        );
      }
      if (!customColors.length) {
        form.appendChild(
          element(
            "div",
            "form-text mb-2",
            gettext(
              "Add custom colours under Fonts & Colour Scheme to use your own colours.",
            ),
          ),
        );
      }

      form.appendChild(
        field(
          gettext("Font"),
          selectInput(
            [
              ["", gettext("Default font")],
              ...customFonts.map((f) => [f.family, f.name]),
            ],
            settings.font,
            (value) => setSetting("font", value, false),
          ),
        ),
      );
      form.appendChild(
        field(
          gettext("Reset after (seconds without touch)"),
          numberInput(
            settings.idle_timeout,
            (value) =>
              setSetting(
                "idle_timeout",
                Math.min(120, Math.max(15, Math.round(value))),
              ),
            { min: 15, max: 120 },
          ),
          gettext(
            "15 to 120 seconds. Busy places want less, places where people read more want more.",
          ),
        ),
      );

      if (previewHooks.length) {
        for (const hook of previewHooks) hook(preview, dialog);
      } else {
        preview.appendChild(
          element("p", "text-muted small", gettext("Preview")),
        );
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Languages
// ---------------------------------------------------------------------------

const otherLanguages = () =>
  state.system.languages.filter(
    (language) => language !== state.system.default_language,
  );

function translatedCount(list, language, fieldName = "name") {
  return list.filter((item) => item.translations?.[language]?.[fieldName])
    .length;
}

export function openLanguages() {
  openDialog({
    id: "wfLanguagesModal",
    title: gettext("Languages"),
    iconName: "translate",
    render(body, dialog) {
      const system = state.system;
      body.appendChild(
        element(
          "p",
          "text-muted small",
          gettext(
            "Visitors can switch the display between the enabled languages. Place names and descriptions can be translated; anything not translated is shown in the default language.",
          ),
        ),
      );
      body.appendChild(
        element("div", "form-label", gettext("Enabled languages")),
      );
      for (const language of system.supported_languages ||
        Object.keys(LANGUAGE_NAMES)) {
        const box = checkbox(
          LANGUAGE_NAMES[language] || language,
          system.languages.includes(language),
          (checked) => {
            edit((draft) => {
              const set = new Set(draft.languages);
              if (checked) set.add(language);
              else set.delete(language);
              set.add(draft.default_language);
              draft.languages = [...set];
            });
            dialog.refresh();
          },
        );
        if (language === system.default_language)
          box.querySelector("input").disabled = true;
        body.appendChild(box);
      }
      body.appendChild(
        field(
          gettext("Default language"),
          selectInput(
            system.languages.map((language) => [
              language,
              LANGUAGE_NAMES[language] || language,
            ]),
            system.default_language,
            (value) => {
              edit((draft) => (draft.default_language = value));
              dialog.refresh();
            },
          ),
          gettext(
            "Place names, descriptions and categories are entered in this language.",
          ),
        ),
      );
      if (otherLanguages().length) {
        body.appendChild(
          element("div", "form-label mt-3", gettext("Translated")),
        );
        for (const language of otherLanguages()) {
          body.appendChild(
            element(
              "div",
              "small",
              gettext(
                "%(language)s: %(places)s / %(total)s places, %(categories)s / %(categoryTotal)s categories",
              )
                .replace("%(language)s", LANGUAGE_NAMES[language] || language)
                .replace("%(places)s", translatedCount(system.pois, language))
                .replace("%(total)s", system.pois.length)
                .replace(
                  "%(categories)s",
                  translatedCount(system.categories, language),
                )
                .replace("%(categoryTotal)s", system.categories.length),
            ),
          );
        }
      }
    },
  });
}

addIssueProvider(() =>
  otherLanguages()
    .map((language) => {
      const missing =
        state.system.pois.length - translatedCount(state.system.pois, language);
      if (!missing) return null;
      return {
        severity: "info",
        message: gettext(
          "%(language)s: %(translated)s / %(total)s places translated.",
        )
          .replace("%(language)s", LANGUAGE_NAMES[language] || language)
          .replace("%(translated)s", state.system.pois.length - missing)
          .replace("%(total)s", state.system.pois.length),
        target: null,
        map: null,
      };
    })
    .filter(Boolean),
);

// The translations of a place, one block per enabled language.
addPoiSection((container, poi) => {
  const languages = otherLanguages();
  if (!languages.length) return;
  const details = element("details", "wf-translations");
  details.appendChild(
    element("summary", "form-label", gettext("Translations")),
  );
  const set = (language, fieldName, value) =>
    edit(
      (system) => {
        const target = system.pois.find((p) => p.id === poi.id);
        target.translations = {
          ...target.translations,
          [language]: {
            ...target.translations?.[language],
            [fieldName]: value,
          },
        };
      },
      { merge: `poi-${poi.id}-${language}-${fieldName}` },
    );
  for (const language of languages) {
    const texts = poi.translations?.[language] || {};
    details.appendChild(
      element(
        "div",
        "fw-semibold small mt-2",
        LANGUAGE_NAMES[language] || language,
      ),
    );
    details.appendChild(
      field(
        gettext("Name"),
        textInput(texts.name, (v) => set(language, "name", v), {
          placeholder: poi.name,
        }),
      ),
    );
    details.appendChild(
      field(
        gettext("Short description"),
        textArea(texts.description, (v) => set(language, "description", v), {
          maxLength: 200,
          rows: 2,
        }),
      ),
    );
    details.appendChild(
      field(
        gettext("Note"),
        textInput(texts.opening_hours_note, (v) =>
          set(language, "opening_hours_note", v),
        ),
      ),
    );
    details.appendChild(
      field(
        gettext("Search keywords"),
        textInput(texts.keywords, (v) => set(language, "keywords", v), {
          maxLength: 500,
        }),
      ),
    );
  }
  container.appendChild(details);
});

registerModule({
  async init() {
    addMenu({
      label: gettext("Languages"),
      iconName: "translate",
      onClick: openLanguages,
      order: 40,
    });
    addMenu({
      label: gettext("Display settings"),
      iconName: "palette",
      onClick: openDisplaySettings,
      order: 50,
    });
    try {
      [customColors, customFonts] = await Promise.all([
        loadCustomColors(),
        loadCustomFonts(),
      ]);
    } catch {
      customColors = [];
      customFonts = [];
    }
  },
});
