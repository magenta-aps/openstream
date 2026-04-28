// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import "./style.scss";
import { queryParams } from "../../utils/utils";
import { BASE_URL } from "../../utils/constants";

/**
 * @typedef {Object} ICSEvent
 * @property {string} dtstartAllDay
 * @property {Date} dtstart
 * @property {Date} dtend
 * @property {string} summary
 * @property {string} location
 */

const config = {
  icsUrl: queryParams.icsUrl || "",
  maxDays: Math.max(1, Math.min(365, parseInt(queryParams.maxDays, 10) || 7)),
};

//*** ICS parsing ***//

/**
 * Unfolds folded lines in ICS content
 * @param {string} raw 
 * @returns {string}
 */
function unfoldLines(raw) {
  return raw.replace(/\r\n[ \t]/g, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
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
 * @param {boolean} isAllDay 
 * @returns {Date}
 */
function parseICSDate(rawValue, isAllDay = false) {
  // rawValue may include TZID param: "TZID=Europe/Copenhagen:20260424T100000"
  // or just the value part after the colon in the original line
  const valueStr = rawValue.includes(":") ? rawValue.split(":").pop() : rawValue;

  const s = valueStr.trim();
  if (s.length === 8) {
    // DATE: YYYYMMDD (all-day event)
    // Create as local date to avoid timezone shifts
    const year = parseInt(s.slice(0, 4), 10);
    const month = parseInt(s.slice(4, 6), 10) - 1; // Month is 0-indexed
    const day = parseInt(s.slice(6, 8), 10);
    return new Date(year, month, day, 0, 0, 0, 0);
  }
  if (s.length >= 15) {
    // DATE-TIME: YYYYMMDDTHHmmss[Z]
    const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}${s.endsWith("Z") ? "Z" : ""}`;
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
          current.dtend = new Date(current.dtend.getTime() - 24 * 60 * 60 * 1000);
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
        case "DESCRIPTION":
          // Not currently used, but could be added to the UI if desired
          break;
      }
    }
  }

  return events;
}

/**
 * Formats a date for display
 * @param {Date} date 
 * @param {boolean} allDay 
 * @returns {string}
 */
function formatDate(date, allDay) {
  if (!date || isNaN(date.getTime())) return "";

  if (allDay) {
    return "Hele dagen";
  }

  return date.toLocaleDateString("da-DK", {
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

//*** Rendering ***//

/**
 * Renders the list of events into the list container, grouped by day
 * @param {ICSEvent[]} events
 */
function renderEvents(events) {
  const list = document.getElementById("calender-events-list");
  if (!list) return;

  list.innerHTML = "";

  // Create day containers for each day in the maxDays range
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const dayContainers = {}; // Map from dateKey (YYYY-MM-DD) to container div
  const dayNameCount = {}; // Count occurrences of each day name for unique IDs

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
      dayNameCount[dayName] > 1 ? `${dayName}-${dayNameCount[dayName]}` : dayName;

    let dayHeader = day.toLocaleDateString("da-DK", {
      weekday: "long",
      day: "numeric",
      month: "short",
    });
    dayHeader = dayHeader.charAt(0).toUpperCase() + dayHeader.slice(1); // Capitalize first letter of day header

    const dayDiv = document.createElement("div");
    dayDiv.id = dayId;
    dayDiv.className = "calender-event-day";

    const header = document.createElement("div");
    header.className = "calender-event-day-header";
    header.textContent = dayHeader;
    dayDiv.appendChild(header);

    const eventsContainer = document.createElement("div");
    eventsContainer.className = "calender-event-day-events";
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
      const dateKey = currentDate.toISOString().split("T")[0];
      if (dayContainers[dateKey]) {
        eventDateKeys.push(dateKey);
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }

    // If no valid dates, skip
    if (eventDateKeys.length === 0) continue;

    // Determine time display based on scenarios
    let timeDisplay = "";

    if (event.dtstartAllDay && event.dtend && event.dtend.getTime() === event.dtstart.getTime()) {
      // Scenario 2: Single-day all-day event
      timeDisplay = "All day";
    } else if (
      event.dtend &&
      !event.dtstartAllDay &&
      event.dtstart.toDateString() === event.dtend.toDateString()
    ) {
      // Scenario 1: Same date, timed event
      const startTime = event.dtstart.toLocaleTimeString("da-DK", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const endTime = event.dtend.toLocaleTimeString("da-DK", {
        hour: "2-digit",
        minute: "2-digit",
      });
      timeDisplay = `${startTime} - ${endTime}`;
    } else if (event.dtend && event.dtstart.toDateString() !== event.dtend.toDateString()) {
      // Scenario 3: Different dates
      const startDay = event.dtstart.toLocaleDateString("da-DK", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
      const startTime = event.dtstartAllDay
        ? ""
        : event.dtstart.toLocaleTimeString("da-DK", {
            hour: "2-digit",
            minute: "2-digit",
          });

      const endDay = event.dtend.toLocaleDateString("da-DK", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
      const endTime = event.dtstartAllDay
        ? ""
        : event.dtend.toLocaleTimeString("da-DK", {
            hour: "2-digit",
            minute: "2-digit",
          });

      if (startTime && endTime) {
        timeDisplay = `${startDay} ${startTime} - ${endDay} ${endTime}`;
      } else if (startTime) {
        timeDisplay = `${startDay} ${startTime} - ${endDay}`;
      } else {
        timeDisplay = `${startDay} - ${endDay}`;
      }
    } else {
      // Fallback: single date without end time or all-day multi-day
      if (event.dtstartAllDay) {
        timeDisplay = "All day";
      } else {
        timeDisplay = event.dtstart.toLocaleTimeString("da-DK", {
          hour: "2-digit",
          minute: "2-digit",
        });
      }
    }

    // Add event to all relevant day containers
    for (const dateKey of eventDateKeys) {
      const container = dayContainers[dateKey];

      const item = document.createElement("div");
      item.className = "calender-event-item";

      const summary = document.createElement("div");
      summary.className = "calender-event-summary";
      summary.textContent = event.summary || "Untitled event";
      item.appendChild(summary);

      const metaParts = [timeDisplay];
      if (event.location) {
        metaParts.push(event.location);
      }

        const meta = document.createElement("div");
        meta.className = "calender-event-meta";

      metaParts.forEach(part => {
        const partDiv = document.createElement("div");
        partDiv.textContent = part;
        meta.appendChild(partDiv);
      });
      // meta.textContent = metaParts.join("  ·  ");
        item.appendChild(meta);

      container.appendChild(item);
    }
  }

  // If a day has no events, show a placeholder
  for (const dateKey in dayContainers) {
    const container = dayContainers[dateKey];
    if (container.children.length === 0) {
      const placeholder = document.createElement("div");
      placeholder.className = "calender-events-empty";
      placeholder.textContent = "Ingen begivenheder";
      container.appendChild(placeholder);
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

    // Parse and filter events to only include events within the N-day window
    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + config.maxDays);

    const events = parseICS(raw)
      .filter((e) => {
        if (!e.dtstart) return false;
        // Event must start within the N-day window
        if (e.dtstart >= endDate) return false;
        // Event must not have finished (either no end time or end time in the future)
        if (e.dtend && e.dtend <= now) return false;
        return true;
      })
      .sort((a, b) => a.dtstart - b.dtstart);

    renderEvents(events);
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
