import { describe, expect, it } from "vitest";
import "../../../../../src/assets/pages/content-engine/modules/elements/registerElementRenderers.js";
import {
  getElementRenderer,
  getElementToolbarSetup,
} from "../../../../../src/assets/pages/content-engine/modules/elements/elementRendererRegistry.js";
import {
  _renderWayfinding,
  setupWayfindingToolbar,
} from "../../../../../src/assets/pages/content-engine/modules/elements/wayfindingElement.js";
import { getAvailableElementTypes } from "../../../../../src/assets/pages/content-engine/modules/utils/elementTypeConverter.js";

describe("wayfinding element", () => {
  it("is registered for every render path", () => {
    expect(getElementRenderer("wayfinding")).toBe(_renderWayfinding);
    expect(getElementToolbarSetup("wayfinding")).toBe(setupWayfindingToolbar);
  });

  it("can be added from the element menu", () => {
    expect(getAvailableElementTypes().map((t) => t.type)).toContain(
      "wayfinding",
    );
  });

  it("asks for a system until one is chosen", () => {
    const container = document.createElement("div");
    _renderWayfinding(
      { id: 1, type: "wayfinding", wayfindingSystemId: null },
      container,
    );
    expect(container.textContent).toContain("Choose a wayfinding system");
  });
});
