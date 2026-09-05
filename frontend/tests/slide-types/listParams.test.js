import { describe, expect, it, vi } from "vitest";

import { SKIP_SEPARATOR } from "../../src/assets/utils/utils.js";
import {
  appendListParam,
  fetchDdfEvents,
} from "../../src/assets/utils/ddfEventUtils.js";
import { generateSlideUrl } from "../../src/assets/pages/content-engine/modules/slideTypes/slideTypeUtils.js";
import { WinkasSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/winkasSlideType.js";
import { KmdForeningsportalenSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/kmdForeningsportalenSlideType.js";
import { DDFOpeningHoursSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfOpeningHoursSlideType.js";
import { DDFEventsApiSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfEventsApiSlideType.js";
import { DDFEventsRolling } from "../../src/assets/pages/content-engine/modules/slideTypes/types/ddfEventsMarqueeSlideType.js";

// The list-parameter contract between a slide type and its iframe.
//
// Lists travel as repeated parameters (?key=a&key=b) rather than joined into
// one value, so an entry may contain any character — a comma, the skip
// separator, a literal "__" — without being split on the way in. generateSlideUrl
// is the encoding half and getListParam the decoding half; this file pins the
// round trip between them, because the two live in different bundles and
// nothing else would catch them drifting apart.

/**
 * Read a URL's list parameters the way an iframe does.
 *
 * queryParamsAll is a module-level constant built from window.location at
 * import time, so the URL has to be installed before the import — see the note
 * in tests/helpers/pageContext.js.
 */
async function readListParam(url, ...names) {
  window.history.replaceState({}, "", url);
  vi.resetModules();

  const { getListParam } = await import(
    "../../src/assets/slide-types/shared/paramSpec.js"
  );

  return getListParam(...names);
}

describe("slide-type list parameters", () => {
  it("round-trips entries containing any separator character", async () => {
    const subLocations = [
      "Vejle Bibliotek, Sal 2",
      "Café & Bar",
      "Rum #3",
      "100% Sal",
      "Sal+Plus",
      "Åsted Bibliotek",
      `Møde__rum`,
      `A${SKIP_SEPARATOR}B`,
    ];

    const url = generateSlideUrl("/slide-types/winkas", {
      location: "42",
      sub_locations: subLocations,
    });

    await expect(readListParam(url, "sub_locations")).resolves.toEqual(
      subLocations,
    );
  });

  it("emits one parameter per entry rather than a joined value", () => {
    const url = generateSlideUrl("/slide-types/kmd-foreningsportalen", {
      sub_locations: ["Sal 1", "Sal 2", "Sal 3"],
    });

    expect(url.match(/sub_locations=/g)).toHaveLength(3);
  });

  it("returns an empty list when the parameter is absent", async () => {
    const url = generateSlideUrl("/slide-types/winkas", {
      location: "42",
      sub_locations: [],
    });

    expect(url).not.toContain("sub_locations");
    await expect(readListParam(url, "sub_locations")).resolves.toEqual([]);
  });

  it("keeps a lone entry whole instead of splitting it", async () => {
    // The joined encodings this replaced could not tell a separator from the
    // same characters inside a single value.
    const url = generateSlideUrl("/slide-types/kmd-foreningsportalen", {
      skipped_events: ["Møde__rum, sal 2"],
    });

    await expect(readListParam(url, "skipped_events")).resolves.toEqual([
      "Møde__rum, sal 2",
    ]);
  });

  it("trims entries and drops empty ones", async () => {
    const url = generateSlideUrl("/slide-types/winkas", {
      skipped_events_title: ["  Yoga  ", "", "   ", "Kor"],
    });

    await expect(readListParam(url, "skipped_events_title")).resolves.toEqual([
      "Yoga",
      "Kor",
    ]);
  });

  it("falls back through the accepted spellings in order", async () => {
    const legacy = generateSlideUrl("/slide-types/ddf-events", {
      event_ids: ["11", "12"],
    });
    await expect(
      readListParam(legacy, "eventIds", "event_ids"),
    ).resolves.toEqual(["11", "12"]);

    const current = generateSlideUrl("/slide-types/ddf-events", {
      eventIds: ["21"],
      event_ids: ["99"],
    });
    await expect(
      readListParam(current, "eventIds", "event_ids"),
    ).resolves.toEqual(["21"]);
  });
});

// Every slide type that sends a list goes through the same encoding. These
// cases run the real generateSlide, so a type that goes back to joining its
// lists into one parameter fails here rather than in front of a customer.
describe("slide types encode their lists as repeated parameters", () => {
  const AWKWARD = ["Sal, 1", "Møde__rum", "Café & Bar"];

  it("WinKAS sub-locations", async () => {
    const url = await WinkasSlideType.generateSlide({
      location: "42",
      sub_locations: AWKWARD,
    });

    await expect(readListParam(url, "sub_locations")).resolves.toEqual(AWKWARD);
  });

  it("KMD sub-locations", async () => {
    const url = await KmdForeningsportalenSlideType.generateSlide({
      location: "42",
      sub_locations: AWKWARD,
    });

    await expect(readListParam(url, "sub_locations")).resolves.toEqual(AWKWARD);
  });

  it("KMD skip lists, split from the joined form the config stores", async () => {
    const url = await KmdForeningsportalenSlideType.generateSlide({
      location: "42",
      skipped_events: ["Yoga", "Kor"].join(SKIP_SEPARATOR),
      skipped_events_booked_by: ["Idrætsforeningen"].join(SKIP_SEPARATOR),
    });

    await expect(readListParam(url, "skipped_events")).resolves.toEqual([
      "Yoga",
      "Kor",
    ]);
    await expect(
      readListParam(url, "skipped_events_booked_by"),
    ).resolves.toEqual(["Idrætsforeningen"]);
  });

  it("WinKAS skip lists, split from the joined form the config stores", async () => {
    const url = await WinkasSlideType.generateSlide({
      location: "42",
      skipped_events_title: ["Yoga, let", "Kor"].join(SKIP_SEPARATOR),
      skipped_events_booked_by: ["Idrætsforeningen"].join(SKIP_SEPARATOR),
    });

    await expect(readListParam(url, "skipped_events_title")).resolves.toEqual([
      "Yoga, let",
      "Kor",
    ]);
    await expect(
      readListParam(url, "skipped_events_booked_by"),
    ).resolves.toEqual(["Idrætsforeningen"]);
  });

  it("DDF opening-hours skipped category titles", async () => {
    const url = DDFOpeningHoursSlideType.generateSlide({
      baseURL: "http://ddf.test",
      branchID: 7,
      days: "3",
      skipped_category_title: ["Voksne, 18+", "Børn"].join(SKIP_SEPARATOR),
    });

    await expect(readListParam(url, "skipped_category_title")).resolves.toEqual(
      ["Voksne, 18+", "Børn"],
    );
  });

  it("DDF events manual selection", async () => {
    const config = {
      kommune: "vejle",
      selectionMode: "manual",
      selectedEventIds: ["101", "102"],
      libraries: ["Biblioteksvogne, servicepunkter og bogbilen"],
    };

    for (const slideType of [DDFEventsApiSlideType, DDFEventsRolling]) {
      const url = await slideType.generateSlide(config);

      await expect(readListParam(url, "eventIds")).resolves.toEqual([
        "101",
        "102",
      ]);
      await expect(readListParam(url, "libraries")).resolves.toEqual(
        config.libraries,
      );
    }
  });
});

// The same rule on the other hop: requests the iframe makes to /api/ddf/events.
// The backend splits a joined value on commas (_parse_multi_value_param), and
// for event ids it does so with no known-name guard — so a joined value there
// is only safe as long as no id contains a comma, which getEventIdCandidates
// cannot promise: it falls back to the event's url, then to `title|start`.
describe("events API request parameters", () => {
  it("appends one parameter per entry, trimmed, skipping empties", () => {
    const params = new URLSearchParams();
    appendListParam(params, "locations", ["  Sal, 1 ", "", "   ", "Sal 2"]);

    expect(params.getAll("locations")).toEqual(["Sal, 1", "Sal 2"]);
  });

  it("appends nothing for an empty or missing list", () => {
    const params = new URLSearchParams();
    appendListParam(params, "libraries", []);
    appendListParam(params, "libraries", undefined);

    expect(params.toString()).toBe("");
  });

  it("keeps a composite title|start event id intact", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal("fetch", fetchMock);

    // No id/uuid/slug in the feed entry, so the identifier both sides derive is
    // the title joined to the start time — and this title contains a comma.
    const compositeId = "Krig, fred og fremtiden|2026-09-12T17:00:00";

    await fetchDdfEvents({
      baseUrl: "http://backend.test",
      headers: {},
      kommune: "vejle",
      selectionMode: "manual",
      selectedEventIds: [compositeId, "9001"],
      locations: ["Fredericia Bibliotek, 2. sal"],
    });

    const requested = new URL(fetchMock.mock.calls[0][0]);
    expect(requested.searchParams.getAll("eventIds")).toEqual([
      compositeId,
      "9001",
    ]);
    expect(requested.searchParams.getAll("locations")).toEqual([
      "fredericia bibliotek, 2. sal",
    ]);
  });
});
