// SPDX-FileCopyrightText: 2026 Magenta ApS <https: //magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import "./style.scss";
import {
  queryParams,
  shouldUseApiKeyInSlideTypeIframe,
} from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";
import { asMarquee } from "../../utils/marqueeUtils";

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

/**
 * Parse event IDs from query parameters
 */
const parsedEventIds = (() => {
  const source = queryParams.eventIds || queryParams.event_ids;
  if (!source) return [];

  return source
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
})();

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

  const { update } = asMarquee(domCtx.eventContainer, emptyElement, {
    direction: "up",
    speed: ctx.scrollSpeed,
  });

  if (dateMap.size > 1) {
    setupStickyDateHeader();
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

function setupStickyDateHeader() {
  const marqueeEl = domCtx.marqueeEl;
  const trackEl = domCtx.trackEl;

  const stickyEl = createStickyEl();
  stickyEl.style.display = "none";
  marqueeEl.appendChild(stickyEl);

  let currentText = null;

  const tick = () => {
    const marqueeTop = marqueeEl.getBoundingClientRect().top;
    const stickyHeight = stickyEl.offsetHeight;
    const dateEls = [
      ...trackEl.querySelectorAll(".events-date:not(.events-date--sticky)"),
    ];

    let currentIndex = -1;
    for (let i = 0; i < dateEls.length; i++) {
      if (dateEls[i].getBoundingClientRect().top <= marqueeTop) {
        currentIndex = i;
      }
    }

    const currentEl = currentIndex >= 0 ? dateEls[currentIndex] : null;
    const nextEl =
      currentIndex + 1 < dateEls.length ? dateEls[currentIndex + 1] : null;

    if (currentEl) {
      const newText = currentEl.textContent;
      if (newText !== currentText) {
        currentText = newText;
        stickyEl.textContent = newText;
        stickyEl.style.display = "";
      }

      // Push sticky upward as the next date header slides into its position
      if (nextEl) {
        const distanceFromTop = nextEl.getBoundingClientRect().top - marqueeTop;
        if (distanceFromTop < stickyHeight) {
          stickyEl.style.transform = `translateY(${distanceFromTop - stickyHeight}px)`;
        } else {
          stickyEl.style.transform = "";
        }
      } else {
        stickyEl.style.transform = "";
      }
    } else {
      stickyEl.style.display = "none";
      stickyEl.style.transform = "";
      currentText = null;
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

/**
 *
 * @returns {Promise<Array<DDFAPIEvent>>}
 */
async function fetchEvents() {
  try {
    // If no events are selected in manual mode, we can skip the API call and return null
    if (ctx.selectionMode === "manual" && ctx.selectedEventIds.length === 0) {
      return null;
    }

    const params = new URLSearchParams();
    if (ctx.kommune) params.set("kommune", ctx.kommune);
    if (ctx.days !== undefined && ctx.days !== null) {
      params.set("days", String(ctx.days));
    }

    const normalizedLibraries = ctx.libraries
      .map((library) => library.toLowerCase().trim())
      .filter((library) => library.length > 0);
    const libraryList = normalizedLibraries.join(",");
    params.set("libraries", libraryList);
    // Retain backward compatibility with earlier API versions.
    params.set("branches", libraryList);
    if (normalizedLibraries.length > 0) {
      params.set("library", normalizedLibraries[0]);
    }

    // In automatic mode, apply category filtering
    // In manual mode, don't filter by categories - show all selected events
    if (ctx.selectionMode !== "manual") {
      const normalizedCategories = ctx.categories
        .map((category) => category.toLowerCase().trim())
        .filter((category) => category.length > 0);
      if (normalizedCategories.length > 0) {
        const categoryList = normalizedCategories.join(",");
        params.set("categories", categoryList);
        params.set("category", normalizedCategories[0]);
      }
    }

    if (ctx.selectionMode === "manual") {
      params.set("selectionMode", "manual");
      if (ctx.selectedEventIds.length > 0) {
        params.set("eventIds", ctx.selectedEventIds.join(","));
      }
    }

    const token = localStorage.getItem("accessToken");
    const apiKey = localStorage.getItem("apiKey");

    const headers = { "Content-Type": "application/json" };
    if (shouldUseApiKeyInSlideTypeIframe() && apiKey) {
      headers["X-API-KEY"] = apiKey;
    } else if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(
      `${ctx.baseUrl}/api/ddf/events?${params.toString()}`,
      { method: "GET", headers },
    );

    if (!response.ok) {
      console.error(
        "Failed to fetch events:",
        response.status,
        response.statusText,
      );
      return null;
    }

    const data = /** @type {Array<DDFAPIEvent>} */ (await response.json());
    let events = Array.isArray(data) ? [...data] : [];

    // In automatic mode, filter events by price if needed
    // In manual mode, show all selected events regardless of price filters
    if (
      ctx.selectionMode !== "manual" &&
      (!ctx.showFreeEvents || !ctx.showPaidEvents)
    ) {
      events = events.filter((event) => {
        const isFree = isEventFree(event);
        return (
          (ctx.showFreeEvents && isFree) || (ctx.showPaidEvents && !isFree)
        );
      });
    }

    if (ctx.selectionMode === "manual" && ctx.selectedEventIds.length > 0) {
      const orderLookup = new Map();
      ctx.selectedEventIds.forEach((id, index) => {
        const normalized = normalizeEventId(id);
        if (normalized) orderLookup.set(normalized, index);
      });

      events = events
        .filter((event) => {
          const normalizedId = normalizeEventId(getPrimaryEventId(event));
          return orderLookup.has(normalizedId);
        })
        .sort((a, b) => {
          const aId = normalizeEventId(getPrimaryEventId(a));
          const bId = normalizeEventId(getPrimaryEventId(b));
          const aOrder = orderLookup.has(aId)
            ? orderLookup.get(aId)
            : Number.MAX_SAFE_INTEGER;
          const bOrder = orderLookup.has(bId)
            ? orderLookup.get(bId)
            : Number.MAX_SAFE_INTEGER;
          return aOrder - bOrder;
        });
    }

    return events;
  } catch (error) {
    console.error("Error fetching events:", error);
    return null;
  }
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

  /** @type {string | null} */
  let date = null;
  /** @type {string | null} */
  let time = null;
  const dateInstance = new Date(apiEvent.date_time.start);

  date = new Intl.DateTimeFormat("da-dk", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(dateInstance);
  time = new Intl.DateTimeFormat("da-dk", {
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
  const subLocation = !ctx.showSubLocation || !ctx.showLocation
    ? ""
    : apiEvent.address
    ? apiEvent.address.location || ""
    : "";

  const location = !ctx.showLocation
    ? ""
    : [generalLocation, generalLocation && subLocation].filter(Boolean).join(" - ") || "Lokation ikke angivet";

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
        <p class="time">kl. ${event.dateTime.time}</p>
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
 * @param {string} value
 */
function normalizeEventId(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  return text ? text.toLowerCase() : "";
}

/**
 * @param {DDFAPIEvent} event
 */
function isEventFree(event) {
  if (!event || !Array.isArray(event.ticket_categories)) return true;

  // Check if all ticket categories have price value of 0
  return event.ticket_categories.every((category) => {
    const price = normalizePriceValue(category?.price?.value);
    return price === null || price === 0;
  });
}

/**
 * @param {DDFAPIEvent} event
 */
function getPrimaryEventId(event) {
  const candidates = getEventIdCandidates(event);
  return candidates.length > 0 ? candidates[0] : "";
}

/**
 *
 * @param {DDFAPIEvent} event
 * @returns {Array<string>}
 */
function getEventIdCandidates(event) {
  /** @type {Array<string>} */
  const candidates = [];
  if (!event || typeof event !== "object") return candidates;

  const keys = [
    "id",
    "event_id",
    "eventId",
    "record_id",
    "recordId",
    "uuid",
    "slug",
  ];

  keys.forEach((key) => {
    const value = event[key];
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (text) candidates.push(text);
  });

  if (typeof event?.url === "string") {
    const text = event.url.trim();
    if (text) candidates.push(text);
  }

  if (event?.title && event?.date_time?.start) {
    const text = `${event.title}|${event.date_time.start}`.trim();
    if (text) candidates.push(text);
  }

  return candidates;
}

/**
 * @description
 * Retrieves the price for a given DDF event using the returned obj from the api
 * @param {DDFAPIEvent} event
 * @returns {string}
 */
function getEventPrice(event) {
  if (
    !event ||
    !Array.isArray(event.ticket_categories) ||
    event.ticket_categories.length === 0
  ) {
    return "Gratis";
  }

  // Get the minimum price from all ticket categories
  const prices = event.ticket_categories
    .map((category) => normalizePriceValue(category?.price?.value))
    .filter((price) => price !== null);

  if (prices.length === 0 || prices.every((price) => price === 0)) {
    return "Gratis";
  }

  const minPrice = Math.min(...prices);
  const currency = event.ticket_categories[0]?.price?.currency || "DKK";
  const formattedPrice = Number.isFinite(minPrice)
    ? minPrice.toLocaleString("da-DK", {
        minimumFractionDigits: minPrice % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })
    : "0";

  return `${formattedPrice} ${currency}`;
}

function normalizePriceValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  let str = String(value).trim();
  if (!str) return null;

  const lower = str.toLowerCase();
  const freeKeywords = [
    "gratis",
    "free",
    "fri entre",
    "fri entr\u00e9",
    "fri adgang",
  ];

  if (freeKeywords.some((keyword) => lower.includes(keyword))) {
    return 0;
  }

  str = lower.replace(/[\u00a0\s]+/g, "").replace(/[^0-9.,-]/g, "");
  if (!str) return null;

  const commaCount = (str.match(/,/g) || []).length;
  const dotCount = (str.match(/\./g) || []).length;

  if (commaCount > 0 && dotCount > 0) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      str = str.replace(/\./g, "");
    } else {
      str = str.replace(/,/g, "");
    }
  }

  if (commaCount === 1 && dotCount === 0) {
    str = str.replace(/,/g, ".");
  } else if (commaCount > 1 && dotCount === 0) {
    str = str.replace(/,/g, "");
  }

  if (dotCount > 1 && commaCount === 0) {
    str = str.replace(/\./g, "");
  }

  const parsed = Number(str);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * @description
 * Small helper function for converting the "show" properties of ctx to a boolean
 * @param {string} s
 */
function stringToBool(s) {
  return s === "true";
}
