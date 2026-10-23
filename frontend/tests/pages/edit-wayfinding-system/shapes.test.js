import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import "../../../src/assets/pages/edit-wayfinding-system/shapes.js";
import { renderOverlay } from "../../../src/assets/pages/edit-wayfinding-system/overlay.js";
import { renderProperties } from "../../../src/assets/pages/edit-wayfinding-system/panel.js";
import {
  load,
  select,
  state,
} from "../../../src/assets/pages/edit-wayfinding-system/state.js";
import {
  activeTool,
  deleteSelection,
  placeAt,
  startTurn,
  turnTo,
} from "../../../src/assets/pages/edit-wayfinding-system/tools.js";
import { initToolModules } from "../../../src/assets/pages/edit-wayfinding-system/toolRegistry.js";

// A 1000 x 1000 px canvas showing the whole map at zoom 1.
const canvas = {
  zoom: 1,
  toScreen: (x, y) => [x * 1000, y * 1000],
};

const system = () => ({
  name: "Mall",
  maps: [
    {
      id: 1,
      name: "Ground floor",
      image_width: 1000,
      image_height: 1000,
      poi_marker: "pin",
      walkways: {
        nodes: [
          { id: "a", x: 0, y: 0.5 },
          { id: "b", x: 1, y: 0.5 },
        ],
        edges: [{ id: "ab", a: "a", b: "b" }],
      },
    },
  ],
  screens: [],
  pois: [
    {
      id: 7,
      map: 1,
      name: "Shop",
      x: 0.5,
      y: 0.3,
      category: 1,
      outline: [],
      doors: [],
      marker: "",
    },
  ],
  connectors: [],
  categories: [{ id: 1, name: "Shops", position: 0, color: "#486373" }],
});

const shop = () => state.system.pois[0];
const press = (x, y) => activeTool().pointerDown({ point: [x, y] });
const key = (name) => activeTool().keyDown({ key: name });
const buttonNamed = (text) =>
  [...document.querySelectorAll("#wf-properties button")].find((b) =>
    b.textContent.includes(text),
  );

beforeAll(() => {
  document.body.innerHTML = '<div id="wf-properties"></div>';
  initToolModules({ canvas });
});

beforeEach(() => {
  state.selection = [];
  state.tool = "select";
  load(system());
  select({ kind: "poi", id: 7 });
  renderProperties();
});

describe("place outlines", () => {
  it("draws an outline and closes it on the first corner", () => {
    buttonNamed("Draw outline").click();
    expect(state.tool).toBe("outline");
    press(0.4, 0.2);
    press(0.6, 0.2);
    press(0.6, 0.4);
    press(0.401, 0.201); // within snapping distance of the first corner
    expect(shop().outline).toEqual([
      { x: 0.4, y: 0.2 },
      { x: 0.6, y: 0.2 },
      { x: 0.6, y: 0.4 },
    ]);
    expect(state.tool).toBe("select");
    expect(state.selection).toEqual([{ kind: "poi", id: 7 }]);
  });

  it("shows the outline being drawn see-through, with the closing corner", () => {
    buttonNamed("Draw outline").click();
    press(0.4, 0.2);
    press(0.6, 0.2);
    press(0.6, 0.4);
    const draw = () => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      renderOverlay({ ...canvas, svg, pins: document.createElement("div") });
      return svg;
    };
    activeTool().pointerMove({ point: [0.5, 0.5] });
    let svg = draw();
    expect(svg.querySelector("polygon.wf-draft-outline")).not.toBeNull();
    expect(svg.querySelector(".wf-snap-marker.is-first")).not.toBeNull();
    expect(svg.querySelector(".is-ready")).toBeNull();
    activeTool().pointerMove({ point: [0.405, 0.2] }); // 5 px from the first
    svg = draw();
    expect(
      svg.querySelector(".wf-snap-marker.is-first.is-ready"),
    ).not.toBeNull();
    key("Escape");
  });

  it("keeps the old outline when drawing is cancelled", () => {
    buttonNamed("Draw outline").click();
    press(0.4, 0.2);
    press(0.6, 0.2);
    key("Escape");
    expect(shop().outline).toEqual([]);
    expect(state.tool).toBe("select");
  });

  it("removes the whole outline with one of its last three corners", () => {
    buttonNamed("Draw outline").click();
    press(0.4, 0.2);
    press(0.6, 0.2);
    press(0.6, 0.4);
    key("Enter");
    select({ kind: "vertex", id: 7, index: 1 });
    deleteSelection();
    expect(shop().outline).toEqual([]);
  });
});

describe("place entrances", () => {
  it("adds entrances, snapped onto the outline", () => {
    load({
      ...system(),
      pois: [
        {
          ...system().pois[0],
          outline: [
            { x: 0.4, y: 0.2 },
            { x: 0.6, y: 0.2 },
            { x: 0.6, y: 0.4 },
            { x: 0.4, y: 0.4 },
          ],
        },
      ],
    });
    select({ kind: "poi", id: 7 });
    renderProperties();
    buttonNamed("Add entrance").click();
    expect(state.tool).toBe("door");
    state.system.pois[0].entrance_direction = 90;
    press(0.5, 0.405); // 5 px below the bottom edge: lands on it
    expect(shop().entrance_direction).toBeNull();
    press(0.9, 0.9); // far from the outline: stays where clicked
    key("Enter");
    expect(shop().doors).toEqual([
      { x: 0.5, y: 0.4, direction: null },
      { x: 0.9, y: 0.9, direction: null },
    ]);
    expect(state.tool).toBe("select");

    // Entrances replace the entrance direction in the place's panel.
    renderProperties();
    expect(document.body.textContent).toContain("Entrance 2");
    expect(document.body.textContent).not.toContain("Entrance direction");

    select({ kind: "door", id: 7, index: 1 });
    deleteSelection();
    expect(shop().doors).toEqual([{ x: 0.5, y: 0.4, direction: null }]);
  });

  it("turns an entrance and puts it back to automatic", () => {
    load({
      ...system(),
      pois: [
        { ...system().pois[0], doors: [{ x: 0.5, y: 0.4, direction: null }] },
      ],
    });
    const door = { kind: "door", id: 7, index: 0, handle: "rotate" };
    select(door);
    // The editor canvas: the entrance at (500, 400) px, the pointer to its right.
    const turning = {
      ...canvas,
      viewport: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    };
    const turn = startTurn(door, { clientX: 500, clientY: 350 });
    turnTo(turning, turn, { clientX: 600, clientY: 400, shiftKey: false });
    expect(shop().doors[0].direction).toBe(90);

    // Its arrow and panel show the manual direction, with a way back.
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const pins = document.createElement("div");
    renderOverlay({ ...canvas, svg, pins });
    const arrow = pins.querySelector(".wf-door .wf-entrance");
    expect(arrow.classList.contains("is-auto")).toBe(false);
    expect(arrow.style.transform).toBe("rotate(90deg)");
    renderProperties();
    buttonNamed("Back to automatic").click();
    expect(shop().doors[0].direction).toBeNull();
  });

  it("shows which place a selected entrance belongs to", () => {
    load({
      ...system(),
      pois: [
        { ...system().pois[0], doors: [{ x: 0.5, y: 0.4, direction: null }] },
      ],
    });
    select({ kind: "door", id: 7, index: 0 });
    renderProperties();
    expect(document.querySelector("#wf-properties h6").textContent).toContain(
      "Entrance 1 of Shop",
    );
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const pins = document.createElement("div");
    renderOverlay({ ...canvas, svg, pins });
    expect(svg.querySelector(".wf-owner-line")).not.toBeNull();
    expect(pins.querySelector(".wf-pin-poi.is-owner")).not.toBeNull();

    // Selecting the place itself doesn't mark it as an owner.
    select({ kind: "poi", id: 7 });
    renderOverlay({ ...canvas, svg, pins });
    expect(pins.querySelector(".is-owner")).toBeNull();
    expect(svg.querySelector(".wf-owner-line")).toBeNull();
  });

  it("draws outlines, corners and entrances on the canvas", () => {
    load({
      ...system(),
      pois: [
        {
          ...system().pois[0],
          outline: [
            { x: 0.4, y: 0.2 },
            { x: 0.6, y: 0.2 },
            { x: 0.6, y: 0.4 },
          ],
          doors: [{ x: 0.5, y: 0.4 }],
        },
      ],
    });
    select({ kind: "poi", id: 7 });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const pins = document.createElement("div");
    renderOverlay({ ...canvas, svg, pins });
    expect(svg.querySelector(".wf-outline.is-active")).not.toBeNull();
    expect(pins.querySelectorAll(".wf-vertex")).toHaveLength(3);
    const door = pins.querySelector(".wf-door");
    expect(door.dataset).toMatchObject({ kind: "door", id: "7", index: "0" });
    // The entrance joins the walkway, so it isn't flagged.
    expect(door.classList.contains("has-error")).toBe(false);
  });
});

describe("selecting by outline", () => {
  const square = (x0, y0, x1, y1) => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const click = (x, y, drag = 0) => {
    const tool = activeTool();
    const panning = { startPan() {}, movePan() {}, endPan() {} };
    tool.pointerDown({
      event: { clientX: x * 1000, clientY: y * 1000 },
      point: [x, y],
      target: null,
      canvas: panning,
    });
    tool.pointerUp({
      event: { clientX: x * 1000 + drag, clientY: y * 1000 },
      point: [x, y],
      canvas: panning,
    });
  };

  beforeEach(() => {
    load({
      ...system(),
      pois: [
        { ...system().pois[0], outline: square(0.1, 0.1, 0.9, 0.9) },
        {
          ...system().pois[0],
          id: 8,
          name: "Kiosk",
          outline: square(0.4, 0.4, 0.6, 0.6),
        },
      ],
    });
    select([]);
  });

  it("picks the smallest outline holding the point", () => {
    expect(placeAt([0.5, 0.5]).id).toBe(8);
    expect(placeAt([0.2, 0.2]).id).toBe(7);
    expect(placeAt([0.95, 0.5])).toBeNull();
  });

  it("selects the place on a click, not on a drag", () => {
    click(0.2, 0.2);
    expect(state.selection).toEqual([{ kind: "poi", id: 7 }]);
    click(0.95, 0.95);
    expect(state.selection).toEqual([]);
    click(0.5, 0.5, 20);
    expect(state.selection).toEqual([]);
  });
});
