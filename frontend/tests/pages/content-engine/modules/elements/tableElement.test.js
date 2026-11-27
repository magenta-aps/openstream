import { describe, expect, it } from "vitest";

import {
  _renderTable,
  readCellText,
} from "../../../../../src/assets/pages/content-engine/modules/elements/tableElement.js";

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

// Line breaks typed with Enter used to be lost: the browser inserts <br>/<div>
// markup, which textContent drops, and the cells were drawn with white-space
// normal, which shows "\n" as a space.
describe("table cell line breaks", () => {
  it("draws saved line breaks as line breaks, in header and body cells", () => {
    const table = render("auto", [["Head\nline 2"], ["Body\nline 2"]]);

    table.querySelectorAll("th, td").forEach((cell) => {
      expect(cell.style.whiteSpace).toBe("pre-line");
    });
    expect(table.querySelector("th").textContent).toBe("Head\nline 2");
    expect(table.querySelector("td").textContent).toBe("Body\nline 2");
  });

  it("reads the line breaks the browser reports via innerText", () => {
    const cell = document.createElement("td");
    // jsdom has no layout, so stand in for what Chrome/Firefox report for
    // "Line one<br>Line two" / "<div>Line one</div><div>Line two</div>".
    Object.defineProperty(cell, "innerText", { value: "Line one\nLine two" });

    expect(readCellText(cell)).toBe("Line one\nLine two");
  });

  it("drops the placeholder break browsers add after a final Enter", () => {
    const cell = document.createElement("td");
    Object.defineProperty(cell, "innerText", { value: "End\n\n" });

    expect(readCellText(cell)).toBe("End");
  });
});

describe("table cell editing", () => {
  it("double-click edits the cell as plain text, so Enter types a real newline", () => {
    const container = document.createElement("div");
    _renderTable(
      { id: "t2", type: "table", data: [["H"], ["a"]] },
      container,
      false,
    );
    const td = container.querySelector("td");

    td.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));

    expect(td.contentEditable).toBe("plaintext-only");
  });
});
