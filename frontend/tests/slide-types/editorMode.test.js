import { describe, expect, it, vi } from "vitest";

// Every slide iframe is told which mode the page around it is in. Two slide
// types used to forward it by hand and the rest did not, so the slides that
// mute themselves while you edit them never actually did: they read a
// parameter nobody sent. generateSlideUrl now forwards it for all of them.

/** Load the modules as a page in `mode` would, and generate a slide URL. */
async function generateIn(mode, params = {}) {
  window.history.replaceState(
    {},
    "",
    mode ? `/editor?mode=${mode}` : "/editor",
  );
  vi.resetModules();

  const { generateSlideUrl } = await import(
    "../../src/assets/pages/content-engine/modules/slideTypes/slideTypeUtils.js"
  );

  return generateSlideUrl("/slide-types/x", params, "X");
}

/** Load the iframe-side helper as a slide opened at `url` would. */
async function isEditorPreviewAt(url) {
  window.history.replaceState({}, "", url);
  vi.resetModules();

  const { isEditorPreview } = await import(
    "../../src/assets/slide-types/shared/slideTypeCommon.js"
  );

  return isEditorPreview();
}

describe("mode forwarding", () => {
  it("passes the surrounding page's mode to the slide", async () => {
    const url = await generateIn("edit", { color: "white" });

    expect(new URL(url, "http://test").searchParams.get("mode")).toBe("edit");
  });

  it("sends no mode when the page has none", async () => {
    const url = await generateIn(null, { color: "white" });

    expect(url).not.toContain("mode=");
  });

  it("cannot be overridden by a slide type's own params", async () => {
    const url = await generateIn("template_editor", { mode: "nonsense" });

    expect(new URL(url, "http://test").searchParams.getAll("mode")).toEqual([
      "template_editor",
    ]);
  });
});

describe("isEditorPreview", () => {
  it("is true in the slideshow and template editors", async () => {
    await expect(isEditorPreviewAt("/s?mode=edit")).resolves.toBe(true);
    await expect(isEditorPreviewAt("/s?mode=template_editor")).resolves.toBe(
      true,
    );
    await expect(isEditorPreviewAt("/s?mode=suborg_templates")).resolves.toBe(
      true,
    );
  });

  it("is false while the editor's own preview is playing", async () => {
    // slideshowPlayer.js writes this mode when you press play inside the
    // editor and "edit" back when you stop. It is spelled differently from the
    // display player's "slideshow-player", and it is the value that decides
    // whether a video is allowed its audio, so pin it.
    await expect(isEditorPreviewAt("/s?mode=slideshowPlayer")).resolves.toBe(
      false,
    );
  });

  it("is false on a display and when no mode was sent", async () => {
    await expect(isEditorPreviewAt("/s?mode=slideshow-player")).resolves.toBe(
      false,
    );
    await expect(isEditorPreviewAt("/s?mode=render")).resolves.toBe(false);
    await expect(isEditorPreviewAt("/s")).resolves.toBe(false);
  });
});
