import { describe, expect, it } from "vitest";

import { _renderTable } from "../../../../../src/assets/pages/content-engine/modules/elements/tableElement.js";

// "Even" sizing used to put a `100/n %` height on every row, header included.
// Chrome ignores that on a <thead> row, Firefox honours it, so the editor
// (Chrome) showed a compact header while the screens (Firefox) showed a header
// as tall as the other rows. The row heights below are the setup that measured
// identically in both browsers; see updateTableSizing.

function render(
  cellSizing,
  data = [
    ["H1", "H2"],
    ["a", "b"],
    ["c", "d"],
  ],
) {
  const container = document.createElement("div");
  _renderTable(
    {
      id: "t1",
      type: "table",
      cellSizing,
      data,
    },
    container,
    true,
  );
  return container.querySelector("table");
}

describe("table cell sizing", () => {
  it("even: fills the element, header sized to content, body rows share the rest", () => {
    const table = render("even");

    expect(table.style.height).toBe("100%");
    expect(table.querySelector("thead tr").style.height).toBe("1px");
    table.querySelectorAll("tbody tr").forEach((row) => {
      expect(row.style.height).toBe("");
    });
  });

  it("auto: no fixed table or row heights", () => {
    const table = render("auto");

    expect(table.style.height).toBe("auto");
    table.querySelectorAll("tr").forEach((row) => {
      expect(row.style.height).toBe("");
    });
  });
});
