import { describe, expect, it } from "vitest";
import { viewRotation } from "../../../src/assets/utils/wayfinding/geometry.js";
import {
  buildSearchIndex,
  groupByName,
  nearest,
  normalize,
  searchPlaces,
} from "../../../src/assets/utils/wayfinding/search.js";
import {
  localized,
  setDisplayLanguage,
  wgettext,
} from "../../../src/assets/utils/wayfinding/i18n.js";
import {
  walkingMinutes,
  walkingSeconds,
} from "../../../src/assets/utils/wayfinding/walking.js";

const categories = [
  { id: 1, name: "Toiletter", translations: { en: { name: "Toilets" } } },
  {
    id: 2,
    name: "Mad og drikke",
    translations: { en: { name: "Food & drink" } },
  },
];
const pois = [
  { id: 10, name: "McDonald's", category: 2, keywords: "burger" },
  { id: 11, name: "Toilet", category: 1, keywords: "WC, restroom" },
  { id: 12, name: "Toilet", category: 1, keywords: "" },
  {
    id: 13,
    name: "Café Ø",
    category: 2,
    keywords: "",
    translations: { en: { name: "Island Café" } },
  },
];

describe("search", () => {
  const index = buildSearchIndex(pois, categories, "en", "da");

  it("normalizes case and accents", () => {
    expect(normalize("Café ÅL")).toBe("cafe al");
  });

  it("finds by prefix, keywords, category and either language", () => {
    expect(searchPlaces(index, "mcd")).toEqual([10]);
    expect(searchPlaces(index, "burger")).toEqual([10]);
    expect(searchPlaces(index, "wc")).toEqual([11]);
    expect(searchPlaces(index, "toilets").sort()).toEqual([11, 12]);
    expect(searchPlaces(index, "cafe")).toEqual([13]);
    expect(searchPlaces(index, "island")).toEqual([13]);
  });

  it("tolerates small typos", () => {
    expect(searchPlaces(index, "mcdonlds")).toEqual([10]);
  });

  it("returns nothing for an empty query", () => {
    expect(searchPlaces(index, "  ")).toEqual([]);
  });

  it("groups places with the same name", () => {
    const groups = groupByName(pois, "da");
    expect(groups.map((g) => [g.name, g.pois.length])).toEqual([
      ["McDonald's", 1],
      ["Toilet", 2],
      ["Café Ø", 1],
    ]);
  });
});

describe("nearest", () => {
  const cost = (poi) => ({ 11: 50, 12: 20, 10: null })[poi.id];

  it("picks the cheapest open place", () => {
    expect(nearest(pois.slice(0, 3), cost, () => true).id).toBe(12);
    expect(nearest(pois.slice(0, 3), cost, (p) => p.id !== 12).id).toBe(11);
  });

  it("falls back to the nearest closed place", () => {
    expect(nearest(pois.slice(0, 3), cost, () => false).id).toBe(12);
  });

  it("returns null when nothing is reachable", () => {
    expect(nearest([pois[0]], cost, () => true)).toBe(null);
  });
});

describe("display language", () => {
  it("translates content with field-by-field fallback", () => {
    expect(localized(pois[3], "name", "en")).toBe("Island Café");
    expect(localized(pois[3], "name", "da")).toBe("Café Ø");
    expect(localized(pois[0], "name", "en")).toBe("McDonald's");
  });

  it("translates UI strings in the chosen language", () => {
    setDisplayLanguage("en");
    expect(wgettext("Close")).toBe("Close");
    setDisplayLanguage("da");
    expect(wgettext("Close")).toBe("Luk");
  });
});

describe("walking time", () => {
  const option = {
    calibrated: true,
    distance: 120,
    legs: [
      { map: 1, points: [] },
      { via: 1, type: "elevator", levels: 2 },
      { map: 2, points: [] },
    ],
  };

  it("adds connector time to walking", () => {
    expect(walkingSeconds(option)).toBe(100 + 45 + 10);
    expect(walkingMinutes(option)).toBe(3);
  });

  it("is unknown for uncalibrated routes", () => {
    expect(walkingMinutes({ ...option, calibrated: false })).toBe(null);
  });

  it("says under a minute for short walks", () => {
    expect(walkingMinutes({ calibrated: true, distance: 30, legs: [] })).toBe(
      0,
    );
  });
});

describe("viewRotation", () => {
  it("turns the viewer's direction up on their own map", () => {
    const map = { rotation: 0 };
    expect(viewRotation({ rotation: 90 }, map, map)).toBe(270);
  });

  it("accounts for other floors drawn in another direction", () => {
    // The second floor's image must turn 90° clockwise to line up with the
    // reference, so north is to the left on it: show it turned 90°.
    expect(
      viewRotation({ rotation: 0 }, { rotation: 0 }, { rotation: 90 }),
    ).toBe(90);
  });

  it("does not rotate without a point of view", () => {
    expect(viewRotation(null, null, { rotation: 90 })).toBe(0);
  });
});

describe("theme", async () => {
  const { contrastRatio, meetsAA, readableOn, themeColors } = await import(
    "../../../src/assets/utils/wayfinding/theme.js"
  );

  it("fills missing roles with the built-in colours", () => {
    expect(themeColors({ primary: "#ff0000" })).toMatchObject({
      primary: "#ff0000",
      background: "#ffffff",
    });
  });

  it("computes WCAG contrast", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
    expect(meetsAA("#777777", "#ffffff")).toBe(false);
    expect(meetsAA("#595959", "#ffffff")).toBe(true);
    expect(readableOn("#2c285a")).toBe("#ffffff");
    expect(readableOn("#ffec00")).toBe("#000000");
  });
});
