import { describe, expect, it } from "vitest";
import {
  fullWeek,
  intervalProblems,
  nextYear,
} from "../../../src/assets/pages/edit-wayfinding-system/openingHours.js";

describe("opening hours in the editor", () => {
  it("fills in every day", () => {
    const week = fullWeek({ mon: [["10:00", "18:00"]] });
    expect(Object.keys(week)).toHaveLength(7);
    expect(week.mon).toEqual([["10:00", "18:00"]]);
    expect(week.sun).toEqual([]);
  });

  it("finds problems like the backend does", () => {
    expect(
      intervalProblems([
        ["10:00", "14:00"],
        ["15:00", "20:00"],
      ]),
    ).toBe(null);
    expect(intervalProblems([["22:00", "02:00"]])).toBe(null);
    expect(intervalProblems([["10:00", "10:00"]])).toBeTruthy();
    expect(
      intervalProblems([
        ["10:00", "14:00"],
        ["13:00", "15:00"],
      ]),
    ).toBeTruthy();
    expect(intervalProblems([["10:00", ""]])).toBeTruthy();
  });

  it("moves an exception to next year", () => {
    expect(nextYear("2026-12-24")).toBe("2027-12-24");
    expect(nextYear("2028-02-29")).toBe("2029-02-28");
  });
});
