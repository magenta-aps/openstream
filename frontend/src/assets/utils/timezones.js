/**
 * Shared IANA timezone helpers.
 *
 * Used by anything that lets a user pin a wall-clock time to a specific
 * timezone (scheduled/recurring content in manage-displays, the Countdown
 * slide type) so the DST-aware conversion lives in exactly one place.
 */

/** Fallback list used only if Intl.supportedValuesOf("timeZone") is unavailable. */
const TZ_FALLBACK_LIST = [
  "UTC",
  "Europe/Copenhagen",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Helsinki",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
];

/**
 * @returns {string[]} Every IANA zone the browser knows, or a curated fallback.
 */
function getAvailableTimezones() {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      return Intl.supportedValuesOf("timeZone");
    }
  } catch {
    /* ignore and fall back */
  }
  return [...TZ_FALLBACK_LIST];
}

/**
 * @returns {string} The timezone of the device running this code.
 */
export function getClientTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

// generateRecurringInstances calls this (via zonedTimeToUTC, twice each) for
// every weekly instance of every recurring event in the generated window —
// caching the formatter per timezone instead of constructing one on every
// call cut that cost ~10x in testing (measured with 20 recurring events:
// 315ms -> 25ms).
const tzOffsetFormatters = new Map();

/**
 * @param {string} tz
 * @returns {Intl.DateTimeFormat}
 */
function tzOffsetFormatter(tz) {
  let formatter = tzOffsetFormatters.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    tzOffsetFormatters.set(tz, formatter);
  }
  return formatter;
}

/**
 * Offset (tz minus UTC) in milliseconds at the given instant.
 * @param {number} utcMillis
 * @param {string} tz
 * @returns {number}
 */
function tzOffsetMillis(utcMillis, tz) {
  const parts = tzOffsetFormatter(tz).formatToParts(new Date(utcMillis));
  const map = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  const hour = map.hour === "24" ? "00" : map.hour;
  const asUTC = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUTC - utcMillis;
}

/**
 * Current UTC offset of a timezone, formatted as "UTC+02:00".
 * Cached per zone for the session (offsets only shift at DST boundaries).
 * @param {string} tz
 * @returns {string}
 */
const tzOffsetLabelCache = new Map();
function formatUTCOffset(tz) {
  if (tzOffsetLabelCache.has(tz)) return tzOffsetLabelCache.get(tz);
  let label;
  try {
    const offsetMin = Math.round(tzOffsetMillis(Date.now(), tz) / 60000);
    const sign = offsetMin >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMin);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    label = `UTC${sign}${hh}:${mm}`;
  } catch {
    label = "";
  }
  tzOffsetLabelCache.set(tz, label);
  return label;
}

/**
 * Populate a <select> with IANA timezones, defaulting to `selected`
 * (or the client's timezone when not given). Each option shows the zone's
 * current UTC offset, e.g. "Europe/Copenhagen (UTC+02:00)".
 * @param {HTMLSelectElement | null} select
 * @param {string} [selected]
 */
export function populateTimezoneSelect(select, selected) {
  if (!select) return;
  const sel = selected || getClientTimezone();
  const zones = getAvailableTimezones();
  if (sel && !zones.includes(sel)) zones.unshift(sel);
  select.innerHTML = "";
  zones.forEach((tz) => {
    const opt = document.createElement("option");
    opt.value = tz;
    const offset = formatUTCOffset(tz);
    const name = tz.replace(/_/g, " ");
    opt.textContent = offset ? `${name} (${offset})` : name;
    if (tz === sel) opt.selected = true;
    select.appendChild(opt);
  });
}

/**
 * Convert a wall-clock time in `tz` to the true absolute instant.
 * With no `tz`, the wall clock is read in the local zone of this device.
 * @returns {Date}
 */
export function zonedTimeToUTC(year, month, day, hour, minute, tz) {
  if (!tz) {
    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset = tzOffsetMillis(utcGuess, tz);
  let result = new Date(utcGuess - offset);
  // Refine once to handle DST boundaries.
  const offset2 = tzOffsetMillis(result.getTime(), tz);
  if (offset2 !== offset) {
    result = new Date(utcGuess - offset2);
  }
  return result;
}

/**
 * Resolve a datetime-local input value ("YYYY-MM-DDTHH:mm") to the absolute
 * instant it denotes in `tz`. Without `tz` the value is read in this device's
 * own zone, which is what a bare `new Date(value)` would do.
 * @param {string} value
 * @param {string} [tz]
 * @returns {Date | null} null when the value is not a parseable wall clock,
 *   or when `tz` is a zone this browser does not know.
 */
export function wallClockToInstant(value, tz) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? "");
  if (!match) return null;

  const [, year, month, day, hour, minute] = match.map(Number);

  // Reject out-of-range components rather than letting Date roll them over —
  // "2026-13-45T99:99" would otherwise silently become a date in 2027.
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) {
    return null;
  }

  // Reject days the month does not have (e.g. 31 April, 29 February in a
  // common year). Deliberately not a round-trip check on the result: a wall
  // clock inside a DST spring-forward gap does not exist either, but shifting
  // it forward an hour is the useful answer there, not an error.
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }

  let instant;
  try {
    instant = zonedTimeToUTC(year, month, day, hour, minute, tz);
  } catch (error) {
    // Intl throws a RangeError for a zone it does not know. The pickers only
    // offer zones Intl lists, but a saved value can outlive a browser's list.
    if (error instanceof RangeError) return null;
    throw error;
  }
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * Format an absolute instant as a datetime-local value (YYYY-MM-DDTHH:mm)
 * in this device's own zone.
 * @param {string | number | Date} dateString
 * @returns {string}
 */
function formatForDatetimeLocal(dateString) {
  const date = new Date(dateString);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

/**
 * Format an absolute instant as a datetime-local value (YYYY-MM-DDTHH:mm)
 * expressed in `tz` (for populating edit inputs with the saved wall-clock).
 * @param {string | number | Date} dateString
 * @param {string} [tz]
 * @returns {string}
 */
export function formatForDatetimeLocalInTz(dateString, tz) {
  if (!tz) return formatForDatetimeLocal(dateString);
  const date = new Date(dateString);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  let hour = get("hour");
  if (hour === "24") hour = "00";
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}
