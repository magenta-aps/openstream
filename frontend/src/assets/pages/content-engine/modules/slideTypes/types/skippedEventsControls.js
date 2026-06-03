// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * skippedEventsControls.js
 * Shared "skipped events" form controls (skip by title and by
 * organizer) used by booking-display slide types such as
 * WinKAS and KMD Foreningsportalen.
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import { escapeHTML, SKIP_SEPARATOR } from "../../../../../utils/utils.js";

/**
 * Create the skipped-events form helpers. The parse functions control how
 * the hidden input values are split into individual items (e.g.
 * splitSkipValues vs splitSkipValuesStrict).
 */
export function createSkippedEventsControls({
  parseTitleValues,
  parseBookedByValues,
}) {
  // Render both skipped-events lists (by title and by organizer) from their hidden inputs
  function renderList() {
    const titleHidden = document.getElementById("skipped-events-title-input");
    const titleList = document.getElementById("skipped-events-title-list");
    const bookedByHidden = document.getElementById(
      "skipped-events-booked-by-input",
    );
    const bookedByList = document.getElementById(
      "skipped-events-booked-by-list",
    );
    if (!titleHidden || !titleList || !bookedByHidden || !bookedByList) return;

    [
      [titleList, titleHidden, parseTitleValues],
      [bookedByList, bookedByHidden, parseBookedByValues],
    ].forEach(([list, hidden, parse]) => {
      const items = parse(hidden.value);
      list.innerHTML = items
        .map(
          (item) => `
            <div class="d-flex align-items-center mb-1 skipped-event-item" data-value="${escapeHTML(item)}">
              <span class="badge bg-secondary py-2">${escapeHTML(item)}</span>
              <button type="button" class="btn btn-sm btn-outline-danger remove-skipped-event" aria-label="Remove">&minus;</button>
            </div>
          `,
        )
        .join("");
    });
  }

  // Make sure the skipped-events inputs exist, creating them if necessary,
  // and populate them with the given values
  function ensureInput(titleValue, bookedByValue) {
    const container = document.getElementById("skipped-events-container");
    const existingTitleHidden = document.getElementById(
      "skipped-events-title-input",
    );
    const existingBookedByHidden = document.getElementById(
      "skipped-events-booked-by-input",
    );

    if (existingTitleHidden && existingBookedByHidden) {
      existingTitleHidden.value = titleValue || "";
      existingBookedByHidden.value = bookedByValue || "";
      renderList();
      return;
    }

    if (!container) return;

    container.innerHTML = `
      <div class="col-12">
        <label class="form-label" for="skipped-events-title-input-field">${gettext("Skipped Events")}</label>
      </div>

      <!-- skipped by "title" -->
      <div class="col-6 border-end border-gray">
        <div class="d-flex gap-2 mb-2">
          <input type="text" class="form-control" id="skipped-events-title-input-field" placeholder="${gettext("Add event title, press + to add")}">
          <button type="button" id="add-skipped-event-title-btn" class="btn btn-primary">+</button>
        </div>
        <div class="mb-2 bg-secondary-accent p-2 rounded text-black">${gettext("Events with these exact titles will be hidden from the display.")}</div>

        <div id="skipped-events-title-list" class="d-flex gap-2 flex-wrap"></div>
        <input type="hidden" id="skipped-events-title-input" value="${escapeHTML(titleValue || "")}">
      </div>

      <!-- skipped by "booked-by" -->
      <div class="col-6">
        <div class="d-flex gap-2 mb-2">
          <input type="text" class="form-control" id="skipped-events-booked-by-input-field" placeholder="${gettext("Add event organizer, press + to add")}">
          <button type="button" id="add-skipped-event-booked-by-btn" class="btn btn-primary">+</button>
        </div>
        <div class="mb-2 bg-secondary-accent p-2 rounded text-black">${gettext("Events with these exact organizers will be hidden from the display.")}</div>

        <div id="skipped-events-booked-by-list" class="d-flex gap-2 flex-wrap"></div>
        <input type="hidden" id="skipped-events-booked-by-input" value="${escapeHTML(bookedByValue || "")}">
      </div>
    `;

    renderList();
  }

  // Wire up the add/remove interactions for both skipped-events lists
  function setupListeners(signal) {
    const elements = {
      addTitleBtn: document.getElementById("add-skipped-event-title-btn"),
      addBookedByBtn: document.getElementById(
        "add-skipped-event-booked-by-btn",
      ),
      skippedTitleField: document.getElementById("skipped-events-title-input"),
      skippedBookedByField: document.getElementById(
        "skipped-events-booked-by-input",
      ),
      skippedTitleTextField: document.getElementById(
        "skipped-events-title-input-field",
      ),
      skippedBookedByTextField: document.getElementById(
        "skipped-events-booked-by-input-field",
      ),
      skippedTitleList: document.getElementById("skipped-events-title-list"),
      skippedBookedByList: document.getElementById(
        "skipped-events-booked-by-list",
      ),
    };

    if (
      !elements.addTitleBtn ||
      !elements.addBookedByBtn ||
      !elements.skippedTitleTextField ||
      !elements.skippedBookedByTextField ||
      !elements.skippedTitleField ||
      !elements.skippedBookedByField
    )
      return;

    const addHandler = (textField, field, parse) => {
      const val = textField.value.trim();
      if (!val) return;

      const items = parse(field.value);
      if (!items.includes(val)) {
        items.push(val);
        field.value = items.join(SKIP_SEPARATOR);
        textField.value = "";
        renderList();
      }
    };

    [
      [
        elements.skippedTitleTextField,
        elements.skippedTitleField,
        elements.addTitleBtn,
        parseTitleValues,
      ],
      [
        elements.skippedBookedByTextField,
        elements.skippedBookedByField,
        elements.addBookedByBtn,
        parseBookedByValues,
      ],
    ].forEach(([textField, field, addBtn, parse]) => {
      addBtn.addEventListener(
        "click",
        () => addHandler(textField, field, parse),
        { signal },
      );
      textField.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addHandler(textField, field, parse);
          }
        },
        { signal },
      );
    });

    [
      [elements.skippedTitleList, elements.skippedTitleField, parseTitleValues],
      [
        elements.skippedBookedByList,
        elements.skippedBookedByField,
        parseBookedByValues,
      ],
    ].forEach(([list, field, parse]) => {
      if (!list) return;
      list.addEventListener(
        "click",
        (e) => {
          if (!e.target.classList.contains("remove-skipped-event")) return;

          const item = e.target.closest(".skipped-event-item");
          if (!item) return;

          const items = parse(field.value).filter(
            (i) => i !== item.dataset.value,
          );
          field.value = items.join(SKIP_SEPARATOR);
          renderList();
        },
        { signal },
      );
    });

    renderList();
  }

  return { renderList, ensureInput, setupListeners };
}
