import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { decodeParams } from "../shared/paramSpec.js";
import { kmdForeningsportalenSpec } from "../shared/paramSpecs.js";
import { applyTheme } from "../shared/slideTheme.js";
import {
  buildSlideTypeAuthHeaders,
  createBookingEntryElement,
  fetchAndRenderBookings,
  createLocationDataFetcher,
  initBookingListSlide,
} from "../shared/bookingListSlide.js";

const config = decodeParams(kmdForeningsportalenSpec);
const scrollSpeed = config.scroll_speed;

applyTheme(config);

const headers = buildSlideTypeAuthHeaders();

const fetchLocationData = createLocationDataFetcher({
  url: `${BASE_URL}/api/kmd/locations/`,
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
    (config.skipped_events.length === 0 &&
      config.skipped_events_booked_by.length === 0) ||
    !Array.isArray(bookings)
  ) {
    return bookings;
  }

  // decodeParams already trimmed these; only casing is normalised here.
  // The legacy "__" handling now lives in the slide type, which owns the
  // joined form these lists are stored in.
  const normalize = (values) => values.map((name) => name.toLowerCase());
  const skippedTitles = normalize(config.skipped_events);
  const skippedOrganizers = normalize(config.skipped_events_booked_by);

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
      fetch(`${BASE_URL}/api/kmd/`, {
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
