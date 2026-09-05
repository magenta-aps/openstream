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
  splitSkipValues,
  splitSkipValuesStrict,
} from "../../../../../utils/utils.js";
import { encodeParams } from "../../../../../slide-types/shared/paramSpec.js";
import { kmdForeningsportalenSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import { createSkippedEventsControls } from "./skippedEventsControls.js";
import { createBookingSlideTypeBase } from "./bookingSlideTypeBase.js";
import { extractAppearanceConfig } from "./appearanceControls.js";

const skippedEventsControls = createSkippedEventsControls({
  parseTitleValues: splitSkipValues,
  parseBookedByValues: splitSkipValuesStrict,
});

export const KmdForeningsportalenSlideType = {
  name: gettext("KMD - Foreningsportalen"),
  description: "Display booking overview from KMD Foreningsportalen system",
  categoryId: 1,
  // Closed integration: only organisations granted this slide type may use it.
  restricted: true,

  ...getDefaultSlideSettings(),

  ...createBookingSlideTypeBase({
    locationsEndpoint: `${BASE_URL}/api/kmd/locations/`,
    formTemplatePath: "/slide-types/kmd-foreningsportalen-form",
    formTitle: "KMD Foreningsportalen Form",
    skippedEventsControls,
    paramSpec: kmdForeningsportalenSpec,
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

  generateSlide(config) {
    // The skip lists are stored in the config as joined strings, so they are
    // split here — on the side that owns that legacy encoding, including the
    // pre-SKIP_SEPARATOR "__" data — and cross the wire as plain lists.
    return generateSlideUrl(
      "/slide-types/kmd-foreningsportalen",
      encodeParams(kmdForeningsportalenSpec, {
        ...config,
        skipped_events: splitSkipValues(config.skipped_events),
        skipped_events_booked_by: splitSkipValuesStrict(
          config.skipped_events_booked_by,
        ),
      }),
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
      scroll_speed: scrollSpeedInput ? Number(scrollSpeedInput.value) : 5,
      skipped_events: skippedTitleInput ? skippedTitleInput.value.trim() : "",
      skipped_events_booked_by: skippedBookedByInput
        ? skippedBookedByInput.value.trim()
        : "",
      ...extractAppearanceConfig(),
    };
  },

  generateSlideData() {
    const defaults = getDefaultSlideSettings();

    return {
      backgroundColor: defaults.backgroundColor,
      integrationName: "KMD - Foreningsportalen",
    };
  },
};
