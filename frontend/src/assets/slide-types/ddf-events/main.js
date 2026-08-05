import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { queryParams, queryParamsAll } from "../../utils/utils";
import {
  buildSlideTypeAuthHeaders,
  parseSelectedEventIds,
} from "../shared/slideTypeCommon.js";
import {
  buildLibraryMatchSet,
  fetchDdfEvents,
  getEventVenue,
  getEventPrice,
} from "../../utils/ddfEventUtils.js";
import QRCode from "qrcode";

// Parse config from query parameters.
// Library names arrive as repeated parameters and are kept intact — a branch
// name can contain a comma ("Biblioteksvogne, servicepunkter og bogbilen"), so
// splitting here would send the API two fragments that match nothing.
const parsedLibraries = (() => {
  const primary = queryParamsAll.libraries?.length
    ? queryParamsAll.libraries
    : queryParamsAll.branches || [];
  const values = primary.length > 0 ? primary : queryParamsAll.library || [];
  return values
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
})();

// Repeated parameters as well, for the same reason and to stay symmetric with
// the library list.
const parsedCategories = (() => {
  const values = queryParamsAll.categories?.length
    ? queryParamsAll.categories
    : queryParamsAll.category || [];
  return values
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
})();

// Venue names can contain commas, so they arrive as repeated parameters.
const parsedLocations = (queryParamsAll.locations || [])
  .map((value) => value.trim())
  .filter((value) => value.length > 0);

const parsedEventIds = parseSelectedEventIds();

const selectionMode =
  (queryParams.selectionMode || "").toLowerCase() === "manual"
    ? "manual"
    : "automatic";

const config = {
  kommune: queryParams.kommune || "",
  libraries: parsedLibraries,
  library: parsedLibraries[0] || queryParams.library || "",
  locations: parsedLocations,
  categories: parsedCategories,
  category: parsedCategories[0] || queryParams.category || "",
  days: selectionMode === "manual" ? "0" : queryParams.days || "7",
  layout: queryParams.layout || "vertical",
  showSubtitle: queryParams.showSubtitle === "true",
  showDescription: queryParams.showDescription === "true",
  showQr: queryParams.showQr === "true",
  showDateTime: queryParams.showDateTime !== "false",
  showLocation: queryParams.showLocation !== "false",
  showTitle: queryParams.showTitle !== "false",
  showPrice: queryParams.showPrice === "true",
  showFreeEvents: queryParams.showFreeEvents !== "false",
  showPaidEvents: queryParams.showPaidEvents !== "false",
  slideDuration: parseInt(queryParams.slideDuration) || 10,
  selectionMode,
  selectedEventIds: parsedEventIds,
};

document
  .getElementById("eventsCarousel")
  .setAttribute("data-bs-interval", config.slideDuration * 1000);

const baseUrl = queryParams.baseUrl || BASE_URL;

const headers = buildSlideTypeAuthHeaders();

// Fetch events based on config
async function fetchEvents() {
  if (
    config.selectionMode === "manual" &&
    config.selectedEventIds.length === 0
  ) {
    displayEventsInCarousel([]);
    return;
  }

  const events = await fetchDdfEvents({ baseUrl, headers, ...config });
  // A null result means the request itself failed. Fall through to the empty
  // state rather than leaving the slide blank with no explanation.
  displayEventsInCarousel(events || []);
}

function displayEventsInCarousel(events) {
  const carouselInner = document.getElementById("carouselInner");
  carouselInner.innerHTML = "";

  const selectedLibrarySet = buildLibraryMatchSet(config.libraries);
  if (events.length === 0) {
    let emptyMessage = "No events found";
    if (config.selectionMode === "manual") {
      emptyMessage =
        config.selectedEventIds.length === 0
          ? "No events selected"
          : "Selected events are not available for the current filters.";
    }

    carouselInner.innerHTML = `
      <div class="carousel-item active">
        <div class="d-flex justify-content-center align-items-center" style="height: 100vh; color:#333;">
          ${emptyMessage}
        </div>
      </div>`;
    return;
  }

  events.forEach((event, index) => {
    const vm = buildEventViewModel(event, index, selectedLibrarySet);
    carouselInner.insertAdjacentHTML(
      "beforeend",
      buildCarouselItemMarkup(vm, index),
    );

    if (config.showQr && vm.qrValue) {
      renderEventQrCode(index, vm.qrValue);
    }
  });
}

/** Format an event's start as "1. januar kl. 12:00" (da-DK), or "" if invalid. */
function formatEventDateTime(event) {
  const startDate = new Date(event.date_time?.start);
  if (!(startDate instanceof Date) || isNaN(startDate)) {
    return "";
  }
  // Format date without year: "1. januar kl. 12:00"
  return (
    startDate.toLocaleDateString("da-DK", {
      day: "numeric",
      month: "long",
    }) +
    " kl. " +
    startDate.toLocaleTimeString("da-DK", {
      hour: "2-digit",
      minute: "2-digit",
    })
  );
}

/**
 * Build the location markup for an event: the venue (an off-site location, or
 * the branch list filtered to the selected libraries), honoring the
 * showLocation toggle. Falls back to the street when the event carries no
 * venue at all.
 */
function buildEventLocationMarkup(event, selectedLibrarySet) {
  if (!config.showLocation) return "";

  const location =
    getEventVenue(event, selectedLibrarySet) ||
    String(event.address?.street || "").trim();

  return location ? `<span class="event-location">${location}</span>` : "";
}

/**
 * Compute the display strings for a single event (image, title, date, location,
 * price, body, QR value) honoring the configured visibility toggles.
 */
function buildEventViewModel(event, index, selectedLibrarySet) {
  const isActive = index === 0 ? "active" : "";
  const imageUrl = event.image?.url || "https://via.placeholder.com/800x400";
  const title = event.title || "Untitled Event";
  const subtitle = event.subtitle || "";
  const titleMarkup = config.showTitle
    ? `<div class="event-title">${title}</div>`
    : "";
  const description = config.showSubtitle ? subtitle : "";
  const dateInfo = config.showDateTime ? formatEventDateTime(event) : "";
  const locationMarkup = buildEventLocationMarkup(event, selectedLibrarySet);
  const body = config.showDescription ? event.body : "";
  const qrValue = event.url || "";
  const priceMarkup = config.showPrice
    ? `<span class="event-price">${getEventPrice(event)}</span>`
    : "";

  return {
    isActive,
    imageUrl,
    title,
    titleMarkup,
    description,
    dateInfo,
    locationMarkup,
    body,
    qrValue,
    priceMarkup,
  };
}

/** Carousel item markup for the vertical layout. */
function buildVerticalCarouselItem(vm, index) {
  return `
        <div class="carousel-item vertical ${vm.isActive}" style="--slide-bg: url('${vm.imageUrl}')">
          <div class="col-image" style="height: calc(100vh - 15rem);">
            <img src="${vm.imageUrl}" alt="${vm.title}" class="p-1">
          </div>
          <div class="vertical-layout-bottom">
            <div class="vertical-layout-text">
              ${vm.titleMarkup}
              <div class="event-description">${vm.description}</div>
              <div class="event-meta">
                ${vm.dateInfo ? `<span class="event-date">${vm.dateInfo}</span>` : ""}
                ${vm.locationMarkup}
                ${vm.priceMarkup}
              </div>
              <div class="event-address"></div>
              <div class="event-body">${vm.body}</div>
            </div>
            ${config.showQr ? `<div class="vertical-layout-qr"><div id="qrcode-${index}"></div></div>` : ``}
          </div>
        </div>
      `;
}

/** Carousel item markup for the default (horizontal) layout. */
function buildHorizontalCarouselItem(vm, index) {
  return `
        <div class="carousel-item ${vm.isActive}" style="--slide-bg: url('${vm.imageUrl}')">
          <div class="row g-0">
            <div class="col-6 col-image h-100">
              <img src="${vm.imageUrl}" alt="${vm.title}">
            </div>
            <div class="col-6 col-info">
              ${vm.titleMarkup}
              <div class="event-description">${vm.description}</div>
              <div class="event-meta">
                ${vm.dateInfo ? `<span class="event-date">${vm.dateInfo}</span>` : ""}
                ${vm.locationMarkup}
                ${vm.priceMarkup}
              </div>
              ${config.showQr ? `<div class="event-qr"><div id="qrcode-${index}"></div></div>` : ``}
              <div class="event-body">${vm.body}</div>
            </div>
          </div>
        </div>
      `;
}

/** Pick the carousel item markup matching the configured layout. */
function buildCarouselItemMarkup(vm, index) {
  return config.layout === "vertical"
    ? buildVerticalCarouselItem(vm, index)
    : buildHorizontalCarouselItem(vm, index);
}

/** Render a transparent-background QR code into the slide's QR container. */
function renderEventQrCode(index, qrValue) {
  setTimeout(() => {
    const qrContainer = document.getElementById(`qrcode-${index}`);
    if (qrContainer) {
      // Generate QR code with transparent background using npm qrcode package
      QRCode.toCanvas(
        qrValue,
        {
          width: 180,
          margin: 1,
          color: {
            dark: "#000000",
            light: "#00000000", // Transparent background (RGBA)
          },
        },
        function (error, canvas) {
          if (error) {
            console.error("QR code generation error:", error);
            return;
          }
          // Clear container and append the canvas
          qrContainer.innerHTML = "";
          qrContainer.appendChild(canvas);
        },
      );
    }
  }, 0);
}

// Initialize the slide when DOM is loaded
document.addEventListener("DOMContentLoaded", function () {
  fetchEvents();
});
