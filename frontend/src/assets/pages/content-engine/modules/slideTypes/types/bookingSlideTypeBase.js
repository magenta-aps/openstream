/************************************************************
 * bookingSlideTypeBase.js
 * Shared form/lifecycle methods for booking-overview slide
 * types (KMD Foreningsportalen, WinKAS). The concrete slide
 * types spread the base into their definition and provide the
 * provider-specific parts (getDefaultConfig,
 * updateSubLocationOptions, generateSlide, extractFormData,
 * generateSlideData).
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import { applyDefaults } from "../../../../../slide-types/shared/paramSpec.js";
import { populateAppearanceControls } from "./appearanceControls.js";
import {
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

/**
 * Populate the scroll-speed range control and its value display.
 */
function populateScrollSpeedControl(value) {
  const scrollSpeedInput = document.getElementById("scroll-speed");
  const scrollSpeedValue = document.getElementById("scroll-speed-value");

  if (scrollSpeedInput) scrollSpeedInput.value = value;
  if (scrollSpeedValue) scrollSpeedValue.textContent = value;
}

/**
 * Create the shared part of a booking slide type definition.
 *
 * @param {Object} options
 * @param {string} options.locationsEndpoint Full URL of the locations API.
 * @param {string} options.formTemplatePath Path passed to loadFormTemplateWithCallback.
 * @param {string} options.formTitle Human-readable form title (also used in error messages).
 * @param {Object} options.skippedEventsControls Instance from createSkippedEventsControls.
 * @param {string} options.skippedTitleConfigKey Config key holding the skipped titles
 *   ("skipped_events" for KMD, "skipped_events_title" for WinKAS).
 */
export function createBookingSlideTypeBase({
  locationsEndpoint,
  formTemplatePath,
  formTitle,
  skippedEventsControls,
  skippedTitleConfigKey,
  paramSpec,
}) {
  return {
    _locationsData: null,
    /** @type {AbortController | null} */
    _controller: null,

    async fetchLocationsData() {
      if (this._locationsData) return this._locationsData;

      try {
        const token = localStorage.getItem("accessToken");
        const response = await fetch(locationsEndpoint, {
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
        ...applyDefaults(
          { theme: paramSpec.theme, textSize: paramSpec.textSize },
          config,
        ),
        location: config.location || "",
        sub_locations: config.sub_locations || [],
        // Marquee-only: use infinite-marquee (scroll 1..10)
        scroll_speed: config.scroll_speed || 5,
        [skippedTitleConfigKey]: config[skippedTitleConfigKey] || "",
        skipped_events_booked_by: config.skipped_events_booked_by || "",
      };
    },

    async generateForm(existingConfig = null) {
      try {
        this.currentLocationsData = await this.fetchLocationsData();
        const config = this.getDefaultConfig(existingConfig);

        return await loadFormTemplateWithCallback(
          formTemplatePath,
          formTitle,
          () => {
            this.populateFormData(config);
            this.setupFormEventListeners();
          },
        );
      } catch (error) {
        console.error(`Error generating ${formTitle}:`, error);
        return getErrorTemplate(
          `Could not initialize ${formTitle}: ${error.message}`,
          formTitle,
        );
      }
    },

    populateFormData(config) {
      this.populateLocationOptions(config.location);
      this.updateSubLocationOptions(config.location, config.sub_locations);
      skippedEventsControls.ensureInput(
        config[skippedTitleConfigKey],
        config.skipped_events_booked_by,
      );
      populateScrollSpeedControl(config.scroll_speed || 5);
      populateAppearanceControls(config, { spec: paramSpec });
    },

    populateLocationOptions(selectedLocation) {
      const locationSelect = document.getElementById("location-input");
      if (!locationSelect || !this.currentLocationsData) return;

      locationSelect.innerHTML = "";
      locationSelect.add(new Option(gettext("Select a location..."), ""));

      Object.entries(this.currentLocationsData).forEach(([key, value]) => {
        // try to match common shape: prefer location_name, fallback to name
        const label = value.location_name || value.name || key;
        locationSelect.add(
          new Option(label, key, false, key === selectedLocation),
        );
      });
    },

    setupFormEventListeners() {
      const locationSelect = document.getElementById("location-input");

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

      const allSelector = document.getElementById("all-selector");
      allSelector?.addEventListener(
        "change",
        (ev) => {
          document
            .querySelectorAll(".sub_loc_box")
            .forEach((cb) => (cb.checked = ev.target.checked));
        },
        { signal },
      );

      const scrollSpeedInput = document.getElementById("scroll-speed");
      scrollSpeedInput?.addEventListener(
        "input",
        (e) => {
          const display = document.getElementById("scroll-speed-value");
          if (display) display.textContent = e.target.value;
        },
        { signal },
      );

      skippedEventsControls.setupListeners(signal);
    },

    cleanupFormEventListeners() {
      this._controller?.abort();
      this._controller = null;
      this.currentLocationsData = null;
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
  };
}
