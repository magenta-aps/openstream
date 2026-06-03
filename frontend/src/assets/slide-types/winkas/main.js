// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { queryParams, SKIP_SEPARATOR } from "../../utils/utils";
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
    ? queryParams.sub_locations.split(",")
    : [],
  // Get skipped events from URL, default to empty string
  skipped_events_title: queryParams.skipped_events_title || "",
  skipped_events_booked_by: queryParams.skipped_events_booked_by || "",
};

// Marquee options from query params
const scrollSpeed = Number(queryParams.scroll_speed);

const baseUrl = queryParams.baseUrl || BASE_URL;

const headers = buildSlideTypeAuthHeaders();

const fetchLocationData = createLocationDataFetcher({
  url: `${baseUrl}/api/winkas/locations`,
  headers,
  locationKey: config.location,
});

/**
 * Filters the list of bookings based on the skipped_events config.
 * Performs a case-insensitive match on the booking subject.
 */
function filterSkippedEvents(bookings) {
  if (
    (!config.skipped_events_title && !config.skipped_events_booked_by) ||
    !Array.isArray(bookings)
  ) {
    return bookings;
  }

  // contains bookings that should be displayed in the winkas widget
  let displayableBookings = bookings;
  // Split, trim, and lowercase the skipped events list
  const [skippedListTitle, skippedListBookedBy] = [
    config.skipped_events_title,
    config.skipped_events_booked_by,
  ].map((skippedEvents) =>
    skippedEvents
      .split(SKIP_SEPARATOR)
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0),
  );

  /**
   *
   * @param {any} skipList
   * @param {"subject" | "booked_by"} property
   */
  const filterFn = (skipList, property) => {
    return displayableBookings.filter((booking) => {
      // Handle nested booking data structure used in WinKAS
      const bookingData = booking.booking_data || booking;
      const skipField = (bookingData[property] || "").trim().toLowerCase();

      // If subject is in the skipped list, filter it out (return false)
      return !skipList.includes(skipField);
    });
  };

  if (skippedListTitle.length !== 0) {
    displayableBookings = filterFn(skippedListTitle, "subject");
  }

  if (skippedListBookedBy.length !== 0) {
    displayableBookings = filterFn(skippedListBookedBy, "booked_by");
  }

  return displayableBookings;
}

async function fetchAndDisplayBookings() {
  const subLocationsParam = config.sub_locations.join(",");
  await fetchAndRenderBookings({
    doFetch: () =>
      fetch(
        `${baseUrl}/api/winkas/bookings?location=${config.location}&sub_locations=${subLocationsParam}`,
        { method: "GET", headers },
      ),
    getBookings: (data) => data?.bookings,
    getLocationName: (data) => data?.location_name || "",
    filterBookings: filterSkippedEvents,
    createElement: createWinkasBookingElement,
    scrollSpeed,
  });
}

// Parse WinKAS timestamp formats into JS Date objects.
function parseWinKASDate(input) {
  if (!input && input !== 0) return null;
  if (input instanceof Date) return input;

  // numeric timestamp
  if (typeof input === "number" && isFinite(input)) {
    // treat as seconds if small
    const ms = input > 1e12 ? input : input * 1000;
    const d = new Date(ms);
    return isFinite(d.getTime()) ? d : null;
  }

  if (typeof input === "string") {
    // try native parse (ISO etc.)
    const isoTry = new Date(input);
    if (isFinite(isoTry.getTime())) return isoTry;

    // match DD-MM-YYYY HH:MM:SS (WinKAS)
    const m = input
      .trim()
      .match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      const [, dd, mm, yyyy, hh, min, sec] = m;
      const d = new Date(
        parseInt(yyyy, 10),
        parseInt(mm, 10) - 1,
        parseInt(dd, 10),
        parseInt(hh, 10),
        parseInt(min, 10),
        parseInt(sec || "0", 10),
      );
      return isFinite(d.getTime()) ? d : null;
    }
  }

  return null;
}

function createWinkasBookingElement(booking, fallbackLocationName = "") {
  // booking expected shape: { sub_location, sub_location_id, booking_data: { subject, start, stop, booked_by } }
  const bookingData = booking.booking_data || booking;
  const locationName =
    booking.sub_location || booking.location_name || fallbackLocationName || "";

  return createBookingEntryElement({
    startTime: parseWinKASDate(bookingData.start),
    endTime: parseWinKASDate(bookingData.stop),
    title: bookingData.subject || "Untitled Booking",
    locationName,
    organizer: bookingData.booked_by,
  });
}

// Initialize the slide when DOM is loaded
initBookingListSlide({ fetchLocationData, fetchAndDisplayBookings });
