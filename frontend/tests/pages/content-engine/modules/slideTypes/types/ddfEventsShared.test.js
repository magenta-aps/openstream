import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DDFEventsSharedMixin } from "../../../../../../src/assets/pages/content-engine/modules/slideTypes/types/ddfEventsShared.js";

// The kommune list is fetched without categories and venues; those are
// fetched per kommune, once, when it is chosen.

const respond = (kommuner) => ({
  ok: true,
  json: async () => ({ kommuner }),
});

let mixin;
let fetchMock;

beforeEach(() => {
  mixin = Object.create(DDFEventsSharedMixin);
  mixin._librariesData = null;
  mixin._loadingKommune = null;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("fetchLibrariesData", () => {
  it("asks for the list alone, and caches it", async () => {
    fetchMock.mockResolvedValue(respond({ Ishøj: { libraries: [] } }));

    expect(await mixin.fetchLibrariesData()).toEqual({
      Ishøj: { libraries: [] },
    });
    await mixin.fetchLibrariesData();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/ddf\/options\/\?$/);
  });

  it("retries after a failed fetch", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce({ ok: false, statusText: "Bad Gateway" });
    fetchMock.mockResolvedValueOnce(respond({ Ishøj: { libraries: [] } }));

    expect(await mixin.fetchLibrariesData()).toEqual({});
    expect(await mixin.fetchLibrariesData()).toEqual({
      Ishøj: { libraries: [] },
    });
  });
});

describe("loadKommuneDetails", () => {
  beforeEach(() => {
    mixin._librariesData = { Ishøj: { libraries: [] } };
  });

  it("adds the kommune's categories and venues, fetching them once", async () => {
    fetchMock.mockResolvedValue(
      respond({ Ishøj: { categories: ["Børn"], locations: ["Arken"] } }),
    );

    const loading = mixin.loadKommuneDetails("Ishøj");
    expect(mixin._detailsMessage("Ishøj", "none")).toBe("Loading...");
    await loading;
    await mixin.loadKommuneDetails("Ishøj");

    expect(mixin._librariesData.Ishøj).toEqual({
      libraries: [],
      categories: ["Børn"],
      locations: ["Arken"],
    });
    expect(mixin._detailsMessage("Ishøj", "none")).toBe("none");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      "kommune=Ish%C3%B8j&include_categories=true&include_locations=true",
    );
  });

  it("fetches nothing for an unknown or empty kommune", async () => {
    await mixin.loadKommuneDetails("");
    await mixin.loadKommuneDetails("Atlantis");

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
