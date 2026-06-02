// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * kmdForeningsportalenSlideType.js
 * KMD Foreningsportalen slide type definition
 ************************************************************/

import { BASE_URL } from "../../../../../utils/constants.js";
import { gettext, translateHTML } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";
import {
  escapeHTML,
  SKIP_SEPARATOR,
  splitSkipValues,
  splitSkipValuesStrict,
} from "../../../../../utils/utils.js";

export const KmdForeningsportalenSlideType = {
  name: gettext("KMD - Foreningsportalen"),
  description: "Display booking overview from KMD Foreningsportalen system",
  categoryId: 1,

  ...getDefaultSlideSettings(),

  _locationsData: null,
  /** @type {AbortController | null} */
  _controller: null,

  async fetchLocationsData() {
    if (this._locationsData) return this._locationsData;

    try {
      const token = localStorage.getItem("accessToken");
      const response = await fetch(`${BASE_URL}/api/kmd/locations`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        throw new Error(
          `Failed to fetch locations data: ${response.statusText}`,
        );
      }

      this._locationsData = await response.json();
      return this._locationsData;
    } catch (error) {
      console.error("Error fetching locations data:", error);
      return {};
    }
  },

  getDefaultConfig(existingConfig = {}) {
    const config = existingConfig || {};
    return {
      location: config.location || "",
      sub_locations: config.sub_locations || [],
      // Marquee-only: use infinite-marquee like WinKAS (scroll 1..10)
      scroll_speed: config.scroll_speed || 5,
      skipped_events: config.skipped_events || "",
      skipped_events_booked_by: config.skipped_events_booked_by || "",
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const locationsData = await this.fetchLocationsData();
      this.currentLocationsData = locationsData;
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/kmd-foreningsportalen-form",
        "KMD Foreningsportalen Form",
        () => {
          translateHTML(); // Translate after loading template
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating KMD Foreningsportalen form:", error);
      return getErrorTemplate(
        `Could not initialize KMD Foreningsportalen form: ${error.message}`,
        "KMD Foreningsportalen Form",
      );
    }
  },

  populateFormData(config) {
    this.populateLocationOptions(config.location);
    this.updateSubLocationOptions(config.location, config.sub_locations);
    this.ensureSkippedEventsInput(
      config.skipped_events,
      config.skipped_events_booked_by,
    );

    // Populate marquee (scroll speed) control
    const scrollSpeedInput = document.getElementById("scroll-speed");
    const scrollSpeedValue = document.getElementById("scroll-speed-value");

    if (scrollSpeedInput) {
      scrollSpeedInput.value = config.scroll_speed || 5;
    }
    if (scrollSpeedValue) {
      scrollSpeedValue.textContent = scrollSpeedInput
        ? scrollSpeedInput.value
        : config.scroll_speed || 5;
    }
  },

  // Render both skipped-events lists (by title and by organizer) from their hidden inputs
  _renderSkippedEventsList() {
    const titleHidden = document.getElementById("skipped-events-title-input");
    const titleList = document.getElementById("skipped-events-title-list");
    const bookedByHidden = document.getElementById(
      "skipped-events-booked-by-input",
    );
    const bookedByList = document.getElementById(
      "skipped-events-booked-by-list",
    );
    if (!titleHidden || !titleList || !bookedByHidden || !bookedByList) return;

    [
      [titleList, titleHidden, splitSkipValues],
      [bookedByList, bookedByHidden, splitSkipValuesStrict],
    ].forEach(([list, hidden, parse]) => {
      const items = parse(hidden.value);
      list.innerHTML = items
        .map(
          (item) => `
            <div class="d-flex align-items-center mb-1 skipped-event-item" data-value="${escapeHTML(item)}">
              <span class="badge bg-secondary py-2">${escapeHTML(item)}</span>
              <button type="button" class="btn btn-sm btn-outline-danger remove-skipped-event" aria-label="Remove">&minus;</button>
            </div>
          `,
        )
        .join("");
    });
  },

  ensureSkippedEventsInput(titleValue, bookedByValue) {
    const container = document.getElementById("skipped-events-container");
    const existingTitleHidden = document.getElementById(
      "skipped-events-title-input",
    );
    const existingBookedByHidden = document.getElementById(
      "skipped-events-booked-by-input",
    );

    if (existingTitleHidden && existingBookedByHidden) {
      existingTitleHidden.value = titleValue || "";
      existingBookedByHidden.value = bookedByValue || "";
      this._renderSkippedEventsList();
      return;
    }

    if (!container) return;

    container.innerHTML = `
      <div class="col-12">
        <label class="form-label" for="skipped-events-title-input-field">${gettext("Skipped Events")}</label>
      </div>

      <!-- skipped by "title" -->
      <div class="col-6 border-end border-gray">
        <div class="d-flex gap-2 mb-2">
          <input type="text" class="form-control" id="skipped-events-title-input-field" placeholder="${gettext("Add event title, press + to add")}">
          <button type="button" id="add-skipped-event-title-btn" class="btn btn-primary">+</button>
        </div>
        <div class="mb-2 bg-secondary-accent p-2 rounded text-black">${gettext("Events with these exact titles will be hidden from the display.")}</div>

        <div id="skipped-events-title-list" class="d-flex gap-2 flex-wrap"></div>
        <input type="hidden" id="skipped-events-title-input" value="${escapeHTML(titleValue || "")}">
      </div>

      <!-- skipped by "booked-by" -->
      <div class="col-6">
        <div class="d-flex gap-2 mb-2">
          <input type="text" class="form-control" id="skipped-events-booked-by-input-field" placeholder="${gettext("Add event organizer, press + to add")}">
          <button type="button" id="add-skipped-event-booked-by-btn" class="btn btn-primary">+</button>
        </div>
        <div class="mb-2 bg-secondary-accent p-2 rounded text-black">${gettext("Events with these exact organizers will be hidden from the display.")}</div>

        <div id="skipped-events-booked-by-list" class="d-flex gap-2 flex-wrap"></div>
        <input type="hidden" id="skipped-events-booked-by-input" value="${escapeHTML(bookedByValue || "")}">
      </div>
    `;

    this._renderSkippedEventsList();
  },

  populateLocationOptions(selectedLocation) {
    const locationSelect = document.getElementById("location-input");
    if (!locationSelect || !this.currentLocationsData) return;

    locationSelect.innerHTML = `<option value="">${gettext("Select a location...")}</option>`;

    Object.entries(this.currentLocationsData).forEach(([key, value]) => {
      const option = document.createElement("option");
      option.value = key;
      // try to match common shape: prefer location_name, fallback to name
      option.textContent = value.location_name || value.name || key;
      option.selected = key === selectedLocation;
      locationSelect.appendChild(option);
    });
  },

  updateSubLocationOptions(selectedLocation, selectedSubLocations = []) {
    const subLocationsSection = document.getElementById(
      "sub-locations-section",
    );
    const multiSelectContainer = document.getElementById(
      "multiSelectContainer",
    );
    const noLocationsMessage = document.getElementById("no-locations-message");

    if (!selectedLocation || !this.currentLocationsData[selectedLocation]) {
      if (subLocationsSection) subLocationsSection.style.display = "none";
      return;
    }

    // Show sub-locations section
    if (subLocationsSection) subLocationsSection.style.display = "block";

    // Clear existing sub-locations
    if (multiSelectContainer) multiSelectContainer.innerHTML = "";
    if (noLocationsMessage) noLocationsMessage.style.display = "none";

    const subLocations = this.currentLocationsData[selectedLocation];

    if (
      !subLocations ||
      (Array.isArray(subLocations) && subLocations.length === 0) ||
      (typeof subLocations === "object" &&
        Object.keys(subLocations).length === 0)
    ) {
      if (noLocationsMessage) {
        noLocationsMessage.textContent =
          "No sub-locations available for this location.";
        noLocationsMessage.style.display = "block";
      }
      return;
    }

    // Create checkboxes in a grid layout
    // Support both array-of-values and object map shapes
    if (Array.isArray(subLocations)) {
      subLocations.forEach((subLocation) => {
        const valueStr = String(subLocation);
        const isChecked = selectedSubLocations.includes(valueStr);
        const checkboxHtml = `
          <div class="col-md-6 col-lg-4 mb-2">
            <div class="form-check">
              <input class="form-check-input sub_loc_box" type="checkbox" value="${escapeHTML(valueStr)}" id="sub-loc-${escapeHTML(valueStr)}" ${isChecked ? "checked" : ""}>
              <label class="form-check-label" for="sub-loc-${escapeHTML(valueStr)}">
                ${escapeHTML(valueStr)}
              </label>
            </div>
          </div>
        `;
        if (multiSelectContainer)
          multiSelectContainer.insertAdjacentHTML("beforeend", checkboxHtml);
      });
    } else {
      Object.entries(subLocations).forEach(([key, value]) => {
        const isChecked = selectedSubLocations.includes(key);
        const label = value && value.name ? value.name : key;
        const checkboxHtml = `
          <div class="col-md-6 col-lg-4 mb-2">
            <div class="form-check">
              <input class="form-check-input sub_loc_box" type="checkbox" value="${escapeHTML(key)}" id="sub-loc-${escapeHTML(key)}" ${isChecked ? "checked" : ""}>
              <label class="form-check-label" for="sub-loc-${escapeHTML(key)}">
                ${escapeHTML(label)}
              </label>
            </div>
          </div>
        `;
        if (multiSelectContainer)
          multiSelectContainer.insertAdjacentHTML("beforeend", checkboxHtml);
      });
    }

    // Reset "Select All" checkbox
    const allSelector = document.querySelector("#all-selector");
    if (allSelector) allSelector.checked = false;
  },

  _setupSkippedEventsListeners(signal) {
    const elements = {
      addTitleBtn: document.getElementById("add-skipped-event-title-btn"),
      addBookedByBtn: document.getElementById(
        "add-skipped-event-booked-by-btn",
      ),
      skippedTitleField: document.getElementById("skipped-events-title-input"),
      skippedBookedByField: document.getElementById(
        "skipped-events-booked-by-input",
      ),
      skippedTitleTextField: document.getElementById(
        "skipped-events-title-input-field",
      ),
      skippedBookedByTextField: document.getElementById(
        "skipped-events-booked-by-input-field",
      ),
      skippedTitleList: document.getElementById("skipped-events-title-list"),
      skippedBookedByList: document.getElementById(
        "skipped-events-booked-by-list",
      ),
    };

    if (
      !elements.addTitleBtn ||
      !elements.addBookedByBtn ||
      !elements.skippedTitleTextField ||
      !elements.skippedBookedByTextField ||
      !elements.skippedTitleField ||
      !elements.skippedBookedByField
    )
      return;

    const addHandler = (textField, field, parse) => {
      const val = textField.value.trim();
      if (!val) return;

      const items = parse(field.value);
      if (!items.includes(val)) {
        items.push(val);
        field.value = items.join(SKIP_SEPARATOR);
        textField.value = "";
        this._renderSkippedEventsList();
      }
    };

    [
      [
        elements.skippedTitleTextField,
        elements.skippedTitleField,
        elements.addTitleBtn,
        splitSkipValues,
      ],
      [
        elements.skippedBookedByTextField,
        elements.skippedBookedByField,
        elements.addBookedByBtn,
        splitSkipValuesStrict,
      ],
    ].forEach(([textField, field, addBtn, parse]) => {
      addBtn.addEventListener(
        "click",
        () => addHandler(textField, field, parse),
        { signal },
      );
      textField.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addHandler(textField, field, parse);
          }
        },
        { signal },
      );
    });

    [
      [elements.skippedTitleList, elements.skippedTitleField, splitSkipValues],
      [
        elements.skippedBookedByList,
        elements.skippedBookedByField,
        splitSkipValuesStrict,
      ],
    ].forEach(([list, field, parse]) => {
      if (!list) return;
      list.addEventListener(
        "click",
        (e) => {
          if (!e.target.classList.contains("remove-skipped-event")) return;

          const item = e.target.closest(".skipped-event-item");
          if (!item) return;

          const items = parse(field.value).filter(
            (i) => i !== item.dataset.value,
          );
          field.value = items.join(SKIP_SEPARATOR);
          this._renderSkippedEventsList();
        },
        { signal },
      );
    });

    this._renderSkippedEventsList();
  },

  setupFormEventListeners() {
    const locationSelect = document.getElementById("location-input");
    const allSelector = document.getElementById("all-selector");
    const scrollSpeedInput = document.getElementById("scroll-speed");
    const scrollSpeedValue = document.getElementById("scroll-speed-value");

    if (!locationSelect) {
      setTimeout(() => this.setupFormEventListeners(), 100);
      return;
    }

    this._controller = new AbortController();
    const { signal } = this._controller;

    locationSelect.addEventListener(
      "change",
      (event) => this.updateSubLocationOptions(event.target.value),
      { signal },
    );

    allSelector?.addEventListener(
      "change",
      (ev) => {
        document
          .querySelectorAll(".sub_loc_box")
          .forEach((cb) => (cb.checked = ev.target.checked));
      },
      { signal },
    );

    if (scrollSpeedInput && scrollSpeedValue) {
      scrollSpeedInput.addEventListener(
        "input",
        (e) => (scrollSpeedValue.textContent = e.target.value),
        { signal },
      );
    }

    this._setupSkippedEventsListeners(signal);
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
    this.currentLocationsData = null;
  },

  async generateSlide(config) {
    const params = {
      location: config.location || "",
      sub_locations: (config.sub_locations || []).join(SKIP_SEPARATOR),
      // marquee mode
      continuous_scroll: "1",
      scroll_speed: config.scroll_speed || 5,
      skipped_events: config.skipped_events || "",
      skipped_events_booked_by: config.skipped_events_booked_by || "",
    };

    return generateSlideUrl(
      "/slide-types/kmd-foreningsportalen",
      params,
      "KMD Foreningsportalen",
    );
  },

  extractFormData() {
    const locationSelect = document.getElementById("location-input");
    const subLocationCheckboxes = document.querySelectorAll(
      ".sub_loc_box:checked",
    );

    const scrollSpeedInput = document.getElementById("scroll-speed");
    const skippedTitleInput = document.getElementById(
      "skipped-events-title-input",
    );
    const skippedBookedByInput = document.getElementById(
      "skipped-events-booked-by-input",
    );

    const subLocations = Array.from(subLocationCheckboxes).map(
      (checkbox) => checkbox.value,
    );

    return {
      location: locationSelect?.value || "",
      sub_locations: subLocations,
      // marquee-only mode
      continuous_scroll: true,
      scroll_speed: scrollSpeedInput ? Number(scrollSpeedInput.value) : 5,
      skipped_events: skippedTitleInput ? skippedTitleInput.value.trim() : "",
      skipped_events_booked_by: skippedBookedByInput
        ? skippedBookedByInput.value.trim()
        : "",
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    // Check if location is selected
    if (!data.location) {
      alert("Please select a location.");
      return false;
    }

    // Check if at least one sub-location is selected
    if (!data.sub_locations || data.sub_locations.length === 0) {
      alert("Please select at least one sub-location to display bookings.");
      return false;
    }

    // ensure scroll speed is within the allowed 1..10 range (marquee)
    if (
      isNaN(data.scroll_speed) ||
      data.scroll_speed < 1 ||
      data.scroll_speed > 10
    ) {
      alert("Scroll speed must be a number between 1 (fast) and 10 (slow).");
      return false;
    }

    return true;
  },

  generateSlideData() {
    const config = this.extractFormData();
    const defaults = getDefaultSlideSettings();

    return {
      backgroundColor: defaults.backgroundColor,
      config: config,
      integrationName: "KMD - Foreningsportalen",
    };
  },
};
