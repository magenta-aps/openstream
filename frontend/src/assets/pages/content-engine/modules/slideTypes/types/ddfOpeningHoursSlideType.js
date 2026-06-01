// SPDX-FileCopyrightText: 2026 Magenta ApS <https: //magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { BASE_URL } from "../../../../../utils/constants";
import { gettext, translateHTML } from "../../../../../utils/locales";
import {
  escapeHTML,
  shouldUseApiKeyInSlideTypeIframe,
  SKIP_SEPARATOR,
} from "../../../../../utils/utils";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils";

/**
 * @typedef {Object} DomCtx
 * @property {HTMLSelectElement} DomCtx.municipalitySelectEl
 * @property {HTMLSelectElement} DomCtx.librarySelectEl
 * @property {HTMLInputElement} DomCtx.daysInputEl
 * @property {HTMLSelectElement} DomCtx.dateHeaderFontSizeEl
 * @property {HTMLSelectElement} DomCtx.listElementFontSizeEl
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
    dateHeaderFontSizeEl: null,
    listElementFontSizeEl: null,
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
    get dateHeaderFontSizeEl() {
      if (!ctxPrimitive.dateHeaderFontSizeEl) {
        const dateHeaderFontSizeEl = getElementByID(
          "ddf-opening-hours-date-header-font-size",
        );
        if (!(dateHeaderFontSizeEl instanceof HTMLSelectElement)) {
          console.error(
            "Could not find date header font size select element, or is not a select element",
          );
          return undefined;
        }

        ctxPrimitive.dateHeaderFontSizeEl = dateHeaderFontSizeEl;
      }

      return ctxPrimitive.dateHeaderFontSizeEl;
    },

    get listElementFontSizeEl() {
      if (!ctxPrimitive.listElementFontSizeEl) {
        const listElementFontSizeEl = getElementByID(
          "ddf-opening-hours-list-element-font-size",
        );
        if (!(listElementFontSizeEl instanceof HTMLSelectElement)) {
          console.error(
            "Could not find list element font size element, or is not a select element",
          );
          return undefined;
        }

        ctxPrimitive.listElementFontSizeEl = listElementFontSizeEl;
      }

      return ctxPrimitive.listElementFontSizeEl;
    },

    resetCtx() {
      ctxPrimitive.municipalitySelectEl = null;
      ctxPrimitive.librarySelectEl = null;
      ctxPrimitive.daysInputEl = null;
      ctxPrimitive.dateHeaderFontSizeEl = null;
      ctxPrimitive.listElementFontSizeEl = null;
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
 * @property {string} CurrentData.dateHeaderFontSize
 * @property {string} CurrentData.listElementFontSize
 * @property {string} CurrentData.skipped_category_title
 */

/**
 * @typedef {Object} EventListeners
 * @property {(event: Event) => void} EventListeners.updateLibrarySelection
 * @property {(event: Event) => void} EventListeners.setSelectedLibrary
 * @property {(event: Event) => void} EventListeners.setDays
 * @property {(event: Event) => void} EventListeners.setDateHeaderFontSize
 * @property {(event: Event) => void} EventListeners.setListElementFontSize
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
    dateHeaderFontSize: null,
    listElementFontSize: null,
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
        translateHTML();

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
   * @property {string} FormConfig.dateHeaderFontSize
   * @property {string} FormConfig.listElementFontSize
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
      dateHeaderFontSize: this._currentData.dateHeaderFontSize,
      listElementFontSize: this._currentData.listElementFontSize,
      skipped_category_title: this._currentData.skipped_category_title || "",
    };
  },

  /**
   * @param {FormConfig} config
   */
  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/ddf-opening-hours",
      config,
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

    // font size init
    const dateHeaderFontSizeEl = this._domCtx.dateHeaderFontSizeEl;
    this._currentData.dateHeaderFontSize = dateHeaderFontSizeEl.value;

    const listElementFontSizeEl = this._domCtx.listElementFontSizeEl;
    this._currentData.listElementFontSize = listElementFontSizeEl.value;

    this.ensureSkippedCategoryInput("");

    if (existingConfig) {
      this.useExistingConfig(existingConfig);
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

    // set font size selection
    this._currentData.dateHeaderFontSize = existingConfig.dateHeaderFontSize;
    this._domCtx.dateHeaderFontSizeEl.value = existingConfig.dateHeaderFontSize;

    this._currentData.listElementFontSize = existingConfig.listElementFontSize;
    this._domCtx.listElementFontSizeEl.value =
      existingConfig.listElementFontSize;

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
    this._domCtx.dateHeaderFontSizeEl.addEventListener(
      "change",
      (event) => this.onDateHeaderFontSizeChange(event),
      { signal },
    );
    this._domCtx.listElementFontSizeEl.addEventListener(
      "change",
      (event) => this.onListElementFontSizeChange(event),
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
   * @param {string} fontSize
   */
  setDateHeaderFontSize(fontSize) {
    this._currentData.dateHeaderFontSize = fontSize;
  },

  /**
   * @param {string} fontSize
   */
  setListElementFontSize(fontSize) {
    this._currentData.listElementFontSize = fontSize;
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
   * @param {Event} event
   */
  onDateHeaderFontSizeChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      console.error("Expected select element");
      return;
    }

    this.setDateHeaderFontSize(target.value);
  },

  /**
   * @param {Event} event
   */
  onListElementFontSizeChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      console.error("Expected select element");
      return;
    }

    this.setListElementFontSize(target.value);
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

      const items = this._parseSkippedCategories(hiddenInput.value);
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

          const items = this._parseSkippedCategories(hiddenInput.value).filter(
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

    const items = this._parseSkippedCategories(hiddenInput.value);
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
   * Helper function for parsing the skipped category input into an array of category titles
   * @param {string} value
   */
  _parseSkippedCategories(value) {
    return (value || "").split(SKIP_SEPARATOR).filter(Boolean);
  },

  /**
   * @description
   * Helper function for normalizing a library name across this file
   * @param {string} libraryName
   */
  normalizeLibraryName(libraryName) {
    return libraryName.toLowerCase().trim();
  },

  buildAuthHeaders() {
    const headers = {};
    const useApiKey = shouldUseApiKeyInSlideTypeIframe();
    const apiKey = localStorage.getItem("apiKey");
    const token = localStorage.getItem("accessToken");

    if (useApiKey && apiKey) {
      headers["X-API-KEY"] = apiKey;
    } else if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    } else if (apiKey) {
      headers["X-API-KEY"] = apiKey;
    }

    return headers;
  },

  async fetchLibrariesData() {
    if (this._municipalitiesData) return this._municipalitiesData;

    try {
      const headers = this.buildAuthHeaders();
      headers["Content-Type"] = "application/json";

      const response = await fetch(`${BASE_URL}/api/ddf/options`, {
        method: "GET",
        headers,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch library data: ${response.statusText}`);
      }

      /** @type {MunicipalitiesData} */
      const municipalitiesData = await response.json();
      Object.values(municipalitiesData.kommuner).forEach((kommune) => {
        kommune.libraries = kommune.libraries.map((library) => ({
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
