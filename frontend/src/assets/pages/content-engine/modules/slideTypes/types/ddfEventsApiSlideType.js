import { gettext } from "../../../../../utils/locales.js";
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

/**
 * Set the plural and singular URL params from a resolved list, falling back
 * to the raw legacy singular value when the list is empty.
 *
 * @param {Object} params      Mutable params object built for generateSlideUrl.
 * @param {string} pluralKey   e.g. "libraries"
 * @param {string} singularKey e.g. "library"
 * @param {Array}  list        Resolved list (from _normalizeConfigList).
 * @param {string} legacyValue The raw config.[singularKey] fallback.
 */
function _applyListParams(params, pluralKey, singularKey, list, legacyValue) {
  if (list.length > 0) {
    // An array becomes one parameter per entry, so entries containing a comma
    // (branch names do) survive the round trip.
    params[pluralKey] = list;
    params[singularKey] = list[0];
  } else if (legacyValue) {
    params[singularKey] = legacyValue;
  }
}

/**
 * Append eventIds to params when in manual mode and IDs are available.
 *
 * @param {Object}   params
 * @param {string}   selectionMode
 * @param {string[]} selectedEventIds
 */
function _applyManualEventIds(params, selectionMode, selectedEventIds) {
  if (selectionMode === "manual" && selectedEventIds.length > 0) {
    params.eventIds = selectedEventIds.join(",");
  }
}

/**
 * Build the display-specific slide params on top of the common base.
 *
 * @param {Object} commonParams  Result of _buildCommonSlideParams.
 * @param {Object} config        Raw slide config.
 * @returns {Object}
 */
function _buildApiSlideParams(commonParams, config) {
  return {
    ...commonParams,
    slideDuration: config.slideDuration || "",
    layout: config.layout || "vertical",
    showTitle: config.showTitle === false ? "false" : "true",
    showSubtitle: config.showSubtitle ? "true" : "false",
    showDescription: config.showDescription ? "true" : "false",
    showQr: config.showQr === false ? "false" : "true",
    showDateTime: config.showDateTime === false ? "false" : "true",
    showLocation: config.showLocation === false ? "false" : "true",
  };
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
      ...this._getCommonConfigDefaults(config),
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

    this.updateLayoutVisuals();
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
  },

  extractFormData() {
    const getSelectedRadio = (name) =>
      document.querySelector(`input[name="${name}"]:checked`)?.value ||
      "vertical";

    const common = this._extractCommonFormData();

    return {
      ...common,
      slideDuration: document.getElementById("slideDurationInput")?.value || "",
      layout: getSelectedRadio("layout"),
      showTitle: getElementChecked("title"),
      showSubtitle: getElementChecked("subtitle"),
      showDateTime: getElementChecked("dateTime"),
      showDescription: getElementChecked("description"),
      showQr: getElementChecked("qrCode"),
      showLocation: getElementChecked("location"),
      showPrice: getElementChecked("price"),
    };
  },

  async generateSlide(config) {
    const libraries = _normalizeConfigList(config.libraries, config.library);
    const categories = _normalizeConfigList(config.categories, config.category);

    const selectionMode =
      config.selectionMode === "manual" ? "manual" : "automatic";
    const selectedEventIds = this._getValidSelectedEventIds(config);

    const params = _buildApiSlideParams(
      this._buildCommonSlideParams(config, selectionMode),
      config,
    );

    _applyListParams(params, "libraries", "library", libraries, config.library);

    // Passed as an array so generateSlideUrl emits one parameter per venue;
    // venue names frequently contain a comma.
    const locations = Array.isArray(config.locations) ? config.locations : [];
    if (locations.length > 0) {
      params.locations = locations;
    }

    _applyListParams(
      params,
      "categories",
      "category",
      categories,
      config.category,
    );
    _applyManualEventIds(params, selectionMode, selectedEventIds);

    return generateSlideUrl("/slide-types/ddf-events", params, "DDF Events");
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
