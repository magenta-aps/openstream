import { describe, expect, it } from "vitest";
import {
  lineLength,
  scaleFromLine,
} from "../../../src/assets/pages/edit-wayfinding-system/mapScale.js";

const map = { image_width: 2000, image_height: 1000, metres_per_width: null };

describe("calibration", () => {
  it("turns a measured line into metres per image width", () => {
    // Half the width (1000 px) is 25 m, so the whole map is 50 m wide.
    expect(scaleFromLine(map, [0.25, 0.5], [0.75, 0.5], 25)).toBe(50);
  });

  it("measures in aspect-correct pixels", () => {
    // Half the height is 500 px: 10 m, so 2000 px is 40 m.
    expect(scaleFromLine(map, [0.5, 0], [0.5, 0.5], 10)).toBe(40);
  });

  it("rejects empty lines and lengths", () => {
    expect(scaleFromLine(map, [0.5, 0.5], [0.5, 0.5], 10)).toBe(null);
    expect(scaleFromLine(map, [0, 0], [1, 0], 0)).toBe(null);
  });

  it("measures lines on calibrated maps", () => {
    expect(lineLength({ ...map, metres_per_width: 40 }, [0, 0], [0.5, 0])).toBe(
      20,
    );
    expect(lineLength(map, [0, 0], [0.5, 0])).toBe(null);
  });
});
