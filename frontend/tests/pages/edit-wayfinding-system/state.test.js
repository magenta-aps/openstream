import { beforeEach, describe, expect, it } from "vitest";
import {
  canRedo,
  canUndo,
  edit,
  findSelected,
  isDirty,
  isSelected,
  load,
  redo,
  remapIds,
  select,
  state,
  undo,
} from "../../../src/assets/pages/edit-wayfinding-system/state.js";

const system = () => ({
  name: "Mall",
  maps: [
    {
      id: 1,
      name: "Ground floor",
      walkways: { nodes: [{ id: "n1", x: 0.1, y: 0.1 }], edges: [] },
    },
  ],
  screens: [{ id: "tmp-screen-1", map: 1, name: "Entrance", x: 0.5, y: 0.5 }],
  pois: [
    {
      id: 7,
      map: 1,
      name: "Shop",
      x: 0.2,
      y: 0.2,
      outline: [
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.1 },
        { x: 0.2, y: 0.3 },
      ],
      doors: [{ x: 0.2, y: 0.1 }],
    },
  ],
  connectors: [{ id: 3, name: "Lift", stops: [{ map: 1, x: 0.3, y: 0.3 }] }],
  categories: [],
});

beforeEach(() => {
  state.mapId = null;
  state.selection = [];
  load(system());
});

describe("editor state", () => {
  it("starts clean on the first map", () => {
    expect(isDirty()).toBe(false);
    expect(state.mapId).toBe(1);
    expect(canUndo()).toBe(false);
  });

  it("undoes and redoes edits", () => {
    edit((s) => (s.name = "Town hall"));
    expect(isDirty()).toBe(true);
    undo();
    expect(state.system.name).toBe("Mall");
    expect(canRedo()).toBe(true);
    redo();
    expect(state.system.name).toBe("Town hall");
  });

  it("merges consecutive edits with the same key into one step", () => {
    edit((s) => (s.name = "T"), { merge: "name" });
    edit((s) => (s.name = "To"), { merge: "name" });
    edit((s) => (s.name = "Tow"), { merge: "name" });
    undo();
    expect(state.system.name).toBe("Mall");
    expect(canUndo()).toBe(false);
  });

  it("ignores edits that change nothing", () => {
    edit(() => {});
    expect(canUndo()).toBe(false);
  });

  it("selects screens by id and stops and nodes by id and map", () => {
    select({ kind: "poi", id: 7 });
    expect(isSelected({ kind: "poi", id: 7, map: 1 })).toBe(true);
    select({ kind: "stop", id: 3, map: 1 });
    expect(isSelected({ kind: "stop", id: 3, map: 2 })).toBe(false);
    expect(findSelected({ kind: "stop", id: 3, map: 1 })).toEqual({
      map: 1,
      x: 0.3,
      y: 0.3,
    });
    expect(findSelected({ kind: "node", id: "n1", map: 1 })).toMatchObject({
      x: 0.1,
    });
  });

  it("drops selections of deleted objects on undo", () => {
    edit((s) =>
      s.pois.push({ id: "tmp-poi-2", map: 1, name: "New", x: 0, y: 0 }),
    );
    select({ kind: "poi", id: "tmp-poi-2" });
    undo();
    expect(state.selection).toEqual([]);
  });

  it("remaps temporary ids after a save", () => {
    select({ kind: "screen", id: "tmp-screen-1" });
    remapIds({ "tmp-screen-1": 42 });
    expect(state.selection).toEqual([
      { kind: "screen", id: 42, map: undefined },
    ]);
  });

  it("selects a place's outline corners and entrances by index", () => {
    const corner = { kind: "vertex", id: "7", index: 1 };
    select(corner);
    expect(isSelected({ kind: "vertex", id: 7, index: 1 })).toBe(true);
    expect(isSelected({ kind: "vertex", id: 7, index: 2 })).toBe(false);
    expect(findSelected(corner)).toEqual({ x: 0.3, y: 0.1 });
    expect(findSelected({ kind: "door", id: 7, index: 0 })).toEqual({
      x: 0.2,
      y: 0.1,
    });
    expect(findSelected({ kind: "door", id: 7, index: 1 })).toBeNull();
  });
});
