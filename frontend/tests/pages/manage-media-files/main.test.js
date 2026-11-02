import { beforeAll, describe, expect, it, vi } from "vitest";

// The media library builds each tile with innerHTML, and a media title is free
// text from any user who can upload. This drives the real page module — its
// import-time setup, its DOMContentLoaded handler and renderMediaGrid — with a
// list of hostile titles, then checks the DOM the browser actually built: each
// title must stay a title (an attribute value or text) and never become markup.
//
// Only the edges are replaced: the network (genericFetch) and the modal module,
// which needs the full page template to construct. Everything that renders a
// tile is the production code.

const HOSTILE_TITLES = [
  `<div style="background: pink; height: 500px;"><h1>TEST!</h1></div>`,
  `" onload="alert(1)`,
  `x" onmouseover="alert(1)`,
  `'><img src=x onerror=alert(1)>`,
  `a & b < c > d`,
];

const MEDIA = HOSTILE_TITLES.map((title, i) => ({
  id: i + 1,
  title,
  file_type: "PNG",
  file_url: `https://cdn.test/${i + 1}.png`,
  is_owned_by_branch: true,
  branch: 1,
}));

vi.mock("../../../src/assets/utils/utils.js", async (importOriginal) => ({
  ...(await importOriginal()),
  validateToken: async () => {},
  makeActiveInNav: () => {},
  initSignOutButton: () => {},
  showToast: () => {},
  createPageSelector: () => document.createElement("div"),
  genericFetch: async (url) =>
    String(url).includes("/api/documents/list/")
      ? { results: MEDIA, current_page: 1 }
      : [],
}));

vi.mock(
  "../../../src/assets/pages/content-engine/modules/modals/mediaModal.js",
  () => {
    const fakeModal = () => ({
      open: () => {},
      hide: () => {},
      formElements: {
        form: document.createElement("form"),
        file: document.createElement("input"),
        category: document.createElement("select"),
        tagsContainer: document.createElement("div"),
        selectedTagsContainer: document.createElement("div"),
      },
    });
    return {
      createUploadEditModals: () => ({
        uploadMediaElements: fakeModal(),
        editMediaElements: fakeModal(),
      }),
      handleEditSubmit: () => {},
      handleUploadSubmit: () => {},
      initPatternToggleButtons: () => {},
      refreshCategories: async () => [],
      refreshModalTags: async () => [],
      removeTagFromMedia: () => {},
      renderMediaPreviewContent: () => {},
      syncFileTitleAndInput: () => {},
      updateSelectedMediaTags: () => {},
    };
  },
);

// The elements main.js looks up at import time, as the template renders them.
const PAGE_FIXTURE = `
  <div id="sidebar-content"><p></p></div>
  <button id="uploadNewMediaBtn"></button>
  <input id="titleSearchInput" />
  <div id="extension-select-wrapper"></div>
  <div id="media-tags-wrapper"></div>
  <div id="media-category-wrapper"></div>
  <div id="media-branch-wrapper"></div>
  <select id="resultsPerPageDropdown"><option value="10">10</option></select>
  <div id="mediaGrid"></div>
  <div id="media-pagination-wrapper"></div>
  <div id="tags-active"></div>
  <div id="categories-active"></div>
  <div id="extensions-active"></div>
  <div class="modal" id="previewMediaModal">
    <div id="preview-media-container"></div>
  </div>
`;

/** @type {HTMLElement[]} */
let tiles;

beforeAll(async () => {
  document.body.innerHTML = PAGE_FIXTURE;
  await import("../../../src/assets/pages/manage-media-files/main.js");
  document.dispatchEvent(new Event("DOMContentLoaded"));

  const grid = document.getElementById("mediaGrid");
  await vi.waitFor(() => {
    tiles = [...grid.querySelectorAll(":scope > .media-box:not(.pseudo-item)")];
    expect(tiles).toHaveLength(MEDIA.length);
  });
});

describe("manage-media-files grid", () => {
  it.each(HOSTILE_TITLES.map((title, i) => [title, i]))(
    "keeps the title inside the thumbnail's alt: %s",
    (title, i) => {
      const imgs = tiles[i].querySelectorAll("img");
      expect(imgs).toHaveLength(1);
      expect(imgs[0].getAttribute("alt")).toBe(title);
      expect(imgs[0].getAttributeNames().sort()).toEqual(["alt", "src"]);
    },
  );

  it.each(HOSTILE_TITLES.map((title, i) => [title, i]))(
    "keeps the title inside the title line's attribute and text: %s",
    (title, i) => {
      const p = tiles[i].querySelector(".media-title");
      expect(p.getAttribute("title")).toBe(`${title}.png`);
      expect(p.textContent).toBe(`${title}.png`);
      expect(p.children).toHaveLength(0);
      expect(p.getAttributeNames().sort()).toEqual(["class", "title"]);
    },
  );

  it.each(HOSTILE_TITLES.map((title, i) => [title, i]))(
    "adds no elements from the title to the tile: %s",
    (title, i) => {
      expect(
        tiles[i].querySelector(
          "h1, script, [onload], [onmouseover], [onerror]",
        ),
      ).toBeNull();
    },
  );
});
