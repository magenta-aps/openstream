import { gettext } from "../../../../../utils/locales.js";
import { ddfEventsApiSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
} from "../slideTypeUtils.js";
import { DDFEventsSharedMixin } from "./ddfEventsShared.js";

/**
 * Coerce a config value to an array. If `plural` is already an array, return
 * it. Otherwise wrap the truthy `singular` value in a single-element array,
 * or return an empty array.
 *
 * @param {unknown} plural  e.g. config.libraries
 * @param {unknown} singular e.g. config.library (legacy single-value field)
 * @returns {Array}
 */
function _normalizeConfigList(plural, singular) {
  if (Array.isArray(plural)) return plural;
  return singular ? [singular] : [];
}

export const DDFEventsApiSlideType = {
  name: gettext("DDF Events API"),
  description: "Display events from the Danish Digital Library",
  categoryId: 1,

  ...getDefaultSlideSettings(),
  ...DDFEventsSharedMixin,

  getDefaultConfig(existingConfig = {}) {
    const config = existingConfig || {};
    const legacyLibrary = config.library ? [config.library] : [];
    const normalizedLibraries = Array.isArray(config.libraries)
      ? config.libraries
      : legacyLibrary;
    const legacyCategory = config.category ? [config.category] : [];
    const normalizedCategories = Array.isArray(config.categories)
      ? config.categories
      : legacyCategory;

    return {
      kommune: config.kommune || "",
      libraries: normalizedLibraries,
      library: normalizedLibraries[0] || config.library || "",
      locations: Array.isArray(config.locations) ? config.locations : [],
      categories: normalizedCategories,
      category: normalizedCategories[0] || config.category || "",
      days: config.days || "",
      slideDuration: config.slideDuration || "",
      layout: config.layout || "vertical",
      showTitle: config.showTitle !== false,
      showSubtitle: config.showSubtitle || false,
      showDateTime: config.showDateTime !== false,
      showDescription: config.showDescription || false,
      showQr: config.showQr !== false,
      showLocation: config.showLocation !== false,
      titleMaxLines:
        config.titleMaxLines || ddfEventsApiSpec.titleMaxLines.default,
      descriptionMaxLines:
        config.descriptionMaxLines ||
        ddfEventsApiSpec.descriptionMaxLines.default,
      ...this._getCommonConfigDefaults(config, ddfEventsApiSpec),
    };
  },

  async generateForm(existingConfig = null) {
    return this._generateDdfForm(existingConfig, {
      templatePath: "/slide-types/ddf-events-form",
      formTitle: "DDF Events Form",
      label: "DDF Events",
    });
  },

  populateFormData(config) {
    const selectionMode = config.selectionMode || "automatic";
    this._populateCommonFormData(config);

    this.setElementValue("slideDurationInput", config.slideDuration);
    this.setElementValue("titleMaxLinesInput", config.titleMaxLines);
    this.setElementValue(
      "descriptionMaxLinesInput",
      config.descriptionMaxLines,
    );
    this._populateCommonAppearance(config, ddfEventsApiSpec);
    this.setElementChecked(
      `input[name="layout"][value="${config.layout}"]`,
      true,
    );

    const checkboxMapping = {
      title: config.showTitle,
      subtitle: config.showSubtitle,
      dateTime: config.showDateTime,
      description: config.showDescription,
      qrCode: config.showQr,
      location: config.showLocation,
      price: config.showPrice,
      showFreeEvents: config.showFreeEvents,
      showPaidEvents: config.showPaidEvents,
    };

    Object.entries(checkboxMapping).forEach(([id, checked]) => {
      this.setElementChecked(`#${id}`, checked);
    });

    this._populateSelectionModeControls(selectionMode);
  },

  setupFormEventListeners() {
    const signal = this._initFormEventListeners();
    if (!signal) return;

    document.querySelectorAll('input[name="layout"]').forEach((radio) => {
      radio.addEventListener("change", () => this.updateLayoutVisuals(), {
        signal,
      });
    });

    document
      .getElementById("description")
      ?.addEventListener("change", () => this.updateDescriptionLineLimit(), {
        signal,
      });

    this.updateLayoutVisuals();
    this.updateDescriptionLineLimit();
  },

  // The description's line limit does nothing while the description is hidden,
  // so it is disabled rather than left looking like it applies.
  updateDescriptionLineLimit() {
    const input = document.getElementById("descriptionMaxLinesInput");
    if (input) input.disabled = !getElementChecked("description");
  },

  updateLayoutVisuals() {
    const layoutRadios = document.querySelectorAll('input[name="layout"]');
    const visualRadios = document.querySelectorAll(
      'input[name="layout-visual"]',
    );
    layoutRadios.forEach((r, index) => {
      const card = r.closest("label").querySelector(".card");
      if (r.checked) {
        card.classList.add("bg-secondary-accent-lighter");
        if (visualRadios[index]) visualRadios[index].checked = true;
      } else {
        card.classList.remove("bg-secondary-accent-lighter");
        if (visualRadios[index]) visualRadios[index].checked = false;
      }
    });

    // Only the vertical layout reads the line limits.
    const vertical =
      document.querySelector('input[name="layout"]:checked')?.value !==
      "horizontal";
    document
      .querySelectorAll(".ddf-vertical-only")
      .forEach((field) => field.classList.toggle("d-none", !vertical));
  },

  extractFormData() {
    const getSelectedRadio = (name) =>
      document.querySelector(`input[name="${name}"]:checked`)?.value ||
      "vertical";

    const common = this._extractCommonFormData();

    return {
      ...common,
      slideDuration: document.getElementById("slideDurationInput")?.value || "",
      titleMaxLines: document.getElementById("titleMaxLinesInput")?.value || "",
      descriptionMaxLines:
        document.getElementById("descriptionMaxLinesInput")?.value || "",
      layout: getSelectedRadio("layout"),
      showTitle: getElementChecked("title"),
      showSubtitle: getElementChecked("subtitle"),
      showDateTime: getElementChecked("dateTime"),
      showDescription: getElementChecked("description"),
      showQr: getElementChecked("qrCode"),
      showLocation: getElementChecked("location"),
      showPrice: getElementChecked("price"),
      ...this._extractCommonAppearance(),
    };
  },

  generateSlide(config) {
    // The lists are resolved first so the legacy singular mirrors (`library`,
    // `category`) can be pinned to their first entry; the backend and slides
    // saved before the plural forms existed still read those.
    const libraries = _normalizeConfigList(config.libraries, config.library);
    const categories = _normalizeConfigList(config.categories, config.category);

    return generateSlideUrl(
      "/slide-types/ddf-events",
      this._encodeSlideParams(ddfEventsApiSpec, {
        ...config,
        libraries,
        categories,
        library: libraries[0] || config.library,
        category: categories[0] || config.category,
      }),
      "DDF Events",
    );
  },

  // Show event subtitles in the preview list (see shared renderPreviewEvents)
  _previewShowsSubtitle: true,

  // Attach the manual-selection checkbox directly to the list item
  _attachManualSelectionControls(item, checkbox) {
    item.classList.add("d-flex", "align-items-start", "gap-2");
    return this._appendManualSelectionLayout(item, checkbox);
  },

  generateSlideData() {
    return this._buildCommonSlideData("Det Digitale Folkebibliotek Events API");
  },
};
