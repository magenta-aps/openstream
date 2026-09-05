import { gettext } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
  getElementValue,
} from "../slideTypeUtils.js";
import { ddfEventsMarqueeSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import { DDFEventsSharedMixin } from "./ddfEventsShared.js";

export const DDFEventsRolling = {
  name: gettext("DDF Events API (Scrolling list)"),
  description:
    "Displays events from the Danish Digital Library, but in a marquee format",
  categoryId: 1,

  ...getDefaultSlideSettings(),
  ...DDFEventsSharedMixin,

  getDefaultConfig(existingConfig = {}) {
    const config = existingConfig || {};
    const normalizedLibraries = Array.isArray(config.libraries)
      ? config.libraries
      : [];
    const normalizedCategories = Array.isArray(config.categories)
      ? config.categories
      : [];

    return {
      kommune: config.kommune || "",
      libraries: normalizedLibraries,
      locations: Array.isArray(config.locations) ? config.locations : [],
      categories: normalizedCategories,
      days: config.days || "",
      scrollSpeed: config.scrollSpeed || "",
      showLocation: config.showLocation !== false,
      ...this._getCommonConfigDefaults(config),
      theme: config.theme || "dark",
    };
  },

  async generateForm(existingConfig = null) {
    return this._generateDdfForm(existingConfig, {
      templatePath: "/slide-types/ddf-events-marquee-form",
      formTitle: "DDF Events Marquee Form",
      label: "DDF Events Rolling",
    });
  },

  populateFormData(config) {
    const selectionMode = config.selectionMode || "automatic";
    this._populateCommonFormData(config);

    this.setElementValue("scroll-speed-input", config.scrollSpeed);

    const scrollSpeedDisplayEl = document.getElementById(
      "scroll-speed-display",
    );
    if (scrollSpeedDisplayEl)
      scrollSpeedDisplayEl.textContent = config.scrollSpeed;

    this.setElementValue("themeSelect", config.theme);

    const checkboxMapping = {
      location: config.showLocation,
      price: config.showPrice,
      showFreeEvents: config.showFreeEvents,
      showPaidEvents: config.showPaidEvents,
    };

    const checkboxMappingsArray = Object.entries(checkboxMapping);

    const contentAllSelector = /** @type {HTMLInputElement} */ (
      document.getElementById("content-select-all")
    );
    if (contentAllSelector) {
      if (checkboxMappingsArray.every(([, checked]) => checked)) {
        contentAllSelector.checked = true;
      } else if (checkboxMappingsArray.some(([, checked]) => checked)) {
        contentAllSelector.indeterminate = true;
      }
    }

    checkboxMappingsArray.forEach(([id, checked]) => {
      this.setElementChecked(`#${id}`, checked);
    });

    this._populateSelectionModeControls(selectionMode);
  },

  syncContentSelectAllState() {
    this.syncSelectAllState({
      selectAllId: "content-select-all",
      checkboxSelector: '#content-checkbox-container input[type="checkbox"]',
    });
  },

  setupFormEventListeners() {
    const signal = this._initFormEventListeners();
    if (!signal) return;

    document.getElementById("content-checkbox-container")?.addEventListener(
      "change",
      (event) => {
        if (
          event?.target instanceof HTMLInputElement &&
          event.target.type === "checkbox"
        ) {
          if (event.target.dataset.selectAll === "true") return;
          this.syncContentSelectAllState();
          this.schedulePreviewRefresh(100);
        }
      },
      { signal },
    );

    document.getElementById("content-select-all")?.addEventListener(
      "change",
      (event) => {
        const target = event?.target;
        if (!(target instanceof HTMLInputElement)) return;
        this.applySelectAll({
          selectAllId: "content-select-all",
          checkboxSelector:
            '#content-checkbox-container input[type="checkbox"]',
          checked: target.checked,
        });
        this.syncContentSelectAllState();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );

    document.getElementById("scroll-speed-input")?.addEventListener(
      "input",
      (event) => {
        const scrollSpeedDisplayEl = document.getElementById(
          "scroll-speed-display",
        );
        if (scrollSpeedDisplayEl) {
          scrollSpeedDisplayEl.textContent = event.target.value;
        }
      },
      { signal },
    );
  },

  extractFormData() {
    const common = this._extractCommonFormData();

    return {
      ...common,
      scrollSpeed: getElementValue("scroll-speed-input"),
      showLocation: getElementChecked("location"),
      showPrice: getElementChecked("price"),
      theme: getElementValue("themeSelect") || "dark",
    };
  },

  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/ddf-events-marquee",
      this._encodeSlideParams(ddfEventsMarqueeSpec, config),
      "DDF Events Rolling",
    );
  },

  // Attach the manual-selection checkbox wrapped in a clickable label
  _attachManualSelectionControls(item, checkbox, checkboxId) {
    item.classList.add("list-group-item-action");

    const label = document.createElement("label");
    label.htmlFor = checkboxId;
    label.className = "d-flex align-items-start gap-2 w-100 mb-0";

    const contentTarget = this._appendManualSelectionLayout(label, checkbox);
    item.appendChild(label);

    return contentTarget;
  },

  generateSlideData() {
    return this._buildCommonSlideData(
      "Det Digitale Folkebibliotek Events API (Rolling)",
    );
  },
};
