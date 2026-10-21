import { describe, expect, it } from "vitest";
import {
  addDays,
  isOpen,
  openingStatus,
  weekOverview,
  weekdayOf,
  zonedParts,
} from "../../../src/assets/utils/wayfinding/hours.js";

const WEEKDAYS_10_TO_20 = {
  mon: [["10:00", "20:00"]],
  tue: [["10:00", "20:00"]],
  wed: [["10:00", "20:00"]],
  thu: [["10:00", "20:00"]],
  fri: [
    ["10:00", "14:00"],
    ["15:00", "22:00"],
  ],
  sat: [["22:00", "02:00"]],
  sun: [],
};
const system = {
  timezone: "Europe/Copenhagen",
  building_hours: WEEKDAYS_10_TO_20,
};
const shop = { id: 1, hours_mode: "building" };

// Copenhagen wall-clock time to a Date. 2026-12-21 is a Monday (winter, UTC+1).
const at = (iso) => new Date(`${iso}+01:00`);

describe("date helpers", () => {
  it("knows the weekday and adds days across month ends", () => {
    expect(weekdayOf("2026-12-21")).toBe(0);
    expect(weekdayOf("2026-12-27")).toBe(6);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("reads wall-clock time in the system timezone", () => {
    expect(zonedParts(at("2026-12-21T09:30:00"), "Europe/Copenhagen")).toEqual({
      date: "2026-12-21",
      weekday: 0,
      minutes: 570,
    });
  });

  it("handles daylight saving time", () => {
    // 2026-03-29 03:00 local is the first minute of summer time (UTC+2).
    const parts = zonedParts(
      new Date("2026-03-29T01:30:00Z"),
      "Europe/Copenhagen",
    );
    expect(parts.minutes).toBe(3 * 60 + 30);
  });
});

describe("openingStatus", () => {
  it("is open inside an interval", () => {
    expect(openingStatus(shop, system, [], at("2026-12-21T12:00:00"))).toEqual({
      state: "open",
      closesAt: "20:00",
    });
  });

  it("closes soon in the last 30 minutes", () => {
    expect(
      openingStatus(shop, system, [], at("2026-12-21T19:30:00")).state,
    ).toBe("closing_soon");
    expect(
      openingStatus(shop, system, [], at("2026-12-21T19:29:00")).state,
    ).toBe("open");
  });

  it("is closed at the closing minute and knows when it opens", () => {
    const status = openingStatus(shop, system, [], at("2026-12-21T20:00:00"));
    expect(status.state).toBe("closed");
    expect(status.opensAt).toMatchObject({
      date: "2026-12-22",
      time: "10:00",
      daysAhead: 1,
    });
  });

  it("opens later the same day after a break", () => {
    const status = openingStatus(shop, system, [], at("2026-12-25T14:30:00"));
    expect(status.state).toBe("closed");
    expect(status.opensAt).toMatchObject({ time: "15:00", daysAhead: 0 });
  });

  it("stays open past midnight", () => {
    // Saturday 22:00-02:00 is still open early Sunday morning.
    expect(openingStatus(shop, system, [], at("2026-12-26T23:00:00"))).toEqual({
      state: "open",
      closesAt: "02:00",
    });
    expect(
      openingStatus(shop, system, [], at("2026-12-27T01:45:00")).state,
    ).toBe("closing_soon");
    expect(
      openingStatus(shop, system, [], at("2026-12-27T02:00:00")).state,
    ).toBe("closed");
  });

  it("skips closed days when looking for the next opening", () => {
    const status = openingStatus(shop, system, [], at("2026-12-27T12:00:00"));
    expect(status.opensAt).toMatchObject({ date: "2026-12-28", weekday: 0 });
  });

  it("uses own hours and ignores building exceptions for them", () => {
    const own = {
      id: 2,
      hours_mode: "own",
      opening_hours: { mon: [["08:00", "12:00"]] },
    };
    const buildingClosed = {
      date_from: "2026-12-21",
      date_to: "2026-12-21",
      intervals: [],
      applies_to_building_hours: true,
      pois: [],
    };
    expect(
      openingStatus(own, system, [buildingClosed], at("2026-12-21T08:30:00"))
        .state,
    ).toBe("open");
  });

  it("closes for a building exception and names it", () => {
    const christmas = {
      date_from: "2026-12-25",
      date_to: "2026-12-26",
      intervals: [],
      label: "Christmas",
      applies_to_building_hours: true,
      pois: [],
    };
    const status = openingStatus(
      shop,
      system,
      [christmas],
      at("2026-12-25T12:00:00"),
    );
    expect(status.state).toBe("closed");
    expect(status.exception).toBe(christmas);
    // Saturday is part of the exception and Sunday is closed anyway.
    expect(status.opensAt).toMatchObject({ date: "2026-12-28", time: "10:00" });
  });

  it("lets a direct exception beat a building one", () => {
    const closed = {
      date_from: "2026-12-24",
      date_to: "2026-12-24",
      intervals: [],
      applies_to_building_hours: true,
      pois: [],
    };
    const special = {
      date_from: "2026-12-24",
      date_to: "2026-12-24",
      intervals: [["10:00", "16:00"]],
      applies_to_building_hours: false,
      pois: [shop.id],
    };
    expect(
      openingStatus(shop, system, [closed, special], at("2026-12-24T11:00:00")),
    ).toEqual({ state: "open", closesAt: "16:00" });
  });

  it("reports always open and no hours", () => {
    expect(openingStatus({ hours_mode: "always_open" }, system, []).state).toBe(
      "always_open",
    );
    expect(openingStatus({ hours_mode: "none" }, system, []).state).toBe(
      "none",
    );
    expect(
      openingStatus(shop, { ...system, building_hours: {} }, []).state,
    ).toBe("none");
  });

  it("treats places without hours as open", () => {
    expect(isOpen({ hours_mode: "none" }, system, [])).toBe(true);
    expect(isOpen(shop, system, [], at("2026-12-21T21:00:00"))).toBe(false);
  });
});

describe("weekOverview", () => {
  it("flags today and lists upcoming exceptions, direct ones first", () => {
    const building = {
      date_from: "2026-12-24",
      date_to: "2026-12-24",
      intervals: [],
      applies_to_building_hours: true,
      pois: [],
    };
    const direct = {
      ...building,
      intervals: [["10:00", "16:00"]],
      applies_to_building_hours: false,
      pois: [1],
    };
    const both = { ...direct, date_from: "2026-12-31", date_to: "2026-12-31" };
    both.applies_to_building_hours = true;
    const later = {
      ...building,
      date_from: "2027-02-01",
      date_to: "2027-02-01",
    };
    const overview = weekOverview(
      shop,
      system,
      [building, direct, later, both],
      at("2026-12-21T12:00:00"),
    );
    expect(overview.week[0].today).toBe(true);
    expect(overview.week[4].intervals).toHaveLength(2);
    // The building exception is hidden by the direct one on the same day, an
    // exception that is both direct and building-wide is listed once, and
    // February is too far ahead.
    expect(overview.exceptions).toEqual([direct, both]);
  });
  it("is empty when no hours are entered, rather than closed every day", () => {
    const empty = { timezone: "Europe/Copenhagen", building_hours: {} };
    expect(weekOverview(shop, empty, [], at("2026-12-21T12:00:00"))).toBe(null);
  });
});
