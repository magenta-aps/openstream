import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { setDisplayLanguage } from "../../../../src/assets/utils/wayfinding/i18n.js";
import {
  WayfindingModel,
  payloadFromDraft,
} from "../../../../src/assets/utils/wayfinding/view/model.js";
import {
  formatMinutes,
  statusText,
  transitionText,
} from "../../../../src/assets/utils/wayfinding/view/panel.js";

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../backend/openstream/app/tests/fixtures/wayfinding",
);
const multi = JSON.parse(
  readFileSync(join(FIXTURES, "multi_floor.json"), "utf8"),
);

/** An editor draft built from the multi-floor routing fixture. */
function draft() {
  const snapshot = multi.snapshot;
  return {
    id: 1,
    name: "Mall",
    default_language: "en",
    languages: ["en", "da"],
    timezone: "Europe/Copenhagen",
    building_hours: {},
    display_settings: { colors: { primary: 7 }, font: "" },
    reference_map: 1,
    maps: snapshot.maps.map((m) => ({
      ...m,
      name: `Floor ${m.level}`,
      image_width: m.width,
      image_height: m.height,
      image_url: "x.png",
      kind: m.id === 4 ? "outdoor" : "indoor",
      rotation: 0,
    })),
    screens: snapshot.screens.map((s) => ({
      ...s,
      name: `Screen ${s.id}`,
      rotation: 0,
    })),
    categories: [
      {
        id: 1,
        name: "Toilets",
        is_amenity: true,
        position: 0,
        color: "#000000",
      },
      {
        id: 2,
        name: "Shops",
        is_amenity: false,
        position: 1,
        color: "#000000",
      },
    ],
    pois: snapshot.pois.map((p) => ({
      ...p,
      name: `Place ${p.id}`,
      category: p.id === 20 || p.id === 23 ? 1 : 2,
      hours_mode: "none",
      translations: {},
    })),
    connectors: snapshot.connectors.map((c) => ({
      ...c,
      name: `Connector ${c.id}`,
    })),
  };
}

describe("payloadFromDraft", () => {
  it("builds the player payload with routes for one screen", () => {
    const payload = payloadFromDraft(draft(), {
      screenId: 1,
      colors: [{ id: 7, hex_value: "#ff0000" }],
    });
    expect(payload.pov).toMatchObject({ id: 1, map: 1 });
    expect(payload.routes).toEqual(multi.expected.routes["1"]);
    expect(payload.system.theme.colors.primary).toBe("#ff0000");
  });

  it("lists every place without a point of view", () => {
    const payload = payloadFromDraft(draft());
    expect(payload.pov).toBe(null);
    expect(payload.routes).toEqual({});
    expect(payload.pois).toHaveLength(4);
  });
});

describe("WayfindingModel", () => {
  const model = new WayfindingModel(payloadFromDraft(draft(), { screenId: 1 }));

  it("orders floors like elevator buttons", () => {
    expect(model.floorOrder.map((m) => m.level)).toEqual([2, 1, 0, 0]);
  });

  it("starts on the point of view's map", () => {
    expect(model.homeMap.id).toBe(1);
  });

  it("prefers the elevator in accessibility mode", () => {
    const poi = model.poi(20);
    expect(model.options(poi)[model.preferredOption(poi)].kind).toBe("default");
    expect(model.options(poi)[model.preferredOption(poi, true)].kind).toBe(
      "elevator",
    );
  });

  it("finds the nearest amenity", () => {
    const nearest = model.nearest(model.poisIn(1));
    // Place 23 is on the screen's own floor, Place 20 two floors up.
    expect(nearest.id).toBe(23);
  });

  it("lists amenities and tiles that have places", () => {
    expect(model.amenities().map((c) => c.name)).toEqual(["Toilets"]);
    expect(model.tiles().map((c) => c.name)).toEqual(["Shops"]);
  });
});

describe("display texts", () => {
  const view = {
    model: new WayfindingModel(payloadFromDraft(draft(), { screenId: 1 })),
  };

  it("describes connector use", () => {
    setDisplayLanguage("en");
    expect(
      transitionText(view, { via: 1, type: "elevator", to_map: 3, levels: 2 }),
    ).toBe("Take Connector 1 to Floor 2");
    expect(
      transitionText(view, { via: 2, type: "stairs", to_map: 1, levels: -2 }),
    ).toBe("Take the stairs down to Floor 0");
    expect(
      transitionText(view, { via: 4, type: "exit", to_map: 4, levels: 0 }),
    ).toBe("Go out through Connector 4");
  });

  it("describes opening status", () => {
    setDisplayLanguage("en");
    expect(statusText({ state: "open", closesAt: "20:00" })).toEqual({
      tone: "open",
      text: "Open · closes 20:00",
    });
    expect(
      statusText({ state: "closed", opensAt: { daysAhead: 1, time: "10:00" } })
        .text,
    ).toBe("Closed · opens tomorrow 10:00");
    expect(
      statusText({
        state: "closed",
        exception: { label: "Christmas" },
        opensAt: null,
      }).text,
    ).toBe("Closed today · Christmas");
    expect(statusText({ state: "none" })).toBe(null);
  });

  it("formats walking minutes", () => {
    setDisplayLanguage("en");
    expect(formatMinutes(3)).toBe("3 min");
    expect(formatMinutes(0)).toBe("< 1 min");
    expect(formatMinutes(null)).toBe("");
  });
});

describe("tapping a place on the map", async () => {
  // jsdom has no layout; the view only uses this to refit the map.
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  const { WayfindingView } = await import(
    "../../../../src/assets/utils/wayfinding/view/index.js"
  );

  function mount(screenId) {
    const system = draft();
    system.pois[0].hours_mode = "own";
    system.pois[0].opening_hours = { mon: [["10:00", "18:00"]] };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const view = new WayfindingView(container, { interactive: true });
    view.setData(payloadFromDraft(system, { screenId }));
    return { view, container, poi: view.model.poi(system.pois[0].id) };
  }

  it("shows the route and the opening hours", async () => {
    setDisplayLanguage("en");
    const { view, container, poi } = mount(1);
    view.mapView.onPoiTap(poi);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.state.screen).toBe("route");
    expect(container.textContent).toContain("Opening hours");
    view.destroy();
  });

  it("shows the place card when there is no route from here", async () => {
    const { view, poi } = mount(null);
    view.mapView.onPoiTap(poi);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.state.screen).toBe("place");
    view.destroy();
  });

  it("goes from a list straight to the route, also on another floor", async () => {
    // Screen 1 is on map 1; place 20 is on map 3.
    const { view } = mount(1);
    view.goTo([20]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.state.screen).toBe("route");
    expect(view.state.routePoi).toBe(20);
    view.destroy();
  });

  it("routes to the nearest of same-named places and lists the others", async () => {
    const { view, container } = mount(1);
    view.goTo([20, 23]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.state.screen).toBe("route");
    // Place 23 is on the screen's own map, so it's the nearest.
    expect(view.state.routePoi).toBe(23);
    expect(container.textContent).toContain("Other locations");
    expect(container.textContent).toContain("Place 20");
    view.destroy();
  });
});
