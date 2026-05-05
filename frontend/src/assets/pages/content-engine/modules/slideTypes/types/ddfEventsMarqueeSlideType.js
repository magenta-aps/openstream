// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { gettext, translateHTML } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";
import { queryParams } from "../../../../../utils/utils.js";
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
      categories: normalizedCategories,
      days: config.days || "",
      scrollSpeed: config.scrollSpeed || "",
      showLocation: config.showLocation !== false,
      showSubLocation: config.showSubLocation !== false,
      showPrice: config.showPrice === true || config.showPrice === "true",
      showFreeEvents:
        config.showFreeEvents === false || config.showFreeEvents === "false"
          ? false
          : true,
      showPaidEvents:
        config.showPaidEvents === false || config.showPaidEvents === "false"
          ? false
          : true,
      selectionMode: config.selectionMode === "manual" ? "manual" : "automatic",
      selectedEventIds: Array.isArray(config.selectedEventIds)
        ? config.selectedEventIds
        : [],
      theme: config.theme || "dark",
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const librariesData = await this.fetchLibrariesData();
      this.currentLibrariesData = librariesData;
      const config = this.getDefaultConfig(existingConfig);
      this.initializeManualSelection(config);

      return await loadFormTemplateWithCallback(
        "/slide-types/ddf-events-marquee-form",
        "DDF Events Marquee Form",
        () => {
          translateHTML();
          this.populateFormData(config);
          this.setupFormEventListeners();
          this.schedulePreviewRefresh(0);
        },
      );
    } catch (error) {
      console.error("Error generating DDF Events Rolling form:", error);
      return getErrorTemplate(
        `Could not initialize DDF Events Rolling form: ${error.message}`,
        "DDF Events Rolling Form",
      );
    }
  },

  populateFormData(config) {
    const selectionMode = config.selectionMode || "automatic";
    this.populateMunicipalityOptions(config.kommune);
    this.updateLibraryOptions(config.kommune, config.libraries);
    this.updateCategoryOptions(config.kommune, config.categories);
    this.syncLibrarySelectAllState();
    this.syncCategorySelectAllState();

    this.setElementValue("nrOfDaysInput", config.days);
    this.setElementValue("scroll-speed-input", config.scrollSpeed);

    const scrollSpeedDisplayEl = document.getElementById(
      "scroll-speed-display",
    );
    if (scrollSpeedDisplayEl)
      scrollSpeedDisplayEl.textContent = config.scrollSpeed;

    this.setElementValue("themeSelect", config.theme);

    const checkboxMapping = {
      location: config.showLocation,
      subLocation: config.showSubLocation,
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

    const locationCheckbox = document.getElementById("location");
    if (locationCheckbox && !locationCheckbox.checked) {
      const subLocationCheckbox = document.getElementById("subLocation");
      if (subLocationCheckbox) {
        subLocationCheckbox.disabled = true;
        subLocationCheckbox.checked = false;
      }
    }

    const modeRadio = document.querySelector(
      `input[name="ddfEventsMode"][value="${selectionMode}"]`,
    );
    if (modeRadio) modeRadio.checked = true;

    const searchInput = document.getElementById("eventSearchInput");
    if (searchInput) searchInput.value = this.manualSearchTerm || "";

    this.updateModeVisibility(selectionMode);
    this.renderSelectedEventsSummary();
    this.refreshLibraryCheckboxStates();
  },

  syncContentSelectAllState() {
    this.syncSelectAllState({
      selectAllId: "content-select-all",
      checkboxSelector: '#content-checkbox-container input[type="checkbox"]',
    });
  },

  setupFormEventListeners() {
    const kommuneSelect = document.getElementById("kommuneSelect");
    const libraryContainer = document.getElementById(
      "libraryCheckboxContainer",
    );
    const categoryContainer = document.getElementById(
      "categoryCheckboxContainer",
    );
    const previewList = document.getElementById("eventPreviewList");

    if (
      !kommuneSelect ||
      !libraryContainer ||
      !categoryContainer ||
      !previewList
    ) {
      setTimeout(() => this.setupFormEventListeners(), 100);
      return;
    }

    this._controller?.abort();
    this._controller = new AbortController();
    const { signal } = this._controller;

    this._attachCommonListeners({
      signal,
      kommuneSelect,
      libraryContainer,
      categoryContainer,
      previewList,
    });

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

    document.getElementById("location")?.addEventListener(
      "change",
      (e) => {
        const locationIsChecked = e.target.checked;
        const subLocation = document.getElementById("subLocation");
        if (subLocation) {
          if (!locationIsChecked) subLocation.checked = false;
          subLocation.toggleAttribute("disabled", !locationIsChecked);
        }
      },
      { signal },
    );
  },

  extractFormData() {
    const getElementChecked = (id) =>
      document.getElementById(id)?.checked || false;

    const common = this._extractCommonFormData();

    return {
      ...common,
      scrollSpeed: document.getElementById("scroll-speed-input")?.value || "",
      showLocation: getElementChecked("location"),
      showSubLocation: getElementChecked("subLocation"),
      showPrice: getElementChecked("price"),
      theme: document.getElementById("themeSelect")?.value || "dark",
    };
  },

  async generateSlide(config) {
    const libraries = Array.isArray(config.libraries) ? config.libraries : [];
    const categories = Array.isArray(config.categories)
      ? config.categories
      : [];

    const selectionMode =
      config.selectionMode === "manual" ? "manual" : "automatic";
    const selectedEventIds = Array.isArray(config.selectedEventIds)
      ? config.selectedEventIds.filter(
          (id) => typeof id === "string" && id.trim().length > 0,
        )
      : [];

    const params = {
      mode: queryParams.mode,
      kommune: config.kommune || "",
      days: selectionMode === "manual" ? "0" : config.days || "7",
      scrollSpeed: config.scrollSpeed || "",
      showLocation: config.showLocation === false ? "false" : "true",
      showSubLocation: config.showSubLocation === false ? "false" : "true",
      showPrice: config.showPrice ? "true" : "false",
      showFreeEvents:
        config.showFreeEvents === false || config.showFreeEvents === "false"
          ? "false"
          : "true",
      showPaidEvents:
        config.showPaidEvents === false || config.showPaidEvents === "false"
          ? "false"
          : "true",
      selectionMode,
      theme: config.theme || "dark",
    };

    if (libraries.length > 0) {
      params.libraries = libraries.join(",");
    }

    if (categories.length > 0) {
      params.categories = categories.join(",");
    }

    if (selectionMode === "manual" && selectedEventIds.length > 0) {
      params.eventIds = selectedEventIds.join(",");
    }

    return generateSlideUrl(
      "/slide-types/ddf-events-marquee",
      params,
      "DDF Events Rolling",
    );
  },

  renderPreviewEvents(
    events,
    { kommune, selectedLibraries, selectedCategories, selectionMode } = {},
  ) {
    const elements = this.ensurePreviewElements();
    if (!elements) return;

    const { status, list } = elements;
    list.innerHTML = "";

    const mode = selectionMode === "manual" ? "manual" : "automatic";

    if (!Array.isArray(events) || events.length === 0) {
      status.textContent =
        mode === "manual"
          ? gettext(
              "No events match the current filters. Adjust the filters or search to find events to select.",
            )
          : gettext("No events match the current filters.");

      if (mode === "manual") {
        if (this.latestFetchedEvents instanceof Map) {
          this.latestFetchedEvents.clear();
        }
        this.renderSelectedEventsSummary();
      }
      return;
    }

    status.textContent = `${events.length} ${gettext("results")}`;

    const selectedLibrarySet = new Set(
      (selectedLibraries || []).map((library) =>
        String(library).toLowerCase().trim(),
      ),
    );
    const selectedCategorySet = new Set(
      (selectedCategories || []).map((category) =>
        String(category).toLowerCase().trim(),
      ),
    );
    const libraryLookup = this.getLibraryLookup(kommune);
    const categoryLookup = this.getCategoryLookup(kommune);

    this.latestLookupContext = { kommune, libraryLookup, categoryLookup };

    if (this.latestFetchedEvents instanceof Map) {
      this.latestFetchedEvents.clear();
    } else {
      this.latestFetchedEvents = new Map();
    }

    events.forEach((event, index) => {
      const item = document.createElement("li");
      item.className = "list-group-item py-2";

      const rawId = this.getEventPrimaryId(event);
      const normalizedId = this.normalizeEventId(rawId);

      let contentTarget = item;

      if (mode === "manual") {
        item.classList.add("list-group-item-action");

        const checkboxId = `manual-event-${index}`;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.id = checkboxId;
        checkbox.value = rawId || "";
        if (normalizedId) {
          checkbox.dataset.normalizedId = normalizedId;
        } else {
          checkbox.disabled = true;
        }

        const isSelected =
          normalizedId &&
          this.manualSelectedEvents instanceof Map &&
          this.manualSelectedEvents.has(normalizedId);

        checkbox.checked = Boolean(isSelected);

        const label = document.createElement("label");
        label.htmlFor = checkboxId;
        label.className = "d-flex align-items-start gap-2 w-100 mb-0";

        const checkboxWrapper = document.createElement("div");
        checkboxWrapper.className = "form-check mt-1 me-2";
        checkboxWrapper.appendChild(checkbox);
        label.appendChild(checkboxWrapper);

        contentTarget = document.createElement("div");
        contentTarget.className = "flex-grow-1";
        label.appendChild(contentTarget);

        item.appendChild(label);

        if (isSelected) {
          item.classList.add("active");
        }
      }

      const title = document.createElement("strong");
      title.textContent = event?.title || gettext("Untitled event");
      contentTarget.appendChild(title);

      const metaParts = [];
      const startDate = this.formatDateTime(event?.date_time?.start);
      if (startDate) metaParts.push(startDate);

      const libraryMatches = this.getEventLibraryMatches(
        event,
        selectedLibrarySet,
        libraryLookup,
      );

      if (libraryMatches.length > 0) {
        metaParts.push(libraryMatches.join(", "));
      } else {
        const fallbackLocation =
          event?.address?.location ||
          event?.address?.street ||
          event?.location ||
          event?.venue_name ||
          "";
        if (fallbackLocation) metaParts.push(fallbackLocation);
      }

      const categoryMatches = this.getEventCategoryMatches(
        event,
        selectedCategorySet,
        categoryLookup,
      );
      if (categoryMatches.length > 0) {
        metaParts.push(
          `${gettext("Categories")}: ${categoryMatches.join(", ")}`,
        );
      }

      const eventPrice = this.getEventPrice(event);
      if (eventPrice) metaParts.push(eventPrice);

      if (metaParts.length > 0) {
        const meta = document.createElement("div");
        meta.className = "small text-muted";
        meta.textContent = metaParts.join(" | ");
        contentTarget.appendChild(meta);
      }

      if (mode === "manual" && !normalizedId) {
        const warning = document.createElement("div");
        warning.className = "small text-muted";
        warning.textContent = gettext(
          "This event cannot be selected because it is missing an identifier.",
        );
        contentTarget.appendChild(warning);
      }

      if (normalizedId) {
        this.latestFetchedEvents.set(normalizedId, { id: rawId, event });

        if (
          mode === "manual" &&
          this.manualSelectedEvents instanceof Map &&
          this.manualSelectedEvents.has(normalizedId)
        ) {
          const meta = this.buildEventMeta(
            event,
            rawId,
            this.latestLookupContext,
          );
          this.manualSelectedEvents.set(normalizedId, meta);
        }
      }

      list.appendChild(item);
    });

    if (mode === "manual") {
      this.renderSelectedEventsSummary();
    }
  },

  generateSlideData() {
    const config = this.extractFormData();
    const defaults = getDefaultSlideSettings();

    return {
      backgroundColor: defaults.backgroundColor,
      config: {
        ...config,
        libraries: Array.isArray(config.libraries) ? config.libraries : [],
        categories: Array.isArray(config.categories) ? config.categories : [],
      },
      integrationName: "Det Digitale Folkebibliotek Events API (Rolling)",
    };
  },
};
