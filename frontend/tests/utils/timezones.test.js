import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatForDatetimeLocalInTz,
  getClientTimezone,
  populateTimezoneSelect,
  wallClockToInstant,
  zonedTimeToUTC,
} from "../../src/assets/utils/timezones.js";

// The DST-aware wall-clock conversion shared by scheduled content in
// manage-displays and the Countdown slide type. Every expectation is either a
// fixed UTC instant (for a named zone) or built with the local Date
// constructor (for "this device's own zone"), so the suite passes whatever
// timezone the machine running it is in.

describe("zonedTimeToUTC", () => {
  it("resolves a wall clock in a named zone to its UTC instant", () => {
    // Winter and summer, so both sides of the offset change are covered.
    expect(
      zonedTimeToUTC(2027, 1, 1, 0, 0, "America/New_York").toISOString(),
    ).toBe("2027-01-01T05:00:00.000Z");
    expect(
      zonedTimeToUTC(2026, 7, 1, 12, 0, "America/New_York").toISOString(),
    ).toBe("2026-07-01T16:00:00.000Z");
    expect(
      zonedTimeToUTC(2026, 7, 1, 12, 0, "Europe/Copenhagen").toISOString(),
    ).toBe("2026-07-01T10:00:00.000Z");
  });

  it("reads the wall clock in this device's zone when given none", () => {
    expect(zonedTimeToUTC(2026, 7, 1, 12, 30)).toEqual(
      new Date(2026, 6, 1, 12, 30),
    );
  });

  it("moves a time inside a spring-forward gap an hour later", () => {
    // 02:30 on 29 March 2026 never happens in Copenhagen: clocks jump from
    // 02:00 to 03:00. The useful reading is 03:30 local, i.e. 01:30 UTC.
    expect(
      zonedTimeToUTC(2026, 3, 29, 2, 30, "Europe/Copenhagen").toISOString(),
    ).toBe("2026-03-29T01:30:00.000Z");
  });

  it("picks the later of the two readings of a fall-back hour", () => {
    // 02:30 on 25 October 2026 happens twice in Copenhagen; this pins which.
    expect(
      zonedTimeToUTC(2026, 10, 25, 2, 30, "Europe/Copenhagen").toISOString(),
    ).toBe("2026-10-25T01:30:00.000Z");
  });
});

describe("wallClockToInstant", () => {
  it("resolves a datetime-local value in a named zone", () => {
    expect(
      wallClockToInstant("2027-01-01T00:00", "America/New_York").toISOString(),
    ).toBe("2027-01-01T05:00:00.000Z");
  });

  it("reads the value in this device's zone without a zone", () => {
    expect(wallClockToInstant("2027-01-01T00:00")).toEqual(
      new Date(2027, 0, 1, 0, 0),
    );
  });

  it("ignores seconds a browser may append to the value", () => {
    expect(wallClockToInstant("2027-01-01T00:00:59")).toEqual(
      new Date(2027, 0, 1, 0, 0),
    );
  });

  it.each([
    ["an empty value", ""],
    ["no value at all", undefined],
    ["a date without a time", "2027-01-01"],
    ["free text", "next Friday"],
  ])("returns null for %s", (_, value) => {
    expect(wallClockToInstant(value)).toBeNull();
  });

  // Each of these would otherwise roll over into a real but different date.
  it.each([
    ["month 13", "2026-13-01T00:00"],
    ["month 0", "2026-00-10T00:00"],
    ["day 0", "2026-05-00T00:00"],
    ["hour 24", "2026-05-01T24:00"],
    ["minute 60", "2026-05-01T12:60"],
    ["31 April", "2026-04-31T12:00"],
    ["29 February in a common year", "2026-02-29T12:00"],
  ])("rejects %s instead of rolling it over", (_, value) => {
    expect(wallClockToInstant(value)).toBeNull();
    expect(wallClockToInstant(value, "Europe/Copenhagen")).toBeNull();
  });

  it("accepts 29 February in a leap year", () => {
    expect(wallClockToInstant("2028-02-29T12:00")).toEqual(
      new Date(2028, 1, 29, 12, 0),
    );
  });

  it("accepts a time inside a DST gap rather than rejecting it", () => {
    expect(
      wallClockToInstant("2026-03-29T02:30", "Europe/Copenhagen").toISOString(),
    ).toBe("2026-03-29T01:30:00.000Z");
  });

  it("returns null for a zone the browser does not know", () => {
    // The pickers only offer zones Intl lists, but a saved value can outlive a
    // browser's list. Callers get "no instant" rather than an exception.
    expect(wallClockToInstant("2027-01-01T00:00", "Not/A_Zone")).toBeNull();
  });
});

describe("formatForDatetimeLocalInTz", () => {
  it("expresses an instant as the wall clock of a named zone", () => {
    expect(
      formatForDatetimeLocalInTz("2026-07-01T10:00:00Z", "Europe/Copenhagen"),
    ).toBe("2026-07-01T12:00");
  });

  it("writes midnight as 00, not 24", () => {
    expect(
      formatForDatetimeLocalInTz("2026-07-01T22:00:00Z", "Europe/Copenhagen"),
    ).toBe("2026-07-02T00:00");
  });

  it("uses this device's zone when given none", () => {
    const local = new Date(2026, 6, 1, 9, 5);
    expect(formatForDatetimeLocalInTz(local.toISOString())).toBe(
      "2026-07-01T09:05",
    );
  });

  it("round-trips with wallClockToInstant", () => {
    const value = "2026-11-15T18:45";
    const instant = wallClockToInstant(value, "Asia/Tokyo");
    expect(formatForDatetimeLocalInTz(instant, "Asia/Tokyo")).toBe(value);
  });
});

describe("getClientTimezone", () => {
  it("returns the zone this device is in", () => {
    expect(getClientTimezone()).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it("falls back to UTC when the zone cannot be read", () => {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("unsupported");
    });
    expect(getClientTimezone()).toBe("UTC");
  });
});

describe("populateTimezoneSelect", () => {
  // Offset labels are cached per zone for the session, filled by whichever
  // test formats a zone first. Pin the clock for every test here so the cache
  // never depends on the real date, nor on DST having started or ended.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function buildSelect(selected) {
    const select = document.createElement("select");
    populateTimezoneSelect(select, selected);
    return select;
  }

  it("lists every zone and selects the given one", () => {
    const select = buildSelect("Europe/Copenhagen");

    expect(select.options.length).toBeGreaterThan(100);
    expect(select.value).toBe("Europe/Copenhagen");
  });

  it("labels each zone with its current UTC offset", () => {
    // The clock is pinned to July, when New York is on summer time.
    const select = buildSelect("America/New_York");
    const label = select.selectedOptions[0].textContent;

    expect(label).toBe("America/New York (UTC-04:00)");
  });

  it("keeps a saved zone the list does not carry", () => {
    // "US/Eastern" is a valid alias, but not one of the canonical zones Intl
    // lists. A countdown saved with it must not silently switch zone.
    const select = buildSelect("US/Eastern");

    expect(select.options[0].value).toBe("US/Eastern");
    expect(select.value).toBe("US/Eastern");
  });

  it("selects this device's zone when none is given", () => {
    const select = buildSelect();
    expect(select.value).toBe(getClientTimezone());
  });

  it("replaces any options already there", () => {
    const select = document.createElement("select");
    select.append(new Option("stale", "stale"));

    populateTimezoneSelect(select, "Europe/Copenhagen");

    expect([...select.options].some((o) => o.value === "stale")).toBe(false);
  });

  it("does nothing without a select", () => {
    expect(() => populateTimezoneSelect(null)).not.toThrow();
  });
});
