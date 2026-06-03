// SPDX-FileCopyrightText: 2026 Magenta ApS <https: //magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import "./style.scss";
import { queryParams } from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";
import { asMarquee, setupStickyHeader } from "../../utils/marqueeUtils";
import {
  buildSlideTypeAuthHeaders,
  parseSelectedEventIds,
} from "../shared/slideTypeCommon.js";
import { fetchDdfEvents, getEventPrice } from "../../utils/ddfEventUtils.js";

/**
 * @typedef {Object} DomCtx
 * @property {HTMLElement} DomCtx.locationTitle
 * @property {HTMLElement} DomCtx.eventContainer
 * @property {HTMLElement} DomCtx.marqueeEl
 * @property {HTMLElement} DomCtx.trackEl
 */

/**
 * @typedef {Object} Ctx
 * @property {string} Ctx.mode
 * @property {string} Ctx.baseUrl
 * @property {string} Ctx.kommune
 * @property {number} Ctx.days
 * @property {Array<string>} Ctx.libraries
 * @property {Array<string>} Ctx.categories
 * @property {number} Ctx.scrollSpeed
 * @property {string} Ctx.selectionMode
 * @property {Array<string>} Ctx.selectedEventIds
 * @property {boolean} Ctx.showFreeEvents
 * @property {boolean} Ctx.showPaidEvents
 * @property {boolean} Ctx.showLocation
 * @property {boolean} Ctx.showSubLocation
 * @property {boolean} Ctx.showPrice
 * @property {string} Ctx.theme
 */

/**
 * @typedef {Object} DDFAPIEvent does not contain all fields returned from the api, only the relevant ones
 * @property {string} DDFAPIEvent.title
 * @property {Object} DDFAPIEvent.date_time
 * @property {string} DDFAPIEvent.date_time.start
 * @property {Array<string>} DDFAPIEvent.branches
 * @property {Object} DDFAPIEvent.address
 * @property {string} DDFAPIEvent.address.street
 * @property {string} DDFAPIEvent.address.location
 * @property {string} DDFAPIEvent.body
 * @property {Object} DDFAPIEvent.ticket_categories
 * @property {Object} DDFAPIEvent.ticket_categories.price
 * @property {string} DDFAPIEvent.ticket_categories.price.currency
 * @property {number} DDFAPIEvent.ticket_categories.price.value
 * @property {string} DDFAPIEvent.url
 */

/**
 * @typedef {Object} DDFEvent
 * @property {string} DDFEvent.title
 * @property {Object} DDFEvent.dateTime
 * @property {string} DDFEvent.dateTime.date
 * @property {string} DDFEvent.dateTime.time
 * @property {string} DDFEvent.location
 * @property {string} DDFEvent.price
 */

/** @type {DomCtx} */
const domCtx = initDomCtx();

const parsedEventIds = parseSelectedEventIds();

/** @type {Ctx} */
const ctx = {
  mode: queryParams.mode,
  baseUrl: queryParams.baseUrl || BASE_URL,
  kommune: queryParams.kommune,
  days: Number(queryParams.days),
  libraries: queryParams.libraries.split(","),
  categories: queryParams.categories?.split(",") ?? [],
  scrollSpeed: Number(queryParams.scrollSpeed),
  selectionMode: queryParams.selectionMode,
  selectedEventIds: parsedEventIds,
  showFreeEvents: stringToBool(queryParams.showFreeEvents),
  showPaidEvents: stringToBool(queryParams.showPaidEvents),
  showLocation: stringToBool(queryParams.showLocation),
  showSubLocation: stringToBool(queryParams.showSubLocation),
  showPrice: stringToBool(queryParams.showPrice),
  theme: queryParams.theme || "dark",
};

let teardownStickyHeader = null;
let destroyMarquee = null;

/**
 * @returns {DomCtx}
 */
function initDomCtx() {
  /** @type {DomCtx} */
  const domCtxPrimitive = {
    locationTitle: null,
    eventContainer: null,
    marqueeEl: null,
    trackEl: null,
  };

  return {
    get locationTitle() {
      if (!domCtxPrimitive.locationTitle) {
        domCtxPrimitive.locationTitle =
          document.getElementById("location-title");
      }

      return domCtxPrimitive.locationTitle;
    },
    get eventContainer() {
      if (!domCtxPrimitive.eventContainer) {
        domCtxPrimitive.eventContainer =
          document.getElementById("event-container");
      }

      return domCtxPrimitive.eventContainer;
    },
    get marqueeEl() {
      if (!domCtxPrimitive.marqueeEl) {
        domCtxPrimitive.marqueeEl = document.querySelector(".marquee");
      }

      return domCtxPrimitive.marqueeEl;
    },
    get trackEl() {
      if (!domCtxPrimitive.trackEl) {
        domCtxPrimitive.trackEl = document.querySelector(".track");
      }

      return domCtxPrimitive.trackEl;
    },
  };
}

(async function init() {
  // Teardown and destroy old marquee and sticky header if previously build
  teardownStickyHeader?.();
  destroyMarquee?.();

  // Set theme on html element based on the chosen theme
  document.documentElement.setAttribute("data-bs-theme", ctx.theme);

  const apiEvents = await fetchEvents();

  // If apiEvents is null, an error occurred during fetching or no events were found in manual mode.
  if (!apiEvents) {
    domCtx.locationTitle.textContent = ctx.kommune;
    domCtx.eventContainer.innerHTML = `<p class='no-events'>Ingen begivenheder fundet.</p>`;
    return null;
  }

  const events = apiEvents.map(createEvent);

  // If no events is found (e.g. due to filters)
  if (events.length === 0) {
    domCtx.locationTitle.textContent = ctx.kommune;
    domCtx.eventContainer.innerHTML = `<p class='no-events'>Ingen begivenheder fundet.</p>`;
    return null;
  }

  const dateMap = events.reduce((map, event) => {
    let eventsForDate = map.get(event.dateTime.date) ?? [];
    if (eventsForDate.length > 0) {
      map.set(event.dateTime.date, [...eventsForDate, event]);
    } else {
      map.set(event.dateTime.date, [event]);
    }

    return map;
  }, /** @type {Map<string, Array<DDFEvent>>} */ (new Map()));
  const dateEventContainers = dateMap
    .entries()
    .map(([key, events]) => {
      const dateEventsContainer = document.createElement("div");
      dateEventsContainer.classList.add("date-events-container");

      const dateEl = document.createElement("p");
      dateEl.classList.add("events-date");
      dateEl.textContent = key;

      dateEventsContainer.appendChild(dateEl);

      const eventElements = events.map(createEventElement);
      eventElements.forEach((eventElement) =>
        dateEventsContainer.appendChild(eventElement),
      );

      return dateEventsContainer;
    })
    .toArray();

  // Header is updated after events have been loaded
  domCtx.locationTitle.textContent = ctx.kommune;

  const emptyElement = document.createElement("div");
  emptyElement.classList.add("event-entry");
  emptyElement.innerHTML = `
      <div class="event-details">
        <div class="time-container">
          <p class="time"></p>
        </div>

        <div class="event-info">
          <div class="event-title"></div>
          <div class="event-location">
            <span class="price"></span>
          </div>
        </div>
      </div>
    `;

  dateEventContainers.forEach((eventElement) => {
    domCtx.eventContainer.appendChild(eventElement);
  });

  const { update, destroy } = asMarquee(domCtx.eventContainer, emptyElement, {
    direction: "up",
    speed: ctx.scrollSpeed,
  });
  destroyMarquee = destroy;

  if (dateMap.size > 1) {
    teardownStickyHeader = setupStickyHeader(domCtx.marqueeEl, {
      trackSelector: ".track",
      sourceHeaderSelector: ".events-date:not(.events-date--sticky)",
      createStickyElement: createStickyEl,
    });
  } else {
    attachDateToTop([...dateMap.keys()][0]);
  }

  if (ctx.mode === "edit") {
    window.addEventListener("resize", () => {
      update();
    });
  }
})();

/**
 * @returns {HTMLElement}
 */
function createStickyEl() {
  const stickyEl = document.createElement("p");
  stickyEl.classList.add("events-date", "events-date--sticky");
  return stickyEl;
}

/**
 * @param {string} dateText
 */
function attachDateToTop(dateText) {
  const stickyEl = createStickyEl();
  stickyEl.textContent = dateText;
  domCtx.marqueeEl.appendChild(stickyEl);

  domCtx.trackEl
    .querySelectorAll(".events-date")
    .forEach((el) => (el.style.visibility = "hidden"));
}

/**
 *
 * @returns {Promise<Array<DDFAPIEvent>>}
 */
async function fetchEvents() {
  // If no events are selected in manual mode, we can skip the API call and return null
  if (ctx.selectionMode === "manual" && ctx.selectedEventIds.length === 0) {
    return null;
  }

  return fetchDdfEvents({
    baseUrl: ctx.baseUrl,
    headers: buildSlideTypeAuthHeaders(),
    kommune: ctx.kommune,
    days: ctx.days,
    libraries: ctx.libraries,
    categories: ctx.categories,
    selectionMode: ctx.selectionMode,
    selectedEventIds: ctx.selectedEventIds,
    showFreeEvents: ctx.showFreeEvents,
    showPaidEvents: ctx.showPaidEvents,
  });
}

/**
 * @description
 * Creates an event shaped object from the data recieved via the backend
 * @param {DDFAPIEvent} apiEvent
 * @returns {DDFEvent}
 */
function createEvent(apiEvent) {
  const selectedLibrarySet = new Set(
    (ctx.libraries || [])
      .map((library) => library.toLowerCase().trim())
      .filter((library) => library.length > 0),
  );

  const title = apiEvent.title || "Untitled Event";

  const dateInstance = new Date(apiEvent.date_time.start);

  const date = new Intl.DateTimeFormat("da-dk", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  })
    .format(dateInstance)
    .replace(/\./g, "-")
    .toUpperCase();
  const time = new Intl.DateTimeFormat("da-dk", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(dateInstance);

  let branches = "";
  if (Array.isArray(apiEvent.branches) && apiEvent.branches.length > 0) {
    const filteredBranches =
      selectedLibrarySet.size > 0
        ? apiEvent.branches.filter((branch) =>
            selectedLibrarySet.has(String(branch).toLowerCase()),
          )
        : apiEvent.branches;
    branches = filteredBranches.join(", ");
  }

  // Show general location (e.g. library/branch) and sub-location if available
  const generalLocation = branches;
  const subLocation =
    !ctx.showSubLocation || !ctx.showLocation
      ? ""
      : apiEvent.address
        ? apiEvent.address.location || ""
        : "";

  const location = !ctx.showLocation
    ? ""
    : [generalLocation, generalLocation && subLocation]
        .filter(Boolean)
        .join(" - ") || "Lokation ikke angivet";

  const price = ctx.showPrice ? getEventPrice(apiEvent) : "";

  return {
    title,
    dateTime: {
      date,
      time,
    },
    location,
    price,
  };
}

/**
 * @param {DDFEvent} event
 */
function createEventElement(event) {
  const eventElement = document.createElement("div");
  eventElement.classList.add("event-entry");

  eventElement.innerHTML = `
    <div class="event-details">
      <div class="time-container">
        <p class="time">${event.dateTime.time}</p>
      </div>

      <div class="event-info">
        <div class="event-title">${event.title || "Untitled Booking"}</div>
        <div class="event-location">
          ${event.location}
          ${event.location && event.price ? " | " : ""}
          <span class="price">${event.price}</span>
        </div>
      </div>
    </div>
  `;

  return eventElement;
}

/**
 * @description
 * Small helper function for converting the "show" properties of ctx to a boolean
 * @param {string} s
 */
function stringToBool(s) {
  return s === "true";
}
