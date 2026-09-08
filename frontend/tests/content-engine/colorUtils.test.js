import { beforeEach, describe, expect, it, vi } from "vitest";

import { showColorPalette } from "../../src/assets/pages/content-engine/modules/utils/colorUtils.js";

// The organisation colour palette popover. `selected` is what is under test: an
// organisation's scheme runs to dozens of entries in a list that scrolls, so
// opening it without saying which colour is already in force means hunting for
// the one you are about to change.
//
// The palette is exercised through the two colours the module seeds itself with
// — black and white — rather than through an injected list. The organisation's
// own colours arrive from a fetch this module fires at import time, and adding
// a setter just to reach them would be production code that exists only for a
// test (and one knip would report as unused, since it scans src/ alone).

const items = () => [
  ...document.querySelectorAll(".custom-color-palette .list-group-item"),
];

const current = () => items().filter((el) => el.classList.contains("active"));

describe("the organisation colour palette", () => {
  let button;

  beforeEach(() => {
    document.body.innerHTML = "";
    button = document.createElement("button");
    document.body.appendChild(button);
    // Not implemented by jsdom, and the palette calls it on the current row.
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("marks the colour that is currently in force", () => {
    showColorPalette(button, () => {}, { selected: "#000000" });

    expect(current()).toHaveLength(1);
    expect(current()[0].textContent).toContain("Black");
    expect(current()[0].getAttribute("aria-current")).toBe("true");
  });

  it("scrolls that row into view, since the list is long enough to hide it", () => {
    showColorPalette(button, () => {}, { selected: "#FFFFFF" });

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("matches however the hex is spelled", () => {
    // The palette stores #FFFFFF; a hex field or a native picker may hand back
    // #fff or #ffffff, and all three are the same colour.
    showColorPalette(button, () => {}, { selected: "#fff" });

    expect(current()).toHaveLength(1);
    expect(current()[0].textContent).toContain("White");
  });

  it("marks nothing when the colour is not one the organisation has", () => {
    // A brand colour typed straight into the hex field is a normal state, not
    // an error — the palette just has nothing to point at.
    showColorPalette(button, () => {}, { selected: "#123456" });

    expect(current()).toHaveLength(0);
  });

  it("marks nothing when no colour is passed", () => {
    // Every caller but the theme editor opens it this way, and none of them
    // should start showing a highlight because this option now exists.
    showColorPalette(button, () => {});

    expect(items().length).toBeGreaterThan(0);
    expect(current()).toHaveLength(0);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("marks the transparent entry when that is what is in force", () => {
    showColorPalette(button, () => {}, {
      allowTransparent: true,
      selected: "#00000000",
    });

    expect(current()).toHaveLength(1);
    expect(current()[0].textContent).toContain("Transparent");
  });

  it("does not confuse plain black with transparent", () => {
    // Transparent is #00000000 — black at zero alpha — and is matched by its
    // own predicate rather than by the hex comparison. Choosing black must
    // therefore mark black alone, and would stop doing so the moment those two
    // ways of matching were merged into one.
    showColorPalette(button, () => {}, {
      allowTransparent: true,
      selected: "#000000",
    });

    expect(current()).toHaveLength(1);
    expect(current()[0].textContent).toContain("Black");
  });

  it("still hands the chosen colour back and closes", () => {
    const onPick = vi.fn();
    showColorPalette(button, onPick, { selected: "#000000" });

    items()
      .find((el) => el.textContent.includes("White"))
      .click();

    expect(onPick).toHaveBeenCalledWith("#FFFFFF");
    expect(document.querySelector(".custom-color-palette")).toBeNull();
  });
});
