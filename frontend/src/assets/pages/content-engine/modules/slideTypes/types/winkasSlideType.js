// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * winkasSlideType.js
 * WinKAS Booking Display slide type definition
 ************************************************************/

import { BASE_URL } from "../../../../../utils/constants.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
} from "../slideTypeUtils.js";
import { gettext } from "../../../../../utils/locales.js";
import { splitSkipValuesStrict } from "../../../../../utils/utils.js";
import { createSkippedEventsControls } from "./skippedEventsControls.js";
import { createBookingSlideTypeBase } from "./bookingSlideTypeBase.js";

const skippedEventsControls = createSkippedEventsControls({
  parseTitleValues: splitSkipValuesStrict,
  parseBookedByValues: splitSkipValuesStrict,
});

export const WinkasSlideType = {
  name: gettext("WinKAS - Bookingoversigt"),
  description: "Display booking overview from WinKAS system",
  categoryId: 1,

  ...getDefaultSlideSettings(),

  ...createBookingSlideTypeBase({
    locationsEndpoint: `${BASE_URL}/api/winkas/locations`,
    formTemplatePath: "/slide-types/winkas-form",
    formTitle: "WinKAS Form",
    skippedEventsControls,
    skippedTitleConfigKey: "skipped_events_title",
  }),

  updateSubLocationOptions(selectedLocation, selectedSubLocations = []) {
    const subLocationsSection = document.getElementById(
      "sub-locations-section",
    );
    const multiSelectContainer = document.getElementById(
      "multiSelectContainer",
    );
    const noLocationsMessage = document.getElementById("no-locations-message");
    const allSelector = document.getElementById("all-selector");

    if (subLocationsSection) subLocationsSection.style.display = "none";
    if (noLocationsMessage) noLocationsMessage.style.display = "none";
    if (multiSelectContainer) multiSelectContainer.innerHTML = "";
    if (allSelector) allSelector.checked = false;

    const locationData = this.currentLocationsData?.[selectedLocation];
    if (!locationData) return;

    if (subLocationsSection) subLocationsSection.style.display = "block";

    const bookables = locationData.bookables;
    if (!bookables || Object.keys(bookables).length === 0) {
      if (noLocationsMessage) {
        noLocationsMessage.textContent =
          "No sub-locations available for this location.";
        noLocationsMessage.style.display = "block";
      }
      return;
    }

    if (multiSelectContainer) {
      multiSelectContainer.innerHTML = Object.entries(bookables)
        .map(
          ([key, value]) => `
        <div class="col-md-6 col-lg-4 mb-2">
          <div class="form-check">
            <input class="form-check-input sub_loc_box" type="checkbox" value="${key}" id="sub-loc-${key}" ${selectedSubLocations.includes(key) ? "checked" : ""}>
            <label class="form-check-label" for="sub-loc-${key}">${value.name}</label>
          </div>
        </div>
      `,
        )
        .join("");
    }
  },

  async generateSlide(config) {
    const params = {
      location: config.location || "",
      sub_locations: (config.sub_locations || []).join(","),
      // Always use marquee (continuous scrolling)
      continuous_scroll: "1",
      scroll_speed: config.scroll_speed || 5,
      skipped_events_title: config.skipped_events_title || "",
      skipped_events_booked_by: config.skipped_events_booked_by,
    };

    return generateSlideUrl("/slide-types/winkas", params, "WinKAS Bookings");
  },

  extractFormData() {
    const subLocations = Array.from(
      document.querySelectorAll(".sub_loc_box:checked"),
    ).map((cb) => cb.value);

    return {
      location: document.getElementById("location-input")?.value || "",
      sub_locations: subLocations,
      continuous_scroll: true,
      scroll_speed: Number(document.getElementById("scroll-speed")?.value || 5),
      skipped_events_title:
        document.getElementById("skipped-events-title-input")?.value.trim() ||
        "",
      skipped_events_booked_by:
        document
          .getElementById("skipped-events-booked-by-input")
          ?.value.trim() || "",
    };
  },

  generateSlideData() {
    const config = this.extractFormData();
    const defaults = getDefaultSlideSettings();

    return {
      backgroundColor: defaults.backgroundColor,
      config: config,
      integrationName: "Winkas",
    };
  },
};
