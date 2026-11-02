import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The content-engine media picker builds each grid tile's thumbnail with
// innerHTML, and the preview modal (shared with the media library page) does the
// same. A media title is free text from any user who can upload. This drives the
// real module — its import-time setup, displayMediaModal and
// renderMediaPreviewContent — with hostile titles and checks the DOM the browser
// actually built: each title must stay an attribute value or text and never
// become markup.
//
// The same goes for every other user-controlled string the modal renders:
// category and tag names (filter dropdowns, the edit form's category select and
// selected-tag badges), the delete prompt, and the names of files picked for
// upload. Ordinary-but-awkward text — long titles, newlines, Danish letters,
// other scripts and emoji — must come through unchanged, not mangled or
// double-escaped.
//
// Only the network (genericFetch) is replaced. The page fixture below carries
// the elements the module looks up, shaped as the templates render them.

const HOSTILE_TITLES = [
  `<div style="background: pink; height: 500px;"><h1>TEST!</h1></div>`,
  `" onload="alert(1)`,
  `x" onmouseover="alert(1)`,
  `'><img src=x onerror=alert(1)>`,
  `a & b < c > d`,
  // Already-escaped text must not be decoded by the browser, nor escaped twice.
  `&lt;b&gt;not bold&lt;/b&gt; &amp; &quot;quoted&quot;`,
];

const AWKWARD_TITLES = [
  `Lang titel om sommerfesten i kantinen `.repeat(30).trim(),
  `x`.repeat(1000),
  `Første linje\nAnden linje\n\nFjerde linje`,
  `Æblegrød på Ærø – åbningstider for Østergade & Søndergade`,
  `ÆØÅ æøå`,
  `🎉 Fødselsdag 日本語 مرحبا Ελληνικά`,
  // "e" followed by a combining acute accent, not the precomposed "é".
  `Café menu`,
  `rapport.v2.endelig`,
  `  leading and trailing spaces  `,
];

const IMAGE_TITLES = [...HOSTILE_TITLES, ...AWKWARD_TITLES];

const VIDEO_TITLES = [
  `<video src=x onerror=alert(1)></video>`,
  `" onplay="alert(1)`,
  `Julefrokost 2026 – Ærø\noptagelse`,
];

const IMAGES = IMAGE_TITLES.map((title, i) => ({
  id: i + 1,
  title,
  file_type: "PNG",
  file_url: `https://cdn.test/${i + 1}.png`,
  is_owned_by_branch: true,
  branch: 1,
}));

const VIDEOS = VIDEO_TITLES.map((title, i) => ({
  id: 100 + i,
  title,
  file_type: i % 2 === 0 ? "MP4" : "WEBM",
  file_url: `https://cdn.test/${100 + i}.${i % 2 === 0 ? "mp4" : "webm"}`,
  is_owned_by_branch: true,
  branch: 1,
}));

const MEDIA = [...IMAGES, ...VIDEOS];

const IMAGE_CASES = IMAGE_TITLES.map((title, i) => [title, i]);
const VIDEO_CASES = VIDEO_TITLES.map((title, i) => [title, IMAGES.length + i]);
const ALL_CASES = [...IMAGE_CASES, ...VIDEO_CASES];

const NAMES = [
  `<b>Bold</b>`,
  `"><img src=x onerror=alert(1)>`,
  `Sommer & Jul`,
  `Æbler, pærer & blåbær`,
  `🎄 Jul`,
];

const CATEGORIES = NAMES.map((name, i) => ({ id: i + 1, name }));
const TAGS = NAMES.map((name, i) => ({ id: i + 1, name }));
const NAME_CASES = NAMES.map((name, i) => [name, i]);

// Picked last so it carries every category and tag into the edit form.
const EDITED_MEDIA = {
  ...IMAGES[0],
  category: CATEGORIES[1].id,
  tags: TAGS.map((t) => t.name),
};
MEDIA[0] = EDITED_MEDIA;

const INJECTED =
  "h1, b, script, video[src], [onload], [onmouseover], [onerror], [onplay]";

vi.mock("../../../../../src/assets/utils/utils.js", async (importOriginal) => ({
  ...(await importOriginal()),
  showToast: () => {},
  createPageSelector: () => document.createElement("div"),
  genericFetch: async (url) => {
    const u = String(url);
    if (u.includes("/api/documents/list/")) {
      return { results: MEDIA, current_page: 1 };
    }
    if (u.includes("/api/categories/")) return CATEGORIES;
    if (u.includes("/api/tags/")) return TAGS;
    return [];
  },
}));

// jsdom has no DataTransfer, and its input.files only accepts a real FileList.
// The module uses DataTransfer purely to rebuild the input's file list, so a
// stand-in that hands back a plain array is enough, paired with an input whose
// `files` accepts one (see pickFiles).
globalThis.DataTransfer = class {
  #files = [];
  items = { add: (file) => this.#files.push(file) };
  get files() {
    return [...this.#files];
  }
};

const submitModal = (id, extra = "") => `
  <div class="modal" id="${id}">
    <div class="modal-dialog">
    <h5 class="submit-media-label"></h5>
    <form class="submit-media-form">
      <input class="file-name-input" />
      <span class="file-extension-display"></span>
      <select class="submit-media-ctg-select"></select>
      <div class="media-edit-tags-select"></div>
      <div class="selected-tags-container"></div>
      ${extra}
      <button class="save-media-btn"></button>
      <button class="btn-delete-media"></button>
      <button class="cancel-submit-media-btn"></button>
    </form>
    </div>
  </div>
`;

const PAGE_FIXTURE = `
  <div id="main-container">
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
      <div class="modal-dialog"><div id="preview-media-container"></div></div>
    </div>
  </div>
`;

let mediaModal;
/** @type {HTMLElement[]} */
let tiles;

beforeAll(async () => {
  document.body.innerHTML = PAGE_FIXTURE;
  mediaModal = await import(
    "../../../../../src/assets/pages/content-engine/modules/modals/mediaModal.js"
  );
  await mediaModal.displayMediaModal(1, () => {}, {}, "Image");
  tiles = [...document.querySelectorAll("#imageGrid > .image-box")];
});

/** Labels of a checkbox dropdown, without its "Select all" entry. */
const dropdownLabels = (wrapper) => [
  ...wrapper.querySelectorAll("li:not(.border-bottom) .form-check-label"),
];

describe("media picker grid", () => {
  it("renders one tile per media file", () => {
    expect(tiles).toHaveLength(MEDIA.length);
  });

  it.each(IMAGE_CASES)(
    "keeps the title inside the thumbnail's alt: %s",
    (title, i) => {
      const imgs = tiles[i].querySelectorAll("img");
      expect(imgs).toHaveLength(1);
      expect(imgs[0].getAttribute("alt")).toBe(title);
      expect(imgs[0].getAttributeNames().sort()).toEqual(["alt", "src"]);
      expect(imgs[0].getAttribute("src")).toBe(MEDIA[i].file_url);
    },
  );

  it.each(VIDEO_CASES)(
    "renders a video thumbnail with no title markup: %s",
    (_title, i) => {
      const file = MEDIA[i];
      expect(tiles[i].querySelector("img")).toBeNull();
      const sources = tiles[i].querySelectorAll("video > source");
      expect(sources).toHaveLength(1);
      expect(sources[0].getAttribute("src")).toBe(file.file_url);
      expect(sources[0].getAttribute("type")).toBe(
        `video/${file.file_type.toLowerCase()}`,
      );
    },
  );

  it.each(ALL_CASES)(
    "keeps the title inside the title line: %s",
    (title, i) => {
      const ext = MEDIA[i].file_type.toLowerCase();
      const p = tiles[i].querySelector(".media-title");
      expect(p.getAttribute("title")).toBe(`${title}.${ext}`);
      expect(p.textContent).toBe(`${title}.${ext}`);
      expect(p.children).toHaveLength(0);
    },
  );

  it.each(ALL_CASES)(
    "adds no elements from the title to the tile: %s",
    (_title, i) => {
      expect(tiles[i].querySelector(INJECTED)).toBeNull();
    },
  );

  it("keeps long titles whole and leaves truncation to CSS", () => {
    const i = IMAGE_TITLES.indexOf(`x`.repeat(1000));
    const p = tiles[i].querySelector(".media-title");
    expect(p.classList).toContain("text-truncate");
    expect(p.textContent).toHaveLength(1000 + ".png".length);
  });
});

describe("renderMediaPreviewContent", () => {
  it.each(IMAGE_CASES)(
    "keeps the title inside the preview's alt: %s",
    (title, i) => {
      const container = document.createElement("div");
      mediaModal.renderMediaPreviewContent(container, MEDIA[i]);

      expect(container.children).toHaveLength(1);
      const img = container.firstElementChild;
      expect(img.tagName).toBe("IMG");
      expect(img.getAttribute("alt")).toBe(title);
      expect(img.getAttributeNames().sort()).toEqual(["alt", "class", "src"]);
    },
  );

  it.each(VIDEO_CASES)(
    "renders a video preview with no title markup: %s",
    (_title, i) => {
      const container = document.createElement("div");
      mediaModal.renderMediaPreviewContent(container, MEDIA[i]);

      expect(container.children).toHaveLength(1);
      const video = container.firstElementChild;
      expect(video.tagName).toBe("VIDEO");
      expect(video.querySelector("source").getAttribute("src")).toBe(
        MEDIA[i].file_url,
      );
      expect(container.querySelector(INJECTED)).toBeNull();
    },
  );
});

describe("filter dropdowns", () => {
  it.each(NAME_CASES)("shows the category name as text: %s", (name, i) => {
    const wrapper = document.querySelector("#media-category-wrapper");
    const label = dropdownLabels(wrapper)[i];
    expect(label.textContent).toBe(name);
    expect(label.children).toHaveLength(0);
  });

  it.each(NAME_CASES)("shows the tag name as text: %s", (name, i) => {
    const wrapper = document.querySelector("#media-filter-tags-wrapper");
    const label = dropdownLabels(wrapper)[i];
    expect(label.textContent).toBe(name);
    expect(label.children).toHaveLength(0);
  });

  it.each([["#media-category-wrapper"], ["#media-filter-tags-wrapper"]])(
    "adds no elements from names to %s",
    (selector) => {
      expect(
        document.querySelector(selector).querySelector(INJECTED),
      ).toBeNull();
    },
  );
});

describe("edit form", () => {
  const editModal = () => document.querySelector("#editMediaModal");

  beforeAll(() => {
    tiles[0].querySelector(".edit-media-btn").click();
  });

  it("fills the title input with the raw title", () => {
    expect(editModal().querySelector(".file-name-input").value).toBe(
      EDITED_MEDIA.title,
    );
  });

  it("lists every category as one option, plus None", () => {
    const options = editModal().querySelectorAll(
      ".submit-media-ctg-select option",
    );
    expect(options).toHaveLength(CATEGORIES.length + 1);
    expect(editModal().querySelector(".submit-media-ctg-select").value).toBe(
      String(EDITED_MEDIA.category),
    );
  });

  it.each(NAME_CASES)("shows the category option as text: %s", (name, i) => {
    const option = editModal().querySelectorAll(
      ".submit-media-ctg-select option",
    )[i + 1];
    expect(option.textContent).toBe(name);
    expect(option.value).toBe(String(CATEGORIES[i].id));
    expect(option.children).toHaveLength(0);
  });

  it.each(NAME_CASES)("shows the selected tag as text: %s", (name, i) => {
    const badges = editModal().querySelectorAll(
      ".selected-tags-container > div",
    );
    expect(badges).toHaveLength(TAGS.length);
    const badge = badges[i];
    expect(badge.firstChild.textContent.trim()).toBe(name);
    const buttons = badge.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].dataset.id).toBe(name);
  });

  it("adds no elements from category or tag names", () => {
    expect(editModal().querySelector(INJECTED)).toBeNull();
  });

  it("shows the title as bold text in the delete prompt", () => {
    editModal().querySelector(".btn-delete-media").click();

    const body = document.querySelector("#deleteConfirmModal .modal-body");
    expect(body.querySelector(INJECTED)).toBeNull();
    const strongs = body.querySelectorAll("strong");
    expect(strongs).toHaveLength(1);
    expect(strongs[0].textContent).toBe(EDITED_MEDIA.title);
    expect(strongs[0].children).toHaveLength(0);
  });
});

describe("files picked for upload", () => {
  const uploadModal = () => document.querySelector("#uploadMediaModal");
  const fileInput = () => uploadModal().querySelector(".media-file-input");

  let files = [];

  beforeAll(() => {
    Object.defineProperty(fileInput(), "files", {
      get: () => files,
      set: (v) => {
        files = v;
      },
    });
  });

  /** Select files on the upload input the way the browser's picker does. */
  const pickFiles = (names) => {
    files = names.map((name) => new File(["x"], name));
    fileInput().dispatchEvent(new Event("change"));
  };

  beforeEach(() => {
    // Closing the modal is what clears the selection between uses.
    uploadModal().dispatchEvent(new Event("hidden.bs.modal"));
  });

  const FILE_NAMES = [
    [
      `<img src=x onerror=alert(1)>.png`,
      `<img src=x onerror=alert(1)>`,
      `.png`,
    ],
    [`billede.<b>png</b>`, `billede`, `.<b>png</b>`],
    [`" onload="alert(1).jpg`, `" onload="alert(1)`, `.jpg`],
    [
      `Årsrapport for Ærø & Østerbro.pdf`,
      `Årsrapport for Ærø & Østerbro`,
      `.pdf`,
    ],
    [`🎉 fest.v2.webp`, `🎉 fest.v2`, `.webp`],
    [`${"lang-".repeat(100)}navn.mp4`, `${"lang-".repeat(100)}navn`, `.mp4`],
    [`uden-endelse`, `uden-endelse`, ``],
  ];

  it.each(FILE_NAMES)(
    "splits %s into title and extension as text",
    (fileName, title, ext) => {
      pickFiles([fileName]);

      expect(uploadModal().querySelector(".file-name-input").value).toBe(title);
      const extEl = uploadModal().querySelector(".file-extension-display");
      expect(extEl.textContent).toBe(ext);
      expect(extEl.children).toHaveLength(0);
    },
  );

  it.each(FILE_NAMES)("lists %s as text", (fileName) => {
    pickFiles([fileName]);

    const names = uploadModal().querySelectorAll(".file-item .file-name");
    expect(names).toHaveLength(1);
    expect(names[0].textContent).toBe(fileName);
    expect(names[0].children).toHaveLength(0);
    expect(uploadModal().querySelector(INJECTED)).toBeNull();
  });

  it("lists several files, one row each, and clears the title", () => {
    const fileNames = FILE_NAMES.map(([name]) => name);
    pickFiles(fileNames);

    const names = [
      ...uploadModal().querySelectorAll(".file-item .file-name"),
    ].map((el) => el.textContent);
    expect(names).toEqual(fileNames);
    expect(uploadModal().querySelector(".file-name-input").value).toBe("");
    expect(uploadModal().querySelector(INJECTED)).toBeNull();
  });
});
