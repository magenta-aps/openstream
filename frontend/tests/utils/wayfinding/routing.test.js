import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  analyze,
  computeRoutes,
  roundHalfUp,
  unreachableMaps,
  walkwayComponents,
} from "../../../src/assets/utils/wayfinding/routing.js";

// The same fixtures the backend's routing tests use: both engines must
// produce exactly the expected output, which proves they agree.
const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../backend/openstream/app/tests/fixtures/wayfinding",
);

const fixtures = readdirSync(FIXTURES)
  .filter((name) => name.endsWith(".json"))
  .map((name) => [
    name,
    JSON.parse(readFileSync(join(FIXTURES, name), "utf8")),
  ]);

describe("routing parity with the backend", () => {
  it.each(fixtures)("%s", (_name, data) => {
    const routes = computeRoutes(data.snapshot);
    expect(routes).toEqual(data.expected.routes);
    expect(analyze(data.snapshot, routes)).toEqual(data.expected.analysis);
  });
});

describe("roundHalfUp", () => {
  it("matches the backend's rounding", () => {
    expect(roundHalfUp(2.5, 0)).toBe(3);
    expect(roundHalfUp(-2.5, 0)).toBe(-2);
    expect(roundHalfUp(0.1234565, 6)).toBe(0.123457);
  });
});

describe("walkwayComponents", () => {
  it("numbers the connected parts of each map", () => {
    const components = walkwayComponents({
      maps: [
        {
          id: 1,
          walkways: {
            nodes: [
              { id: "a", x: 0, y: 0 },
              { id: "b", x: 1, y: 0 },
              { id: "c", x: 0, y: 1 },
              { id: "d", x: 1, y: 1 },
            ],
            edges: [
              { id: "ab", a: "a", b: "b" },
              { id: "cd", a: "c", b: "d" },
            ],
          },
        },
      ],
    }).get(1);
    expect(components.get("a")).toBe(components.get("b"));
    expect(components.get("c")).toBe(components.get("d"));
    expect(components.get("a")).not.toBe(components.get("c"));
  });
});

describe("unreachableMaps", () => {
  it("lists maps no connector leads to", () => {
    const multi = JSON.parse(
      readFileSync(join(FIXTURES, "multi_floor.json"), "utf8"),
    ).snapshot;
    expect(unreachableMaps(multi)).toEqual([]);
    const withoutExit = {
      ...multi,
      connectors: multi.connectors.filter((c) => c.type !== "exit"),
    };
    expect(unreachableMaps(withoutExit)).toEqual([4]);
  });
});
