// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * kmdForeningsportalenSlideType.js
 * KMD Foreningsportalen slide type definition
 ************************************************************/

import { BASE_URL } from "../../../../../utils/constants.js";
import { gettext } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
} from "../slideTypeUtils.js";
import {
  escapeHTML,
  SKIP_SEPARATOR,
  splitSkipValues,
  splitSkipValuesStrict,
} from "../../../../../utils/utils.js";
import { createSkippedEventsControls } from "./skippedEventsControls.js";
import { createBookingSlideTypeBase } from "./bookingSlideTypeBase.js";

const skippedEventsControls = createSkippedEventsControls({
  parseTitleValues: splitSkipValues,
  parseBookedByValues: splitSkipValuesStrict,
});

export const KmdForeningsportalenSlideType = {
  name: gettext("KMD - Foreningsportalen"),
  description: "Display booking overview from KMD Foreningsportalen system",
  categoryId: 1,

  ...getDefaultSlideSettings(),

  ...createBookingSlideTypeBase({
    locationsEndpoint: `${BASE_URL}/api/kmd/locations`,
    formTemplatePath: "/slide-types/kmd-foreningsportalen-form",
    formTitle: "KMD Foreningsportalen Form",
    skippedEventsControls,
    skippedTitleConfigKey: "skipped_events",
  }),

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
