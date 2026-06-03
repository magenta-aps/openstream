// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { gettext } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
} from "../slideTypeUtils.js";
import { DDFEventsSharedMixin } from "./ddfEventsShared.js";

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
    const libraries = Array.isArray(config.libraries)
      ? config.libraries
      : config.library
        ? [config.library]
        : [];
    const categories = Array.isArray(config.categories)
      ? config.categories
      : config.category
        ? [config.category]
        : [];

    const selectionMode =
      config.selectionMode === "manual" ? "manual" : "automatic";
    const selectedEventIds = this._getValidSelectedEventIds(config);

    const params = {
      ...this._buildCommonSlideParams(config, selectionMode),
      slideDuration: config.slideDuration || "",
      layout: config.layout || "vertical",
      showTitle: config.showTitle === false ? "false" : "true",
      showSubtitle: config.showSubtitle ? "true" : "false",
      showDescription: config.showDescription ? "true" : "false",
      showQr: config.showQr === false ? "false" : "true",
      showDateTime: config.showDateTime === false ? "false" : "true",
      showLocation: config.showLocation === false ? "false" : "true",
    };

    if (libraries.length > 0) {
      params.libraries = libraries.join(",");
      params.library = libraries[0];
    } else if (config.library) {
      params.library = config.library;
    }

    if (categories.length > 0) {
      params.categories = categories.join(",");
      params.category = categories[0];
    } else if (config.category) {
      params.category = config.category;
    }

    if (selectionMode === "manual" && selectedEventIds.length > 0) {
      params.eventIds = selectedEventIds.join(",");
    }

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
