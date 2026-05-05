// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { gettext, translateHTML } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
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
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const librariesData = await this.fetchLibrariesData();
      this.currentLibrariesData = librariesData;
      const config = this.getDefaultConfig(existingConfig);
      this.initializeManualSelection(config);

      return await loadFormTemplateWithCallback(
        "/slide-types/ddf-events-form",
        "DDF Events Form",
        () => {
          translateHTML();
          this.populateFormData(config);
          this.setupFormEventListeners();
          this.schedulePreviewRefresh(0);
        },
      );
    } catch (error) {
      console.error("Error generating DDF Events form:", error);
      return getErrorTemplate(
        `Could not initialize DDF Events form: ${error.message}`,
        "DDF Events Form",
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
    const getElementChecked = (id) =>
      document.getElementById(id)?.checked || false;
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
    const selectedEventIds = Array.isArray(config.selectedEventIds)
      ? config.selectedEventIds.filter(
          (id) => typeof id === "string" && id.trim().length > 0,
        )
      : [];

    const params = {
      kommune: config.kommune || "",
      days: selectionMode === "manual" ? "0" : config.days || "7",
      slideDuration: config.slideDuration || "",
      layout: config.layout || "vertical",
      showTitle: config.showTitle === false ? "false" : "true",
      showSubtitle: config.showSubtitle ? "true" : "false",
      showDescription: config.showDescription ? "true" : "false",
      showQr: config.showQr === false ? "false" : "true",
      showDateTime: config.showDateTime === false ? "false" : "true",
      showLocation: config.showLocation === false ? "false" : "true",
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
        item.classList.add("d-flex", "align-items-start", "gap-2");
        const checkboxWrapper = document.createElement("div");
        checkboxWrapper.className = "form-check mt-1 me-2";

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
        checkboxWrapper.appendChild(checkbox);
        item.appendChild(checkboxWrapper);

        contentTarget = document.createElement("div");
        contentTarget.className = "flex-grow-1";
        item.appendChild(contentTarget);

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

      if (event?.subtitle) {
        const subtitle = document.createElement("div");
        subtitle.className = "small text-muted";
        subtitle.textContent = event.subtitle;
        contentTarget.appendChild(subtitle);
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
        libraries: Array.isArray(config.libraries)
          ? config.libraries
          : config.library
            ? [config.library]
            : [],
        categories: Array.isArray(config.categories)
          ? config.categories
          : config.category
            ? [config.category]
            : [],
      },
      integrationName: "Det Digitale Folkebibliotek Events API",
    };
  },
};
