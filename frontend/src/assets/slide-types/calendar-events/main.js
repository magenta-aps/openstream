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
 * Renders the list of events into the list container, grouped by day
 * @param {ICSEvent[]} events
 */
function renderEvents(events) {
  // Teardown and destroy old marquee and sticky header if previously build
  teardownStickyHeader?.();
  destroyMarquee?.();

  // Set theme on html element based on the chosen theme
  document.documentElement.setAttribute("data-bs-theme", config.theme);

  const list = document.getElementById("calendar-events-list");
  if (!list) return;

  list.innerHTML = "";

  // Create day containers for each day in the maxDays range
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

  // Add events to their respective day containers
  for (const event of events) {
    if (!event.dtstart) continue;

    // Determine all days this event spans
    const eventStartDate = new Date(event.dtstart);
    eventStartDate.setHours(0, 0, 0, 0);

    const eventEndDate = event.dtend
      ? new Date(event.dtend)
      : new Date(event.dtstart);
    eventEndDate.setHours(0, 0, 0, 0);

    // Generate all date keys for days this event spans
    const eventDateKeys = [];
    let currentDate = new Date(eventStartDate);
    while (currentDate <= eventEndDate) {
      const dateKey = currentDate.toISOString().split("T")[0]; // e.g. YYYY-MM-DD
      eventDateKeys.push(dateKey);
      currentDate.setDate(currentDate.getDate() + 1);
    }

    // If no valid dates, skip
    if (eventDateKeys.length === 0) continue;

    // Add event to all relevant day containers
    for (let idx = 0; idx < eventDateKeys.length; idx++) {
      const dateKey = eventDateKeys[idx];
      const dayContainer = dayContainers[dateKey]
        ? dayContainers[dateKey]
        : null;
      const isMultiDay = eventDateKeys.length > 1;

      let timeDisplay;

      if (event.dtstartAllDay && !isMultiDay) {
        // All-day single-day event
        timeDisplay = "Hele dagen";
      } else if (!isMultiDay) {
        // Single-day timed event
        const startTime = event.dtstart.toLocaleTimeString("da-DK", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const endTime = event.dtend
          ? event.dtend.toLocaleTimeString("da-DK", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
        timeDisplay = endTime ? `${startTime} - ${endTime}` : startTime;
      } else {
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
          timeDisplay = `<span>${startDay}</span> - <span>${endDay}</span>`;
        } else {
          const startTime = event.dtstart.toLocaleTimeString("da-DK", {
            hour: "2-digit",
            minute: "2-digit",
          });
          const endTime = event.dtend
            ? event.dtend.toLocaleTimeString("da-DK", {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "";

          timeDisplay = endTime
            ? `<span>${startDay} kl. ${startTime}</span> - <span>${endDay} kl. ${endTime}</span>`
            : `<span>${startDay} kl. ${startTime}</span>`;
        }
      }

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

      dayContainer && dayContainer.appendChild(item);
    }
  }

  // If a day has no events, show a placeholder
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

  // Setup marquee scrolling if enabled in config
  if (config.layout === "scroll") {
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
  } else {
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
