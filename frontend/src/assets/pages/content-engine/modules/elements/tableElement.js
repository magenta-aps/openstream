import { selectElement } from "../core/elementSelector.js";
import { loadSlide } from "../core/renderSlide.js";
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { getNewZIndex } from "../utils/domUtils.js";
import { queryParams, showToast } from "../../../../utils/utils.js";
import { showColorPalette } from "../utils/colorUtils.js";
import {
  getAvailableFonts,
  getDefaultFonts,
  getDefaultFont,
  getFontDisplayLabel,
  withEmojiFallback,
} from "../utils/fontUtils.js";
import { getDefaultElementSize } from "../config/gridConfig.js";
import { gettext } from "../../../../utils/locales.js";

export function initTableElement() {
  initTableEventListeners();
  populateTableFontDropdowns();

  document.addEventListener(
    "content-engine:fonts-changed",
    populateTableFontDropdowns,
  );
  document.addEventListener(
    "content-engine:active-slide-changed",
    populateTableFontDropdowns,
  );
}

/**
 * Entry point for the "Add Element" menu: add a new table element to the slide.
 */
export function handleAddTable() {
  addTableElementToSlide();
}

/**
 * Look up all the table color/border toolbar controls in one place.
 */
function getTableColorControls() {
  return {
    bgColorInput: document.getElementById("table-bg-color"),
    fontColorInput: document.getElementById("table-font-color"),
    useBgColorCheckbox: document.getElementById("table-use-bg-color"),
    headerBgColorInput: document.getElementById("table-header-bg-color"),
    headerFontColorInput: document.getElementById("table-header-font-color"),
    useHeaderBgColorCheckbox: document.getElementById(
      "table-use-header-bg-color",
    ),
    stripedCheckbox: document.getElementById("table-striped"),
    stripedBgColorInput: document.getElementById("table-striped-bg-color"),
    stripedFontColorInput: document.getElementById("table-striped-font-color"),
    borderedCheckbox: document.getElementById("table-bordered"),
    borderColorInput: document.getElementById("table-border-color"),
    borderThicknessInput: document.getElementById("table-border-thickness"),
    useCustomStripedFontCheckbox: document.getElementById(
      "table-use-custom-striped-font",
    ),
  };
}

// Maps a color control (key in getTableColorControls) to its element property
// and default value. Drives both reading controls into the element and
// populating controls from the element so the defaults stay in one place.
const TABLE_COLOR_FIELDS = [
  { control: "bgColorInput", prop: "tableBgColor", fallback: "#ffffff" },
  { control: "fontColorInput", prop: "fontColor", fallback: "#212529" },
  { control: "headerBgColorInput", prop: "headerBgColor", fallback: "#f8f9fa" },
  {
    control: "headerFontColorInput",
    prop: "headerFontColor",
    fallback: "#212529",
  },
  { control: "stripedBgColorInput", prop: "stripedColor", fallback: "#f8f9fa" },
  {
    control: "stripedFontColorInput",
    prop: "stripedFontColor",
    fallback: "#212529",
  },
  { control: "borderColorInput", prop: "borderColor", fallback: "#dee2e6" },
];

// Checkbox controls read into the element on a live update (default false).
const TABLE_FLAG_FIELDS = [
  { control: "useBgColorCheckbox", prop: "useBgColor" },
  { control: "useHeaderBgColorCheckbox", prop: "useHeaderBgColor" },
  { control: "stripedCheckbox", prop: "striped" },
  { control: "borderedCheckbox", prop: "bordered" },
];

// Cell text is stored as plain text with "\n" for the line breaks the user
// typed. pre-line shows those "\n" as line breaks while still collapsing runs
// of spaces, so tables without line breaks look exactly as before.
const CELL_WHITE_SPACE = "pre-line";

/**
 * Read an edited cell's text, turning the user's line breaks into "\n".
 *
 * textContent can't be used: pressing Enter in a contentEditable cell inserts
 * markup, not a newline character — <br> in Chrome, a <div> per line in
 * Firefox — and textContent drops that markup, gluing the lines together.
 * innerText converts both to "\n". Trailing newlines are dropped: browsers add
 * a placeholder break after a final Enter, so "End⏎" reads back as "End\n\n".
 */
export function readCellText(cell) {
  const text = cell.innerText ?? cell.textContent;
  return text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
}

/**
 * Create a styled header cell for a table element.
 */
function createTableHeaderCell(cellText, element, isInteractivePlayback) {
  const th = document.createElement("th");
  th.textContent = cellText;
  th.style.whiteSpace = CELL_WHITE_SPACE;
  th.style.padding = "8px";
  th.style.fontSize = `${element.headerFontSize || 2.3}rem`;
  th.style.fontFamily = withEmojiFallback(
    `'${element.headerFontFamily || getDefaultFont()}'`,
  );

  // Apply header colors with higher specificity
  if (element.useHeaderBgColor) {
    th.style.setProperty(
      "background-color",
      element.headerBgColor || "#f8f9fa",
      "important",
    );
  }
  th.style.setProperty(
    "color",
    element.headerFontColor || "#212529",
    "important",
  );

  // Setup edit mode functionality
  setupTableCellEditMode(th, element, isInteractivePlayback);
  return th;
}

/**
 * Create a styled body cell for a table element.
 */
function createTableBodyCell(cellText, element, isInteractivePlayback) {
  const td = document.createElement("td");
  td.textContent = cellText;
  td.style.whiteSpace = CELL_WHITE_SPACE;
  td.style.padding = "8px";
  td.style.fontSize = `${element.rowFontSize || 1.7}rem`;
  td.style.fontFamily = withEmojiFallback(
    `'${element.rowFontFamily || getDefaultFont()}'`,
  );

  // Setup edit mode functionality
  setupTableCellEditMode(td, element, isInteractivePlayback);
  return td;
}

function initTableEventListeners() {
  // Initialize the grid picker and styling panels
  initTableGridSelector();
  renderTableStylingPanels();

  // Debounced rows/cols listeners
  let rowsDebounceTimer;
  const rowsInput = document.getElementById("table-rows");
  if (rowsInput) {
    rowsInput.addEventListener("input", () => {
      clearTimeout(rowsDebounceTimer);
      rowsDebounceTimer = setTimeout(() => updateTableStructure(), 750);
    });
  }

  let colsDebounceTimer;
  const colsInput = document.getElementById("table-cols");
  if (colsInput) {
    colsInput.addEventListener("input", () => {
      clearTimeout(colsDebounceTimer);
      colsDebounceTimer = setTimeout(() => updateTableStructure(), 750);
    });
  }

  // Table style controls
  const tableStyleSelect = document.getElementById("table-style");
  if (tableStyleSelect) {
    tableStyleSelect.addEventListener("change", () => {
      pushCurrentSlideState();
      updateTableStyleLive();
    });
  }

  // Table sizing controls
  const tableSizingSelect = document.getElementById("table-sizing");
  if (tableSizingSelect) {
    tableSizingSelect.addEventListener("change", () => {
      pushCurrentSlideState();
      updateTableSizingLive();
    });
  }

  // Table striped, bordered options
  const tableStripedCheckbox = document.getElementById("table-striped");
  const tableBorderedCheckbox = document.getElementById("table-bordered");

  if (tableStripedCheckbox) {
    tableStripedCheckbox.addEventListener("change", updateTableColorsLive);
  }

  if (tableBorderedCheckbox) {
    tableBorderedCheckbox.addEventListener("change", updateTableColorsLive);
  }

  // Font size controls
  const headerFontSizeSelect = document.getElementById(
    "table-header-font-size",
  );
  const rowFontSizeSelect = document.getElementById("table-row-font-size");

  if (headerFontSizeSelect) {
    headerFontSizeSelect.addEventListener("change", () => {
      pushCurrentSlideState();
      updateTableFontSizeLive();
    });
  }

  if (rowFontSizeSelect) {
    rowFontSizeSelect.addEventListener("change", () => {
      pushCurrentSlideState();
      updateTableFontSizeLive();
    });
  }

  // Font family controls
  const headerFontFamilySelect = document.getElementById(
    "table-header-font-family",
  );
  const rowFontFamilySelect = document.getElementById("table-row-font-family");

  if (headerFontFamilySelect) {
    headerFontFamilySelect.addEventListener(
      "change",
      updateTableFontFamilyLive,
    );
  }

  if (rowFontFamilySelect) {
    rowFontFamilySelect.addEventListener("change", updateTableFontFamilyLive);
  }

  // Color controls
  const {
    bgColorInput,
    fontColorInput,
    useBgColorCheckbox,
    headerBgColorInput,
    headerFontColorInput,
    useHeaderBgColorCheckbox,
    stripedBgColorInput,
    stripedFontColorInput,
    borderColorInput,
    borderThicknessInput,
    useCustomStripedFontCheckbox,
  } = getTableColorControls();

  // Live updates while dragging color pickers / typing values
  [
    bgColorInput,
    fontColorInput,
    headerBgColorInput,
    headerFontColorInput,
    stripedBgColorInput,
    stripedFontColorInput,
    borderColorInput,
    borderThicknessInput,
  ].forEach((control) =>
    control?.addEventListener("input", updateTableColorsLive),
  );

  [
    useBgColorCheckbox,
    useHeaderBgColorCheckbox,
    useCustomStripedFontCheckbox,
  ].forEach((control) =>
    control?.addEventListener("change", updateTableColorsLive),
  );

  // Add event listeners to save state when changes are finalized
  [
    bgColorInput,
    fontColorInput,
    useBgColorCheckbox,
    headerBgColorInput,
    headerFontColorInput,
    useHeaderBgColorCheckbox,
    stripedBgColorInput,
    stripedFontColorInput,
    borderColorInput,
    borderThicknessInput,
    tableStripedCheckbox,
    tableBorderedCheckbox,
  ].forEach((control) =>
    control?.addEventListener("change", () => pushCurrentSlideState()),
  );
}

function addTableElementToSlide() {
  pushCurrentSlideState();
  const defaultSize = getDefaultElementSize("table");

  const newTable = {
    id: store.newElementId(),
    type: "table",
    rows: 5,
    cols: 5,
    data: generateTableData(5, 5),
    gridX: defaultSize.x ?? 0,
    gridY: defaultSize.y ?? 0,
    gridWidth: defaultSize.width,
    gridHeight: defaultSize.height,
    zIndex: getNewZIndex(),
    striped: true,
    bordered: true,
    cellSizing: "even", // auto, even, or custom
    headerFontSize: 2.3,
    rowFontSize: 1.7,
    headerFontFamily: getDefaultFont(), // Add header font family
    rowFontFamily: getDefaultFont(), // Add row font family
    useBgColor: true, // Whether to use background color
    tableBgColor: "#ffffff", // Table background color
    fontColor: "#212529", // Font color
    useHeaderBgColor: true, // Whether to use header background color
    headerBgColor: "#f8f9fa", // Header background color
    headerFontColor: "#212529", // Header font color
    stripedColor: "#f8f9fa", // Custom striped background color
    stripedFontColor: "#212529", // Custom striped font color
    borderColor: "#dee2e6", // Custom border color
    borderThickness: 1, // Border thickness in pixels
    originSlideIndex: store.currentSlideIndex, // Track which slide this element was created on
    isLocked: false, // Initialize lock state
    isHidden: false, // Initialize visibility state
  };

  store.slides[store.currentSlideIndex].elements.push(newTable);
  loadSlide(store.slides[store.currentSlideIndex]);

  // Re-read the pushed element back out of the store instead of reusing the
  // raw `newTable` reference: the push wraps it in the reactive Proxy that
  // drives collab sync/persistence, and edits (styling, sizing, cell data)
  // must go through that Proxy.
  const pushedTable = store.slides[store.currentSlideIndex].elements.at(-1);
  selectElement(document.getElementById("el-" + newTable.id), pushedTable);
}

function generateTableData(rows, cols) {
  const data = [];

  // Header row
  const headerRow = [];
  for (let j = 0; j < cols; j++) {
    headerRow.push(gettext("Header") + ` ${j + 1}`);
  }
  data.push(headerRow);

  // Data rows
  for (let i = 1; i < rows; i++) {
    const row = [];
    for (let j = 0; j < cols; j++) {
      row.push(gettext("Row") + ` ${i} ` + gettext("Col") + ` ${j + 1}`);
    }
    data.push(row);
  }

  return data;
}

function updateTableStructure() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const rowsInput = document.getElementById("table-rows");
  const colsInput = document.getElementById("table-cols");

  if (!rowsInput || !colsInput) return;

  const newRows = parseInt(rowsInput.value) || 3;
  const newCols = parseInt(colsInput.value) || 3;

  if (newRows < 1 || newCols < 1 || newRows > 20 || newCols > 10) {
    showToast(
      gettext("Invalid table dimensions. Rows: 1-20, Cols: 1-10"),
      "Error",
    );
    return;
  }

  pushCurrentSlideState();

  const element = window.selectedElementForUpdate.element;
  const oldData = element.data || [];

  // Update element properties
  element.rows = newRows;
  element.cols = newCols;

  // Generate new data array preserving existing data where possible
  const newData = [];
  for (let i = 0; i < newRows; i++) {
    const row = [];
    for (let j = 0; j < newCols; j++) {
      if (oldData[i] && oldData[i][j] !== undefined) {
        row.push(oldData[i][j]);
      } else if (i === 0) {
        row.push(gettext("Header") + ` ${j + 1}`);
      } else {
        row.push(gettext("Row") + ` ${i} ` + gettext("Col") + ` ${j + 1}`);
      }
    }
    newData.push(row);
  }

  element.data = newData;

  // Update the table DOM directly (faster than full slide reload)
  updateTableStructureDOM(element);
}

function updateTableStructureDOM(element) {
  const tableElement = document.querySelector(`#el-${element.id} table`);
  if (!tableElement) return;

  const thead = tableElement.querySelector("thead");
  const tbody = tableElement.querySelector("tbody");

  if (!thead || !tbody) return;

  const data = element.data;
  if (!data || data.length === 0) return;

  // Clear existing content
  thead.innerHTML = "";
  tbody.innerHTML = "";

  // Recreate header row (row heights are set by updateTableSizing below)
  if (data.length > 0) {
    const headerRow = document.createElement("tr");
    data[0].forEach((cellText) => {
      // false = not in playback mode
      headerRow.appendChild(createTableHeaderCell(cellText, element, false));
    });
    thead.appendChild(headerRow);

    // Reapply header colors to thead with higher specificity
    if (element.useHeaderBgColor) {
      thead.style.setProperty(
        "background-color",
        element.headerBgColor || "#f8f9fa",
        "important",
      );
    }
    thead.style.setProperty(
      "color",
      element.headerFontColor || "#212529",
      "important",
    );
  }

  // Recreate body rows
  for (let i = 1; i < data.length; i++) {
    const row = document.createElement("tr");
    data[i].forEach((cellText) => {
      // false = not in playback mode
      row.appendChild(createTableBodyCell(cellText, element, false));
    });
    tbody.appendChild(row);
  }

  // Reapply table sizing if needed
  updateTableSizing(tableElement, element);
}

function updateTableStyleLive() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const tableStyleSelect = document.getElementById("table-style");
  if (!tableStyleSelect) return;

  // Update element without pushing state (live update)
  const element = window.selectedElementForUpdate.element;
  element.tableStyle = tableStyleSelect.value;

  // If using transparent styles, disable custom colors
  if (tableStyleSelect.value.includes("transparent")) {
    element.useCustomBg = false;
    element.useCustomFont = false;
    // Update checkboxes if they exist
    const useCustomBgCheckbox = document.getElementById("table-use-custom-bg");
    const useCustomFontCheckbox = document.getElementById(
      "table-use-custom-font",
    );
    if (useCustomBgCheckbox) useCustomBgCheckbox.checked = false;
    if (useCustomFontCheckbox) useCustomFontCheckbox.checked = false;
  }

  // Get the current table element and update its classes
  const tableElement = document.querySelector(`#el-${element.id} table`);
  if (tableElement) {
    updateTableClasses(tableElement, element);
    updateTableColors(tableElement, element);
  }
}

function updateTableSizingLive() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const tableSizingSelect = document.getElementById("table-sizing");
  if (!tableSizingSelect) return;

  // Update element without pushing state (live update)
  window.selectedElementForUpdate.element.cellSizing = tableSizingSelect.value;

  // Get the current table element and update its sizing
  const tableElement = document.querySelector(
    `#el-${window.selectedElementForUpdate.element.id} table`,
  );
  if (tableElement) {
    updateTableSizing(tableElement, window.selectedElementForUpdate.element);
  }
}

function updateTableFontSizeLive() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const headerFontSizeSelect = document.getElementById(
    "table-header-font-size",
  );
  const rowFontSizeSelect = document.getElementById("table-row-font-size");

  // Update element without pushing state (live update)
  const element = window.selectedElementForUpdate.element;
  element.headerFontSize = parseFloat(headerFontSizeSelect?.value) || 2.3;
  element.rowFontSize = parseFloat(rowFontSizeSelect?.value) || 1.7;

  // Get the current table element and update font sizes
  const tableElement = document.querySelector(`#el-${element.id} table`);
  if (tableElement) {
    updateTableFontSizes(tableElement, element);
  }
}

function updateTableFontFamilyLive() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const headerFontFamilySelect = document.getElementById(
    "table-header-font-family",
  );
  const rowFontFamilySelect = document.getElementById("table-row-font-family");

  // Save state for undo functionality
  pushCurrentSlideState();

  // Update element with state push
  const element = window.selectedElementForUpdate.element;
  element.headerFontFamily = headerFontFamilySelect?.value || getDefaultFont();
  element.rowFontFamily = rowFontFamilySelect?.value || getDefaultFont();

  // Get the current table element and update font families
  const tableElement = document.querySelector(`#el-${element.id} table`);
  if (tableElement) {
    updateTableFontFamilies(tableElement, element);
  }
}

function readTableColorControls(element, controls) {
  for (const { control, prop, fallback } of TABLE_COLOR_FIELDS) {
    element[prop] = controls[control]?.value || fallback;
  }
  for (const { control, prop } of TABLE_FLAG_FIELDS) {
    element[prop] = controls[control]?.checked || false;
  }
  element.borderThickness = parseInt(controls.borderThicknessInput?.value) || 1;
}

function updateTableColorsLive() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  // Update element without pushing state (live update)
  const element = window.selectedElementForUpdate.element;
  readTableColorControls(element, getTableColorControls());

  // Get the current table element and update colors
  const tableElement = document.querySelector(`#el-${element.id} table`);
  if (tableElement) {
    updateTableColors(tableElement, element);
  }
}

function updateTableFontSizes(tableElement, element) {
  // Update header font sizes
  const headerCells = tableElement.querySelectorAll("thead th");
  headerCells.forEach((th) => {
    th.style.fontSize = `${element.headerFontSize || 2.3}rem`;
  });

  // Update row font sizes
  const bodyCells = tableElement.querySelectorAll("tbody td");
  bodyCells.forEach((td) => {
    td.style.fontSize = `${element.rowFontSize || 1.7}rem`;
  });
}

function updateTableFontFamilies(tableElement, element) {
  // Update header font families
  const headerCells = tableElement.querySelectorAll("thead th");
  headerCells.forEach((th) => {
    th.style.fontFamily = withEmojiFallback(
      `'${element.headerFontFamily || getDefaultFont()}'`,
    );
  });

  // Update row font families
  const bodyCells = tableElement.querySelectorAll("tbody td");
  bodyCells.forEach((td) => {
    td.style.fontFamily = withEmojiFallback(
      `'${element.rowFontFamily || getDefaultFont()}'`,
    );
  });
}

function updateTableClasses(tableElement, element) {
  // Build Bootstrap table classes
  let tableClass = element.tableStyle || "table";
  if (element.striped) tableClass += " table-striped";
  if (element.bordered) tableClass += " table-bordered";

  // Add custom color classes if enabled
  if (element.useCustomBg) tableClass += " table-custom-bg";
  if (element.useCustomFont) tableClass += " table-custom-color";
  if (element.useCustomStripedBg) tableClass += " table-custom-striped-bg";
  if (element.useCustomStripedFont) tableClass += " table-custom-striped-color";

  tableElement.className = tableClass;
}

function updateTableColors(tableElement, element) {
  // Set background color conditionally using Bootstrap table variables
  if (element.useBgColor) {
    tableElement.style.setProperty(
      "--bs-table-bg",
      element.tableBgColor || "#ffffff",
    );
  } else {
    tableElement.style.setProperty("--bs-table-bg", "transparent");
  }

  // Set font color using Bootstrap table variables
  tableElement.style.setProperty(
    "--bs-table-color",
    element.fontColor || "#212529",
  );

  // Set header colors with higher specificity to override table defaults
  const thead = tableElement.querySelector("thead");
  if (thead) {
    if (element.useHeaderBgColor) {
      thead.style.setProperty(
        "background-color",
        element.headerBgColor || "#f8f9fa",
        "important",
      );
    } else {
      thead.style.removeProperty("background-color");
    }
    thead.style.setProperty(
      "color",
      element.headerFontColor || "#212529",
      "important",
    );

    // Also apply to all th elements within thead for maximum specificity
    const headerCells = thead.querySelectorAll("th");
    headerCells.forEach((th) => {
      if (element.useHeaderBgColor) {
        th.style.setProperty(
          "background-color",
          element.headerBgColor || "#f8f9fa",
          "important",
        );
      } else {
        th.style.removeProperty("background-color");
      }
      th.style.setProperty(
        "color",
        element.headerFontColor || "#212529",
        "important",
      );
    });
  }

  // Set striped colors if striped is enabled
  if (element.striped) {
    tableElement.style.setProperty(
      "--bs-table-striped-bg",
      element.stripedColor || "#f8f9fa",
    );
    tableElement.style.setProperty(
      "--bs-table-striped-color",
      element.stripedFontColor || "#212529",
    );
  }

  // Set border colors if bordered is enabled
  if (element.bordered) {
    tableElement.style.setProperty(
      "--bs-table-border-color",
      element.borderColor || "#dee2e6",
    );
    tableElement.style.setProperty(
      "--bs-border-width",
      `${element.borderThickness || 1}px`,
    );
  } else {
    tableElement.style.setProperty("--bs-table-border-color", "transparent");
    tableElement.style.setProperty("--bs-border-width", "1px"); // Reset to default
  }

  // Update table classes to apply/remove custom color classes
  updateTableClasses(tableElement, element);
}

/**
 * Apply the table's height and row heights for its cell sizing mode.
 *
 * "even": the table fills the element; the header row stays as tall as its
 * content and the body rows share the remaining height. The header row gets
 * `height: 1px` (a row never shrinks below its content, so this means "content
 * height") and the body rows get no height at all. This is the only setup that
 * measured identically in Chrome and Firefox:
 *   - percentage row heights (the old `100/n %` on every row) made Firefox
 *     give the header the same height as the body rows, while Chrome ignored
 *     the header's percentage, so the editor (Chrome) and screens (Firefox)
 *     differed;
 *   - no heights on the body rows grows a row with more text even when equal
 *     rows would fit, so the body rows get explicit heights (fitEvenRows);
 *   - no heights at all lets Firefox grow the header too.
 */
function updateTableSizing(tableElement, element) {
  const even = element.cellSizing === "even";
  tableElement.style.height = even ? "100%" : "auto";
  tableElement.querySelectorAll("thead tr").forEach((row) => {
    row.style.height = even ? "1px" : "";
  });
  tableElement.querySelectorAll("tbody tr").forEach((row) => {
    row.style.height = "";
  });
  fitEvenRows(tableElement);
}

/**
 * "even": give the body rows equal shares of the height the header leaves. A
 * row whose text needs more than its share gets exactly its content height and
 * the other rows share what is left, so no row gets whitespace beyond the
 * equal share.
 *
 * The heights are set in px, not left to the browser: with auto (or percentage)
 * row heights Chrome and Firefox spread the spare height differently — Firefox
 * gave most of it to the row with the most text, and with percentages it also
 * overflowed the element. With explicit px heights that add up to the table
 * height, both browsers lay the rows out the same.
 *
 * Content heights are measured with the table at `height: auto` (rows at their
 * natural height). Measuring uses getBoundingClientRect so subpixel heights
 * aren't rounded, and `scale` converts back to CSS px when the slide is scaled
 * with a transform.
 */
function fitEvenRows(table) {
  const rows = [...(table.tBodies[0]?.rows ?? [])];
  if (table.style.height !== "100%" || !rows.length) return; // not in even mode or no rows to size

  const heightOf = (el) => el.getBoundingClientRect().height;
  for (const row of rows) row.style.height = "";
  table.style.height = "auto";
  const contentHeights = rows.map(heightOf);
  // Header plus (collapsed) borders: everything that isn't body row content.
  const fixedHeight =
    heightOf(table) - contentHeights.reduce((sum, h) => sum + h, 0);
  table.style.height = "100%";
  const tableHeight = heightOf(table);
  if (!tableHeight) return; // not laid out yet; the ResizeObserver reruns it

  const scale = table.offsetHeight / tableHeight || 1;
  const heights = [...contentHeights];
  let space = tableHeight - fixedHeight;
  let open = rows.map((_, i) => i);
  while (open.length) {
    const share = space / open.length;
    const tall = open.filter((i) => contentHeights[i] > share);
    if (!tall.length) {
      for (const i of open) heights[i] = share;
      break;
    }
    for (const i of tall) space -= contentHeights[i];
    open = open.filter((i) => contentHeights[i] <= share);
  }
  rows.forEach((row, i) => {
    row.style.height = `${heights[i] * scale}px`;
  });
}

/**
 * Put a cell into edit mode as plain-text editable. With "plaintext-only" the
 * browser itself inserts a real "\n" on Enter (Chrome and Firefox alike, with
 * the native undo history intact) and pastes formatted text as plain text, so
 * cells never collect <br>/<div>/<span> markup. Firefox only supports it from
 * version 136; older browsers throw on the unknown value, so fall back to
 * "true" there — readCellText still turns their markup into "\n".
 */
function makeCellEditable(cell) {
  try {
    cell.contentEditable = "plaintext-only";
  } catch {
    cell.contentEditable = "true";
  }
}

function setupTableCellEditMode(cell, element, isInteractivePlayback) {
  // Only enable edit mode in edit mode, not during playback
  if (isInteractivePlayback || queryParams.mode === "playback") {
    cell.contentEditable = "false";
    return;
  }

  // Initially not editable (draggable mode)
  cell.contentEditable = "false";

  // Store if we're in edit mode
  let isInEditMode = false;

  // Helper function to clear all edit mode indicators in the table
  const clearAllTableCellIndicators = () => {
    const table = cell.closest("table");
    if (table) {
      const allCells = table.querySelectorAll("th, td");
      allCells.forEach((otherCell) => {
        otherCell.style.outline = "";

        otherCell.contentEditable = "false";
      });
    }
  };

  // Double-click to enter edit mode
  cell.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    if (!isInEditMode) {
      pushCurrentSlideState();

      // Clear all other cell indicators first
      clearAllTableCellIndicators();

      // Set this cell to edit mode
      makeCellEditable(cell);
      cell.focus();
      isInEditMode = true;

      // Add visual indicator for edit mode
      cell.style.outline = "2px solid #007bff";
    }
  });

  // Mouse down during edit mode should not propagate to prevent dragging
  cell.addEventListener("mousedown", (e) => {
    if (isInEditMode && cell.isContentEditable) {
      e.stopPropagation();
    }
  });

  // Click handler to keep focus when clicking inside the active cell
  cell.addEventListener("click", (e) => {
    if (isInEditMode && cell.isContentEditable) {
      e.stopPropagation();
      // Ensure the cell stays focused when clicking inside it
      if (document.activeElement !== cell) {
        cell.focus();
      }
    }
  });

  // Blur to exit edit mode
  cell.addEventListener("blur", () => {
    setTimeout(() => {
      // Check if no other table cell is now focused
      const focusedCell = document.activeElement;
      const isFocusedCellInSameTable =
        focusedCell &&
        focusedCell.closest("table") === cell.closest("table") &&
        (focusedCell.tagName === "TH" || focusedCell.tagName === "TD");

      // Also check if the focus is still within this specific cell
      const isFocusStillInThisCell =
        focusedCell === cell || cell.contains(focusedCell);

      if (!isFocusedCellInSameTable && !isFocusStillInThisCell) {
        cell.contentEditable = "false";
        isInEditMode = false;

        // Remove visual indicators
        cell.style.outline = "";

        // Update the data
        updateCellData(element, cell);
      }
    }, 0);
  });
}

// Simple old-name → new-name renames applied by migrateTablePropertyRenames.
// Each entry copies el[from] → el[to] when "from" exists and "to" is absent.
// deleteFrom: true additionally removes the old key after copying.
const TABLE_PROPERTY_RENAMES = [
  { from: "customBgColor", to: "tableBgColor" },
  { from: "backgroundColor", to: "tableBgColor", deleteFrom: true }, // Remove to prevent element container background conflicts
  { from: "customFontColor", to: "fontColor" },
  { from: "customStripedBgColor", to: "stripedColor" },
  { from: "customStripedFontColor", to: "stripedFontColor" },
  { from: "customBorderColor", to: "borderColor" },
  { from: "customBorderThickness", to: "borderThickness" },
];

/**
 * Apply data-driven property renames: copy el[from] → el[to] when the old
 * name is present and the new name is absent, then optionally delete the old key.
 */
function migrateTablePropertyRenames(el) {
  for (const { from, to, deleteFrom } of TABLE_PROPERTY_RENAMES) {
    if (el[from] !== undefined && el[to] === undefined) {
      el[to] = el[from];
      if (deleteFrom) delete el[from];
    }
  }
}

/**
 * Backfill properties that are missing entirely so older saved tables render
 * with sensible defaults.
 */
function migrateTablePropertyDefaults(el) {
  // useBgColor: migrate from legacy useCustomBg, or default to true
  if (el.useBgColor === undefined) {
    el.useBgColor = el.useCustomBg !== undefined ? el.useCustomBg : true; // Default to enabled for existing tables
  }

  // Header defaults
  if (el.useHeaderBgColor === undefined) {
    el.useHeaderBgColor = true; // Default to enabled for existing tables
  }
  if (el.headerBgColor === undefined) {
    el.headerBgColor = "#f8f9fa"; // Default header background color
  }
  if (el.headerFontColor === undefined) {
    el.headerFontColor = "#212529"; // Default header font color
  }
}

/**
 * Backfill/rename legacy table properties so older saved tables render with the
 * current property names and sensible defaults.
 */
function migrateTableProperties(el) {
  migrateTablePropertyDefaults(el);
  migrateTablePropertyRenames(el);
}

/**
 * Apply the table's class list, Bootstrap CSS variables (border/background/font/
 * striped colors), width, and height sizing based on the element settings.
 */
function applyTableStyles(table, el) {
  // Build base table classes - remove Bootstrap style dependencies
  let tableClass = "table";
  if (el.striped) tableClass += " table-striped";
  if (el.bordered) tableClass += " table-bordered";

  // Set border styling using Bootstrap table variables
  if (el.bordered) {
    table.style.setProperty(
      "--bs-table-border-color",
      el.borderColor || "#dee2e6",
    );
    table.style.setProperty(
      "--bs-border-width",
      `${el.borderThickness || 1}px`,
    );
  } else {
    table.style.setProperty("--bs-table-border-color", "transparent");
    table.style.setProperty("--bs-border-width", "1px"); // Reset to default
  }

  // Set background color conditionally
  if (el.useBgColor) {
    table.style.setProperty("--bs-table-bg", el.tableBgColor || "#ffffff");
  } else {
    table.style.setProperty("--bs-table-bg", "transparent");
  }

  // Set font color using Bootstrap table variables
  table.style.setProperty("--bs-table-color", el.fontColor || "#212529");

  // Set striped colors if striped is enabled
  if (el.striped) {
    table.style.setProperty(
      "--bs-table-striped-bg",
      el.stripedColor || "#f8f9fa",
    );
    table.style.setProperty(
      "--bs-table-striped-color",
      el.stripedFontColor || "#212529",
    );
  }

  table.className = tableClass;
  table.style.width = "100%";

  // Apply sizing based on element settings
  if (el.cellSizing === "even") {
    table.style.height = "100%";
  } else {
    table.style.height = "auto";
  }
}

/**
 * Build the thead/tbody from the element's data (generating defaults if absent),
 * styling the header and distributing row heights for "even" cell sizing, and
 * append them to the table.
 */
function appendTableSections(table, el, isInteractivePlayback) {
  const thead = document.createElement("thead");
  const tbody = document.createElement("tbody");

  // Apply header colors with higher specificity
  if (el.useHeaderBgColor) {
    thead.style.setProperty(
      "background-color",
      el.headerBgColor || "#f8f9fa",
      "important",
    );
  }
  thead.style.setProperty(
    "color",
    el.headerFontColor || "#212529",
    "important",
  );

  const data = el.data || generateTableData(el.rows || 3, el.cols || 3);

  // Create header row (row heights are set by updateTableSizing)
  if (data.length > 0) {
    const headerRow = document.createElement("tr");
    data[0].forEach((cellText) => {
      headerRow.appendChild(
        createTableHeaderCell(cellText, el, isInteractivePlayback),
      );
    });
    thead.appendChild(headerRow);
  }

  // Create body rows
  for (let i = 1; i < data.length; i++) {
    const row = document.createElement("tr");
    data[i].forEach((cellText) => {
      row.appendChild(createTableBodyCell(cellText, el, isInteractivePlayback));
    });
    tbody.appendChild(row);
  }

  table.appendChild(thead);
  table.appendChild(tbody);
}

export function _renderTable(el, container, isInteractivePlayback) {
  const table = document.createElement("table");

  migrateTableProperties(el);
  applyTableStyles(table, el);
  appendTableSections(table, el, isInteractivePlayback);
  updateTableSizing(table, el);

  container.appendChild(table);

  // fitEvenRows needs layout: rerun it once the table is shown, on resize, and
  // once web fonts have loaded (they change how much space the text needs
  // without resizing the table).
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => fitEvenRows(table));
    observer.observe(table);
    if (table.tHead) observer.observe(table.tHead);
  }
  document.fonts?.ready.then(() => fitEvenRows(table));
}

function updateCellData(element, cell) {
  // Find the cell's position and update the data array
  const table = cell.closest("table");
  const row = cell.closest("tr");
  const rowIndex = Array.from(table.querySelectorAll("tr")).indexOf(row);
  const cellIndex = Array.from(row.children).indexOf(cell);

  if (
    element.data &&
    element.data[rowIndex] &&
    element.data[rowIndex][cellIndex] !== undefined
  ) {
    // Save previous state for undo functionality
    pushCurrentSlideState();
    const text = readCellText(cell);
    element.data[rowIndex][cellIndex] = text;
    // Re-render the cell from the saved text so the editor shows exactly what
    // the screens will (and the browser's <br>/<div> markup is cleared out).
    cell.textContent = text;
    fitEvenRows(table);
  }
}

/** Populate the rows/cols inputs and the table style/sizing dropdowns. */
function setTableDimensionAndStyleInputs(element) {
  // Set rows and cols inputs
  const rowsInput = document.getElementById("table-rows");
  const colsInput = document.getElementById("table-cols");

  if (rowsInput) rowsInput.value = element.rows || 3;
  if (colsInput) colsInput.value = element.cols || 3;

  // Set table style dropdown
  const tableStyleSelect = document.getElementById("table-style");
  if (tableStyleSelect) {
    tableStyleSelect.value = element.tableStyle || "table";
  }

  // Set table sizing dropdown
  const tableSizingSelect = document.getElementById("table-sizing");
  if (tableSizingSelect) {
    tableSizingSelect.value = element.cellSizing || "auto";
  }
}

/** Populate the header/row font size and font family selects. */
function setTableFontInputs(element) {
  // Set font size selects
  const headerFontSizeSelect = document.getElementById(
    "table-header-font-size",
  );
  const rowFontSizeSelect = document.getElementById("table-row-font-size");

  if (headerFontSizeSelect)
    headerFontSizeSelect.value = element.headerFontSize || 2.3;
  if (rowFontSizeSelect) rowFontSizeSelect.value = element.rowFontSize || 1.7;

  // Set font family selects
  const headerFontFamilySelect = document.getElementById(
    "table-header-font-family",
  );
  const rowFontFamilySelect = document.getElementById("table-row-font-family");

  if (headerFontFamilySelect)
    headerFontFamilySelect.value = element.headerFontFamily || getDefaultFont();
  if (rowFontFamilySelect)
    rowFontFamilySelect.value = element.rowFontFamily || getDefaultFont();
}

/** Set the striped/bordered checkboxes (defaulting to checked when unset). */
function setTableCheckboxInputs(element) {
  const stripedCheckbox = document.getElementById("table-striped");
  const borderedCheckbox = document.getElementById("table-bordered");

  if (stripedCheckbox)
    stripedCheckbox.checked =
      element.striped !== undefined ? element.striped : true;
  if (borderedCheckbox)
    borderedCheckbox.checked =
      element.bordered !== undefined ? element.bordered : true;
}

/** Populate the table/header/striped/border color inputs and their toggles. */
// Reflect a stored flag onto its checkbox, defaulting to checked when the
// element has never had the flag set (undefined).
function setCheckboxDefaultingTrue(checkbox, value) {
  if (checkbox) checkbox.checked = value !== undefined ? value : true;
}

function setTableColorInputs(element) {
  const controls = getTableColorControls();

  for (const { control, prop, fallback } of TABLE_COLOR_FIELDS) {
    const input = controls[control];
    if (input) input.value = element[prop] || fallback;
  }

  setCheckboxDefaultingTrue(controls.useBgColorCheckbox, element.useBgColor);
  setCheckboxDefaultingTrue(
    controls.useHeaderBgColorCheckbox,
    element.useHeaderBgColor,
  );

  if (controls.borderThicknessInput)
    controls.borderThicknessInput.value = element.borderThickness || 1;
}

export function setupTableToolbar() {
  if (
    !window.selectedElementForUpdate ||
    window.selectedElementForUpdate.element.type !== "table"
  ) {
    return;
  }

  const element = window.selectedElementForUpdate.element;

  setTableDimensionAndStyleInputs(element);
  setTableFontInputs(element);
  setTableCheckboxInputs(element);
  setTableColorInputs(element);

  // Keep styling panels in sync with the live element data
  renderTableStylingPanels();
  updateTableGridSelectorState();
}

/**
 * Populates the font family dropdowns with available fonts.
 */
function populateTableFontDropdowns() {
  const headerFontFamilySelect = document.getElementById(
    "table-header-font-family",
  );
  const rowFontFamilySelect = document.getElementById("table-row-font-family");

  // Clear existing options for both dropdowns
  if (headerFontFamilySelect) headerFontFamilySelect.innerHTML = "";
  if (rowFontFamilySelect) rowFontFamilySelect.innerHTML = "";

  // Add default system fonts
  const defaultFonts = getDefaultFonts();
  defaultFonts.forEach((fontName) => {
    // Add to header font dropdown
    if (headerFontFamilySelect) {
      const option = document.createElement("option");
      option.value = fontName;
      option.textContent = fontName;
      option.style.fontFamily = fontName;
      headerFontFamilySelect.appendChild(option);
    }

    // Add to row font dropdown
    if (rowFontFamilySelect) {
      const option = document.createElement("option");
      option.value = fontName;
      option.textContent = fontName;
      option.style.fontFamily = fontName;
      rowFontFamilySelect.appendChild(option);
    }
  });

  // Add fetched custom fonts
  const activeSlide =
    store.currentSlideIndex > -1 ? store.slides[store.currentSlideIndex] : null;
  const availableFonts = getAvailableFonts({ slide: activeSlide });
  availableFonts.forEach((font) => {
    if (font.name) {
      // Add to header font dropdown
      if (headerFontFamilySelect) {
        const option = document.createElement("option");
        option.value = font.family;
        option.textContent = getFontDisplayLabel(font) || font.name;
        option.style.fontFamily = `'${font.family}'`;
        headerFontFamilySelect.appendChild(option);
      }

      // Add to row font dropdown
      if (rowFontFamilySelect) {
        const option = document.createElement("option");
        option.value = font.family;
        option.textContent = getFontDisplayLabel(font) || font.name;
        option.style.fontFamily = `'${font.family}'`;
        rowFontFamilySelect.appendChild(option);
      }
    }
  });
}

const TABLE_GRID_ROWS = 8;
const TABLE_GRID_COLS = 8;

function initTableGridSelector() {
  const container = document.getElementById("table-grid-selector");
  if (!container || container.dataset.osInitialized === "1") return;
  container.dataset.osInitialized = "1";
  container.innerHTML = "";
  container.style.gridTemplateColumns = `repeat(${TABLE_GRID_COLS}, 1fr)`;

  for (let r = 0; r < TABLE_GRID_ROWS; r++) {
    for (let c = 0; c < TABLE_GRID_COLS; c++) {
      const cell = document.createElement("div");
      cell.className = "table-grid-cell";
      cell.dataset.row = String(r + 1);
      cell.dataset.col = String(c + 1);
      cell.addEventListener("mouseenter", () => {
        highlightGridCells(r + 1, c + 1);
        updateGridLabel(r + 1, c + 1);
      });
      cell.addEventListener("click", () => {
        applyTableGridSize(r + 1, c + 1);
      });
      container.appendChild(cell);
    }
  }

  container.addEventListener("mouseleave", () => {
    updateTableGridSelectorState();
  });

  updateTableGridSelectorState();
}

function highlightGridCells(rows, cols) {
  const container = document.getElementById("table-grid-selector");
  if (!container) return;
  container.querySelectorAll(".table-grid-cell").forEach((cell) => {
    const r = parseInt(cell.dataset.row, 10);
    const c = parseInt(cell.dataset.col, 10);
    cell.classList.toggle("active", r <= rows && c <= cols);
  });
}

function updateGridLabel(rows, cols) {
  const label = document.getElementById("table-grid-label");
  if (label) label.textContent = `${rows} × ${cols}`;
}

function updateTableGridSelectorState() {
  const rowsInput = document.getElementById("table-rows");
  const colsInput = document.getElementById("table-cols");
  const rows = parseInt(rowsInput?.value || "3", 10);
  const cols = parseInt(colsInput?.value || "3", 10);
  highlightGridCells(rows, cols);
  updateGridLabel(rows, cols);
}

function applyTableGridSize(rows, cols) {
  const rowsInput = document.getElementById("table-rows");
  const colsInput = document.getElementById("table-cols");
  if (!rowsInput || !colsInput) return;
  pushCurrentSlideState();
  rowsInput.value = String(rows);
  colsInput.value = String(cols);
  rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
  colsInput.dispatchEvent(new Event("input", { bubbles: true }));
  updateTableGridSelectorState();
}

function createTableColorRow(titleText, colorInputId, currentColor) {
  const row = document.createElement("div");
  row.className = "d-flex align-items-center gap-2 justify-content-between";

  const label = document.createElement("span");
  label.className = "small text-muted flex-shrink-0";
  label.style.minWidth = "5rem";
  label.textContent = titleText;

  const swatchWrapper = document.createElement("div");
  swatchWrapper.className = "d-flex align-items-center justify-content-between";
  swatchWrapper.style.minWidth = "5.3rem";

  const swatch = document.createElement("div");
  swatch.style.width = "1.5rem";
  swatch.style.height = "1.5rem";
  swatch.style.backgroundColor = currentColor;
  swatch.style.border = "1px solid #dee2e6";
  swatch.style.borderRadius = "3px";
  swatch.style.cursor = "pointer";
  swatch.style.flexShrink = "0";

  const colorText = document.createElement("span");
  colorText.className = "small text-muted";
  colorText.textContent = currentColor.toUpperCase();

  swatch.addEventListener("click", () => {
    showColorPalette(
      swatch,
      (selectedColor) => {
        if (selectedColor) {
          pushCurrentSlideState();
          document.getElementById(colorInputId).value = selectedColor;
          swatch.style.backgroundColor = selectedColor;
          colorText.textContent = selectedColor.toUpperCase();
          updateTableColorsLive();
        }
      },
      { zIndex: 10001 },
    );
  });

  swatchWrapper.appendChild(swatch);
  swatchWrapper.appendChild(colorText);

  row.appendChild(label);
  row.appendChild(swatchWrapper);
  return row;
}

function createTableCheckboxRow(titleText, checkboxId) {
  const row = document.createElement("div");
  row.className = "d-flex align-items-center gap-2";

  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.className = "form-check-input";
  cb.id = "panel-" + checkboxId;
  cb.checked = document.getElementById(checkboxId)?.checked || false;

  const lbl = document.createElement("label");
  lbl.className = "form-check-label small";
  lbl.setAttribute("for", "panel-" + checkboxId);
  lbl.textContent = titleText;

  cb.addEventListener("change", () => {
    pushCurrentSlideState();
    const hidden = document.getElementById(checkboxId);
    if (hidden) hidden.checked = cb.checked;
    updateTableColorsLive();
  });

  row.appendChild(cb);
  row.appendChild(lbl);
  return row;
}

function renderTableHeaderStylingPanel() {
  const panel = document.getElementById("table-header-styling-panel");
  if (!panel) return;
  panel.innerHTML = "";
  panel.className = "w-100 d-flex flex-column gap-1";

  panel.appendChild(
    createTableCheckboxRow(gettext("Background"), "table-use-header-bg-color"),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Bg color"),
      "table-header-bg-color",
      document.getElementById("table-header-bg-color")?.value || "#f8f9fa",
    ),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Font color"),
      "table-header-font-color",
      document.getElementById("table-header-font-color")?.value || "#212529",
    ),
  );
}

function renderTableRowStylingPanel() {
  const panel = document.getElementById("table-row-styling-panel");
  if (!panel) return;
  panel.innerHTML = "";
  panel.className = "w-100 d-flex flex-column gap-1";

  panel.appendChild(
    createTableCheckboxRow(gettext("Background"), "table-use-bg-color"),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Bg color"),
      "table-bg-color",
      document.getElementById("table-bg-color")?.value || "#ffffff",
    ),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Font color"),
      "table-font-color",
      document.getElementById("table-font-color")?.value || "#000000",
    ),
  );

  panel.appendChild(
    createTableCheckboxRow(gettext("Striped rows"), "table-striped"),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Striped bg"),
      "table-striped-bg-color",
      document.getElementById("table-striped-bg-color")?.value || "#f8f9fa",
    ),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Striped font"),
      "table-striped-font-color",
      document.getElementById("table-striped-font-color")?.value || "#000000",
    ),
  );
}

function renderTableBorderStylingPanel() {
  const panel = document.getElementById("table-border-styling-panel");
  if (!panel) return;
  panel.innerHTML = "";
  panel.className = "w-100 d-flex flex-column gap-1";

  panel.appendChild(
    createTableCheckboxRow(gettext("Bordered"), "table-bordered"),
  );
  panel.appendChild(
    createTableColorRow(
      gettext("Color"),
      "table-border-color",
      document.getElementById("table-border-color")?.value || "#dee2e6",
    ),
  );

  const thicknessRow = document.createElement("div");
  thicknessRow.className = "d-flex align-items-center gap-2";
  const thicknessLbl = document.createElement("span");
  thicknessLbl.className = "small text-muted flex-shrink-0";
  thicknessLbl.style.minWidth = "5rem";
  thicknessLbl.textContent = gettext("Thickness");
  const thicknessInput = document.createElement("input");
  thicknessInput.type = "number";
  thicknessInput.min = "1";
  thicknessInput.max = "5";
  thicknessInput.className = "form-control form-control-sm";
  thicknessInput.style.width = "4rem";
  thicknessInput.value =
    document.getElementById("table-border-thickness")?.value || 1;
  thicknessInput.addEventListener("input", () => {
    const hidden = document.getElementById("table-border-thickness");
    if (hidden) {
      hidden.value = thicknessInput.value;
      updateTableColorsLive();
    }
  });
  thicknessRow.appendChild(thicknessLbl);
  thicknessRow.appendChild(thicknessInput);
  panel.appendChild(thicknessRow);
}

function renderTableStylingPanels() {
  renderTableHeaderStylingPanel();
  renderTableRowStylingPanel();
  renderTableBorderStylingPanel();
}
