import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { buildSlideTypeAuthHeaders } from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { ddfEventsApiSpec } from "../shared/paramSpecs.js";
import { applyTheme, textSizeScale, themeInk } from "../shared/slideTheme.js";
import { renderSlideMessage } from "../shared/slideMessage.js";
import { escapeHTML } from "../../utils/utils";
import {
  buildLibraryMatchSet,
  fetchDdfEvents,
  getEventVenue,
  getEventPrice,
} from "../../utils/ddfEventUtils.js";
import QRCode from "qrcode";

// The spec decodes every parameter, including the lists — which arrive as
// repeated parameters and are kept intact, since a branch or venue name can
// contain a comma ("Biblioteksvogne, servicepunkter og bogbilen").
const decoded = decodeParams(ddfEventsApiSpec);

const config = {
  ...decoded,
  // fetchDdfEvents still takes the singular legacy fields; keep them pinned to
  // the head of each list.
  library: decoded.libraries[0] || decoded.library,
  category: decoded.categories[0] || decoded.category,
  selectedEventIds: decoded.eventIds,
};

applyTheme(config);

// Read by the title's and the description's line clamps in the vertical
// layout's bottom band.
document.documentElement.style.setProperty(
  "--ddf-title-lines",
  String(config.titleMaxLines),
);
document.documentElement.style.setProperty(
  "--ddf-description-lines",
  String(config.descriptionMaxLines),
);

// The QR is a canvas, so it has to be drawn at its final size rather than
// scaled by CSS afterwards. 180px is the size it has always been at the default
// step; the smaller steps shrink it in step with the text, or the bottom band
// would stay as tall as the code inside it however small the text got.
const QR_BASE_SIZE = 180;
const qrSize = Math.round(QR_BASE_SIZE * textSizeScale(config.textSize));

document
  .getElementById("eventsCarousel")
  .setAttribute("data-bs-interval", config.slideDuration * 1000);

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

  const events = await fetchDdfEvents({
    baseUrl: BASE_URL,
    headers,
    ...config,
  });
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

    const item = document.createElement("div");
    item.className = "carousel-item active";
    renderSlideMessage(item, { title: emptyMessage });
    carouselInner.appendChild(item);
    return;
  }

  events.forEach((event, index) => {
    const vm = buildEventViewModel(event, index, selectedLibrarySet);
    carouselInner.insertAdjacentHTML(
      "beforeend",
      buildCarouselItemMarkup(vm, index),
    );

    if (config.showQr && vm.qrValue) {
      renderEventQrCode(index, vm.qrValue, qrSize);
    }
  });
}

/**
 * The event's short plain-text teaser. `body` is the full event page — headings,
 * lists and links, a median of ~750 characters and up to several thousand —
 * which a slide can neither fit nor style; `description` is the one or two
 * sentences written to introduce it. The body's text is only a fallback for a
 * feed that leaves the teaser empty.
 */
function eventDescription(event) {
  const teaser = (event.description || "").trim();
  if (teaser) return teaser;
  if (!event.body) return "";
  const text = new DOMParser().parseFromString(event.body, "text/html").body
    .textContent;
  return text.replace(/\s+/g, " ").trim();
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
 * showLocation toggle. Falls back to a placeholder when the event carries no
 * venue at all.
 */
function buildEventLocationMarkup(event, selectedLibrarySet) {
  if (!config.showLocation) return "";

  const location =
    getEventVenue(event, selectedLibrarySet) || "Lokation ikke angivet";

  return `<span class="event-location">${escapeHTML(location)}</span>`;
}

/**
 * Compute the display strings for a single event (image, title, date, location,
 * price, description, QR value) honoring the configured visibility toggles.
 */
function buildEventViewModel(event, index, selectedLibrarySet) {
  const isActive = index === 0 ? "active" : "";
  const imageUrl = event.image?.url || "https://via.placeholder.com/800x400";
  const title = event.title || "Untitled Event";
  const subtitle = event.subtitle || "";
  const titleMarkup = config.showTitle
    ? `<div class="event-title">${escapeHTML(title)}</div>`
    : "";
  const shownSubtitle = config.showSubtitle ? subtitle : "";
  // Only emitted when there is something to show. The element used to be
  // `display: none` unconditionally, so an always-present empty <div> would
  // now push the panel's content down for every slide that has the toggle off.
  const subtitleMarkup = shownSubtitle
    ? `<div class="event-subtitle">${escapeHTML(shownSubtitle)}</div>`
    : "";
  const description = config.showDescription ? eventDescription(event) : "";
  const descriptionMarkup = description
    ? `<div class="event-description">${escapeHTML(description)}</div>`
    : "";
  const dateInfo = config.showDateTime ? formatEventDateTime(event) : "";
  const locationMarkup = buildEventLocationMarkup(event, selectedLibrarySet);
  const qrValue = event.url || "";
  const priceMarkup = config.showPrice
    ? `<span class="event-price">${escapeHTML(getEventPrice(event))}</span>`
    : "";

  return {
    isActive,
    imageUrl,
    title,
    titleMarkup,
    subtitleMarkup,
    dateInfo,
    locationMarkup,
    descriptionMarkup,
    qrValue,
    priceMarkup,
  };
}

/** Carousel item markup for the vertical layout. */
function buildVerticalCarouselItem(vm, index) {
  return `
        <div class="carousel-item vertical ${vm.isActive}" style="--slide-bg: url('${vm.imageUrl}')">
          <div class="col-image">
            <img src="${vm.imageUrl}" alt="${escapeHTML(vm.title)}" class="p-1">
          </div>
          <div class="vertical-layout-bottom">
            <div class="vertical-layout-text">
              ${vm.titleMarkup}
              ${vm.subtitleMarkup}
              <div class="event-meta">
                ${vm.dateInfo ? `<span class="event-date">${escapeHTML(vm.dateInfo)}</span>` : ""}
                ${vm.locationMarkup}
                ${vm.priceMarkup}
              </div>
              ${vm.descriptionMarkup}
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
              <img src="${vm.imageUrl}" alt="${escapeHTML(vm.title)}">
            </div>
            <div class="col-6 col-info">
              ${vm.titleMarkup}
              ${vm.subtitleMarkup}
              <div class="event-meta">
                ${vm.dateInfo ? `<span class="event-date">${escapeHTML(vm.dateInfo)}</span>` : ""}
                ${vm.locationMarkup}
                ${vm.priceMarkup}
              </div>
              ${vm.descriptionMarkup}
              ${config.showQr ? `<div class="event-qr"><div id="qrcode-${index}"></div></div>` : ``}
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
function renderEventQrCode(index, qrValue, size) {
  setTimeout(() => {
    const qrContainer = document.getElementById(`qrcode-${index}`);
    if (qrContainer) {
      // Transparent background, so the code sits on the panel rather than in a
      // white plate. That is also why the modules have to follow the theme: on
      // a dark theme a black-on-nothing code is a black square on a dark
      // surface. Read per render, not once, so a theme change is picked up.
      QRCode.toCanvas(
        qrValue,
        {
          width: size,
          margin: 1,
          color: {
            dark: themeInk(),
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
