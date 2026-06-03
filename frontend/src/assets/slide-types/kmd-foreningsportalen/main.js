// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import {
  queryParams,
  splitSkipValues,
  splitSkipValuesStrict,
} from "../../utils/utils";
import {
  buildSlideTypeAuthHeaders,
  createBookingEntryElement,
  fetchAndRenderBookings,
  createLocationDataFetcher,
  initBookingListSlide,
} from "../shared/bookingListSlide.js";

// Parse config from query parameters
const config = {
  location: queryParams.location || "",
  sub_locations: queryParams.sub_locations
    ? splitSkipValues(queryParams.sub_locations)
    : [],
  // Get skipped events from URL, default to empty string
  skipped_events: queryParams.skipped_events || "",
  skipped_events_booked_by: queryParams.skipped_events_booked_by || "",
};

// Marquee options from query params
const scrollSpeed = Number(queryParams.scroll_speed) || 5;

const baseUrl = queryParams.baseUrl || BASE_URL;

const headers = buildSlideTypeAuthHeaders();

const fetchLocationData = createLocationDataFetcher({
  url: `${baseUrl}/api/kmd/locations`,
  headers,
  locationKey: config.location,
});

/**
 * Filters the list of bookings based on the skipped_events config.
 * Hides bookings whose title (Activity) or organizer (CustomerName) is in the
 * respective skip list. Matching is case-insensitive and trimmed.
 */
function filterSkippedEvents(bookings) {
  if (
    (!config.skipped_events && !config.skipped_events_booked_by) ||
    !Array.isArray(bookings)
  ) {
    return bookings;
  }

  // Split, trim, and lowercase both skip lists. Titles may carry legacy "__"
  // data so use the fallback parser; organizers are a new field, so split
  // strictly on SKIP_SEPARATOR.
  const normalize = (values) =>
    values
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0);
  const skippedTitles = normalize(splitSkipValues(config.skipped_events));
  const skippedOrganizers = normalize(
    splitSkipValuesStrict(config.skipped_events_booked_by),
  );

  let displayable = bookings;

  if (skippedTitles.length > 0) {
    displayable = displayable.filter((booking) => {
      const subject = (booking.Activity || booking.ActivityType || "")
        .trim()
        .toLowerCase();
      return !skippedTitles.includes(subject);
    });
  }

  if (skippedOrganizers.length > 0) {
    displayable = displayable.filter((booking) => {
      const organizer = (booking.CustomerName || "").trim().toLowerCase();
      return !skippedOrganizers.includes(organizer);
    });
  }

  return displayable;
}

async function fetchAndDisplayBookings() {
  await fetchAndRenderBookings({
    // KMD backend expects a POST to /api/kmd/ with JSON body { location, sub_locations }
    doFetch: () =>
      fetch(`${baseUrl}/api/kmd/`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          location: config.location,
          sub_locations: config.sub_locations,
        }),
      }),
    // KMD returns shape like { loc_name: "Facility X", data: [...], is_sub_loc: bool }
    getBookings: (data) => data?.data,
    getLocationName: (data) => data?.loc_name || data?.location_name,
    filterBookings: filterSkippedEvents,
    createElement: createKmdBookingElement,
    scrollSpeed,
  });
}

// KMD time strings are like "HH:MM" (FomKlo/TomKlo). Parse them as today with given time.
function parseKmdTime(timeStr) {
  if (!timeStr) return null;
  const m = String(timeStr)
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const [, hh, mm] = m;
  const d = new Date();
  d.setHours(parseInt(hh, 10), parseInt(mm, 10), 0, 0);
  return isFinite(d.getTime()) ? d : null;
}

function createKmdBookingElement(booking, fallbackLocationName = "") {
  // booking shape: { ObjectName, PartOfObjectName, Activity, CustomerName, FomKlo, TomKlo }
  const locationName =
    booking.ObjectName ||
    booking.PartOfObjectName ||
    fallbackLocationName ||
    "";

  return createBookingEntryElement({
    startTime: parseKmdTime(booking.FomKlo || booking.Fom),
    endTime: parseKmdTime(booking.TomKlo || booking.Tom),
    title: booking.Activity || booking.ActivityType || "Aktivitet",
    locationName,
    organizer: booking.CustomerName,
  });
}

initBookingListSlide({ fetchLocationData, fetchAndDisplayBookings });
