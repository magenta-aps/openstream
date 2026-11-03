import { describe, expect, it } from "vitest";
import {
  addSegment,
  constrainAngle,
  projectOnSegment,
  removeItems,
  resolveTarget,
  segmentIntersection,
  snapTarget,
} from "../../../src/assets/pages/edit-wayfinding-system/walkways.js";

function ids() {
  let counter = 0;
  return (prefix) => {
    counter += 1;
    return `${prefix}${counter}`;
  };
}

// A horizontal corridor from (0.1, 0.5) to (0.9, 0.5).
const corridor = () => ({
  nodes: [
    { id: "a", x: 0.1, y: 0.5 },
    { id: "b", x: 0.9, y: 0.5 },
  ],
  edges: [{ id: "ab", a: "a", b: "b" }],
});

describe("geometry", () => {
  it("projects onto a segment, clamped to its ends", () => {
    expect(projectOnSegment([0.5, 0.6], [0.1, 0.5], [0.9, 0.5]).point).toEqual([
      0.5, 0.5,
    ]);
    expect(projectOnSegment([0, 0.5], [0.1, 0.5], [0.9, 0.5]).t).toBe(0);
  });

  it("finds crossings strictly inside both segments", () => {
    const hit = segmentIntersection([0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]);
    expect(hit.point).toEqual([0.5, 0.5]);
    // Touching at an end point is not a crossing.
    expect(segmentIntersection([0, 0], [0.5, 0.5], [0.5, 0.5], [1, 0])).toBe(
      null,
    );
    // Parallel segments never cross.
    expect(segmentIntersection([0, 0], [1, 0], [0, 1], [1, 1])).toBe(null);
  });

  it("constrains to 45° steps, taking the image shape into account", () => {
    const [x, y] = constrainAngle([0.5, 0.5], [0.8, 0.52], 1);
    expect(y).toBeCloseTo(0.5);
    expect(x).toBeCloseTo(0.5 + Math.hypot(0.3, 0.02));
  });
});

describe("snapping", () => {
  it("prefers a nearby node", () => {
    expect(snapTarget(corridor(), [0.11, 0.51], 1, 0.03, 0.03)).toMatchObject({
      type: "node",
      id: "a",
    });
  });

  it("snaps onto an edge when no node is near", () => {
    const target = snapTarget(corridor(), [0.5, 0.51], 1, 0.03, 0.03);
    expect(target.type).toBe("edge");
    expect(target.point).toEqual([0.5, 0.5]);
  });

  it("stays free when nothing is near", () => {
    expect(snapTarget(corridor(), [0.5, 0.8], 1, 0.03, 0.03).type).toBe("free");
  });

  it("splits the edge when a point snaps onto it", () => {
    const walkways = corridor();
    const nodeId = resolveTarget(
      walkways,
      { type: "edge", id: "ab", point: [0.5, 0.5] },
      ids(),
    );
    expect(walkways.nodes).toHaveLength(3);
    expect(walkways.edges.map((e) => [e.a, e.b])).toEqual([
      ["a", nodeId],
      [nodeId, "b"],
    ]);
  });
});

describe("addSegment", () => {
  it("joins crossing walkways with a new node", () => {
    const walkways = corridor();
    walkways.nodes.push(
      { id: "t", x: 0.5, y: 0.1 },
      { id: "u", x: 0.5, y: 0.9 },
    );
    const { walkways: result, created } = addSegment(walkways, "t", "u", ids());
    expect(created).toHaveLength(1);
    const crossing = result.nodes.find((n) => n.id === created[0]);
    expect([crossing.x, crossing.y]).toEqual([0.5, 0.5]);
    // The corridor is split in two and the new line in two: four edges.
    expect(result.edges).toHaveLength(4);
    expect(
      result.edges.filter((e) => [e.a, e.b].includes(crossing.id)),
    ).toHaveLength(4);
  });

  it("splits at several crossings in order along the new line", () => {
    const walkways = {
      nodes: [
        { id: "a1", x: 0.3, y: 0 },
        { id: "a2", x: 0.3, y: 1 },
        { id: "b1", x: 0.6, y: 0 },
        { id: "b2", x: 0.6, y: 1 },
        { id: "s", x: 0, y: 0.5 },
        { id: "e", x: 1, y: 0.5 },
      ],
      edges: [
        { id: "a", a: "a1", b: "a2" },
        { id: "b", a: "b1", b: "b2" },
      ],
    };
    const { walkways: result, created } = addSegment(walkways, "s", "e", ids());
    const xs = created.map((id) => result.nodes.find((n) => n.id === id).x);
    expect(xs).toEqual([0.3, 0.6]);
    const chain = result.edges.filter(
      (e) =>
        !["a1", "a2", "b1", "b2"].includes(e.a) &&
        !["a1", "a2", "b1", "b2"].includes(e.b),
    );
    expect(chain).toHaveLength(3);
  });

  it("does not duplicate an existing edge or add a loop", () => {
    expect(addSegment(corridor(), "a", "b", ids()).walkways.edges).toHaveLength(
      1,
    );
    expect(addSegment(corridor(), "a", "a", ids()).walkways.edges).toHaveLength(
      1,
    );
  });
});

describe("removeItems", () => {
  it("removes edges and the nodes they leave alone", () => {
    expect(removeItems(corridor(), [], ["ab"])).toEqual({
      nodes: [],
      edges: [],
    });
  });

  it("removes a node with its edges", () => {
    const walkways = corridor();
    walkways.nodes.push({ id: "c", x: 0.9, y: 0.9 });
    walkways.edges.push({ id: "bc", a: "b", b: "c" });
    const result = removeItems(walkways, ["c"]);
    expect(result.edges.map((e) => e.id)).toEqual(["ab"]);
    expect(result.nodes.map((n) => n.id)).toEqual(["a", "b"]);
  });
});
