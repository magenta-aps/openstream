// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { queryParams } from "../../utils/utils";
import {
  buildSlideTypeAuthHeaders,
  parseSelectedEventIds,
} from "../shared/slideTypeCommon.js";
import { fetchDdfEvents, getEventPrice } from "../../utils/ddfEventUtils.js";
import QRCode from "qrcode";

// Parse config from query parameters
const parsedLibraries = (() => {
  const primary = queryParams.libraries || queryParams.branches;
  if (primary) {
    return primary
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
  }

  const fallback = queryParams.library;
  return fallback ? [fallback.trim()] : [];
})();

const parsedCategories = (() => {
  if (queryParams.categories) {
    return queryParams.categories
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
  }

  const fallback = queryParams.category;
  return fallback ? [fallback.trim()] : [];
})();

const parsedEventIds = parseSelectedEventIds();

const selectionMode =
  (queryParams.selectionMode || "").toLowerCase() === "manual"
    ? "manual"
    : "automatic";

const config = {
  kommune: queryParams.kommune || "",
  libraries: parsedLibraries,
  library: parsedLibraries[0] || queryParams.library || "",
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
  if (!events) return;

  displayEventsInCarousel(events);
}

function displayEventsInCarousel(events) {
  const carouselInner = document.getElementById("carouselInner");
  carouselInner.innerHTML = "";

  const selectedLibrarySet = new Set(
    (config.libraries || [])
      .map((library) => library.toLowerCase().trim())
      .filter((library) => library.length > 0),
  );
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
 * Build the location markup for an event: the branch list (filtered to the
 * selected libraries) combined with the address sub-location, honoring the
 * showLocation toggle.
 */
function buildEventLocationMarkup(event, selectedLibrarySet) {
  let branches = "";
  if (Array.isArray(event.branches) && event.branches.length > 0) {
    const filteredBranches =
      selectedLibrarySet.size > 0
        ? event.branches.filter((branch) =>
            selectedLibrarySet.has(String(branch).toLowerCase()),
          )
        : event.branches;
    branches = filteredBranches.join(", ");
  }

  // Show general location (e.g. library/branch) and the specific sub-location if available
  const generalLocation = branches;
  const subLocation = event.address
    ? event.address.location || event.address.street || ""
    : "";
  const locationDisplay = !config.showLocation
    ? ""
    : generalLocation && subLocation
      ? ` &nbsp;|&nbsp; ${generalLocation}`
      : generalLocation || subLocation;
  return locationDisplay
    ? `<span class="event-location">${locationDisplay}</span>`
    : "";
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
