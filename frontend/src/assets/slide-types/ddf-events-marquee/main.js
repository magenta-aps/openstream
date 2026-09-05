import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { escapeHTML } from "../../utils/utils";
import { asMarquee, setupStickyHeader } from "../../utils/marqueeUtils";
import {
  buildSlideTypeAuthHeaders,
  isEditorPreview,
} from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { ddfEventsMarqueeSpec } from "../shared/paramSpecs.js";
import { applyTheme } from "../shared/slideTheme.js";
import { renderSlideMessage } from "../shared/slideMessage.js";
import {
  buildLibraryMatchSet,
  fetchDdfEvents,
  getEventVenue,
  getEventPrice,
} from "../../utils/ddfEventUtils.js";

/**
 * @typedef {Object} DomCtx
 * @property {HTMLElement} DomCtx.locationTitle
 * @property {HTMLElement} DomCtx.eventContainer
 * @property {HTMLElement} DomCtx.marqueeEl
 * @property {HTMLElement} DomCtx.trackEl
 */

/**
 * @typedef {Object} Ctx
 * @property {string} Ctx.baseUrl
 * @property {string} Ctx.kommune
 * @property {number} Ctx.days
 * @property {Array<string>} Ctx.libraries
 * @property {Array<string>} Ctx.categories
 * @property {number} Ctx.scrollSpeed
 * @property {string} Ctx.selectionMode
 * @property {Array<string>} Ctx.eventIds
 * @property {Array<string>} Ctx.selectedEventIds
 * @property {Array<string>} Ctx.locations
 * @property {boolean} Ctx.showFreeEvents
 * @property {boolean} Ctx.showPaidEvents
 * @property {boolean} Ctx.showLocation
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
 * @property {string} DDFAPIEvent.address.location free-text extra line; not shown, see getEventVenue
 * @property {string} DDFAPIEvent.address.locationAdditional off-site venue, replaces the branch when present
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

// The spec decodes every parameter, including the lists — which arrive as
// repeated parameters and are kept intact, since a branch or venue name can
// contain a comma.
const decoded = decodeParams(ddfEventsMarqueeSpec);

/** @type {Ctx} */
const ctx = {
  ...decoded,
  baseUrl: BASE_URL,
  days: Number(decoded.days),
  selectedEventIds: decoded.eventIds,
};

applyTheme(ctx);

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

  const apiEvents = await fetchEvents();

  // If apiEvents is null, an error occurred during fetching or no events were found in manual mode.
  if (!apiEvents) {
    showNoEvents();
    return null;
  }

  const events = apiEvents.map(createEvent);

  // If no events is found (e.g. due to filters)
  if (events.length === 0) {
    showNoEvents();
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
      dateEl.classList.add("st-section-header");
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
  emptyElement.classList.add("st-row");
  emptyElement.innerHTML = `
      <div class="st-row-time"></div>
      <div class="st-row-body">
        <div class="st-row-title"></div>
        <div class="st-row-meta"></div>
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
      sourceHeaderSelector:
        ".st-section-header:not(.st-section-header--sticky)",
      createStickyElement: createStickyEl,
    });
  } else {
    attachDateToTop([...dateMap.keys()][0]);
  }

  if (isEditorPreview()) {
    window.addEventListener("resize", () => {
      update();
    });
  }
})();

/** The header and the empty state, for the two paths that render no events. */
function showNoEvents() {
  domCtx.locationTitle.textContent = ctx.kommune;
  renderSlideMessage(domCtx.eventContainer, {
    title: "Ingen begivenheder fundet.",
  });
}

/**
 * @returns {HTMLElement}
 */
function createStickyEl() {
  const stickyEl = document.createElement("p");
  stickyEl.classList.add("st-section-header", "st-section-header--sticky");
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
    .querySelectorAll(".st-section-header")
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
    locations: ctx.locations,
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
  const selectedLibrarySet = buildLibraryMatchSet(ctx.libraries);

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

  // The venue: an off-site location, or the branch.
  const location = !ctx.showLocation
    ? ""
    : getEventVenue(apiEvent, selectedLibrarySet) || "Lokation ikke angivet";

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
  eventElement.classList.add("st-row");

  eventElement.innerHTML = `
    <div class="st-row-time">${escapeHTML(event.dateTime.time)}</div>
    <div class="st-row-body">
      <div class="st-row-title">${escapeHTML(event.title || "Untitled Booking")}</div>
      <div class="st-row-meta">
        ${escapeHTML(event.location)}
        ${event.location && event.price ? " | " : ""}
        <span class="st-row-price">${escapeHTML(event.price)}</span>
      </div>
    </div>
  `;

  return eventElement;
}
