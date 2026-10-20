import { describe, expect, it, vi } from "vitest";

import {
  applyDefaults,
  encodeParams,
} from "../../src/assets/slide-types/shared/paramSpec.js";
import * as specs from "../../src/assets/slide-types/shared/paramSpecs.js";
import { SKIP_SEPARATOR } from "../../src/assets/utils/utils.js";
import { generateSlideUrl } from "../../src/assets/pages/content-engine/modules/slideTypes/slideTypeUtils.js";
import { ClockSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/clockSlideType.js";
import { NewstickerSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/newstickerSlideType.js";
import { NewsfeedWithImageSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/newsfeedWithImageSlideType.js";
import { DrStreamsSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/drStreamsSlideType.js";
import { DreambrokerSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/dreambrokerSlideType.js";
import { CalendarEventsSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/calendarEventsSlideType.js";
import { DateSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/dateSlideType.js";
import { CountdownSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/countdownSlideType.js";
import { WinkasSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/winkasSlideType.js";
import { KmdForeningsportalenSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/kmdForeningsportalenSlideType.js";
import { DDFOpeningHoursSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfOpeningHoursSlideType.js";
import { DDFEventsApiSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfEventsApiSlideType.js";
import { DDFEventsRolling } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfEventsMarqueeSlideType.js";

// The spec is the single source of truth for a slide type's wire format. These
// tests pin the two properties that matter: a config survives the trip to its
// iframe unchanged, and a value the config omits arrives as the one default
// the spec declares — the thing that had drifted into three disagreeing copies.

/** Decode a generated slide URL the way its iframe does. */
async function decodeFrom(url, spec) {
  window.history.replaceState({}, "", url);
  vi.resetModules();

  const { decodeParams } = await import(
    "../../src/assets/slide-types/shared/paramSpec.js"
  );

  return decodeParams(spec);
}

describe("paramSpec encoding", () => {
  const spec = {
    name: { default: "" },
    enabled: { type: "bool", default: true },
    count: { type: "int", default: 5, min: 1, max: 10 },
    ratio: { type: "float", default: 1.5 },
    tags: { type: "list" },
    optional: {},
  };

  it("writes booleans one way, in both directions", () => {
    expect(encodeParams(spec, { enabled: true }).enabled).toBe("true");
    expect(encodeParams(spec, { enabled: false }).enabled).toBe("false");
    // A config written before the field was typed can hold the string.
    expect(encodeParams(spec, { enabled: "false" }).enabled).toBe("false");
  });

  it("falls back to the declared default, never to a second opinion", () => {
    const params = encodeParams(spec, {});

    expect(params.enabled).toBe("true");
    expect(params.count).toBe("5");
    expect(params.ratio).toBe("1.5");
  });

  it("clamps numbers into their declared range", () => {
    expect(encodeParams(spec, { count: 99 }).count).toBe("10");
    expect(encodeParams(spec, { count: 0 }).count).toBe("1");
    expect(encodeParams(spec, { count: "not a number" }).count).toBe("5");
  });

  it("omits a parameter with neither value nor default", () => {
    expect("optional" in encodeParams(spec, {})).toBe(false);
    expect("tags" in encodeParams(spec, {})).toBe(false);
  });

  it("keeps a declared empty default rather than dropping the parameter", () => {
    // `default: ""` is a default, not an absence. Collapsing the two dropped
    // the key, and the form then wrote the string "undefined" into its input.
    expect(encodeParams(spec, {}).name).toBe("");
    expect(applyDefaults(spec, {}).name).toBe("");
  });

  it("fills a form's blanks from the same defaults", () => {
    expect(applyDefaults(spec, { name: "kept" })).toEqual({
      name: "kept",
      enabled: true,
      count: 5,
      ratio: 1.5,
      tags: [],
    });
  });
});

describe("every declared spec", () => {
  // The whole point of a spec is that one declaration serves both sides. If a
  // type coerced asymmetrically, a value would change every time a slide was
  // re-saved; this walks the real specs so a new one is covered on arrival.
  const declared = Object.entries(specs).filter(
    ([, spec]) => spec && typeof spec === "object",
  );

  it("covers every slide type", () => {
    expect(declared.length).toBeGreaterThan(0);
  });

  it.each(declared)(
    "round-trips its defaults unchanged: %s",
    async (name, spec) => {
      const defaults = applyDefaults(spec, {});
      const url = generateSlideUrl(
        "/slide-types/x",
        encodeParams(spec, {}),
        name,
      );

      await expect(decodeFrom(url, spec)).resolves.toEqual(defaults);
    },
  );

  it.each(declared)("re-encodes to the same URL: %s", async (name, spec) => {
    const url = generateSlideUrl(
      "/slide-types/x",
      encodeParams(spec, {}),
      name,
    );
    const decoded = await decodeFrom(url, spec);

    expect(
      generateSlideUrl("/slide-types/x", encodeParams(spec, decoded), name),
    ).toBe(url);
  });
});

describe("a form's blanks", () => {
  it('shows an empty field, never the string "undefined"', async () => {
    // The Dreambroker form is the one that broke: its URL input is filled
    // straight from getDefaultConfig, and an input assigned undefined shows
    // the word "undefined" rather than a blank.
    document.body.innerHTML = `<input id="dreambroker-video-url" type="url">`;

    const config = DreambrokerSlideType.getDefaultConfig({});
    DreambrokerSlideType.setElementValue(
      "dreambroker-video-url",
      config.userInputUrl,
    );

    expect(document.getElementById("dreambroker-video-url").value).toBe("");
  });

  it("blanks a field for a parameter the spec gives no default", () => {
    document.body.innerHTML = `<input id="x">`;

    DreambrokerSlideType.setElementValue("x", undefined);

    expect(document.getElementById("x").value).toBe("");
  });
});

describe("paramSpec decoding", () => {
  const spec = {
    enabled: { type: "bool", default: true },
    count: { type: "int", default: 5, min: 1, max: 10 },
    ratio: { type: "float", default: 1.5 },
    tags: { type: "list", aliases: ["labels"] },
  };

  it("restores the declared types", async () => {
    await expect(
      decodeFrom("/x?enabled=false&count=7&ratio=0.5&tags=a&tags=b", spec),
    ).resolves.toEqual({
      enabled: false,
      count: 7,
      ratio: 0.5,
      tags: ["a", "b"],
    });
  });

  it("applies the same defaults when a parameter is missing", async () => {
    await expect(decodeFrom("/x", spec)).resolves.toEqual({
      enabled: true,
      count: 5,
      ratio: 1.5,
      tags: [],
    });
  });

  it("clamps out-of-range numbers on the way in too", async () => {
    await expect(decodeFrom("/x?count=99", spec)).resolves.toMatchObject({
      count: 10,
    });
  });

  it("accepts an older name for a renamed parameter", async () => {
    await expect(decodeFrom("/x?labels=old", spec)).resolves.toMatchObject({
      tags: ["old"],
    });
  });
});

// One case per slide type: the config the form produces, put through the real
// generateSlide, must come back out of the URL as the same values.
describe("every slide type round-trips its config", () => {
  it("clock", async () => {
    const url = ClockSlideType.generateSlide({ color: "#A1B2C3" });
    await expect(decodeFrom(url, specs.clockSpec)).resolves.toEqual({
      color: "#A1B2C3",
    });
  });

  it("newsticker", async () => {
    const config = {
      showNews: true,
      showClock: false,
      showWeather: true,
      selectedLocation: "Vejle, Midtby",
      tickerSpeed: 120,
      theme: "light",
      textSize: "lg",
    };

    const url = NewstickerSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.newstickerSpec)).resolves.toEqual(
      config,
    );
  });

  it("newsfeed with image", async () => {
    const config = {
      includeClock: false,
      includeWeather: true,
      storyDuration: 20,
      theme: "light",
      textSize: "xl",
    };

    const url = NewsfeedWithImageSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.newsfeedWithImageSpec)).resolves.toEqual(
      config,
    );
  });

  it("dr streams", async () => {
    const config = { channel_url: "https://example.test/x.m3u8", mute: false };

    const url = DrStreamsSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.drStreamsSpec)).resolves.toEqual(config);
  });

  it("dreambroker", async () => {
    const url = DreambrokerSlideType.generateSlide({
      userInputUrl: "https://dreambroker.com/channel/v0fmvsex/3hhn4c7v",
      muted: false,
    });

    await expect(decodeFrom(url, specs.dreambrokerSpec)).resolves.toEqual({
      userInputUrl: "https://dreambroker.com/channel/v0fmvsex/3hhn4c7v",
      video_url:
        "https://dreambroker.com/channel/v0fmvsex/3hhn4c7v/get/normal.mp4",
      muted: false,
    });
  });

  it("calendar events", async () => {
    const config = {
      icsUrl: "https://example.test/cal.ics?a=1&b=2",
      maxDays: 30,
      theme: "dark",
      textSize: "sm",
      scrollSpeed: 8,
      layout: "static",
    };

    const url = CalendarEventsSlideType.generateSlide({
      ...config,
      hasMigratedTheme: true,
    });
    await expect(decodeFrom(url, specs.calendarEventsSpec)).resolves.toEqual(
      config,
    );
  });

  // The original light and dark themes are now called Frost and Graphite.
  it.each([
    ["light", "frost"],
    ["dark", "graphite"],
  ])(
    "calendar events saved before the theme rename, %s → %s",
    async (legacyTheme, theme) => {
      const url = CalendarEventsSlideType.generateSlide({
        icsUrl: "https://example.test/cal.ics",
        theme: legacyTheme,
      });
      await expect(
        decodeFrom(url, specs.calendarEventsSpec),
      ).resolves.toMatchObject({ theme });
    },
  );

  it("date, keeping the parts the user left out out of the URL", async () => {
    const url = DateSlideType.generateSlide({
      weekday: "long",
      color: "#A1B2C3",
      textSize: "2xl",
    });

    const decoded = await decodeFrom(url, specs.dateSpec);

    expect(decoded).toMatchObject({
      weekday: "long",
      color: "#A1B2C3",
      textSize: "2xl",
    });
    expect("day" in decoded).toBe(false);
    expect("month" in decoded).toBe(false);
  });

  it("countdown, keeping a bare wall clock for each screen's own time", async () => {
    const url = CountdownSlideType.generateSlide({
      target: "2027-01-01T00:00",
      timezone: "",
      message: "Happy New Year!",
      color: "#ff0000",
      lang: "da",
    });

    await expect(decodeFrom(url, specs.countdownSpec)).resolves.toEqual({
      target: "2027-01-01T00:00",
      timezone: "",
      message: "Happy New Year!",
      color: "#ff0000",
      lang: "da",
    });
  });

  it("countdown, resolving a pinned timezone to one instant", async () => {
    const url = CountdownSlideType.generateSlide({
      target: "2027-01-01T00:00",
      timezone: "America/New_York",
      message: "Live now",
    });

    const decoded = await decodeFrom(url, specs.countdownSpec);

    // Midnight in New York is 05:00 UTC in January, wherever this test runs.
    expect(new Date(decoded.target).toISOString()).toBe(
      "2027-01-01T05:00:00.000Z",
    );
    expect(decoded).toMatchObject({ message: "Live now", color: "#FFFFFF" });
    expect("lang" in decoded).toBe(false);
  });

  // The remaining declared specs (winkas, kmd, the two DDF ones) are covered
  // for their list fields by listParams.test.js already; these pin the scalar
  // fields the same way, through the real generateSlide.

  it("winkas", async () => {
    const config = {
      location: "42",
      sub_locations: ["Sal 1", "Sal 2"],
      scroll_speed: 8,
      skipped_events_title: ["Yoga", "Kor"].join(SKIP_SEPARATOR),
      skipped_events_booked_by: ["Idrætsforeningen"].join(SKIP_SEPARATOR),
      theme: "light",
      textSize: "lg",
    };

    const url = WinkasSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.winkasSpec)).resolves.toEqual({
      location: "42",
      sub_locations: ["Sal 1", "Sal 2"],
      scroll_speed: 8,
      skipped_events_title: ["Yoga", "Kor"],
      skipped_events_booked_by: ["Idrætsforeningen"],
      theme: "light",
      textSize: "lg",
    });
  });

  it("kmd foreningsportalen", async () => {
    const config = {
      location: "42",
      sub_locations: ["Sal 1", "Sal 2"],
      scroll_speed: 8,
      skipped_events: ["Yoga", "Kor"].join(SKIP_SEPARATOR),
      skipped_events_booked_by: ["Idrætsforeningen"].join(SKIP_SEPARATOR),
      theme: "paper",
      textSize: "sm",
    };

    const url = KmdForeningsportalenSlideType.generateSlide(config);
    await expect(
      decodeFrom(url, specs.kmdForeningsportalenSpec),
    ).resolves.toEqual({
      location: "42",
      sub_locations: ["Sal 1", "Sal 2"],
      scroll_speed: 8,
      skipped_events: ["Yoga", "Kor"],
      skipped_events_booked_by: ["Idrætsforeningen"],
      theme: "paper",
      textSize: "sm",
    });
  });

  it("ddf opening hours", async () => {
    const config = {
      baseURL: "http://ddf.test",
      branchID: "7",
      days: "3",
      theme: "midnight",
      textSize: "xl",
      skipped_category_title: ["Voksne, 18+", "Børn"].join(SKIP_SEPARATOR),
    };

    const url = DDFOpeningHoursSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.ddfOpeningHoursSpec)).resolves.toEqual({
      ...config,
      skipped_category_title: ["Voksne, 18+", "Børn"],
    });
  });

  it("ddf events api, in automatic mode", async () => {
    const config = {
      kommune: "vejle",
      days: "5",
      selectionMode: "automatic",
      showPrice: true,
      showFreeEvents: true,
      showPaidEvents: false,
      libraries: ["Vejle Bibliotek"],
      locations: ["Vejle, Midtby"],
      categories: ["Koncert"],
      layout: "horizontal",
      slideDuration: 15,
      showTitle: true,
      showDescription: true,
      showQr: false,
      showDateTime: true,
      showLocation: true,
      titleMaxLines: 3,
      descriptionMaxLines: 4,
      theme: "dark",
      textSize: "lg",
    };

    const url = DDFEventsApiSlideType.generateSlide(config);
    await expect(decodeFrom(url, specs.ddfEventsApiSpec)).resolves.toEqual({
      ...config,
      // Legacy singular mirrors, derived from the first list entry.
      library: "Vejle Bibliotek",
      category: "Koncert",
      eventIds: [],
    });
  });

  it("ddf events marquee, in automatic mode", async () => {
    const config = {
      kommune: "vejle",
      days: "5",
      selectionMode: "automatic",
      showPrice: true,
      showFreeEvents: true,
      showPaidEvents: false,
      libraries: ["Vejle Bibliotek"],
      locations: ["Vejle, Midtby"],
      categories: ["Koncert"],
      theme: "light",
      textSize: "sm",
      scrollSpeed: 6,
      showLocation: false,
    };

    const url = DDFEventsRolling.generateSlide(config);
    await expect(decodeFrom(url, specs.ddfEventsMarqueeSpec)).resolves.toEqual({
      ...config,
      eventIds: [],
    });
  });
});

describe("the muted-in-the-editor defaults the form always promised", () => {
  it("mutes a DR stream whose config predates the field", async () => {
    const url = DrStreamsSlideType.generateSlide({});
    await expect(decodeFrom(url, specs.drStreamsSpec)).resolves.toMatchObject({
      mute: true,
    });
  });

  it("mutes a Dreambroker video whose config predates the field", async () => {
    const url = DreambrokerSlideType.generateSlide({
      userInputUrl: "https://dreambroker.com/channel/v0fmvsex/3hhn4c7v",
    });
    await expect(decodeFrom(url, specs.dreambrokerSpec)).resolves.toMatchObject(
      {
        muted: true,
      },
    );
  });
});
