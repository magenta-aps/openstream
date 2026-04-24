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
  title: queryParams.title || "",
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
    return date.toLocaleDateString("da-DK", {
      weekday: "long",
      day: "numeric",
      month: "short",
    });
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
 * Renders the list of events into the list container
 * @param {ICSEvent[]} events 
 * @returns 
 */
function renderEvents(events) {
  const list = document.getElementById("calender-events-list");
  if (!list) return;

  list.innerHTML = "";
  
  if (!events.length) {
    const empty = document.createElement("div");
    empty.className = "calender-events-empty";
    empty.textContent = "No upcoming events.";
    list.appendChild(empty);
    return;
  }

  for (const event of events) {
    const item = document.createElement("div");
    item.className = "calender-event-item";

    const summary = document.createElement("div");
    summary.className = "calender-event-summary";
    summary.textContent = event.summary || "Untitled event";
    item.appendChild(summary);

    const metaParts = [];
    if (event.dtstart) {
      // Check if start and end are on the same day for timed events
      if (event.dtend && !event.dtstartAllDay &&
          event.dtstart.toDateString() === event.dtend.toDateString()) {
        // Same day: show date once with time range
        const dateStr = event.dtstart.toLocaleDateString("da-DK", {
          weekday: "long",
          day: "numeric",
          month: "short",
        });
        const startTime = event.dtstart.toLocaleTimeString("da-DK", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const endTime = event.dtend.toLocaleTimeString("da-DK", {
          hour: "2-digit",
          minute: "2-digit",
        });
        metaParts.push(`${dateStr}, ${startTime} - ${endTime}`);
      } else {
        // Different days or all-day: show start date normally
        metaParts.push(formatDate(event.dtstart, event.dtstartAllDay));
        // Show end date if it exists and is different
        if (event.dtend) {
          if (event.dtstartAllDay && event.dtend.getTime() === event.dtstart.getTime()) {
            // Single-day all-day event, don't show end date
          } else {
            // Multi-day event or different day timed event: show end date
            metaParts.push(`- ${formatDate(event.dtend, event.dtendAllDay)}`);
          }
        }
      }
    }
    if (event.location) {
      metaParts.push(event.location);
    }

    if (metaParts.length) {
      const meta = document.createElement("div");
      meta.className = "calender-event-meta";
      meta.textContent = metaParts.join("  ·  ");
      item.appendChild(meta);
    }

    list.appendChild(item);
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
  const titleEl = document.getElementById("calender-events-title");
  if (titleEl && config.title) {
    titleEl.textContent = config.title;
    titleEl.style.display = "";
  }

  fetchAndRender();

  // Refresh every 15 minutes to pick up new ICS data
  setInterval(fetchAndRender, 15 * 60 * 1000);
});
