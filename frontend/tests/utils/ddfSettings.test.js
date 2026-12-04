import { describe, expect, it, vi } from "vitest";

import { getDefaultDdfKommune } from "../../src/assets/utils/ddfSettings.js";
import { genericFetch } from "../../src/assets/utils/utils.js";

vi.mock("../../src/assets/utils/utils.js", () => ({
  genericFetch: vi.fn(),
  parentOrgID: "org",
}));

const kommuner = { Ishøj: {}, Gribskov: {} };

describe("getDefaultDdfKommune", () => {
  it("returns the organisation's default", async () => {
    vi.mocked(genericFetch).mockResolvedValue({ default_kommune: "Ishøj" });

    expect(await getDefaultDdfKommune(kommuner)).toBe("Ishøj");
    expect(genericFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/ddf/settings/?organisation_id=org"),
      "GET",
    );
  });

  it("returns empty when there is no default, or it is not a known kommune", async () => {
    for (const kommune of ["", "Atlantis"]) {
      vi.mocked(genericFetch).mockResolvedValue({ default_kommune: kommune });
      expect(await getDefaultDdfKommune(kommuner)).toBe("");
    }
  });

  it("returns empty instead of throwing when the settings cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(genericFetch).mockImplementation(async () => {
      throw { status: 403 };
    });

    expect(await getDefaultDdfKommune(kommuner)).toBe("");
  });
});
