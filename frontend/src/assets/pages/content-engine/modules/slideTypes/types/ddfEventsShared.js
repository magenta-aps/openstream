import { BASE_URL } from "../../../../../utils/constants.js";
import { gettext } from "../../../../../utils/locales.js";
import { shouldUseApiKeyInSlideTypeIframe } from "../../../../../utils/utils.js";
import { getDefaultDdfKommune } from "../../../../../utils/ddfSettings.js";
import {
  getDefaultSlideSettings,
  getElementChecked,
  getElementValue,
  getErrorTemplate,
  loadFormTemplateWithCallback,
  validateRequired,
} from "../slideTypeUtils.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { appearanceSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "./appearanceControls.js";
import {
  appendListParam,
  normalizeEventId,
  normalizePriceValue,
  isEventFree,
  buildLibraryMatchSet,
  getEventOffsiteVenue,
  getEventVenue,
  getEventPrice,
  getEventIdCandidates,
} from "../../../../../utils/ddfEventUtils.js";

/**
 * Comparator that orders event metadata objects chronologically by their
 * `start` value. Entries without a parseable start sort to the epoch.
 *
 * @param {{ start?: string }} a
 * @param {{ start?: string }} b
 * @returns {number}
 */
function compareEventsByStart(a, b) {
  const dateA = a?.start ? new Date(a.start) : new Date(0);
  const dateB = b?.start ? new Date(b.start) : new Date(0);
  return dateA - dateB;
}

/**
 * Build the authorization headers used by the DDF backend requests.
 *
 * Prefers an API key when the slide type iframe should use one, otherwise
 * falls back to the stored access token (and finally any stored API key).
 *
 * @returns {Record<string, string>} Header map (without Content-Type).
 */
export function buildDdfAuthHeaders() {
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
}

/**
 * Shared mixin for DDF Events slide types.
 *
 * Spread this into a slide type object and override only what differs
 * (getDefaultConfig, generateForm, populateFormData, setupFormEventListeners,
 * extractFormData, generateSlide, generateSlideData,
 * _attachManualSelectionControls).
 *
 * Data shape contract: currentLibrariesData is the kommuner dict
 * { "MunicipalityName": { libraries: [{name}], categories: [], locations: [] }, ... }
 * fetchLibrariesData stores data.kommuner (not the full API response) without
 * categories or locations; loadKommuneDetails adds them to one kommune's entry.
 */
export const DDFEventsSharedMixin = {
  /** @type {AbortController | null} */
  _controller: null,
  _librariesData: null,
  /** The kommune whose categories and venues are being fetched, if any. */
  _loadingKommune: null,
  currentLibrariesData: null,
  previewElements: null,
  previewAbortController: null,
  previewRefreshTimeout: null,
  manualSelectedEvents: null,
  manualSearchTerm: "",
  latestFetchedEvents: null,
  latestLookupContext: null,

  buildAuthHeaders() {
    return buildDdfAuthHeaders();
  },

  /** GET /api/ddf/options/ and return its kommuner dict, or null on failure. */
  async _fetchKommuner(params = {}) {
    try {
      const headers = this.buildAuthHeaders();
      headers["Content-Type"] = "application/json";
      const query = new URLSearchParams(params);
      const response = await fetch(`${BASE_URL}/api/ddf/options/?${query}`, {
        headers,
      });
      if (!response.ok) throw new Error(response.statusText);
      return (await response.json()).kommuner;
    } catch (error) {
      console.error("Error fetching DDF options:", error);
      return null;
    }
  },

  // Categories and venues are left out: the server derives them from each
  // kommune's events, so asking for all of them fetches every kommune's events.
  // loadKommuneDetails gets them for the kommune that is chosen.
  async fetchLibrariesData() {
    // A failed fetch leaves _librariesData null, so the next call retries.
    return (this._librariesData ??= await this._fetchKommuner()) ?? {};
  },

  /** Add one kommune's categories and venues to its _librariesData entry. */
  async loadKommuneDetails(kommune) {
    const kommuneData = this._librariesData?.[kommune];
    if (!kommuneData || kommuneData.categories) return;
    this._loadingKommune = kommune;
    const kommuner = await this._fetchKommuner({
      kommune,
      include_categories: true,
      include_locations: true,
    });
    if (this._loadingKommune === kommune) this._loadingKommune = null;
    Object.assign(kommuneData, kommuner?.[kommune]);
  },

  /** `message`, or "Loading..." while this kommune's details are fetched. */
  _detailsMessage(kommune, message) {
    return this._loadingKommune === kommune ? gettext("Loading...") : message;
  },

  initializeManualSelection(config) {
    this.manualSelectedEvents = new Map();
    this.latestFetchedEvents = new Map();
    this.latestLookupContext = null;
    this.manualSearchTerm = "";

    if (config && Array.isArray(config.selectedEventIds)) {
      config.selectedEventIds.forEach((rawId) => {
        const normalizedId = this.normalizeEventId(rawId);
        if (!normalizedId) return;

        this.manualSelectedEvents.set(normalizedId, {
          id: rawId,
          normalizedId,
          title: "",
          start: "",
          formattedStart: "",
          location: "",
          offsiteVenue: "",
          libraries: [],
          categories: [],
          url: "",
          isPlaceholder: true,
        });
      });
    }
  },

  populateMunicipalityOptions(selectedMunicipality) {
    const kommuneSelect = document.getElementById("kommuneSelect");
    if (!kommuneSelect || !this.currentLibrariesData) return;

    kommuneSelect.innerHTML = `<option value="">${gettext("Select municipality")}</option>`;

    Object.keys(this.currentLibrariesData).forEach((municipalityName) => {
      const option = document.createElement("option");
      option.value = municipalityName;
      option.textContent = municipalityName;
      option.selected = municipalityName === selectedMunicipality;
      kommuneSelect.appendChild(option);
    });
  },

  setElementValue(selector, value) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (!element) return;

    if (element instanceof HTMLSelectElement && element.multiple) {
      const normalizedValues = Array.isArray(value)
        ? value.map((item) => String(item).toLowerCase())
        : value
          ? [String(value).toLowerCase()]
          : [];

      Array.from(element.options).forEach((option) => {
        option.selected = normalizedValues.includes(option.value.toLowerCase());
      });
    } else {
      element.value = value ?? "";
    }
  },

  setElementChecked(selector, checked) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.checked = checked;
  },

  getSelectionMode() {
    return (
      document.querySelector('input[name="ddfEventsMode"]:checked')?.value ||
      "automatic"
    );
  },

  updateModeVisibility(mode) {
    const automaticFields = document.getElementById("automaticModeFields");
    if (automaticFields) {
      automaticFields.classList.toggle("d-none", mode !== "automatic");
    }

    const daysInput = document.getElementById("nrOfDaysInput");
    if (daysInput) {
      daysInput.disabled = mode === "manual";
      daysInput.required = mode !== "manual";
    }

    const manualSelectedContainer = document.getElementById(
      "manualSelectedEventsContainer",
    );
    if (manualSelectedContainer) {
      manualSelectedContainer.classList.toggle("d-none", mode !== "manual");
    }

    const previewWrapper = document.getElementById("events-preview");
    if (previewWrapper) {
      previewWrapper.classList.toggle("d-none", mode !== "manual");
    }

    const previewStatus = document.getElementById("eventPreviewStatus");
    if (previewStatus) {
      previewStatus.classList.toggle("d-none", mode !== "manual");
    }

    const previewList = document.getElementById("eventPreviewList");
    const previewListColumn = previewList?.closest(".col-12");
    if (previewListColumn) {
      previewListColumn.classList.toggle("d-none", mode !== "manual");
    }

    if (mode === "manual") {
      const searchInput = document.getElementById("eventSearchInput");
      if (searchInput) {
        searchInput.value = this.manualSearchTerm || "";
      }
    }
  },

  normalizePriceValue(value) {
    return normalizePriceValue(value);
  },

  isEventFree(event) {
    return isEventFree(event);
  },

  getEventPrice(event) {
    return getEventPrice(event, {
      freeLabel: gettext("Free"),
      lowercaseCurrency: true,
    });
  },

  libraryHasSelectedEvents(libraryName) {
    if (
      !libraryName ||
      !(this.manualSelectedEvents instanceof Map) ||
      this.manualSelectedEvents.size === 0
    ) {
      return false;
    }

    const normalizedLibraryName = libraryName.toLowerCase().trim();
    for (const meta of this.manualSelectedEvents.values()) {
      if (!Array.isArray(meta?.libraries)) continue;
      const libraries = meta.libraries.map((lib) => lib.toLowerCase().trim());
      if (libraries.includes(normalizedLibraryName)) {
        return true;
      }
    }

    return false;
  },

  /**
   * Whether a manually-selected event is held at this venue. Mirrors
   * libraryHasSelectedEvents: unchecking the venue would stop the event from
   * being re-fetched, so it would quietly disappear from the selection.
   *
   * Only the event's own off-site venue counts, never the branch it falls back
   * to for display. A branch and a venue can share a name — "Fredericia
   * Bibliotek" and "Brønshøj Bibliotek" both exist as each — and an event
   * reached through its branch does not depend on the venue box being ticked.
   */
  locationHasSelectedEvents(venueName) {
    if (
      !venueName ||
      !(this.manualSelectedEvents instanceof Map) ||
      this.manualSelectedEvents.size === 0
    ) {
      return false;
    }

    const normalizedVenue = venueName.toLowerCase().trim();
    for (const meta of this.manualSelectedEvents.values()) {
      if (typeof meta?.offsiteVenue !== "string") continue;
      if (meta.offsiteVenue.toLowerCase().trim() === normalizedVenue) {
        return true;
      }
    }

    return false;
  },

  refreshLibraryCheckboxStates() {
    const container = document.getElementById("libraryCheckboxContainer");
    if (!container) return;

    const checkboxes = container.querySelectorAll(
      'input[type="checkbox"]:not([data-select-all="true"])',
    );

    checkboxes.forEach((checkbox) => {
      const libraryName = checkbox.dataset.label;
      if (!libraryName) return;

      const hasSelectedEvents = this.libraryHasSelectedEvents(libraryName);
      const isChecked = checkbox.checked;
      const shouldDisable = hasSelectedEvents && isChecked;

      checkbox.disabled = shouldDisable;
      checkbox.title = shouldDisable
        ? gettext("Cannot deselect - library contains selected events")
        : "";

      const label = container.querySelector(`label[for="${checkbox.id}"]`);
      if (!label) return;

      label.className = label.className.replace(/\s*text-muted\s*/g, " ");
      if (shouldDisable) {
        label.className = `${label.className.trim()} text-muted`.trim();
      } else {
        label.className = label.className.trim();
      }

      const existingHelpText = label.querySelector("small.text-muted");
      if (shouldDisable) {
        if (!existingHelpText) {
          const helpText = document.createElement("small");
          helpText.className = "d-block text-muted";
          helpText.textContent = gettext("Has selected events");
          label.appendChild(helpText);
        }
      } else if (existingHelpText) {
        existingHelpText.remove();
      }
    });

    this.refreshLocationCheckboxStates();
  },

  refreshLocationCheckboxStates() {
    const container = document.getElementById("locationCheckboxContainer");
    if (!container) return;

    const checkboxes = container.querySelectorAll(
      'input[type="checkbox"]:not([data-select-all="true"])',
    );

    checkboxes.forEach((checkbox) => {
      const venueName = checkbox.dataset.label;
      if (!venueName) return;

      const shouldDisable =
        this.locationHasSelectedEvents(venueName) && checkbox.checked;

      checkbox.disabled = shouldDisable;
      checkbox.title = shouldDisable
        ? gettext("Cannot deselect - venue contains selected events")
        : "";
    });
  },

  clearManualSelection() {
    if (!(this.manualSelectedEvents instanceof Map)) {
      this.manualSelectedEvents = new Map();
    } else {
      this.manualSelectedEvents.clear();
    }

    const previewCheckboxes = document.querySelectorAll(
      '#eventPreviewList input[type="checkbox"]',
    );
    previewCheckboxes.forEach((checkbox) => {
      checkbox.checked = false;
      const listItem = checkbox.closest("li");
      if (listItem) listItem.classList.remove("active");
    });

    this.renderSelectedEventsSummary();
    this.refreshLibraryCheckboxStates();
  },

  renderSelectedEventsSummary() {
    const list = document.getElementById("manualSelectedEventsList");
    const emptyState = document.getElementById("manualSelectedEventsEmpty");
    const heading = document.getElementById("selected-events-text");

    if (!list || !emptyState) return;

    const selections =
      this.manualSelectedEvents instanceof Map
        ? Array.from(this.manualSelectedEvents.values())
        : [];
    const mode = this.getSelectionMode();

    if (heading) {
      if (mode === "manual") {
        const countLabel =
          selections.length === 1
            ? gettext("selected event")
            : gettext("selected events");
        heading.textContent = `${selections.length} ${countLabel}`;
      } else {
        heading.textContent = gettext("Selected events");
      }
    }

    const containerColumn = document.getElementById(
      "manualSelectedEventsContainer",
    );
    if (containerColumn) {
      containerColumn.classList.toggle("d-none", mode !== "manual");
    }

    if (mode !== "manual") return;

    list.innerHTML = "";

    if (!selections.length) {
      emptyState.classList.remove("d-none");
      return;
    }

    emptyState.classList.add("d-none");

    const sortedSelections = selections.sort(compareEventsByStart);

    sortedSelections.forEach((meta) => {
      const item = document.createElement("li");
      item.className =
        "list-group-item d-flex justify-content-between align-items-start";

      const content = document.createElement("div");
      content.className = "me-3";

      const title = document.createElement("div");
      title.className = "fw-bold";
      title.textContent = meta?.title || meta?.id || gettext("Untitled event");
      content.appendChild(title);

      const detailParts = [];
      if (meta?.formattedStart) detailParts.push(meta.formattedStart);
      if (meta?.location) detailParts.push(meta.location);
      if (Array.isArray(meta?.libraries) && meta.libraries.length > 0) {
        detailParts.push(meta.libraries.join(", "));
      }
      if (meta?.price) {
        detailParts.push(meta.price);
      }

      if (detailParts.length > 0) {
        const details = document.createElement("div");
        details.className = "small text-muted";
        details.textContent = detailParts.join(" | ");
        content.appendChild(details);
      }

      if (meta?.isPlaceholder) {
        const placeholder = document.createElement("div");
        placeholder.className = "small text-muted";
        placeholder.textContent = gettext(
          "Details will load once events are fetched.",
        );
        content.appendChild(placeholder);
      }

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "btn btn-sm btn-outline-secondary";
      removeButton.textContent = gettext("Remove");
      removeButton.setAttribute("data-action", "remove-event");
      removeButton.setAttribute("data-event-id", meta?.normalizedId || "");

      item.appendChild(content);
      item.appendChild(removeButton);
      list.appendChild(item);
    });

    this.refreshLibraryCheckboxStates();
  },

  updateManualSelection({
    normalizedId,
    rawId,
    eventData,
    isSelected,
    context,
  }) {
    if (!normalizedId) return;

    if (!(this.manualSelectedEvents instanceof Map)) {
      this.manualSelectedEvents = new Map();
    }

    if (isSelected) {
      const effectiveRawId = rawId || this.getEventPrimaryId(eventData);
      if (!effectiveRawId) return;

      const meta = eventData
        ? this.buildEventMeta(eventData, effectiveRawId, context)
        : {
            id: effectiveRawId,
            normalizedId,
            title: effectiveRawId,
            start: "",
            formattedStart: "",
            location: "",
            offsiteVenue: "",
            libraries: [],
            categories: [],
            url: "",
            price: "",
            isPlaceholder: true,
          };

      meta.id = effectiveRawId;
      meta.normalizedId = normalizedId;
      this.manualSelectedEvents.set(normalizedId, meta);
    } else {
      this.manualSelectedEvents.delete(normalizedId);
    }

    this.renderSelectedEventsSummary();
    this.refreshLibraryCheckboxStates();
  },

  /**
   * Render a grid of checkbox options (libraries or categories) for the
   * selected municipality. Handles the shared container lookup, placeholder
   * messaging, "select all" control state and per-item checkbox creation;
   * callers supply the option-specific ids, messages, data source and
   * optional per-item / completion hooks.
   *
   * @param {Object} options
   * @param {string} options.idPrefix Element id prefix ("library" / "category").
   * @param {string} options.selectAllId Id of the "select all" control.
   * @param {string} options.checkboxIdPrefix Prefix for generated checkbox ids.
   * @param {string} options.selectedMunicipality Currently selected municipality.
   * @param {Array|string} options.selectedValues Pre-selected option values.
   * @param {(data: Object|null) => Array} options.getItems Extract item names
   *   from the municipality data.
   * @param {string} options.selectPrompt Placeholder when no municipality is set.
   * @param {string} options.emptyMessage Placeholder when no items are available.
   * @param {(ctx: {input: HTMLInputElement, label: HTMLLabelElement, name: string}) => void} [options.decorateItem]
   *   Optional hook to mutate the input/label for a single item.
   * @param {() => void} [options.onComplete] Optional hook run after rendering.
   */
  _renderCheckboxOptions({
    idPrefix,
    selectAllId,
    checkboxIdPrefix,
    selectedMunicipality,
    selectedValues,
    getItems,
    selectPrompt,
    emptyMessage,
    decorateItem,
    onComplete,
  }) {
    const container = document.getElementById(`${idPrefix}CheckboxContainer`);
    const placeholder = document.getElementById(
      `${idPrefix}CheckboxPlaceholder`,
    );
    const grid = document.getElementById(`${idPrefix}CheckboxGrid`);

    if (!container || !placeholder || !grid) {
      this.setSelectAllControlState(selectAllId, {
        checked: false,
        indeterminate: false,
        disabled: true,
      });
      return;
    }

    const setPlaceholder = (message) => {
      placeholder.textContent = message;
      placeholder.classList.toggle("d-none", !message);
    };

    grid.innerHTML = "";

    this.setSelectAllControlState(selectAllId, {
      checked: false,
      indeterminate: false,
      disabled: true,
    });

    const normalizedSelections = Array.isArray(selectedValues)
      ? selectedValues.map((value) => String(value).toLowerCase().trim())
      : selectedValues
        ? [String(selectedValues).toLowerCase().trim()]
        : [];

    if (!selectedMunicipality) {
      setPlaceholder(selectPrompt);
      return;
    }

    const municipalityData =
      this.currentLibrariesData &&
      this.currentLibrariesData[selectedMunicipality]
        ? this.currentLibrariesData[selectedMunicipality]
        : null;
    const items = getItems(municipalityData);

    if (!Array.isArray(items) || items.length === 0) {
      setPlaceholder(emptyMessage);
      return;
    }

    setPlaceholder("");

    this.setSelectAllControlState(selectAllId, {
      checked: false,
      indeterminate: false,
      disabled: false,
    });

    items.forEach((name, index) => {
      if (typeof name !== "string") return;

      const normalizedValue = name.toLowerCase().trim();
      const checkboxId = `${checkboxIdPrefix}-${
        normalizedValue.replace(/[^a-z0-9]+/g, "-") || index
      }`;

      const column = document.createElement("div");
      column.className = "col mb-2";

      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "form-check-input";
      input.id = checkboxId;
      input.value = normalizedValue;
      input.dataset.label = name;
      input.checked = normalizedSelections.includes(normalizedValue);

      const label = document.createElement("label");
      label.className = "form-check-label";
      label.setAttribute("for", checkboxId);
      label.textContent = name;

      if (decorateItem) decorateItem({ input, label, name });

      const wrapper = document.createElement("div");
      wrapper.className = "form-check";
      wrapper.appendChild(input);
      wrapper.appendChild(label);
      column.appendChild(wrapper);
      grid.appendChild(column);
    });

    if (onComplete) onComplete();
  },

  updateLibraryOptions(selectedMunicipality, selectedLibraries = []) {
    this._renderCheckboxOptions({
      idPrefix: "library",
      selectAllId: "librarySelectAll",
      checkboxIdPrefix: "library-checkbox",
      selectedMunicipality,
      selectedValues: selectedLibraries,
      getItems: (municipalityData) =>
        municipalityData?.libraries?.map((library) => library.name) || [],
      selectPrompt: gettext("Select a municipality to load libraries."),
      emptyMessage: gettext(
        "No libraries are available for the selected municipality.",
      ),
      decorateItem: ({ input, label, name }) => {
        const hasSelectedEvents = this.libraryHasSelectedEvents(name);
        const shouldDisable = hasSelectedEvents && input.checked;
        input.disabled = shouldDisable;
        input.title = shouldDisable
          ? gettext("Cannot deselect - library contains selected events")
          : "";

        if (shouldDisable) {
          label.className = "form-check-label text-muted";
          const helpText = document.createElement("small");
          helpText.className = "d-block text-muted";
          helpText.textContent = gettext("Has selected events");
          label.appendChild(helpText);
        }
      },
      onComplete: () => {
        this.syncLibrarySelectAllState();
        this.refreshLibraryCheckboxStates();
      },
    });
  },

  updateCategoryOptions(selectedMunicipality, selectedCategories = []) {
    this._renderCheckboxOptions({
      idPrefix: "category",
      selectAllId: "categorySelectAll",
      checkboxIdPrefix: "category-checkbox",
      selectedMunicipality,
      selectedValues: selectedCategories,
      getItems: (municipalityData) => municipalityData?.categories || [],
      selectPrompt: gettext("Select a municipality to load categories."),
      emptyMessage: this._detailsMessage(
        selectedMunicipality,
        gettext("No categories are available for the selected municipality."),
      ),
      onComplete: () => {
        this.syncCategorySelectAllState();
      },
    });
  },

  /**
   * Render the off-site venue checkboxes. The venue list is derived from the
   * events currently returned by the API — there is no endpoint for it — so a
   * venue that is already selected but no longer present is kept in the list,
   * otherwise saving the slide would silently drop it.
   */
  updateLocationOptions(selectedMunicipality, selectedLocations = []) {
    const selectedList = Array.isArray(selectedLocations)
      ? selectedLocations
      : selectedLocations
        ? [selectedLocations]
        : [];

    this._renderCheckboxOptions({
      idPrefix: "location",
      selectAllId: "locationSelectAll",
      checkboxIdPrefix: "location-checkbox",
      selectedMunicipality,
      selectedValues: selectedList,
      getItems: (municipalityData) => {
        const available = municipalityData?.locations || [];
        const known = new Set(
          available.map((name) => String(name).toLowerCase().trim()),
        );
        const missing = selectedList
          .map((name) => String(name).trim())
          .filter((name) => name.length > 0 && !known.has(name.toLowerCase()));
        return [...available, ...missing];
      },
      selectPrompt: gettext("Select a municipality to load venues."),
      emptyMessage: this._detailsMessage(
        selectedMunicipality,
        gettext(
          "No events at other venues are available for the selected municipality.",
        ),
      ),
      decorateItem: ({ input, label, name }) => {
        const shouldDisable =
          this.locationHasSelectedEvents(name) && input.checked;
        input.disabled = shouldDisable;
        input.title = shouldDisable
          ? gettext("Cannot deselect - venue contains selected events")
          : "";

        const available =
          this.currentLibrariesData?.[selectedMunicipality]?.locations || [];
        const isAvailable = available.some(
          (item) =>
            String(item).toLowerCase().trim() === name.toLowerCase().trim(),
        );
        if (isAvailable) return;

        // Selected but absent from the current events — flag it rather than
        // dropping it, so the user can decide whether to keep it.
        if (!shouldDisable) {
          input.title = gettext("This venue has no events right now.");
        }
        label.classList.add("text-muted");
        label.textContent = `${name} (${gettext("no events right now")})`;
      },
      onComplete: () => {
        this.syncLocationSelectAllState();
      },
    });
  },

  setSelectAllControlState(selectAllId, options = {}) {
    const control = document.getElementById(selectAllId);
    const wrapper = document.getElementById(`${selectAllId}Wrapper`);

    const {
      checked = false,
      indeterminate = false,
      disabled = false,
    } = options || {};

    if (control) {
      control.checked = Boolean(checked);
      control.indeterminate = Boolean(indeterminate);
      control.disabled = Boolean(disabled);
      if (!indeterminate) {
        control.indeterminate = false;
      }
    }

    if (wrapper) {
      wrapper.classList.toggle("d-none", Boolean(disabled));
    }
  },

  syncSelectAllState({ selectAllId, checkboxSelector }) {
    const checkboxes = Array.from(
      document.querySelectorAll(checkboxSelector),
    ).filter((checkbox) => checkbox instanceof HTMLInputElement);

    const hasOptions = checkboxes.length > 0;
    if (!hasOptions) {
      this.setSelectAllControlState(selectAllId, {
        checked: false,
        indeterminate: false,
        disabled: true,
      });
      return;
    }

    const checkedCount = checkboxes.filter(
      (checkbox) => checkbox.checked,
    ).length;
    const allChecked = checkedCount === checkboxes.length;
    const noneChecked = checkedCount === 0;

    this.setSelectAllControlState(selectAllId, {
      checked: allChecked,
      indeterminate: !allChecked && !noneChecked,
      disabled: false,
    });
  },

  syncLibrarySelectAllState() {
    this.syncSelectAllState({
      selectAllId: "librarySelectAll",
      checkboxSelector: '#libraryCheckboxGrid input[type="checkbox"]',
    });
  },

  syncCategorySelectAllState() {
    this.syncSelectAllState({
      selectAllId: "categorySelectAll",
      checkboxSelector: '#categoryCheckboxGrid input[type="checkbox"]',
    });
  },

  syncLocationSelectAllState() {
    this.syncSelectAllState({
      selectAllId: "locationSelectAll",
      checkboxSelector: '#locationCheckboxGrid input[type="checkbox"]',
    });
  },

  applySelectAll({ selectAllId, checkboxSelector, checked }) {
    const checkboxes = Array.from(
      document.querySelectorAll(checkboxSelector),
    ).filter((checkbox) => checkbox instanceof HTMLInputElement);

    const desiredState = Boolean(checked);
    checkboxes.forEach((checkbox) => {
      if (checkbox.disabled && !desiredState) return;
      if (checkbox.checked !== desiredState) {
        checkbox.checked = desiredState;
        checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    this.setSelectAllControlState(selectAllId, {
      checked: checkboxes.length > 0 ? desiredState : false,
      indeterminate: false,
      disabled: checkboxes.length === 0,
    });
  },

  getLibraryLookup(kommune) {
    const lookup = new Map();

    if (
      kommune &&
      this.currentLibrariesData &&
      this.currentLibrariesData[kommune] &&
      Array.isArray(this.currentLibrariesData[kommune].libraries)
    ) {
      this.currentLibrariesData[kommune].libraries.forEach(
        ({ name: libraryName }) => {
          if (typeof libraryName === "string") {
            lookup.set(libraryName.toLowerCase(), libraryName);
          }
        },
      );
    }

    return lookup;
  },

  getCategoryLookup(kommune) {
    const lookup = new Map();

    if (
      kommune &&
      this.currentLibrariesData &&
      this.currentLibrariesData[kommune] &&
      Array.isArray(this.currentLibrariesData[kommune].categories)
    ) {
      this.currentLibrariesData[kommune].categories.forEach((categoryName) => {
        if (typeof categoryName === "string") {
          lookup.set(categoryName.toLowerCase(), categoryName);
        }
      });
    }

    return lookup;
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;

    if (this.previewAbortController) {
      this.previewAbortController.abort();
      this.previewAbortController = null;
    }

    if (this.previewRefreshTimeout) {
      clearTimeout(this.previewRefreshTimeout);
      this.previewRefreshTimeout = null;
    }

    this.previewElements = null;
    this.currentLibrariesData = null;

    if (this.manualSelectedEvents instanceof Map) {
      this.manualSelectedEvents.clear();
    }
    this.manualSelectedEvents = null;
    this.manualSearchTerm = "";
    if (this.latestFetchedEvents instanceof Map) {
      this.latestFetchedEvents.clear();
    }
    this.latestFetchedEvents = null;
    this.latestLookupContext = null;
  },

  schedulePreviewRefresh(delay = 250) {
    if (typeof window === "undefined") return;

    if (this.previewRefreshTimeout) {
      clearTimeout(this.previewRefreshTimeout);
    }

    this.previewRefreshTimeout = window.setTimeout(
      () => {
        this.previewRefreshTimeout = null;
        this.refreshEventPreview();
      },
      Math.max(delay, 0),
    );
  },

  ensurePreviewElements() {
    if (
      this.previewElements &&
      this.previewElements.status &&
      this.previewElements.list &&
      document.body.contains(this.previewElements.status) &&
      document.body.contains(this.previewElements.list)
    ) {
      return this.previewElements;
    }

    const status = document.getElementById("eventPreviewStatus");
    const list = document.getElementById("eventPreviewList");

    if (!status || !list) {
      this.previewElements = null;
      return null;
    }

    this.previewElements = { status, list };
    return this.previewElements;
  },

  renderPreviewMessage(message) {
    const elements = this.ensurePreviewElements();
    if (!elements) return;
    elements.status.textContent = message;
    elements.list.innerHTML = "";
  },

  renderPreviewLoading() {
    const elements = this.ensurePreviewElements();
    if (!elements) return;
    elements.status.textContent = gettext("Loading preview...");
    elements.list.innerHTML = "";
  },

  renderPreviewError(message) {
    this.renderPreviewMessage(message);
  },

  /** Normalize the libraries/categories config lists to lowercase, trimmed, non-empty. */
  normalizePreviewLists(config) {
    const toCleanList = (value) =>
      Array.isArray(value)
        ? value
            .map((item) => String(item).toLowerCase().trim())
            .filter((item) => item.length > 0)
        : [];
    return {
      libraries: toCleanList(config.libraries),
      locations: toCleanList(config.locations),
      categories: toCleanList(config.categories),
    };
  },

  /**
   * Fetch the main preview events plus any manual-selection events, merge them,
   * and return the combined list. Throws if the main request fails.
   */
  async loadPreviewEvents(params, selectedEventsPromise, signal) {
    const requests = [
      fetch(`${BASE_URL}/api/ddf/events/?${params.toString()}`, {
        method: "GET",
        headers: this.buildAuthHeaders(),
        signal,
      }),
    ];

    if (selectedEventsPromise) {
      requests.push(selectedEventsPromise);
    }

    const [mainResponse, selectedResponse] = await Promise.all(requests);

    if (!mainResponse.ok) {
      throw new Error(`${mainResponse.status} ${mainResponse.statusText}`);
    }

    let events = await mainResponse.json();
    if (!Array.isArray(events)) events = [];

    if (selectedResponse && selectedResponse.ok) {
      const selectedEvents = await selectedResponse.json();
      if (Array.isArray(selectedEvents) && selectedEvents.length > 0) {
        this.mergeSelectedIntoEvents(events, selectedEvents);
      }
    }

    return events;
  },

  /** Build the events API query params from the resolved preview config. */
  buildPreviewParams(
    kommune,
    config,
    selectionMode,
    libraries,
    categories,
    locations = [],
  ) {
    const params = new URLSearchParams();
    params.set("kommune", kommune);

    if (selectionMode === "manual") {
      params.set("days", "0");
    } else {
      const days = parseInt(config.days, 10);
      if (!Number.isNaN(days) && days >= 0) {
        params.set("days", String(days));
      } else {
        params.set("days", "0");
      }
    }

    // Only send the library params when something is actually selected: an
    // empty list would otherwise pin `library` to undefined and be rejected as
    // an unknown library.
    if (libraries.length > 0) {
      appendListParam(params, "libraries", libraries);
      appendListParam(params, "branches", libraries);
      params.set("library", libraries[0]);
    }

    appendListParam(params, "locations", locations);

    if (categories.length > 0) {
      appendListParam(params, "categories", categories);
      params.set("category", categories[0]);
    }

    if (selectionMode === "manual" && this.manualSearchTerm) {
      const trimmedSearch = this.manualSearchTerm.trim();
      if (trimmedSearch) {
        params.set("search", trimmedSearch);
      }
    }

    return params;
  },

  /**
   * In manual selection mode, fetch the explicitly-selected events (so they
   * appear even when outside the current filters). Returns null when there are
   * no manual selections.
   */
  fetchManualSelectedEvents(kommune, libraries, signal, locations = []) {
    if (
      !(this.manualSelectedEvents instanceof Map) ||
      this.manualSelectedEvents.size === 0
    ) {
      return null;
    }

    const selectedEventIds = Array.from(this.manualSelectedEvents.values())
      .map((meta) => meta?.id)
      .filter((id) => typeof id === "string" && id.trim().length > 0);

    if (selectedEventIds.length === 0) return null;

    const selectedParams = new URLSearchParams();
    selectedParams.set("kommune", kommune);
    appendListParam(selectedParams, "libraries", libraries);
    // Without the venues, an already-selected event held away from a library
    // would not come back and would silently drop out of the selection.
    appendListParam(selectedParams, "locations", locations);
    appendListParam(selectedParams, "eventIds", selectedEventIds);
    selectedParams.set("selectionMode", "manual");

    return fetch(`${BASE_URL}/api/ddf/events/?${selectedParams.toString()}`, {
      method: "GET",
      headers: this.buildAuthHeaders(),
      signal,
    });
  },

  /** Append any manually-selected events not already present in the list (by id). */
  mergeSelectedIntoEvents(events, selectedEvents) {
    const existingIds = new Set(
      events.map((event) =>
        this.normalizeEventId(this.getEventPrimaryId(event)),
      ),
    );

    selectedEvents.forEach((event) => {
      const normalizedId = this.normalizeEventId(this.getEventPrimaryId(event));
      if (!existingIds.has(normalizedId)) {
        events.push(event);
      }
    });
  },

  /**
   * Filter events by the free/paid toggles, always keeping manually-selected
   * events. Returns the list unchanged when both toggles are on.
   */
  filterEventsByPrice(events, formData, selectedIdSet) {
    if (formData.showFreeEvents && formData.showPaidEvents) {
      return events;
    }

    return events.filter((event) => {
      const normalizedId = this.normalizeEventId(this.getEventPrimaryId(event));
      if (selectedIdSet.has(normalizedId)) return true;
      const isFree = this.isEventFree(event);
      return (
        (formData.showFreeEvents && isFree) ||
        (formData.showPaidEvents && !isFree)
      );
    });
  },

  async refreshEventPreview() {
    const elements = this.ensurePreviewElements();
    if (!elements) return;

    const config = this.extractFormData();
    const kommune = (config.kommune || "").trim();
    const selectionMode = config.selectionMode || this.getSelectionMode();
    const { libraries, categories, locations } =
      this.normalizePreviewLists(config);

    if (!kommune) {
      this.renderPreviewMessage(
        gettext("Select a municipality to preview events."),
      );
      return;
    }

    if (libraries.length === 0 && locations.length === 0) {
      this.renderPreviewMessage(
        gettext("Select at least one library or venue to preview events."),
      );
      return;
    }

    const params = this.buildPreviewParams(
      kommune,
      config,
      selectionMode,
      libraries,
      categories,
      locations,
    );

    if (this.previewAbortController) {
      this.previewAbortController.abort();
    }
    this.previewAbortController = new AbortController();

    this.renderPreviewLoading();

    const selectedEventsPromise =
      selectionMode === "manual"
        ? this.fetchManualSelectedEvents(
            kommune,
            libraries,
            this.previewAbortController.signal,
            locations,
          )
        : null;

    try {
      let events = await this.loadPreviewEvents(
        params,
        selectedEventsPromise,
        this.previewAbortController.signal,
      );

      const formData = this.extractFormData();
      const selectedIdSet =
        this.manualSelectedEvents instanceof Map
          ? new Set(this.manualSelectedEvents.keys())
          : new Set();

      events = this.filterEventsByPrice(events, formData, selectedIdSet);

      this.renderPreviewEvents(events, {
        kommune,
        selectedLibraries: libraries,
        selectedCategories: categories,
        selectionMode,
      });
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.error("Error fetching DDF preview events:", error);
      this.renderPreviewError(
        gettext("Could not load events for the selected filters."),
      );
    } finally {
      this.previewAbortController = null;
    }
  },

  getEventLibraryMatches(event, selectedSet, libraryLookup) {
    const matches = new Set();

    const candidateValues = [];
    if (Array.isArray(event?.branches)) {
      candidateValues.push(...event.branches);
    }
    if (event?.branch) candidateValues.push(event.branch);
    // An off-site venue can name a library too (branch-less events often carry
    // the library name here), but the room in `address.location` never does.
    if (event?.address?.locationAdditional) {
      candidateValues.push(event.address.locationAdditional);
    }
    if (event?.location) candidateValues.push(event.location);
    if (event?.venue_name) candidateValues.push(event.venue_name);

    candidateValues.forEach((value) => {
      if (value === null || value === undefined) return;
      const normalized = String(value).toLowerCase();
      if (!normalized) return;
      if (selectedSet.size === 0 || selectedSet.has(normalized)) {
        matches.add(libraryLookup.get(normalized) || String(value));
      }
    });

    return Array.from(matches);
  },

  getEventCategoryMatches(event, selectedSet, categoryLookup) {
    const matches = new Set();

    const candidateValues = [];
    if (Array.isArray(event?.categories)) {
      candidateValues.push(...event.categories);
    } else if (event?.categories !== undefined && event?.categories !== null) {
      candidateValues.push(event.categories);
    }

    candidateValues.forEach((value) => {
      if (value === null || value === undefined) return;
      const normalized = String(value).trim().toLowerCase();
      if (!normalized) return;
      if (selectedSet.size === 0 || selectedSet.has(normalized)) {
        matches.add(categoryLookup.get(normalized) || String(value).trim());
      }
    });

    return Array.from(matches);
  },

  formatDateTime(isoString) {
    if (!isoString) return "";

    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";

    const datePart = date.toLocaleDateString("da-DK", {
      day: "numeric",
      month: "long",
    });
    const timePart = date.toLocaleTimeString("da-DK", {
      hour: "2-digit",
      minute: "2-digit",
    });

    return `${datePart} kl. ${timePart}`;
  },

  normalizeEventId(value) {
    return normalizeEventId(value);
  },

  getEventIdCandidates(event) {
    return getEventIdCandidates(event);
  },

  getEventPrimaryId(event) {
    const candidates = this.getEventIdCandidates(event);
    return candidates.length > 0 ? candidates[0] : "";
  },

  buildEventMeta(event, rawId, context = {}) {
    const normalizedId = this.normalizeEventId(rawId);
    const libraryLookup = context.libraryLookup || new Map();
    const categoryLookup = context.categoryLookup || new Map();

    const libraryMatches = this.getEventLibraryMatches(
      event,
      new Set(),
      libraryLookup,
    );

    const venue = getEventVenue(event);
    const fallbackLocation =
      event?.address?.street ||
      event?.location ||
      event?.venue_name ||
      event?.branch ||
      "";

    const categories = this.getEventCategoryMatches(
      event,
      new Set(),
      categoryLookup,
    );

    return {
      id: rawId,
      normalizedId,
      title: event?.title || "",
      start: event?.date_time?.start || "",
      formattedStart: this.formatDateTime(event?.date_time?.start),
      location: venue || fallbackLocation,
      offsiteVenue: getEventOffsiteVenue(event),
      libraries: libraryMatches,
      categories,
      url: event?.url || "",
      price: this.getEventPrice(event),
      isPlaceholder: false,
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    const requiredFields = {
      municipality: data.kommune,
    };
    const labels = {
      municipality: "municipality",
    };

    // The slide needs at least one place to draw events from. A library is the
    // usual choice, but selected venues are a valid source on their own —
    // events held away from a library often carry no branch at all.
    if (!Array.isArray(data.locations) || data.locations.length === 0) {
      requiredFields.libraries = data.libraries.join(",");
      labels.libraries = "library or venue";
    }

    if (data.selectionMode === "manual") {
      requiredFields.events = data.selectedEventIds.join(",");
      labels.events = "event";
    } else {
      requiredFields.days = data.days;
      labels.days = "number of days";
    }

    return validateRequired(requiredFields, labels);
  },

  _extractCommonFormData() {
    const selectionMode = this.getSelectionMode();

    const selectedLibraries = Array.from(
      document.querySelectorAll(
        '#libraryCheckboxContainer input[type="checkbox"]:checked',
      ),
    )
      .filter((input) => input.dataset.selectAll !== "true")
      .map((input) => String(input.value).toLowerCase().trim())
      .filter((value) => value.length > 0);

    const selectedCategories = Array.from(
      document.querySelectorAll(
        '#categoryCheckboxContainer input[type="checkbox"]:checked',
      ),
    )
      .filter((input) => input.dataset.selectAll !== "true")
      .map((input) => String(input.value).toLowerCase().trim())
      .filter((value) => value.length > 0);

    // Venue labels are free text, so the original casing is kept as the value
    // and only lower-cased for comparison.
    const selectedLocations = Array.from(
      document.querySelectorAll(
        '#locationCheckboxContainer input[type="checkbox"]:checked',
      ),
    )
      .filter((input) => input.dataset.selectAll !== "true")
      .map((input) => String(input.dataset.label || input.value).trim())
      .filter((value) => value.length > 0);

    const selectedEventIds =
      this.manualSelectedEvents instanceof Map
        ? Array.from(this.manualSelectedEvents.values())
            .sort(compareEventsByStart)
            .map((meta) => meta?.id)
            .filter((id) => typeof id === "string" && id.trim().length > 0)
        : [];

    return {
      kommune: getElementValue("kommuneSelect"),
      libraries: selectedLibraries,
      locations: selectedLocations,
      categories: selectedCategories,
      days: selectionMode === "manual" ? "0" : getElementValue("nrOfDaysInput"),
      showFreeEvents: getElementChecked("showFreeEvents"),
      showPaidEvents: getElementChecked("showPaidEvents"),
      selectionMode,
      selectedEventIds,
    };
  },

  _attachCommonListeners({
    signal,
    kommuneSelect,
    libraryContainer,
    categoryContainer,
    locationContainer,
    previewList,
  }) {
    this._attachKommuneListeners({ signal, kommuneSelect });
    this._attachLibraryContainerListeners({ signal, libraryContainer });
    this._attachCategoryContainerListeners({ signal, categoryContainer });
    this._attachLocationContainerListeners({ signal, locationContainer });
    this._attachSelectAllListeners({ signal });
    this._attachModeListeners({ signal });
    this._attachFilterListeners({ signal });
    this._attachPreviewListListeners({ signal, previewList });
  },

  _attachKommuneListeners({ signal, kommuneSelect }) {
    kommuneSelect.addEventListener(
      "change",
      async (event) => {
        const kommune = event.target.value;
        // Started first, so the options below already show "Loading...".
        const detailsLoaded = this.loadKommuneDetails(kommune);
        this.updateLibraryOptions(kommune, []);
        this.updateCategoryOptions(kommune, []);
        this.updateLocationOptions(kommune, []);

        if (this.getSelectionMode() === "manual") {
          this.clearManualSelection();
          this.manualSearchTerm = "";
          const searchInput = document.getElementById("eventSearchInput");
          if (searchInput) searchInput.value = "";
        }

        this.schedulePreviewRefresh(100);

        await detailsLoaded;
        // Another kommune may have been picked, or the form closed, meanwhile.
        if (signal.aborted || kommuneSelect.value !== kommune) return;
        this.updateCategoryOptions(kommune, []);
        this.updateLocationOptions(kommune, []);
      },
      { signal },
    );
  },

  _attachLibraryContainerListeners({ signal, libraryContainer }) {
    libraryContainer.addEventListener(
      "click",
      (event) => {
        if (
          event?.target instanceof HTMLInputElement &&
          event.target.type === "checkbox"
        ) {
          if (event.target.dataset.selectAll === "true") return;

          if (event.target.disabled && event.target.checked) {
            event.preventDefault();
            event.stopPropagation();
            return false;
          }

          window.setTimeout(() => {
            this.syncLibrarySelectAllState();
            this.schedulePreviewRefresh(100);
          }, 0);
        }
      },
      { signal },
    );

    libraryContainer.addEventListener(
      "change",
      (event) => {
        if (
          event?.target instanceof HTMLInputElement &&
          event.target.type === "checkbox" &&
          event.target.dataset.selectAll !== "true"
        ) {
          this.syncLibrarySelectAllState();
          this.schedulePreviewRefresh(100);
        }
      },
      { signal },
    );
  },

  _attachCategoryContainerListeners({ signal, categoryContainer }) {
    categoryContainer.addEventListener(
      "change",
      (event) => {
        if (
          event?.target instanceof HTMLInputElement &&
          event.target.type === "checkbox"
        ) {
          if (event.target.dataset.selectAll === "true") return;
          this.syncCategorySelectAllState();
          this.schedulePreviewRefresh(100);
        }
      },
      { signal },
    );
  },

  _attachLocationContainerListeners({ signal, locationContainer }) {
    locationContainer?.addEventListener(
      "change",
      (event) => {
        if (
          event?.target instanceof HTMLInputElement &&
          event.target.type === "checkbox"
        ) {
          if (event.target.dataset.selectAll === "true") return;
          this.syncLocationSelectAllState();
          this.schedulePreviewRefresh(100);
        }
      },
      { signal },
    );
  },

  _attachSelectAllListeners({ signal }) {
    document.getElementById("librarySelectAll")?.addEventListener(
      "change",
      (event) => {
        const target = event?.target;
        if (!(target instanceof HTMLInputElement)) return;
        this.applySelectAll({
          selectAllId: "librarySelectAll",
          checkboxSelector: '#libraryCheckboxGrid input[type="checkbox"]',
          checked: target.checked,
        });
        this.syncLibrarySelectAllState();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );

    document.getElementById("categorySelectAll")?.addEventListener(
      "change",
      (event) => {
        const target = event?.target;
        if (!(target instanceof HTMLInputElement)) return;
        this.applySelectAll({
          selectAllId: "categorySelectAll",
          checkboxSelector: '#categoryCheckboxGrid input[type="checkbox"]',
          checked: target.checked,
        });
        this.syncCategorySelectAllState();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );

    document.getElementById("locationSelectAll")?.addEventListener(
      "change",
      (event) => {
        const target = event?.target;
        if (!(target instanceof HTMLInputElement)) return;
        this.applySelectAll({
          selectAllId: "locationSelectAll",
          checkboxSelector: '#locationCheckboxGrid input[type="checkbox"]',
          checked: target.checked,
        });
        this.syncLocationSelectAllState();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );
  },

  _attachModeListeners({ signal }) {
    document.getElementById("ddfModeAutomatic")?.addEventListener(
      "change",
      (event) => {
        if (!event?.target?.checked) return;
        this.updateModeVisibility("automatic");
        this.renderSelectedEventsSummary();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );

    document.getElementById("ddfModeManual")?.addEventListener(
      "change",
      (event) => {
        if (!event?.target?.checked) return;
        this.updateModeVisibility("manual");
        this.renderSelectedEventsSummary();
        this.schedulePreviewRefresh(0);
      },
      { signal },
    );
  },

  _attachFilterListeners({ signal }) {
    document.getElementById("nrOfDaysInput")?.addEventListener(
      "input",
      () => {
        this.schedulePreviewRefresh(200);
      },
      { signal },
    );

    document.getElementById("eventSearchInput")?.addEventListener(
      "input",
      (event) => {
        if (this.getSelectionMode() !== "manual") return;
        this.manualSearchTerm = event?.target?.value || "";
        this.schedulePreviewRefresh(300);
      },
      { signal },
    );

    document.getElementById("showFreeEvents")?.addEventListener(
      "change",
      () => {
        this.schedulePreviewRefresh(100);
      },
      { signal },
    );

    document.getElementById("showPaidEvents")?.addEventListener(
      "change",
      () => {
        this.schedulePreviewRefresh(100);
      },
      { signal },
    );
  },

  _attachPreviewListListeners({ signal, previewList }) {
    previewList.addEventListener(
      "change",
      (event) => {
        if (this.getSelectionMode() !== "manual") return;
        const target = event?.target;
        if (
          !(target instanceof HTMLInputElement) ||
          target.type !== "checkbox"
        ) {
          return;
        }

        const rawId = target.value;
        const normalizedId =
          target.dataset.normalizedId || this.normalizeEventId(rawId);
        if (!normalizedId) return;

        const eventInfo = this.latestFetchedEvents?.get(normalizedId);
        const context = this.latestLookupContext || {
          libraryLookup: this.getLibraryLookup(
            document.getElementById("kommuneSelect")?.value,
          ),
          categoryLookup: this.getCategoryLookup(
            document.getElementById("kommuneSelect")?.value,
          ),
        };

        this.updateManualSelection({
          normalizedId,
          rawId: rawId || eventInfo?.id || "",
          eventData: eventInfo?.event,
          isSelected: target.checked,
          context,
        });

        const listItem = target.closest("li");
        if (listItem) {
          listItem.classList.toggle("active", target.checked);
        }
      },
      { signal },
    );

    document.getElementById("manualSelectedEventsList")?.addEventListener(
      "click",
      (event) => {
        const target = event?.target;
        if (!target || target.getAttribute("data-action") !== "remove-event")
          return;

        const normalizedId = target.getAttribute("data-event-id");
        if (!normalizedId) return;

        this.updateManualSelection({
          normalizedId,
          rawId: this.manualSelectedEvents?.get(normalizedId)?.id || "",
          eventData: null,
          isSelected: false,
          context: this.latestLookupContext || {
            libraryLookup: this.getLibraryLookup(
              document.getElementById("kommuneSelect")?.value,
            ),
            categoryLookup: this.getCategoryLookup(
              document.getElementById("kommuneSelect")?.value,
            ),
          },
        });

        const checkbox = document.querySelector(
          `#eventPreviewList input[type="checkbox"][data-normalized-id="${normalizedId}"]`,
        );
        if (checkbox) {
          checkbox.checked = false;
          const listItem = checkbox.closest("li");
          if (listItem) listItem.classList.remove("active");
        }
      },
      { signal },
    );
  },

  /**
   * Shared generateForm implementation. Types provide their template path,
   * form title and label used in error messages/logging.
   */
  async _generateDdfForm(existingConfig, { templatePath, formTitle, label }) {
    try {
      const librariesData = await this.fetchLibrariesData();
      this.currentLibrariesData = librariesData;
      const config = this.getDefaultConfig(existingConfig);
      // A new slide starts on the organisation's default municipality.
      config.kommune ||= await getDefaultDdfKommune(librariesData);
      await this.loadKommuneDetails(config.kommune);
      this.initializeManualSelection(config);

      return await loadFormTemplateWithCallback(templatePath, formTitle, () => {
        this.populateFormData(config);
        this.setupFormEventListeners();
        this.schedulePreviewRefresh(0);
      });
    } catch (error) {
      console.error(`Error generating ${label} form:`, error);
      return getErrorTemplate(
        `Could not initialize ${label} form: ${error.message}`,
        `${label} Form`,
      );
    }
  },

  /**
   * Common head of populateFormData: municipality/library/category options
   * and the number-of-days input.
   */
  _populateCommonFormData(config) {
    this.populateMunicipalityOptions(config.kommune);
    this.updateLibraryOptions(config.kommune, config.libraries);
    this.updateCategoryOptions(config.kommune, config.categories);
    this.updateLocationOptions(config.kommune, config.locations);
    this.syncLibrarySelectAllState();
    this.syncCategorySelectAllState();
    this.syncLocationSelectAllState();

    this.setElementValue("nrOfDaysInput", config.days);
  },

  /**
   * Common tail of populateFormData: selection-mode radio, search input and
   * dependent UI state.
   */
  _populateSelectionModeControls(selectionMode) {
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

  /**
   * Common head of setupFormEventListeners: looks up the shared form
   * elements (retrying until the template is in the DOM), resets the abort
   * controller and attaches the common listeners. Returns the abort signal,
   * or null when the elements are not ready yet (a retry was scheduled).
   */
  _initFormEventListeners() {
    const kommuneSelect = document.getElementById("kommuneSelect");
    const libraryContainer = document.getElementById(
      "libraryCheckboxContainer",
    );
    const categoryContainer = document.getElementById(
      "categoryCheckboxContainer",
    );
    const locationContainer = document.getElementById(
      "locationCheckboxContainer",
    );
    const previewList = document.getElementById("eventPreviewList");

    if (
      !kommuneSelect ||
      !libraryContainer ||
      !categoryContainer ||
      !previewList
    ) {
      setTimeout(() => this.setupFormEventListeners(), 100);
      return null;
    }

    this._controller?.abort();
    this._controller = new AbortController();
    const { signal } = this._controller;

    this._attachCommonListeners({
      signal,
      kommuneSelect,
      libraryContainer,
      categoryContainer,
      locationContainer,
      previewList,
    });

    return signal;
  },

  /**
   * Shared tail of getDefaultConfig: price visibility, free/paid filters
   * and manual selection defaults.
   */
  _getCommonConfigDefaults(config, spec = appearanceSpec) {
    return {
      // Both DDF slide types build their config by hand rather than through
      // applyDefaults, so the shared appearance defaults are filled in here —
      // one place, for both of them. Each passes its own param spec, because
      // the two shipped with different themes: the marquee dark, the carousel
      // light. Reading the defaults from the spec keeps the editor and the
      // iframe agreeing on what an unsaved slide looks like.
      ...applyDefaults({ theme: spec.theme, textSize: spec.textSize }, config),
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

  /**
   * The appearance controls, shared by both DDF slide types' forms. Each
   * passes its own spec, for the same reason _getCommonConfigDefaults takes
   * one: the carousel shipped light and the marquee dark.
   */
  _populateCommonAppearance(config, spec = appearanceSpec) {
    populateAppearanceControls(config, { spec });
  },

  /** @returns {{theme?: string, textSize?: string}} */
  _extractCommonAppearance() {
    return extractAppearanceConfig();
  },

  /**
   * Append the manual-selection checkbox (in its form-check wrapper) and
   * the flex-grow content target to `parent`. Returns the content target.
   */
  _appendManualSelectionLayout(parent, checkbox) {
    const checkboxWrapper = document.createElement("div");
    checkboxWrapper.className = "form-check mt-1 me-2";
    checkboxWrapper.appendChild(checkbox);
    parent.appendChild(checkboxWrapper);

    const contentTarget = document.createElement("div");
    contentTarget.className = "flex-grow-1";
    parent.appendChild(contentTarget);

    return contentTarget;
  },

  /**
   * Shared generateSlideData implementation; types provide the integration
   * name shown in the editor.
   */
  _buildCommonSlideData(integrationName) {
    return {
      backgroundColor: getDefaultSlideSettings().backgroundColor,
      integrationName,
    };
  },

  /**
   * Filter config.selectedEventIds down to valid, non-empty string IDs.
   */
  _getValidSelectedEventIds(config) {
    return Array.isArray(config.selectedEventIds)
      ? config.selectedEventIds.filter(
          (id) => typeof id === "string" && id.trim().length > 0,
        )
      : [];
  },

  /**
   * Build the slide URL params shared by all DDF Events slide types.
   */
  /**
   * Encode a config for the slide URL against `spec`, applying the two rules
   * the spec cannot express: a manual selection ignores the day window, and
   * the selected ids only travel in manual mode.
   */
  _encodeSlideParams(spec, config) {
    const selectionMode =
      config.selectionMode === "manual" ? "manual" : "automatic";
    const selectedEventIds =
      selectionMode === "manual" ? this._getValidSelectedEventIds(config) : [];

    return encodeParams(spec, {
      ...config,
      selectionMode,
      days: selectionMode === "manual" ? "0" : config.days,
      eventIds: selectedEventIds,
    });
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

    const selectedLibrarySet = buildLibraryMatchSet(selectedLibraries);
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

    const renderContext = {
      mode,
      selectedLibrarySet,
      libraryLookup,
      selectedCategorySet,
      categoryLookup,
    };

    events.forEach((event, index) => {
      list.appendChild(
        this._buildPreviewEventItem(event, index, renderContext),
      );
    });

    if (mode === "manual") {
      this.renderSelectedEventsSummary();
    }
  },

  // Build a single <li> for the preview list, including manual-selection
  // controls, meta line, and selection tracking. Extracted from
  // renderPreviewEvents to keep that method's complexity manageable.
  _buildPreviewEventItem(event, index, context) {
    const { mode } = context;
    const item = document.createElement("li");
    item.className = "list-group-item py-2";

    const rawId = this.getEventPrimaryId(event);
    const normalizedId = this.normalizeEventId(rawId);

    const contentTarget =
      mode === "manual"
        ? this._buildManualSelectionItem(item, index, rawId, normalizedId)
        : item;

    const title = document.createElement("strong");
    title.textContent = event?.title || gettext("Untitled event");
    contentTarget.appendChild(title);

    const metaParts = this._buildPreviewMetaParts(event, context);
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
      this._recordPreviewEvent(event, rawId, normalizedId, mode);
    }

    return item;
  },

  // Create the manual-mode checkbox, wire its selection state, and return the
  // content target the rest of the item should be appended to.
  _buildManualSelectionItem(item, index, rawId, normalizedId) {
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

    const contentTarget = this._attachManualSelectionControls(
      item,
      checkbox,
      checkboxId,
    );

    if (isSelected) {
      item.classList.add("active");
    }

    return contentTarget;
  },

  // Assemble the meta line parts (start date, library/location, categories,
  // price) for a preview event.
  _buildPreviewMetaParts(event, context) {
    const { selectedLibrarySet, selectedCategorySet, categoryLookup } = context;
    const metaParts = [];

    const startDate = this.formatDateTime(event?.date_time?.start);
    if (startDate) metaParts.push(startDate);

    const venue = getEventVenue(event, selectedLibrarySet);
    if (venue) {
      metaParts.push(venue);
    } else {
      const fallbackLocation =
        event?.address?.street || event?.location || event?.venue_name || "";
      if (fallbackLocation) metaParts.push(fallbackLocation);
    }

    const categoryMatches = this.getEventCategoryMatches(
      event,
      selectedCategorySet,
      categoryLookup,
    );
    if (categoryMatches.length > 0) {
      metaParts.push(`${gettext("Categories")}: ${categoryMatches.join(", ")}`);
    }

    const eventPrice = this.getEventPrice(event);
    if (eventPrice) metaParts.push(eventPrice);

    return metaParts;
  },

  // Track a rendered event and refresh its stored meta when it is a manual
  // selection.
  _recordPreviewEvent(event, rawId, normalizedId, mode) {
    this.latestFetchedEvents.set(normalizedId, { id: rawId, event });

    if (
      mode === "manual" &&
      this.manualSelectedEvents instanceof Map &&
      this.manualSelectedEvents.has(normalizedId)
    ) {
      const meta = this.buildEventMeta(event, rawId, this.latestLookupContext);
      this.manualSelectedEvents.set(normalizedId, meta);
    }
  },
};
