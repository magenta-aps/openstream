// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import "./style.scss";
import { queryParams } from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";
import { asMarquee, setupStickyHeader } from "../../utils/marqueeUtils";

/**
 * @typedef {Object} ICSEvent
 * @property {string} dtstartAllDay
 * @property {Date} dtstart
 * @property {Date} dtend
 * @property {string} summary
 * @property {string} location
 */

const config = {
  mode: queryParams.mode,
  icsUrl: queryParams.icsUrl || "",
  maxDays: Math.max(1, Math.min(365, parseInt(queryParams.maxDays, 10) || 7)),
  dayHeaderFontSize: queryParams.dayHeaderFontSize || "20",
  eventHeaderFontSize: queryParams.eventHeaderFontSize || "18",
  theme: queryParams.theme || "light",
  scrollSpeed: Math.max(
    1,
    Math.min(10, parseInt(queryParams.scrollSpeed, 10) || 4),
  ),
  layout: queryParams.layout || "scroll",
};

let teardownStickyHeader = null;
let destroyMarquee = null;
let firstRender = true;

//*** ICS parsing ***//

/**
 * Unfolds folded lines in ICS content
 * @param {string} raw
 * @returns {string}
 */
function unfoldLines(raw) {
  return raw
    .replace(/\r\n[ \t]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

/**
 * Unescapes a value from ICS format
 * @param {string} value
 * @returns {string}
 */
function unescapeValue(value) {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

/**
 * Parses a date from ICS format
 * @param {string} rawValue
 * @returns {Date}
 */
function parseICSDate(rawValue) {
  // rawValue may include TZID param: "TZID=Europe/Copenhagen:20260424T100000"
  // or just the value part after the colon in the original line
  const valueStr = rawValue.includes(":")
    ? rawValue.split(":").pop()
    : rawValue;

  const string = valueStr.trim();
  if (string.length === 8) {
    // DATE: YYYYMMDD (all-day event)
    const year = parseInt(string.slice(0, 4), 10);
    const month = parseInt(string.slice(4, 6), 10) - 1;
    const day = parseInt(string.slice(6, 8), 10);
    return new Date(year, month, day, 0, 0, 0, 0);
  }
  if (string.length >= 15) {
    // DATE-TIME: YYYYMMDDTHHmmss[Z] (event with time)
    const iso = `${string.slice(0, 4)}-${string.slice(4, 6)}-${string.slice(6, 8)}T${string.slice(9, 11)}:${string.slice(11, 13)}:${string.slice(13, 15)}${string.endsWith("Z") ? "Z" : ""}`;
    return new Date(iso);
  }
  return null;
}

/**
 * Parses ICS content into an array of events
 * @param {string} raw
 * @returns {ICSEvent[]}
 */
function parseICS(raw) {
  const content = unfoldLines(raw);
  const lines = content.split("\n");

  const events = [];
  /** @type {ICSEvent} */
  let current = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {};
    } else if (line === "END:VEVENT") {
      if (current) {
        // For all-day events, DTEND is exclusive (next day), so subtract 1 day for display
        if (current.dtstartAllDay && current.dtend) {
          current.dtend = new Date(
            current.dtend.getTime() - 24 * 60 * 60 * 1000,
          );
          current.dtendAllDay = true;
        }
        events.push(current);
      }
      current = null;
    } else if (current) {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;

      // Key may include parameters: DTSTART;TZID=Europe/Copenhagen:...
      const fullKey = line.slice(0, colonIdx);
      const baseKey = fullKey.split(";")[0].toUpperCase();
      const params = fullKey.slice(baseKey.length); // Everything after the base key
      const value = line.slice(colonIdx + 1);
      const isDateOnly = params.includes("VALUE=DATE");

      switch (baseKey) {
        case "SUMMARY":
          current.summary = unescapeValue(value);
          break;
        case "DTSTART":
          current.dtstart = parseICSDate(value, isDateOnly);
          current.dtstartAllDay = isDateOnly;
          break;
        case "DTEND":
          current.dtend = parseICSDate(value, isDateOnly);
          break;
        case "LOCATION":
          current.location = unescapeValue(value);
          break;
      }
    }
  }

  return events;
}

//*** Rendering ***//

/**
 * Formats a Date as a Danish "HH:MM" time string, returning "" when the date
 * is missing.
 * @param {Date | null | undefined} date
 * @returns {string}
 */
function formatEventTime(date) {
  return date
    ? date.toLocaleTimeString("da-DK", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
}

/**
 * Renders the list of events into the list container, grouped by day
 * @param {ICSEvent[]} events
 */
/**
 * Create one day container per day in the maxDays range, append them to the
 * list, and return a map from date key (YYYY-MM-DD) to its events container.
 */
function buildDayContainers(list) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const dayContainers = {}; // Map from dateKey (YYYY-MM-DD) to container div
  const dayNameCount = {}; // Count occurrences of each day name

  for (let i = 0; i < config.maxDays; i++) {
    const day = new Date(today);
    day.setDate(day.getDate() + i);

    const dateKey = day.toISOString().split("T")[0]; // e.g. YYYY-MM-DD
    const dayName = day
      .toLocaleDateString("da-DK", { weekday: "long" })
      .toLowerCase();

    // Create unique ID (append number if day name repeats across weeks)
    dayNameCount[dayName] = (dayNameCount[dayName] || 0) + 1;

    const dayId =
      dayNameCount[dayName] > 1
        ? `${dayName}-${dayNameCount[dayName]}`
        : dayName;

    let dayHeader = day.toLocaleDateString("da-DK", {
      weekday: "long",
      day: "numeric",
      month: "short",
    });
    dayHeader = dayHeader.charAt(0).toUpperCase() + dayHeader.slice(1); // Capitalize first letter of day header

    const dayDiv = document.createElement("div");
    dayDiv.id = dayId;
    dayDiv.className = "calendar-event-day";

    const header = document.createElement("div");
    header.className = "calendar-event-day-header";
    header.textContent = dayHeader;
    header.style.fontSize = `${config.dayHeaderFontSize}px`;
    dayDiv.appendChild(header);

    const eventsContainer = document.createElement("div");
    eventsContainer.className = "calendar-event-day-events";
    dayDiv.appendChild(eventsContainer);

    list.appendChild(dayDiv);
    dayContainers[dateKey] = eventsContainer;
  }

  return dayContainers;
}

/** The date keys (YYYY-MM-DD) for every day an event spans, start through end. */
function getEventDateKeys(event) {
  const eventStartDate = new Date(event.dtstart);
  eventStartDate.setHours(0, 0, 0, 0);

  const eventEndDate = event.dtend
    ? new Date(event.dtend)
    : new Date(event.dtstart);
  eventEndDate.setHours(0, 0, 0, 0);

  const eventDateKeys = [];
  let currentDate = new Date(eventStartDate);
  while (currentDate <= eventEndDate) {
    eventDateKeys.push(currentDate.toISOString().split("T")[0]);
    currentDate.setDate(currentDate.getDate() + 1);
  }
  return eventDateKeys;
}

/** Human-readable time/date range for an event, depending on all-day/multi-day. */
function formatEventTimeDisplay(event, isMultiDay) {
  if (event.dtstartAllDay && !isMultiDay) {
    // All-day single-day event
    return "Hele dagen";
  }
  if (!isMultiDay) {
    // Single-day timed event
    const startTime = formatEventTime(event.dtstart);
    const endTime = formatEventTime(event.dtend);
    return endTime ? `${startTime} - ${endTime}` : startTime;
  }

  // Multi-day event
  const startDay = event.dtstart.toLocaleDateString("da-DK", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const endDay = event.dtend.toLocaleDateString("da-DK", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  // Only display time if event is timed (not all-day)
  if (event.dtstartAllDay) {
    return `<span>${startDay}</span> - <span>${endDay}</span>`;
  }
  const startTime = formatEventTime(event.dtstart);
  const endTime = formatEventTime(event.dtend);
  return endTime
    ? `<span>${startDay} kl. ${startTime}</span> - <span>${endDay} kl. ${endTime}</span>`
    : `<span>${startDay} kl. ${startTime}</span>`;
}

/** Build a single event list item (summary + time/location meta). */
function buildEventItem(event, timeDisplay) {
  const item = document.createElement("div");
  item.className = "calendar-event-item";

  const summary = document.createElement("div");
  summary.className = "calendar-event-summary";
  summary.textContent = event.summary || "Untitled event";
  summary.style.fontSize = `${config.eventHeaderFontSize}px`;
  item.appendChild(summary);

  const metaParts = [timeDisplay];
  if (event.location) {
    metaParts.push(event.location);
  }

  const meta = document.createElement("div");
  meta.className = "calendar-event-meta";
  meta.style.fontSize = `${config.eventHeaderFontSize - 2}px`;

  metaParts.forEach((part) => {
    const partDiv = document.createElement("div");
    partDiv.innerHTML = part;
    meta.appendChild(partDiv);
  });
  item.appendChild(meta);

  return item;
}

/** Place each event into the day container(s) it spans. */
function placeEventsIntoContainers(events, dayContainers) {
  for (const event of events) {
    if (!event.dtstart) continue;

    const eventDateKeys = getEventDateKeys(event);
    if (eventDateKeys.length === 0) continue;

    const isMultiDay = eventDateKeys.length > 1;
    const timeDisplay = formatEventTimeDisplay(event, isMultiDay);

    for (const dateKey of eventDateKeys) {
      const dayContainer = dayContainers[dateKey] || null;
      if (dayContainer) {
        dayContainer.appendChild(buildEventItem(event, timeDisplay));
      }
    }
  }
}

/** Show a placeholder in any day container that ended up with no events. */
function fillEmptyDayPlaceholders(dayContainers) {
  for (const dateKey in dayContainers) {
    const container = dayContainers[dateKey];
    if (container.children.length === 0) {
      const placeholder = document.createElement("div");
      placeholder.className = "calendar-event-item";
      placeholder.textContent = "Ingen begivenheder";
      placeholder.style.fontSize = `${config.eventHeaderFontSize}px`;
      container.appendChild(placeholder);
    }
  }
}

/** Set up the auto-scrolling marquee layout with a sticky day header. */
function setupScrollLayout(list) {
  const { update, destroy } = asMarquee(list, null, {
    direction: "up",
    speed: config.scrollSpeed,
  });
  destroyMarquee = destroy;

  if (config.maxDays > 1) {
    const marqueeEl = document.querySelector(".marquee");
    if (marqueeEl) {
      teardownStickyHeader = setupStickyHeader(marqueeEl, {
        trackSelector: ".track",
        sourceHeaderSelector:
          ".calendar-event-day-header:not(.calendar-event-day-header--sticky)",
        createStickyElement: () => {
          const stickyHeader = document.createElement("div");
          stickyHeader.className =
            "calendar-event-day-header calendar-event-day-header--sticky";
          stickyHeader.style.fontSize = `${config.dayHeaderFontSize}px`;
          return stickyHeader;
        },
      });
    }
  }

  if (config.mode === "edit") {
    window.addEventListener("resize", () => {
      update();
    });
  }
}

/** Set up the non-scrolling layout with a bottom fade when content overflows. */
function setupStaticFadeLayout(list) {
  const fadeElement = document.createElement("div");
  list.appendChild(fadeElement);

  const manageFade = () => {
    const elementHeight = list.clientHeight;
    const bodyHeight = document.body.clientHeight;
    const diff = bodyHeight - elementHeight;

    if (diff < 0) {
      fadeElement.classList.add("static-layout");
    } else {
      fadeElement.classList.remove("static-layout");
    }
  };

  manageFade();

  if (config.mode === "edit") {
    window.addEventListener("resize", () => {
      manageFade();
    });
  }
}

function renderEvents(events) {
  // Teardown and destroy old marquee and sticky header if previously build
  teardownStickyHeader?.();
  destroyMarquee?.();

  // Set theme on html element based on the chosen theme
  document.documentElement.setAttribute("data-bs-theme", config.theme);

  const list = document.getElementById("calendar-events-list");
  if (!list) return;

  list.innerHTML = "";

  const dayContainers = buildDayContainers(list);
  placeEventsIntoContainers(events, dayContainers);
  fillEmptyDayPlaceholders(dayContainers);

  // Setup marquee scrolling if enabled in config
  if (config.layout === "scroll") {
    setupScrollLayout(list);
  } else {
    setupStaticFadeLayout(list);
  }
}

/**
 * Fetches and renders calendar events
 */
async function fetchAndRender() {
  // If no URL is provided, render empty state
  if (!config.icsUrl) {
    renderEvents([]);
    return;
  }

  try {
    const url = `${BASE_URL}/api/calendar-ics/?url=${encodeURIComponent(config.icsUrl)}`;
    const response = await fetch(url);

    if (!response.ok) {
      console.error("Failed to fetch ICS data:", response.statusText);
      renderEvents([]);
      return;
    }

    const data = await response.json();
    const raw = data.ics_content || "";

    // Parse and filter events to only include events within the maxDays window
    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + config.maxDays);

    const events = parseICS(raw)
      .filter((e) => {
        if (!e.dtstart) return false;
        // Exclude events that start after the maxDays window
        if (e.dtstart >= endDate) return false;
        return true;
      })
      .sort((a, b) => a.dtstart - b.dtstart);

    // Check if data has changed since last time and only render if so
    const isUpdated = typeof data.updated === "boolean" ? data.updated : true;
    if (isUpdated === false && firstRender === false) {
      console.log("ICS data has not changed since last fetch, skipping render");
      return;
    }

    renderEvents(events);
    firstRender = false;
  } catch (err) {
    console.error("Error loading calendar events:", err);
    renderEvents([]);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  fetchAndRender();

  // Refresh every 15 minutes to pick up new ICS data
  setInterval(fetchAndRender, 15 * 60 * 1000);
});
