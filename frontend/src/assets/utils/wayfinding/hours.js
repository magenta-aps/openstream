/**
 * Opening hours status for the wayfinding display (WAYFINDING_SPEC.md §5.4,
 * §7.3). Computed on the display from the schedule, the system timezone and
 * the display clock, so it keeps updating without the network.
 *
 * Weekly schedules are {"mon": [["10:00", "20:00"]], ..., "sun": []}; an
 * interval whose end is at or before its start crosses midnight. Exceptions
 * ({date_from, date_to, intervals, label, applies_to_building_hours, pois})
 * replace the weekly schedule on their dates. An exception that lists a POI
 * directly beats one that applies to it through the building hours.
 */

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const CLOSING_SOON_MINUTES = 30;
// How far ahead to look for the next opening time.
const SEARCH_DAYS = 21;

export const toMinutes = (value) => {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Wall-clock date, weekday (0 = Monday) and minutes in a timezone. */
export function zonedParts(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const isoDate = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    date: isoDate,
    weekday: weekdayOf(isoDate),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** 0 = Monday ... 6 = Sunday for an ISO date. */
export function weekdayOf(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/** The ISO date `days` days after isoDate. */
export function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

/**
 * Which schedule applies to a POI: "always_open", "none", or a weekly
 * schedule plus the exceptions that apply to it.
 */
function scheduleFor(poi, system, exceptions = []) {
  const mode = poi.hours_mode || "building";
  if (mode === "always_open" || mode === "none") return { mode };
  const weekly = mode === "own" ? poi.opening_hours : system.building_hours;
  const direct = exceptions.filter((e) => (e.pois || []).includes(poi.id));
  const viaBuilding =
    mode === "building"
      ? exceptions.filter(
          (e) => e.applies_to_building_hours && !direct.includes(e),
        )
      : [];
  return { mode, weekly: weekly || {}, direct, viaBuilding };
}

const covers = (exception, isoDate) =>
  exception.date_from <= isoDate && isoDate <= exception.date_to;

/** The intervals on a date and the exception they come from, if any. */
function dayHours(schedule, isoDate) {
  const exception =
    schedule.direct.find((e) => covers(e, isoDate)) ||
    schedule.viaBuilding.find((e) => covers(e, isoDate));
  if (exception) return { intervals: exception.intervals || [], exception };
  return {
    intervals: schedule.weekly[DAYS[weekdayOf(isoDate)]] || [],
    exception: null,
  };
}

const crossesMidnight = ([start, end]) => toMinutes(end) <= toMinutes(start);

/** True if the schedule has any hours at all (an empty one shows nothing). */
function hasHours(schedule) {
  return (
    DAYS.some((day) => (schedule.weekly[day] || []).length) ||
    schedule.direct.length > 0 ||
    schedule.viaBuilding.length > 0
  );
}

/**
 * The opening status at `now`:
 * {state: "open" | "closing_soon" | "closed" | "always_open" | "none",
 *  closesAt?: "HH:MM", opensAt?: {date, weekday, time, daysAhead},
 *  exception?: the exception that closes the place today}.
 */
export function openingStatus(poi, system, exceptions, now = new Date()) {
  const schedule = scheduleFor(poi, system, exceptions);
  if (schedule.mode === "always_open") return { state: "always_open" };
  if (schedule.mode === "none" || !hasHours(schedule)) return { state: "none" };

  const local = zonedParts(now, system.timezone || "Europe/Copenhagen");
  const today = dayHours(schedule, local.date);
  const yesterday = dayHours(schedule, addDays(local.date, -1));

  let closesIn = null;
  let closesAt = null;
  for (const interval of today.intervals) {
    const start = toMinutes(interval[0]);
    const end = toMinutes(interval[1]);
    if (crossesMidnight(interval)) {
      if (local.minutes >= start) {
        closesIn = 24 * 60 - local.minutes + end;
        closesAt = interval[1];
      }
    } else if (start <= local.minutes && local.minutes < end) {
      closesIn = end - local.minutes;
      closesAt = interval[1];
    }
  }
  for (const interval of yesterday.intervals) {
    if (crossesMidnight(interval) && local.minutes < toMinutes(interval[1])) {
      closesIn = toMinutes(interval[1]) - local.minutes;
      closesAt = interval[1];
    }
  }
  if (closesAt !== null) {
    return {
      state: closesIn <= CLOSING_SOON_MINUTES ? "closing_soon" : "open",
      closesAt,
    };
  }

  const status = { state: "closed" };
  if (today.exception && !today.intervals.length) {
    status.exception = today.exception;
  }
  for (let daysAhead = 0; daysAhead <= SEARCH_DAYS; daysAhead += 1) {
    const date = addDays(local.date, daysAhead);
    const starts = dayHours(schedule, date)
      .intervals.map((interval) => interval[0])
      .filter((start) => daysAhead > 0 || toMinutes(start) > local.minutes)
      .sort((a, b) => toMinutes(a) - toMinutes(b));
    if (starts.length) {
      status.opensAt = {
        date,
        weekday: weekdayOf(date),
        time: starts[0],
        daysAhead,
      };
      break;
    }
  }
  return status;
}

/**
 * The full week (Monday first, today flagged) and the exceptions in the next
 * `days` days, for the "Opening hours" panel.
 */
export function weekOverview(
  poi,
  system,
  exceptions,
  now = new Date(),
  days = 14,
) {
  const schedule = scheduleFor(poi, system, exceptions);
  // No hours entered: nothing to show (not "Closed" every day).
  if (!schedule.weekly || !hasHours(schedule)) return null;
  const local = zonedParts(now, system.timezone || "Europe/Copenhagen");
  const week = DAYS.map((day, index) => ({
    day: index,
    intervals: schedule.weekly[day] || [],
    today: index === local.weekday,
  }));
  const last = addDays(local.date, days);
  const upcoming = [...schedule.direct, ...schedule.viaBuilding]
    .filter((e) => e.date_to >= local.date && e.date_from <= last)
    .sort((a, b) => (a.date_from < b.date_from ? -1 : 1));
  // A direct exception hides a building one on the same dates.
  const shown = upcoming.filter(
    (e) =>
      schedule.direct.includes(e) ||
      !schedule.direct.some(
        (d) => d.date_from <= e.date_to && e.date_from <= d.date_to,
      ),
  );
  return { week, exceptions: shown };
}

/** True if the POI is open now (always-open and no-hours count as open). */
export function isOpen(poi, system, exceptions, now = new Date()) {
  const { state } = openingStatus(poi, system, exceptions, now);
  return state !== "closed";
}
