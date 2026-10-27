import { describe, expect, it } from "vitest";

import {
  acceptStringFor,
  buildMediaFilters,
  createMediaSubmitURL,
  extensionOptionsFor,
  fileTypesChanged,
  isVideoType,
  orderBranches,
  removeTagFromMedia,
  splitFileName,
  summariseUploadResults,
  toBackendFileType,
  updateSelectedMediaTags,
  uploadTitleFromFileName,
} from "../../../../../src/assets/pages/content-engine/modules/modals/mediaModalUtils.js";

const values = (extensions) => extensions.map((ext) => ext.value);

describe("acceptStringFor", () => {
  it("maps requested extensions to MIME types, whatever their case", () => {
    expect(acceptStringFor(["PNG", "jpg", "WebM"])).toBe(
      "image/png,image/jpeg,video/webm",
    );
  });

  it("falls back to a bare extension for a type with no known MIME type", () => {
    expect(acceptStringFor(["png", "HEIC"])).toBe("image/png,.heic");
  });

  it("accepts every known type when nothing specific is requested", () => {
    const all =
      "image/png,image/jpeg,image/jpeg,image/svg+xml,application/pdf," +
      "video/mp4,image/gif,image/webp,video/webm";
    expect(acceptStringFor(undefined)).toBe(all);
    expect(acceptStringFor([])).toBe(all);
  });
});

describe("extensionOptionsFor", () => {
  it("offers only video extensions for a video request", () => {
    expect(extensionOptionsFor(["mp4", "webm"])).toEqual({
      extensions: [{ value: "MP4" }, { value: "WebM" }],
      uncheckAll: true,
      showSectionHeaders: false,
    });
  });

  it("offers only image extensions for an image request", () => {
    const options = extensionOptionsFor(["png", "JPEG"]);
    expect(values(options.extensions)).toEqual([
      "PNG",
      "JPEG",
      "SVG",
      "PDF",
      "GIF",
      "WebP",
    ]);
    expect(options.uncheckAll).toBe(true);
    expect(options.showSectionHeaders).toBe(false);
  });

  it("offers everything, in labelled sections, for a mixed request", () => {
    const options = extensionOptionsFor(["png", "mp4"]);
    expect(options.extensions).toHaveLength(8);
    expect(options.uncheckAll).toBe(true);
    expect(options.showSectionHeaders).toBe(true);
  });

  it("offers everything, all checked, when no types are requested", () => {
    const options = extensionOptionsFor(undefined);
    expect(options.extensions).toHaveLength(8);
    expect(options.uncheckAll).toBe(false);
    expect(options.showSectionHeaders).toBe(true);
  });

  it("offers everything for an empty request, but without section labels", () => {
    // Not a deliberate distinction, just how the code has always behaved:
    // an empty list is "no types requested" for filtering, but the section
    // labels only appear when file_types is absent altogether.
    const options = extensionOptionsFor([]);
    expect(options.extensions).toHaveLength(8);
    expect(options.uncheckAll).toBe(false);
    expect(options.showSectionHeaders).toBe(false);
  });
});

describe("fileTypesChanged", () => {
  it("treats the same types in another order or case as unchanged", () => {
    expect(fileTypesChanged(["png", "JPEG"], ["jpeg", "PNG"])).toBe(false);
  });

  it("sees a different type or a different count as a change", () => {
    expect(fileTypesChanged(["png"], ["mp4"])).toBe(true);
    expect(fileTypesChanged(["png"], ["png", "jpeg"])).toBe(true);
  });

  it("sees types appearing or disappearing as a change", () => {
    expect(fileTypesChanged(undefined, ["png"])).toBe(true);
    expect(fileTypesChanged(["png"], undefined)).toBe(true);
    expect(fileTypesChanged(undefined, undefined)).toBe(false);
  });
});

describe("isVideoType", () => {
  it("recognises the video extensions, whatever their case", () => {
    expect(isVideoType("mp4")).toBe(true);
    expect(isVideoType("WebM")).toBe(true);
    expect(isVideoType("MP4")).toBe(true);
  });

  it("does not treat images or a missing type as video", () => {
    expect(isVideoType("png")).toBe(false);
    expect(isVideoType(undefined)).toBe(false);
  });
});

describe("toBackendFileType", () => {
  it("maps to the casing of the backend's file type enum", () => {
    expect(toBackendFileType("jpg")).toBe("jpeg");
    expect(toBackendFileType("WEBP")).toBe("WebP");
    expect(toBackendFileType("webm")).toBe("WebM");
    expect(toBackendFileType("PNG")).toBe("png");
  });

  it("passes unknown types through untouched", () => {
    expect(toBackendFileType("HEIC")).toBe("HEIC");
  });
});

describe("buildMediaFilters", () => {
  const base = { categories: ["1"], branches: ["2"], tags: [], title: "logo" };

  it("uses the extensions the user picked over the requested types", () => {
    expect(
      buildMediaFilters({
        ...base,
        selectedExtensions: ["webp", "jpg"],
        initialFileTypes: ["mp4"],
      }),
    ).toEqual({ ...base, file_types: ["WebP", "jpeg"] });
  });

  it("falls back to the requested types when the user picked none", () => {
    expect(
      buildMediaFilters({
        ...base,
        selectedExtensions: [],
        initialFileTypes: ["MP4", "webm"],
      }),
    ).toEqual({ ...base, file_types: ["mp4", "WebM"] });
  });

  it("leaves file_types out when there is nothing to filter by", () => {
    const filters = buildMediaFilters({
      ...base,
      selectedExtensions: [],
      initialFileTypes: undefined,
    });
    expect(filters).toEqual(base);
    expect(filters).not.toHaveProperty("file_types");
  });
});

describe("orderBranches", () => {
  const global = { id: 1, name: "Global", suborganisation: null };
  const shared = {
    id: 2,
    name: "Aarhus - Shared Assets",
    is_shared_assets: true,
    suborganisation: { id: 10 },
  };
  const current = { id: 3, name: "Main library", suborganisation: { id: 10 } };
  const sibling = {
    id: 4,
    name: "Branch library",
    suborganisation: { id: 10 },
  };
  const otherSuborg = { id: 5, name: "Elsewhere", suborganisation: { id: 20 } };
  const otherShared = {
    id: 6,
    name: "Odense - Shared Assets",
    is_shared_assets: true,
    suborganisation: { id: 20 },
  };
  const ids = (branches) => branches.map((b) => b.id);

  it("puts Global, the suborg's shared assets and the current branch first", () => {
    const { priorityBranches, otherBranches } = orderBranches(
      [sibling, otherShared, current, otherSuborg, shared, global],
      3,
    );
    expect(ids(priorityBranches)).toEqual([1, 2, 3]);
    expect(ids(otherBranches)).toEqual([4]);
  });

  it("matches the current branch whether its id is a string or a number", () => {
    const { priorityBranches } = orderBranches([global, current], "3");
    expect(ids(priorityBranches)).toEqual([1, 3]);
  });

  it("never offers another suborganisation's branches", () => {
    const { priorityBranches, otherBranches } = orderBranches(
      [global, shared, current, otherSuborg, otherShared],
      3,
    );
    const offered = ids([...priorityBranches, ...otherBranches]);
    expect(offered).not.toContain(5);
    expect(offered).not.toContain(6);
  });

  it("does not list the current branch twice when it is Global", () => {
    const { priorityBranches, otherBranches } = orderBranches(
      [global, current],
      1,
    );
    expect(ids(priorityBranches)).toEqual([1]);
    expect(otherBranches).toEqual([]);
  });

  it("finds Global regardless of the name's case", () => {
    const { priorityBranches } = orderBranches(
      [{ ...global, name: "GLOBAL" }],
      99,
    );
    expect(ids(priorityBranches)).toEqual([1]);
  });

  it("offers only Global when the current branch is unknown", () => {
    const { priorityBranches, otherBranches } = orderBranches(
      [global, shared, current, otherSuborg],
      99,
    );
    expect(ids(priorityBranches)).toEqual([1]);
    expect(otherBranches).toEqual([]);
  });
});

describe("createMediaSubmitURL", () => {
  it("builds the list URL with the query parameters", () => {
    expect(createMediaSubmitURL({ branch_id: "3", organisation_id: "7" })).toBe(
      "http://backend.test/api/documents/?branch_id=3&organisation_id=7",
    );
  });

  it("adds the media id for an existing file", () => {
    expect(createMediaSubmitURL({ branch_id: "3" }, 42)).toBe(
      "http://backend.test/api/documents/42/?branch_id=3",
    );
  });
});

describe("splitFileName", () => {
  it("splits at the last dot", () => {
    expect(splitFileName("logo.final.png")).toEqual({
      title: "logo.final",
      extension: ".png",
    });
  });

  it("treats a name without a dot as all title", () => {
    expect(splitFileName("README")).toEqual({
      title: "README",
      extension: "",
    });
  });
});

describe("uploadTitleFromFileName", () => {
  it("drops the extension", () => {
    expect(uploadTitleFromFileName("logo.final.png")).toBe("logo.final");
  });

  it("keeps a name without an extension, or with nothing before the dot", () => {
    expect(uploadTitleFromFileName("README")).toBe("README");
    expect(uploadTitleFromFileName(".hidden")).toBe(".hidden");
  });

  it("caps the title at the backend's 255 characters", () => {
    const title = uploadTitleFromFileName(`${"a".repeat(300)}.png`);
    expect(title).toBe("a".repeat(255));
  });
});

describe("summariseUploadResults", () => {
  const ok = { status: "fulfilled", value: undefined };

  it("reports success when every upload went through", () => {
    expect(summariseUploadResults([ok, ok])).toEqual({
      type: "Success",
      msg: "Media successfully uploaded",
    });
  });

  it("shows the first failure's message from the backend", () => {
    expect(
      summariseUploadResults([
        ok,
        { status: "rejected", reason: { message: "File too large" } },
        { status: "rejected", reason: { message: "Unsupported type" } },
      ]),
    ).toEqual({ type: "Error", msg: "File too large" });
  });

  it("counts the failures when the backend gave no message", () => {
    // genericFetch throws the raw Response for a non-JSON error.
    expect(
      summariseUploadResults([
        { status: "rejected", reason: new Response(null, { status: 502 }) },
        { status: "rejected", reason: {} },
      ]),
    ).toEqual({ type: "Error", msg: "Failed to upload files: 2" });
  });
});

describe("media tags", () => {
  const tags = [
    { id: 1, name: "logo" },
    { id: 2, name: "summer" },
  ];

  // The parts of a media modal the tag functions touch: the checkbox
  // dropdown and the container showing the chosen tags.
  function tagModal(checkedIds = []) {
    const tagsContainer = document.createElement("div");
    tagsContainer.innerHTML = `
      <input type="checkbox" id="toggleAll" checked>
      ${tags
        .map(
          (t) =>
            `<input type="checkbox" value="${t.id}"${checkedIds.includes(t.id) ? " checked" : ""}>`,
        )
        .join("")}`;
    const selectedTagsContainer = document.createElement("div");
    selectedTagsContainer.className = "selected-tags-container";
    return { formElements: { tagsContainer, selectedTagsContainer } };
  }
  const shownTags = (modal) =>
    modal.formElements.selectedTagsContainer.textContent
      .split(/\s+/)
      .filter((word) => word && word !== "close");

  it("syncs the chosen tags from the checked boxes, ignoring toggle-all", () => {
    const modal = tagModal([2]);
    const currentMediaTags = new Set(["1"]);

    updateSelectedMediaTags(modal, currentMediaTags, tags);

    expect([...currentMediaTags]).toEqual(["2"]);
    expect(shownTags(modal)).toEqual(["summer"]);
  });

  it("removes a tag and unchecks it in the dropdown", () => {
    const modal = tagModal([1, 2]);
    const currentMediaTags = new Set(["1", "2"]);

    removeTagFromMedia(modal, currentMediaTags, "logo", tags);

    expect([...currentMediaTags]).toEqual(["2"]);
    expect(
      modal.formElements.tagsContainer.querySelector('input[value="1"]')
        .checked,
    ).toBe(false);
    expect(shownTags(modal)).toEqual(["summer"]);
  });

  it("leaves the chosen tags alone when asked to remove an unknown tag", () => {
    // A tag deleted elsewhere, or a name that no longer matches after a
    // rename, is no longer in the tag list.
    const modal = tagModal([1]);
    const currentMediaTags = new Set(["1"]);

    expect(() =>
      removeTagFromMedia(modal, currentMediaTags, "deleted tag", tags),
    ).not.toThrow();
    expect([...currentMediaTags]).toEqual(["1"]);
    expect(shownTags(modal)).toEqual(["logo"]);
  });
});
