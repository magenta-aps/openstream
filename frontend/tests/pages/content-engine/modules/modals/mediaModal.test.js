import { beforeAll, describe, expect, it, vi } from "vitest";

// The content-engine media picker builds each grid tile's thumbnail with
// innerHTML, and the preview modal (shared with the media library page) does the
// same. A media title is free text from any user who can upload. This drives the
// real module — its import-time setup, displayMediaModal and
// renderMediaPreviewContent — with hostile titles and checks the DOM the browser
// actually built: each title must stay an attribute value or text and never
// become markup.
//
// Only the network (genericFetch) is replaced. The page fixture below carries
// the elements the module looks up, shaped as the templates render them.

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

const CASES = HOSTILE_TITLES.map((title, i) => [title, i]);

vi.mock("../../../../../src/assets/utils/utils.js", async (importOriginal) => ({
  ...(await importOriginal()),
  showToast: () => {},
  createPageSelector: () => document.createElement("div"),
  genericFetch: async (url) =>
    String(url).includes("/api/documents/list/")
      ? { results: MEDIA, current_page: 1 }
      : [],
}));

const submitModal = (id, extra = "") => `
  <div class="modal" id="${id}">
    <h5 class="submit-media-label"></h5>
    <form class="submit-media-form">
      <input class="file-name-input" />
      <select class="submit-media-ctg-select"></select>
      <div class="media-edit-tags-select"></div>
      <div class="selected-tags-container"></div>
      ${extra}
      <button class="save-media-btn"></button>
      <button class="btn-delete-media"></button>
      <button class="cancel-submit-media-btn"></button>
    </form>
  </div>
`;

const PAGE_FIXTURE = `
  <div class="modal" id="mediaListModal">
    <div class="modal-dialog">
      <div class="modal-body">
        <h5 id="mediaListLabel"></h5>
        <span id="fileTypeName"></span>
        <button id="uploadNewMediaBtn"></button>
        <input id="titleSearchInput" />
        <div id="media-owner-wrapper"></div>
        <div id="media-category-wrapper"></div>
        <div id="extension-select-wrapper"></div>
        <div id="media-filter-tags-wrapper"></div>
        <div id="imageGrid"></div>
        <div id="media-pagination-wrapper"></div>
      </div>
    </div>
  </div>
  ${submitModal(
    "uploadMediaModal",
    `<div id="mediaSubmitOverlay"></div>
     <input type="file" class="media-file-input" />
     <div class="selected-files-container"><div class="selected-files-list"></div></div>`,
  )}
  ${submitModal("editMediaModal")}
  <div class="modal" id="previewMediaModal">
    <div id="preview-media-container"></div>
  </div>
`;

let mediaModal;

beforeAll(async () => {
  document.body.innerHTML = PAGE_FIXTURE;
  mediaModal = await import(
    "../../../../../src/assets/pages/content-engine/modules/modals/mediaModal.js"
  );
});

describe("media picker grid", () => {
  /** @type {HTMLElement[]} */
  let tiles;

  beforeAll(async () => {
    await mediaModal.displayMediaModal(1, () => {}, {}, "Image");
    tiles = [...document.querySelectorAll("#imageGrid > .image-box")];
    expect(tiles).toHaveLength(MEDIA.length);
  });

  it.each(CASES)(
    "keeps the title inside the thumbnail's alt: %s",
    (title, i) => {
      const imgs = tiles[i].querySelectorAll("img");
      expect(imgs).toHaveLength(1);
      expect(imgs[0].getAttribute("alt")).toBe(title);
      expect(imgs[0].getAttributeNames().sort()).toEqual(["alt", "src"]);
    },
  );

  it.each(CASES)("keeps the title inside the title line: %s", (title, i) => {
    const p = tiles[i].querySelector(".media-title");
    expect(p.getAttribute("title")).toBe(`${title}.png`);
    expect(p.textContent).toBe(`${title}.png`);
    expect(p.children).toHaveLength(0);
  });

  it.each(CASES)(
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

describe("renderMediaPreviewContent", () => {
  it.each(CASES)("keeps the title inside the preview's alt: %s", (title, i) => {
    const container = document.createElement("div");
    mediaModal.renderMediaPreviewContent(container, MEDIA[i]);

    expect(container.children).toHaveLength(1);
    const img = container.firstElementChild;
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("alt")).toBe(title);
    expect(img.getAttributeNames().sort()).toEqual(["alt", "class", "src"]);
  });
});
