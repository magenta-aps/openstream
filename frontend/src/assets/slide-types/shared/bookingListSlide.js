// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Shared helpers for booking-list slide types (KMD Foreningsportalen,
// WinKAS, ...). These slides all render a scrolling list of bookings with
// a date header, a time column and a marquee when the list overflows.
import InfiniteMarquee from "vanilla-infinite-marquee";
import { escapeHTML } from "../../utils/utils";
import { gettext } from "../../utils/locales";
import { updateDateHeader } from "./slideTypeCommon.js";

export { buildSlideTypeAuthHeaders } from "./slideTypeCommon.js";

// Maps the 1-10 scroll speed setting to pixels used in the px/sec calculation.
const SCROLL_SPEEDS = {
  1: 20,
  2: 40,
  3: 60,
  4: 80,
  5: 100,
  6: 120,
  7: 140,
  8: 160,
  9: 180,
  10: 200,
};

const DEFAULT_SCROLL_SPEED = 5;

/**
 * Show an error message inside the booking body.
 */
function displayBookingListError(message) {
  const bookingBody = document.getElementById("booking-body");
  if (!bookingBody) return;

  bookingBody.innerHTML = `
    <div class="booking-list">
      <div class="error-message">
        <span class="material-symbols-outlined">error</span>
        <h3>Error</h3>
        <p>${escapeHTML(message)}</p>
      </div>
    </div>
  `;
}

const timeFormatter = new Intl.DateTimeFormat("da-DK", {
  hour: "2-digit",
  minute: "2-digit",
});

function safeFormatTime(d) {
  if (!d || !isFinite(d.getTime())) return "--:--";
  return timeFormatter.format(d);
}

/**
 * Create a `.booking-entry` element for a booking. Times are Date objects
 * (or null); the status class (upcoming/ongoing/completed) is derived from
 * them. All text fields are HTML-escaped.
 */
export function createBookingEntryElement({
  startTime,
  endTime,
  title,
  locationName,
  organizer,
}) {
  const startTimeStr = safeFormatTime(startTime);
  const endTimeStr = safeFormatTime(endTime);

  const now = new Date();
  let statusClass = "upcoming";
  if (startTime && endTime) {
    if (now >= startTime && now <= endTime) statusClass = "ongoing";
    else if (now > endTime) statusClass = "completed";
  }

  const bookingElement = document.createElement("div");
  bookingElement.className = `booking-entry ${statusClass}`;

  bookingElement.innerHTML = `
    <div class="booking-details">
      <div class="time-column">
        <div class="start-time">${startTimeStr}</div>
        <div class="time-divider"></div>
        <div class="end-time">${endTimeStr}</div>
      </div>
      <div class="booking-info">
        <div class="booking-title">${escapeHTML(title || "")}</div>
        <div class="booking-location"><strong>Lokale:</strong> ${escapeHTML(locationName || "Ikke angivet")}</div>
        ${organizer ? `<div class="booking-organizer"><strong>Arrangør:</strong> ${escapeHTML(organizer)}</div>` : ""}
      </div>
    </div>
  `;

  return bookingElement;
}

/**
 * Render the booking list into #booking-body, updating the location title,
 * showing a "No events" placeholder when empty, and starting an infinite
 * marquee when the list overflows the container.
 *
 * `createElement` maps a raw booking to a DOM element (typically via
 * createBookingEntryElement with provider-specific field mapping).
 */
function renderBookingList({
  locationName,
  bookings,
  createElement,
  scrollSpeed,
}) {
  const locationTitle = document.getElementById("location-title");
  const bookingBody = document.getElementById("booking-body");

  if (!bookingBody) return;

  if (locationTitle && locationName) {
    locationTitle.textContent = locationName;
  }

  bookingBody.innerHTML = "";

  if (!bookings || bookings.length === 0) {
    // Show a single mock booking entry that reads "No events"
    bookingBody.innerHTML = `
      <div class="booking-list">
        <div class="booking-entry no-events">
          <div class="booking-details">
            <div class="time-column">
              <div class="start-time">&nbsp;</div>
              <div class="time-divider" style="visibility: hidden;"></div>
              <div class="end-time">&nbsp;</div>
            </div>
            <div class="booking-info">
              <div class="booking-title">${gettext("No events")}</div>
            </div>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const list = document.createElement("div");
  list.className = "booking-list";

  bookings.forEach((booking) => {
    list.appendChild(createElement(booking));
  });

  bookingBody.appendChild(list);

  // calculate pxPrSec before style.height is set to 100%, so scrollHeight is
  // based on the number of bookings so we can set a proper speed. If we set
  // the style.height first, scrollHeight will be equal to the container
  // height and speed will be way off.
  const speed =
    SCROLL_SPEEDS[Number(scrollSpeed)] || SCROLL_SPEEDS[DEFAULT_SCROLL_SPEED];
  const pxPrSec = (bookingBody.scrollHeight / speed) * 1000;

  bookingBody.style.height = "100%";

  const headerHeight = document.getElementById("header").clientHeight;

  if (list.clientHeight > bookingBody.clientHeight - headerHeight) {
    // Add one empty booking entry to the end of the list if the marquee is
    // running. This creates a visual spacer when the list loops.
    const emptyBooking = document.createElement("div");
    emptyBooking.className = "booking-entry empty-booking-spacer";

    // Add minimal structure to mimic a real booking's height/padding
    emptyBooking.innerHTML = `
      <div class="booking-details">
        <div class="time-column">
          <div class="start-time">&nbsp;</div>
          <div class="time-divider" style="visibility: hidden;"></div>
          <div class="end-time">&nbsp;</div>
        </div>
        <div class="booking-info">
          <div class="booking-title">&nbsp;</div>
          <div class="booking-location">&nbsp;</div>
        </div>
      </div>
    `;
    list.appendChild(emptyBooking);

    new InfiniteMarquee({
      element: "#booking-body",
      speed: pxPrSec,
      direction: "top",
      duplicate: 0, // We handle content duplication / scrolling loop ourselves
    });
  }
}

/**
 * Fetch the locations payload and apply the configured location's name to
 * the #location-title element. Returns the locations payload.
 */
async function fetchLocationTitle({ url, headers, locationKey }) {
  const response = await fetch(url, { method: "GET", headers });

  if (!response.ok) {
    throw new Error(`Failed to fetch location data: ${response.statusText}`);
  }

  const locationData = await response.json();

  const locationTitle = document.getElementById("location-title");
  if (locationTitle && locationData[locationKey]) {
    locationTitle.textContent = locationData[locationKey].location_name;
  }

  return locationData;
}

/**
 * Build a `fetchLocationData` function for a booking-list slide. The returned
 * function fetches the locations payload via {@link fetchLocationTitle} and
 * applies the configured location's title, logging and re-throwing on error.
 */
export function createLocationDataFetcher({ url, headers, locationKey }) {
  return async function fetchLocationData() {
    try {
      await fetchLocationTitle({ url, headers, locationKey });
    } catch (error) {
      console.error("Error fetching location data:", error);
      throw error;
    }
  };
}

/**
 * Shared fetch-and-render flow for booking-list slides. `doFetch` performs
 * the API request; `getBookings`/`getLocationName` read the source-specific
 * response shape; `filterBookings` is applied to the bookings before they
 * are rendered. Fetch and HTTP errors render into the booking body.
 *
 * @param {Object} options
 * @param {() => Promise<Response>} options.doFetch
 * @param {(data: any) => Array|undefined} options.getBookings
 * @param {(data: any) => string|undefined} options.getLocationName
 * @param {(bookings: Array) => Array} options.filterBookings
 * @param {(booking: Object, locationName: string) => HTMLElement} options.createElement
 * @param {number} options.scrollSpeed
 */
export async function fetchAndRenderBookings({
  doFetch,
  getBookings,
  getLocationName,
  filterBookings,
  createElement,
  scrollSpeed,
}) {
  try {
    const response = await doFetch();

    if (!response.ok) {
      console.error(
        "Failed to fetch bookings:",
        response.status,
        response.statusText,
      );
      displayBookingListError("Failed to fetch booking data");
      return;
    }

    const data = await response.json();
    const bookings = filterBookings(getBookings(data) || []);
    const locationName = getLocationName(data);

    renderBookingList({
      locationName,
      bookings,
      createElement: (booking) => createElement(booking, locationName),
      scrollSpeed,
    });
  } catch (error) {
    console.error("Error fetching bookings:", error);
    displayBookingListError("Error loading bookings");
  }
}

/**
 * Standard boot sequence for a booking-list slide: on DOMContentLoaded,
 * render the date header, apply the location title, then fetch and display
 * the bookings. Errors render into the booking body.
 */
export function initBookingListSlide({
  fetchLocationData,
  fetchAndDisplayBookings,
}) {
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      updateDateHeader();
      await fetchLocationData();
      await fetchAndDisplayBookings();
    } catch (error) {
      console.error("Error initializing slide:", error);
      displayBookingListError("Failed to load booking data");
    }
  });
}
