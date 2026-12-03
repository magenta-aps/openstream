import { BASE_URL } from "../../../../../utils/constants";
import { gettext } from "../../../../../utils/locales";
import {
  escapeHTML,
  SKIP_SEPARATOR,
  splitSkipValuesStrict,
} from "../../../../../utils/utils";
import { encodeParams } from "../../../../../slide-types/shared/paramSpec.js";
import { ddfOpeningHoursSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import { migrateTextSize } from "../../../../../slide-types/shared/slideTheme.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "./appearanceControls.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils";
import { buildDdfAuthHeaders } from "./ddfEventsShared";
import { getDefaultDdfKommune } from "../../../../../utils/ddfSettings.js";

/**
 * @typedef {Object} DomCtx
 * @property {HTMLSelectElement} DomCtx.municipalitySelectEl
 * @property {HTMLSelectElement} DomCtx.librarySelectEl
 * @property {HTMLInputElement} DomCtx.daysInputEl
 */

/**
 * @description
 * Helper function for getting elements
 * @param {string} elementID
 */
function getElementByID(elementID) {
  const element = document.getElementById(elementID);
  if (!element) {
    console.error(`Could not find element with id: ${elementID}`);
    return;
  }

  return element;
}

/**
 * @description
 * Initiates the dom context, an object which retrieval of the relevant dom elements.
 * If an element is used often it should be added to the dom context so as to avoid too many querySelectors
 * @returns {DomCtx & {resetCtx: () => void}}
 */
function initDomCtx() {
  /** @type {DomCtx} */
  const ctxPrimitive = {
    librarySelectEl: null,
    municipalitySelectEl: null,
    daysInputEl: null,
  };

  return {
    get municipalitySelectEl() {
      if (!ctxPrimitive.municipalitySelectEl) {
        const munincipalitySelectEl = getElementByID(
          "ddf-opening-hours-kommune-select",
        );
        if (!(munincipalitySelectEl instanceof HTMLSelectElement)) {
          console.error(
            "Could not find munincipality select element, or is not a select element",
          );
          return undefined;
        }

        ctxPrimitive.municipalitySelectEl = munincipalitySelectEl;
      }
      return ctxPrimitive.municipalitySelectEl;
    },

    get librarySelectEl() {
      if (!ctxPrimitive.librarySelectEl) {
        const librarySelectEl = getElementByID(
          "ddf-opening-hours-library-select",
        );
        if (!(librarySelectEl instanceof HTMLSelectElement)) {
          console.error(
            "Could not find library select element, or is not a select element",
          );
          return undefined;
        }

        ctxPrimitive.librarySelectEl = librarySelectEl;
      }

      return ctxPrimitive.librarySelectEl;
    },
    get daysInputEl() {
      if (!ctxPrimitive.daysInputEl) {
        const daysInputEl = getElementByID(
          "ddf-opening-hours-nr-of-days-input",
        );
        if (!(daysInputEl instanceof HTMLInputElement)) {
          console.error(
            "Could not find days input element, or is not a input element",
          );
          return undefined;
        }

        ctxPrimitive.daysInputEl = daysInputEl;
      }

      return ctxPrimitive.daysInputEl;
    },
    resetCtx() {
      ctxPrimitive.municipalitySelectEl = null;
      ctxPrimitive.librarySelectEl = null;
      ctxPrimitive.daysInputEl = null;
    },
  };
}

/**
 * @typedef {Object} MunicipalityLibrary
 * @property {string} MunicipalityLibrary.name - A normalized name used for identification
 * @property {string} MunicipalityLibrary.label - A display name
 * @property {number} MunicipalityLibrary.branch_id - The branch id for the library within that municipality
 * @property {boolean} MunicipalityLibrary.isSelected
 */

/** @typedef {{ base_url: string, libraries: Array<MunicipalityLibrary>}} MunicipalityData */

/**
 * @typedef {Object} MunicipalitiesData
 * @property {string} MunicipalityData.opening_hours_path
 * @property {Record<string, MunicipalityData>} MunicipalityData.kommuner
 */

/**
 * @typedef {Object} CurrentData
 * @property {string} CurrentData.selectedMunicipality
 * @property {string} CurrentData.baseURL
 * @property {MunicipalityLibrary} CurrentData.selectedLibrary
 * @property {number} CurrentData.branchID
 * @property {string} CurrentData.days
 * @property {string} CurrentData.skipped_category_title
 */

/**
 * @typedef {Object} EventListeners
 * @property {(event: Event) => void} EventListeners.updateLibrarySelection
 * @property {(event: Event) => void} EventListeners.setSelectedLibrary
 * @property {(event: Event) => void} EventListeners.setDays
 */

export const DDFOpeningHoursSlideType = {
  ...getDefaultSlideSettings(),

  _domCtx: initDomCtx(),
  /** @type {AbortController | null} */
  _controller: null,
  /** @type {MunicipalitiesData} */
  _municipalitiesData: null,

  /** @type {CurrentData} */
  _currentData: {
    selectedMunicipality: null,
    baseURL: null,
    selectedLibrary: null,
    branchID: null,
    days: null,
    skipped_category_title: null,
  },
  name: gettext("DDF Opening Hours"),
  description: "Display opening hours from the Danish Digital Library",
  categoryId: 1,

  // SlideTypeRegistry required functions

  /**
   * @param {FormConfig} [existingConfig=null]
   */
  generateForm(existingConfig = null) {
    return loadFormTemplateWithCallback(
      "/slide-types/ddf-opening-hours-form",
      "DDF opening hours",
      async () => {
        this._domCtx.resetCtx();
        await this.initDDFOpeningHoursWidget(existingConfig);
        this.initEventListeners();
      },
    );
  },

  /**
   * @typedef {Object} FormConfig
   * @property {string} FormConfig.selectedMunicipality
   * @property {string} FormConfig.baseURL
   * @property {string} FormConfig.libraryName
   * @property {number} FormConfig.branchID
   * @property {string} FormConfig.days
   * @property {string} FormConfig.skipped_category_title
   */

  /**
   *
   * @returns {FormConfig}
   */
  extractFormData() {
    return {
      selectedMunicipality: this._currentData.selectedMunicipality,
      baseURL: this._currentData.baseURL,
      libraryName: this._currentData.selectedLibrary.name,
      branchID: this._currentData.selectedLibrary.branch_id,
      days: Number(this._currentData.days) <= 0 ? "1" : this._currentData.days,
      skipped_category_title: this._currentData.skipped_category_title || "",
      ...extractAppearanceConfig(),
    };
  },

  /**
   * @param {FormConfig} config
   */
  generateSlide(config) {
    // encodeParams sends only what the spec declares, so the form-only keys
    // (selectedMunicipality, libraryName) stay out of the slide URL.
    return generateSlideUrl(
      "/slide-types/ddf-opening-hours",
      encodeParams(ddfOpeningHoursSpec, {
        ...migrateLegacyConfig(config),
        skipped_category_title: splitSkipValuesStrict(
          config.skipped_category_title,
        ),
      }),
      "DDF opening hours",
    );
  },

  generateSlideData() {
    const defaults = getDefaultSlideSettings();

    return {
      ...defaults,
      gridHeight: 500,
      gridWidth: 1000,
      integrationName: "Det Digitale Folkebibliotek åbningstider API",
    };
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
  },

  // Component functions

  /**
   * @param {FormConfig} [existingConfig=null]
   */
  async initDDFOpeningHoursWidget(existingConfig = null) {
    await this.fetchLibrariesData();
    if (!this._municipalitiesData) return;

    // municipality init
    const municipalitySelectEl = this._domCtx.municipalitySelectEl;

    const emptyOption = new Option(gettext("Select municipality"), "");
    municipalitySelectEl.options.add(emptyOption);

    Object.keys(this._municipalitiesData.kommuner).forEach((key) => {
      const option = new Option(key, key);
      municipalitySelectEl.options.add(option);
    });

    // days init
    const daysInputEl = this._domCtx.daysInputEl;
    this._currentData.days = daysInputEl.value;

    this.ensureSkippedCategoryInput("");
    populateAppearanceControls(migrateLegacyConfig(existingConfig), {
      spec: ddfOpeningHoursSpec,
    });

    if (existingConfig) {
      this.useExistingConfig(existingConfig);
    } else {
      // A new slide starts on the organisation's default municipality.
      municipalitySelectEl.value = await getDefaultDdfKommune(
        this._municipalitiesData.kommuner,
      );
      this.updateLibrarySelection(municipalitySelectEl.value);
    }
  },

  /**
   * @description
   * Will use an existing config to set the values in the form
   * @param {FormConfig} existingConfig
   */
  useExistingConfig(existingConfig) {
    // set selected municipality
    const selectedMunicipality = existingConfig.selectedMunicipality;
    this._domCtx.municipalitySelectEl.value = selectedMunicipality;
    this._currentData.baseURL =
      this._municipalitiesData.kommuner[selectedMunicipality].base_url;

    // set selected library
    this._currentData.selectedLibrary = this._municipalitiesData.kommuner[
      selectedMunicipality
    ].libraries.find((library) => library.name === existingConfig.libraryName);

    this.updateLibrarySelection(selectedMunicipality);
    this._domCtx.librarySelectEl.value = this._currentData.selectedLibrary.name;

    // set selected days
    this._currentData.days = existingConfig.days;
    this._domCtx.daysInputEl.value = existingConfig.days;

    this.ensureSkippedCategoryInput(
      existingConfig.skipped_category_title || "",
    );
  },

  /**
   * @description
   * adds all event listeners and stores the references to be removed later
   */
  initEventListeners() {
    this._controller = new AbortController();
    const { signal } = this._controller;

    this._domCtx.municipalitySelectEl.addEventListener(
      "change",
      (event) => this.onMunicipalityChange(event),
      { signal },
    );
    this._domCtx.librarySelectEl.addEventListener(
      "change",
      (event) => this.onLibraryChange(event),
      { signal },
    );
    this._domCtx.daysInputEl.addEventListener(
      "change",
      (event) => this.onDaysChange(event),
      { signal },
    );
    this._setupSkippedCategoryListeners(signal);
  },

  /**
   * @param {string} libraryName
   */
  setSelectedLibrary(libraryName) {
    const selectedMunicipality =
      this._municipalitiesData.kommuner[this._currentData.selectedMunicipality];
    const selectedLibrary = selectedMunicipality.libraries.find(
      (library) => library.name === libraryName,
    );
    if (!selectedLibrary) {
      console.error("Could not find library when it was expected");
    }

    this._currentData.baseURL = selectedMunicipality.base_url;
    this._currentData.selectedLibrary = selectedLibrary;
    this._currentData.branchID = selectedLibrary.branch_id;
  },

  /**
   * @param {string} days
   */
  setDays(days) {
    this._currentData.days = days;
  },

  /**
   * @param {string} selectedMunincipality
   */
  updateLibrarySelection(selectedMunincipality) {
    if (!this._municipalitiesData || !this._municipalitiesData.kommuner) {
      console.error("Could not find kommune data");
      return;
    }

    const municipalityData =
      this._municipalitiesData.kommuner[selectedMunincipality];
    if (municipalityData) {
      this._currentData.selectedMunicipality = selectedMunincipality;
      this.displayLibraries(municipalityData);
    } else {
      this._currentData.selectedMunicipality = null;
      this._currentData.selectedLibrary = null;
      this.displayNoLibraries();
    }
  },

  /**
   * @description
   * Used to set the library section the default none selected state
   */
  displayNoLibraries() {
    const librarySelect = this._domCtx.librarySelectEl;

    librarySelect.innerHTML = "";

    const emptyOption = new Option(
      gettext("Select a municipality to load libraries."),
      "",
    );
    librarySelect.options.add(emptyOption);
  },

  /**
   * @description
   * Used to display libraries when a municipality is chosen
   * @param {MunicipalityData} municipalityData
   */
  displayLibraries(municipalityData) {
    const librarySelectEl = this._domCtx.librarySelectEl;

    // reset from previous state
    librarySelectEl.innerHTML = "";

    const emptyOption = new Option(
      gettext("Select a municipality to load libraries."),
      "",
    );
    librarySelectEl.options.add(emptyOption);

    municipalityData.libraries.forEach((library) => {
      const option = new Option(library.label, library.name);

      librarySelectEl.options.add(option);
    });
  },

  // event listener functions

  /**
   * @param {Event} event
   */
  onMunicipalityChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;

    this.updateLibrarySelection(target.value);
  },

  /**
   * @param {Event} event
   */
  onLibraryChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      console.error("expected target to be of type select");
      return;
    }

    // handle empty value option
    if (!target.value) {
      return;
    }

    this.setSelectedLibrary(target.value);
  },

  /**
   * @param {Event} event
   */
  onDaysChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      console.error("Expected input element");
      return;
    }

    this.setDays(target.value);
  },

  /**
   * @param {AbortSignal} signal
   */
  _setupSkippedCategoryListeners(signal) {
    const addBtn = document.getElementById("add-skipped-category-btn");
    const textField = document.getElementById(
      "skipped-category-title-input-field",
    );
    const hiddenInput = document.getElementById("skipped-category-title-input");
    const list = document.getElementById("skipped-category-title-list");

    if (!addBtn || !textField || !hiddenInput) return;

    const addHandler = () => {
      const val = textField.value.trim();
      if (!val) return;

      const items = splitSkipValuesStrict(hiddenInput.value);
      if (!items.includes(val)) {
        items.push(val);
        const joined = items.join(SKIP_SEPARATOR);
        hiddenInput.value = joined;
        this._currentData.skipped_category_title = joined;
        textField.value = "";
        this._renderSkippedCategoryList();
      }
    };

    addBtn.addEventListener("click", addHandler, { signal });
    textField.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addHandler();
        }
      },
      { signal },
    );

    if (list) {
      list.addEventListener(
        "click",
        (e) => {
          if (!e.target.classList.contains("remove-skipped-category")) return;
          const item = e.target.closest(".skipped-category-item");
          if (!item) return;

          const items = splitSkipValuesStrict(hiddenInput.value).filter(
            (i) => i !== item.dataset.value,
          );
          const joined = items.join(SKIP_SEPARATOR);
          hiddenInput.value = joined;
          this._currentData.skipped_category_title = joined;
          this._renderSkippedCategoryList();
        },
        { signal },
      );
    }
  },

  // Skipped categories

  _renderSkippedCategoryList() {
    const hiddenInput = document.getElementById("skipped-category-title-input");
    const list = document.getElementById("skipped-category-title-list");
    if (!hiddenInput || !list) return;

    const items = splitSkipValuesStrict(hiddenInput.value);
    list.innerHTML = items
      .map(
        (item) => `
          <div class="d-flex align-items-center mb-1 skipped-category-item" data-value="${escapeHTML(item)}">
            <span class="badge bg-secondary py-2">${escapeHTML(item)}</span>
            <button type="button" class="btn btn-sm btn-outline-danger remove-skipped-category" aria-label="Remove">&minus;</button>
          </div>
        `,
      )
      .join("");
  },

  /**
   * Ensures that the skipped category input and list are rendered, and if they already exist updates the value
   * @param {string} value - separator-joined list of category titles to skip
   */
  ensureSkippedCategoryInput(value) {
    const container = document.getElementById("skipped-category-container");
    const existingHidden = document.getElementById(
      "skipped-category-title-input",
    );

    if (existingHidden) {
      existingHidden.value = value || "";
      this._currentData.skipped_category_title = value || "";
      this._renderSkippedCategoryList();
      return;
    }

    if (!container) return;

    this._currentData.skipped_category_title = value || "";
    container.innerHTML = `
      <label class="form-label" for="skipped-category-title-input-field">${gettext("Hidden opening hours categories")}</label>
      <div class="col-12">
        <div class="d-flex gap-2 mb-2">
          <input type="text" class="form-control" id="skipped-category-title-input-field" placeholder="${gettext("Add category name, press + to add")}">
          <button type="button" id="add-skipped-category-btn" class="btn btn-primary">+</button>
        </div>
        <div class="mb-2 bg-secondary-accent p-2 rounded text-black">${gettext("Opening hours with these exact category names will be hidden from the display.")}</div>
        <div id="skipped-category-title-list" class="d-flex gap-2 flex-wrap"></div>
        <input type="hidden" id="skipped-category-title-input" value="${escapeHTML(value || "")}">
      </div>
    `;

    this._renderSkippedCategoryList();
  },

  // Util functions

  /**
   * @description
   * Helper function for normalizing a library name across this file
   * @param {string} libraryName
   */
  normalizeLibraryName(libraryName) {
    return libraryName.toLowerCase().trim();
  },

  async fetchLibrariesData() {
    if (this._municipalitiesData) return this._municipalitiesData;

    try {
      const headers = buildDdfAuthHeaders();
      headers["Content-Type"] = "application/json";

      const response = await fetch(`${BASE_URL}/api/ddf/options/`, {
        method: "GET",
        headers,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch library data: ${response.statusText}`);
      }

      /** @type {MunicipalitiesData} */
      const municipalitiesData = await response.json();
      Object.values(municipalitiesData.kommuner).forEach((kommune) => {
        // Libraries without a branch_id have events but no opening hours.
        kommune.libraries = kommune.libraries
          .filter((library) => library.branch_id != null)
          .map((library) => ({
            ...library,
            label: library.name,
            name: this.normalizeLibraryName(library.name),
          }));
      });

      this._municipalitiesData = municipalitiesData;
    } catch (error) {
      console.error("Error fetching library data:", error);
      return {};
    }
  },
};

/**
 * Read the px font size this slide saved before the shared text-size step as
 * the closest step. It had two selects, for the date header and the opening
 * hours; the opening hours' is the one read, since they are most of the text,
 * and the date header's only when that one was left empty. Both render at
 * 28px at the `md` step today. The old selects went up to 128px, and anything
 * past 72px is capped at the largest step, 56px.
 */
function migrateLegacyConfig(existingConfig) {
  const migrated = migrateTextSize(existingConfig, "listElementFontSize", 28);
  return migrateTextSize(migrated, "dateHeaderFontSize", 28);
}
