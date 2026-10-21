/**
 * Opening hours in the editor (WAYFINDING_SPEC.md §5.4): building hours, the
 * hours of each place, and the exceptions manager. Exceptions are saved
 * straight away through their own API (they don't affect routes and are
 * often maintained separately from the map), so they are not part of undo
 * or the editor's Save.
 */
import { gettext } from "../../utils/locales.js";
import { showToast } from "../../utils/utils.js";
import { DAYS, toMinutes } from "../../utils/wayfinding/hours.js";
import {
  createException,
  deleteException,
  loadExceptions,
  updateException,
} from "./api.js";
import { openDialog } from "./dialog.js";
import { addMenu } from "./menus.js";
import { addPlacesTableAction, addPlacesTableColumn } from "./objects.js";
import { addPoiSection } from "./places.js";
import { edit, mapById, notify, state } from "./state.js";
import { registerModule } from "./toolRegistry.js";
import {
  button,
  checkbox,
  element,
  field,
  icon,
  selectInput,
  textInput,
} from "./ui.js";

const MAX_INTERVALS = 4;
let exceptions = [];

export const getExceptions = () => exceptions;

const dayName = (index) =>
  [
    gettext("Monday"),
    gettext("Tuesday"),
    gettext("Wednesday"),
    gettext("Thursday"),
    gettext("Friday"),
    gettext("Saturday"),
    gettext("Sunday"),
  ][index];

export const HOURS_MODES = () => [
  ["building", gettext("Same as building")],
  ["own", gettext("Own hours")],
  ["always_open", gettext("Always open")],
  ["none", gettext("No hours")],
];

/** A full weekly schedule (every day present) from a possibly empty one. */
export function fullWeek(weekly) {
  return Object.fromEntries(
    DAYS.map((day) => [day, (weekly?.[day] || []).map((i) => [...i])]),
  );
}

/** Problems with one day's intervals, mirroring the backend's checks. */
export function intervalProblems(intervals) {
  const spans = [];
  for (const [start, end] of intervals) {
    if (!start || !end) return gettext("Fill in both times.");
    if (start === end)
      return gettext("An interval can't start and end at the same time.");
    const a = toMinutes(start);
    const b = toMinutes(end);
    spans.push([a, b > a ? b : 24 * 60]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i += 1) {
    if (spans[i][0] < spans[i - 1][1]) return gettext("The intervals overlap.");
  }
  return null;
}

function timeInput(value, onChange) {
  const input = element("input", "form-control form-control-sm");
  input.type = "time";
  input.value = value;
  input.addEventListener("change", () => onChange(input.value));
  return input;
}

/**
 * The weekly schedule editor. `get()` returns the current schedule and
 * `set(schedule)` stores a changed one; `refresh()` redraws.
 */
export function weekEditor(container, { get, set, refresh }) {
  const week = fullWeek(get());
  const table = element("div", "wf-week");
  DAYS.forEach((day, index) => {
    const row = element("div", "wf-week-row");
    row.appendChild(element("span", "wf-week-day", dayName(index)));
    const intervals = week[day];
    const closed = checkbox(gettext("Closed"), !intervals.length, (checked) => {
      week[day] = checked ? [] : [["09:00", "17:00"]];
      set(week);
      refresh();
    });
    row.appendChild(closed);
    const list = element("div", "wf-week-intervals");
    intervals.forEach((interval, position) => {
      const item = element("div", "wf-interval");
      item.append(
        timeInput(interval[0], (value) => {
          week[day][position][0] = value;
          set(week);
        }),
        element("span", "", "–"),
        timeInput(interval[1], (value) => {
          week[day][position][1] = value;
          set(week);
        }),
        button(
          "",
          "close",
          () => {
            week[day].splice(position, 1);
            set(week);
            refresh();
          },
          "btn-link p-0",
        ),
      );
      if (toMinutes(interval[1]) <= toMinutes(interval[0])) {
        item.appendChild(
          element(
            "span",
            "small text-muted",
            gettext("until the next morning"),
          ),
        );
      }
      list.appendChild(item);
    });
    if (intervals.length && intervals.length < MAX_INTERVALS) {
      list.appendChild(
        button(
          gettext("Add interval"),
          "add",
          () => {
            const last = week[day][week[day].length - 1];
            week[day].push([last[1], last[1] < "22:00" ? "22:00" : "23:59"]);
            set(week);
            refresh();
          },
          "btn-link btn-sm p-0",
        ),
      );
    }
    const problem = intervalProblems(intervals);
    if (problem) list.appendChild(element("div", "small text-danger", problem));
    row.appendChild(list);
    table.appendChild(row);
  });
  container.appendChild(table);
  container.appendChild(
    button(
      gettext("Copy Monday to all weekdays"),
      "content_copy",
      () => {
        for (const day of ["tue", "wed", "thu", "fri"]) {
          week[day] = week.mon.map((i) => [...i]);
        }
        set(week);
        refresh();
      },
      "btn-outline-secondary mt-2",
    ),
  );
}

// ---------------------------------------------------------------------------
// Building hours
// ---------------------------------------------------------------------------

function timezones() {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["Europe/Copenhagen"];
  }
}

export function openBuildingHours() {
  openDialog({
    id: "wfBuildingHoursModal",
    title: gettext("Building hours"),
    iconName: "schedule",
    render(body, dialog) {
      body.appendChild(
        element(
          "p",
          "text-muted small",
          gettext(
            "The default opening hours of every place that follows the building hours. Closing days and special hours are entered as exceptions.",
          ),
        ),
      );
      weekEditor(body, {
        get: () => state.system.building_hours,
        set: (week) =>
          edit((system) => (system.building_hours = week), {
            merge: "building-hours",
          }),
        refresh: () => dialog.refresh(),
      });
      const zones = timezones();
      if (!zones.includes(state.system.timezone))
        zones.unshift(state.system.timezone);
      body.appendChild(element("hr"));
      body.appendChild(
        field(
          gettext("Timezone"),
          selectInput(
            zones.map((zone) => [zone, zone]),
            state.system.timezone,
            (value) => edit((system) => (system.timezone = value)),
          ),
          gettext(
            "Opening hours are in this timezone, wherever the display's clock is set.",
          ),
        ),
      );
    },
  });
}

// ---------------------------------------------------------------------------
// Exceptions
// ---------------------------------------------------------------------------

async function reloadExceptions() {
  try {
    exceptions = await loadExceptions();
  } catch {
    exceptions = [];
  }
  notify("exceptions");
}

const savedPois = () =>
  state.system.pois.filter((p) => typeof p.id === "number");

const listsPoi = (exception, poi) => exception.pois.includes(poi.id);

/** Exceptions that apply to a place, directly or via the building hours. */
export function exceptionsFor(poi) {
  return exceptions.filter(
    (e) =>
      listsPoi(e, poi) ||
      (e.applies_to_building_hours &&
        (poi.hours_mode || "building") === "building"),
  );
}

const overlaps = (a, b) => a.date_from <= b.date_to && b.date_from <= a.date_to;

function formatDates(exception) {
  const format = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  return exception.date_from === exception.date_to
    ? format(exception.date_from)
    : `${format(exception.date_from)} – ${format(exception.date_to)}`;
}

function describeHours(exception) {
  return exception.intervals.length
    ? exception.intervals.map(([a, b]) => `${a}–${b}`).join(", ")
    : gettext("Closed");
}

function describeTargets(exception) {
  const places = exception.pois.length;
  if (exception.applies_to_building_hours) {
    return places
      ? gettext("Building + %(count)s places").replace("%(count)s", places)
      : gettext("Building hours");
  }
  return gettext("%(count)s places").replace("%(count)s", places);
}

/** The ISO date one year later (29 February becomes 28 February). */
export function nextYear(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year + 1, month - 1, day));
  if (date.getUTCMonth() !== month - 1) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

export function openExceptions() {
  let showPast = false;
  openDialog({
    id: "wfExceptionsModal",
    title: gettext("Opening hour exceptions"),
    iconName: "event_busy",
    size: "modal-xl",
    render(body, dialog) {
      const today = new Date().toISOString().slice(0, 10);
      const toolbar = element("div", "d-flex align-items-center gap-3 mb-3");
      toolbar.appendChild(
        button(
          gettext("New exception"),
          "add",
          () => openExceptionEditor(null, [], dialog),
          "btn-primary",
        ),
      );
      toolbar.appendChild(
        selectInput(
          [
            ["upcoming", gettext("Upcoming")],
            ["past", gettext("Past")],
          ],
          showPast ? "past" : "upcoming",
          (value) => {
            showPast = value === "past";
            dialog.refresh();
          },
        ),
      );
      toolbar.lastChild.style.width = "auto";
      body.appendChild(toolbar);
      const list = exceptions
        .filter((e) => (showPast ? e.date_to < today : e.date_to >= today))
        .sort((a, b) => (a.date_from < b.date_from ? -1 : 1));
      if (!list.length) {
        body.appendChild(element("p", "text-muted", gettext("No exceptions.")));
        return;
      }
      const table = element("table", "table table-sm align-middle");
      const head = element("thead");
      head.innerHTML = "<tr><th></th><th></th><th></th><th></th><th></th></tr>";
      [
        gettext("Dates"),
        gettext("Label"),
        gettext("Hours"),
        gettext("Applies to"),
        "",
      ].forEach(
        (title, index) =>
          (head.querySelectorAll("th")[index].textContent = title),
      );
      table.appendChild(head);
      const rows = element("tbody");
      for (const exception of list) {
        const row = element("tr");
        row.append(
          element("td", "text-nowrap", formatDates(exception)),
          element("td", "", exception.label),
          element("td", "", describeHours(exception)),
          element("td", "", describeTargets(exception)),
        );
        const actions = element("td", "text-end text-nowrap");
        actions.append(
          button("", "edit", () => openExceptionEditor(exception, [], dialog)),
          button("", "content_copy", () =>
            openExceptionEditor(
              {
                ...exception,
                id: null,
                date_from: nextYear(exception.date_from),
                date_to: nextYear(exception.date_to),
              },
              [],
              dialog,
            ),
          ),
          button(
            "",
            "delete",
            async () => {
              if (!window.confirm(gettext("Delete this exception?"))) return;
              try {
                await deleteException(exception.id);
                await reloadExceptions();
                dialog.refresh();
              } catch {
                showToast(
                  gettext("The exception couldn't be deleted."),
                  "Error",
                );
              }
            },
            "btn-outline-danger",
          ),
        );
        actions.children[0].title = gettext("Edit");
        actions.children[1].title = gettext("Duplicate for next year");
        actions.children[2].title = gettext("Delete");
        row.appendChild(actions);
        rows.appendChild(row);
      }
      table.appendChild(rows);
      body.appendChild(table);
    },
  });
}

/**
 * Edit (or create, when `exception` is null or has no id) an exception.
 * `preselected` are POI ids to start with; `parent` is a dialog to refresh
 * afterwards.
 */
export function openExceptionEditor(
  exception,
  preselected = [],
  parent = null,
) {
  const draft = exception
    ? structuredClone(exception)
    : {
        id: null,
        date_from: new Date().toISOString().slice(0, 10),
        date_to: new Date().toISOString().slice(0, 10),
        intervals: [],
        label: "",
        translations: {},
        applies_to_building_hours: preselected.length === 0,
        pois: [...preselected],
      };
  const filters = { text: "", category: "", map: "" };
  const parentId = parent?.element.id;
  // Bootstrap can't show a modal while another is still hiding.
  if (parent) {
    parent.element.addEventListener("hidden.bs.modal", () => show(), {
      once: true,
    });
    parent.hide();
  } else {
    show();
  }

  function show() {
    openDialog({
      id: "wfExceptionEditor",
      title: draft.id ? gettext("Edit exception") : gettext("New exception"),
      iconName: "event_busy",
      size: "modal-xl",
      onHidden: () => {
        if (parentId === "wfExceptionsModal") openExceptions();
      },
      render(body, self) {
        const system = state.system;
        const top = element("div", "row g-3 mb-2");
        const dates = element("div", "col-md-5");
        const from = element("input", "form-control form-control-sm");
        from.type = "date";
        from.value = draft.date_from;
        from.addEventListener("change", () => {
          draft.date_from = from.value;
          if (draft.date_to < draft.date_from) draft.date_to = draft.date_from;
          self.refresh();
        });
        const to = element("input", "form-control form-control-sm");
        to.type = "date";
        to.value = draft.date_to;
        to.addEventListener("change", () => {
          draft.date_to = to.value;
          self.refresh();
        });
        const dateRow = element("div", "d-flex gap-2 align-items-center");
        dateRow.append(from, element("span", "", "–"), to);
        dates.appendChild(field(gettext("Dates"), dateRow));
        const type = element("div", "col-md-7");
        type.appendChild(
          field(
            gettext("Type"),
            selectInput(
              [
                ["closed", gettext("Closed")],
                ["special", gettext("Special hours")],
              ],
              draft.intervals.length ? "special" : "closed",
              (value) => {
                draft.intervals =
                  value === "closed" ? [] : [["10:00", "14:00"]];
                self.refresh();
              },
            ),
          ),
        );
        if (draft.intervals.length) {
          const intervals = element("div", "d-flex gap-2 flex-wrap");
          draft.intervals.forEach((interval, index) => {
            intervals.append(
              timeInput(
                interval[0],
                (value) => (draft.intervals[index][0] = value),
              ),
              element("span", "", "–"),
              timeInput(
                interval[1],
                (value) => (draft.intervals[index][1] = value),
              ),
            );
          });
          type.appendChild(intervals);
        }
        top.append(dates, type);
        body.appendChild(top);

        const label = textInput(draft.label, (value) => (draft.label = value), {
          maxLength: 100,
          placeholder: gettext("E.g. Christmas Day"),
        });
        body.appendChild(field(gettext("Label"), label));
        for (const language of system.languages.filter(
          (l) => l !== system.default_language,
        )) {
          body.appendChild(
            field(
              gettext("Label (%(language)s)").replace(
                "%(language)s",
                language.toUpperCase(),
              ),
              textInput(
                draft.translations?.[language]?.label || "",
                (value) => {
                  draft.translations = {
                    ...draft.translations,
                    [language]: { label: value },
                  };
                },
                { maxLength: 100 },
              ),
            ),
          );
        }

        body.appendChild(
          element("div", "form-label mt-3", gettext("Applies to")),
        );
        const following = savedPois().filter(
          (p) => (p.hours_mode || "building") === "building",
        );
        body.appendChild(
          checkbox(
            gettext(
              "Everything that follows the building hours (%(count)s places)",
            ).replace("%(count)s", following.length),
            draft.applies_to_building_hours,
            (checked) => {
              draft.applies_to_building_hours = checked;
              self.refresh();
            },
          ),
        );

        // The place picker.
        const pickerFilters = element(
          "div",
          "d-flex gap-2 my-2 flex-wrap align-items-center",
        );
        const search = textInput(
          filters.text,
          (value) => {
            filters.text = value;
            self.refresh();
          },
          { placeholder: gettext("Filter…") },
        );
        search.style.maxWidth = "14rem";
        const categories = [...system.categories].sort(
          (a, b) => a.position - b.position,
        );
        const categorySelect = selectInput(
          [
            ["", gettext("All categories")],
            ...categories.map((c) => [c.id, c.name]),
          ],
          filters.category,
          (value) => {
            filters.category = value;
            self.refresh();
          },
        );
        const mapSelect = selectInput(
          [
            ["", gettext("All floors")],
            ...system.maps.map((m) => [m.id, m.name]),
          ],
          filters.map,
          (value) => {
            filters.map = value;
            self.refresh();
          },
        );
        categorySelect.style.width = "auto";
        mapSelect.style.width = "auto";
        const shown = savedPois()
          .filter((p) => !["always_open", "none"].includes(p.hours_mode))
          .filter(
            (p) =>
              !filters.text ||
              p.name.toLowerCase().includes(filters.text.toLowerCase()),
          )
          .filter(
            (p) => !filters.category || String(p.category) === filters.category,
          )
          .filter((p) => !filters.map || String(p.map) === filters.map);
        const selectable = shown.filter(
          (p) =>
            !(
              draft.applies_to_building_hours &&
              (p.hours_mode || "building") === "building"
            ),
        );
        pickerFilters.append(
          search,
          categorySelect,
          mapSelect,
          button(gettext("Select all shown"), "done_all", () => {
            for (const poi of selectable)
              if (!draft.pois.includes(poi.id)) draft.pois.push(poi.id);
            self.refresh();
          }),
        );
        body.appendChild(pickerFilters);

        const others = exceptions.filter(
          (e) => e.id !== draft.id && overlaps(e, draft),
        );
        const picker = element("div", "wf-place-picker");
        for (const category of categories) {
          const places = shown.filter(
            (p) => String(p.category) === String(category.id),
          );
          if (!places.length) continue;
          const groupHead = element("div", "wf-place-group");
          groupHead.append(element("strong", "", category.name));
          groupHead.appendChild(
            button(
              gettext("select all"),
              "",
              () => {
                for (const poi of places) {
                  const included =
                    draft.applies_to_building_hours &&
                    (poi.hours_mode || "building") === "building";
                  if (!included && !draft.pois.includes(poi.id))
                    draft.pois.push(poi.id);
                }
                self.refresh();
              },
              "btn-link btn-sm p-0",
            ),
          );
          picker.appendChild(groupHead);
          for (const poi of places.sort((a, b) =>
            a.name.localeCompare(b.name),
          )) {
            const viaBuilding =
              draft.applies_to_building_hours &&
              (poi.hours_mode || "building") === "building";
            const row = element("div", "wf-place-row");
            const box = checkbox(
              poi.name,
              viaBuilding || draft.pois.includes(poi.id),
              (checked) => {
                draft.pois = draft.pois.filter((id) => id !== poi.id);
                if (checked) draft.pois.push(poi.id);
                self.refresh();
              },
            );
            if (viaBuilding) box.querySelector("input").disabled = true;
            row.appendChild(box);
            row.appendChild(
              element("span", "small text-muted", mapById(poi.map)?.name || ""),
            );
            row.appendChild(
              element(
                "span",
                "small text-muted",
                viaBuilding
                  ? gettext("Building hours (included above)")
                  : HOURS_MODES().find(
                      ([mode]) => mode === (poi.hours_mode || "building"),
                    )[1],
              ),
            );
            const conflict = others.find((e) => listsPoi(e, poi));
            if (conflict && draft.pois.includes(poi.id)) {
              const warning = element("span", "small text-danger");
              warning.append(
                icon("warning"),
                document.createTextNode(
                  ` ${gettext("also in “%(label)s”").replace("%(label)s", conflict.label || formatDates(conflict))}`,
                ),
              );
              row.appendChild(warning);
            }
            picker.appendChild(row);
          }
        }
        if (!picker.childElementCount) {
          picker.appendChild(
            element("p", "small text-muted", gettext("No places match.")),
          );
        }
        body.appendChild(picker);
        if (system.pois.some((p) => typeof p.id !== "number")) {
          body.appendChild(
            element(
              "p",
              "small text-muted mt-2",
              gettext(
                "Places that haven't been saved yet aren't listed. Save the system first.",
              ),
            ),
          );
        }
      },
      footer: [
        (self) =>
          button(
            gettext("Save exception"),
            "check",
            async () => {
              const problem = intervalProblems(draft.intervals);
              if (problem) {
                showToast(problem, "Warning");
                return;
              }
              const payload = { ...draft };
              delete payload.id;
              try {
                if (draft.id) await updateException(draft.id, payload);
                else await createException(payload);
                await reloadExceptions();
                self.hide();
              } catch (error) {
                showToast(
                  (
                    error?.errors || [
                      gettext("The exception couldn't be saved."),
                    ]
                  ).join(" "),
                  "Error",
                );
              }
            },
            "btn-primary",
          ),
      ],
    });
  }
}

// ---------------------------------------------------------------------------
// Places: their hours section and the places table
// ---------------------------------------------------------------------------

function setPoi(poiId, changes, merge = null) {
  edit(
    (system) => {
      const poi = system.pois.find((p) => p.id === poiId);
      if (poi) Object.assign(poi, changes);
    },
    merge ? { merge } : {},
  );
}

addPoiSection((container, poi) => {
  const section = element("div", "wf-poi-hours");
  section.appendChild(element("div", "form-label", gettext("Opening hours")));
  section.appendChild(
    selectInput(HOURS_MODES(), poi.hours_mode || "building", (value) =>
      setPoi(poi.id, {
        hours_mode: value,
        opening_hours:
          value === "own" ? fullWeek(state.system.building_hours) : {},
      }),
    ),
  );
  if (poi.hours_mode === "own") {
    section.appendChild(
      button(
        gettext("Edit opening hours"),
        "schedule",
        () =>
          openDialog({
            id: "wfPoiHoursModal",
            title: poi.name,
            iconName: "schedule",
            render(body, dialog) {
              weekEditor(body, {
                get: () =>
                  state.system.pois.find((p) => p.id === poi.id).opening_hours,
                set: (week) =>
                  setPoi(
                    poi.id,
                    { opening_hours: week },
                    `poi-hours-${poi.id}`,
                  ),
                refresh: () => dialog.refresh(),
              });
            },
          }),
        "btn-outline-secondary mt-2",
      ),
    );
  }
  if (poi.hours_mode !== "none") {
    section.appendChild(
      field(
        gettext("Note"),
        textInput(
          poi.opening_hours_note,
          (value) =>
            setPoi(poi.id, { opening_hours_note: value }, `poi-note-${poi.id}`),
          {
            placeholder: gettext("E.g. The kitchen closes 30 minutes earlier"),
          },
        ),
      ),
    );
  }
  if (
    ["building", "own"].includes(poi.hours_mode || "building") &&
    typeof poi.id === "number"
  ) {
    const applying = exceptionsFor(poi);
    const list = element("div", "small");
    for (const exception of applying) {
      const row = element("div", "d-flex align-items-center gap-1");
      row.appendChild(
        element(
          "span",
          "flex-grow-1",
          `${formatDates(exception)} · ${exception.label || describeHours(exception)}`,
        ),
      );
      if (listsPoi(exception, poi)) {
        row.appendChild(
          button(
            "",
            "close",
            async () => {
              try {
                await updateException(exception.id, {
                  ...exception,
                  pois: exception.pois.filter((id) => id !== poi.id),
                });
                await reloadExceptions();
              } catch (error) {
                showToast(
                  (
                    error?.errors || [
                      gettext("The exception couldn't be saved."),
                    ]
                  ).join(" "),
                  "Error",
                );
              }
            },
            "btn-link p-0",
          ),
        );
        row.lastChild.title = gettext("Remove this place");
      } else {
        row.appendChild(
          element("span", "text-muted", gettext("via building hours")),
        );
      }
      list.appendChild(row);
    }
    section.appendChild(
      element("div", "form-label mt-2", gettext("Exceptions")),
    );
    if (!applying.length) {
      list.appendChild(element("div", "text-muted", gettext("No exceptions.")));
    }
    section.appendChild(list);
    section.appendChild(
      button(
        gettext("Add exception"),
        "event_busy",
        () => openExceptionEditor(null, [poi.id]),
        "btn-link btn-sm p-0",
      ),
    );
  }
  container.appendChild(section);
});

addPlacesTableColumn({
  title: () => gettext("Opening hours"),
  render(cell, poi) {
    cell.appendChild(
      selectInput(HOURS_MODES(), poi.hours_mode || "building", (value) =>
        setPoi(poi.id, {
          hours_mode: value,
          opening_hours:
            value === "own" ? fullWeek(state.system.building_hours) : {},
        }),
      ),
    );
  },
});

addPlacesTableAction({
  render(chosen, dialog) {
    const wrapper = element("div", "d-flex gap-2");
    const mode = selectInput(
      [["", gettext("Set opening hours…"), true], ...HOURS_MODES()],
      "",
      (value) => {
        edit((system) => {
          for (const poi of system.pois) {
            if (!chosen.includes(poi.id)) continue;
            poi.hours_mode = value;
            poi.opening_hours =
              value === "own" ? fullWeek(system.building_hours) : {};
          }
        });
        dialog.refresh();
      },
    );
    mode.disabled = !chosen.length;
    mode.style.width = "auto";
    const saved = chosen.filter((id) => typeof id === "number");
    const add = button(gettext("Add exception…"), "event_busy", () =>
      openExceptionEditor(null, saved, dialog),
    );
    add.disabled = !saved.length;
    wrapper.append(mode, add);
    return wrapper;
  },
});

registerModule({
  init() {
    addMenu({
      label: gettext("Opening hours"),
      iconName: "schedule",
      order: 30,
      items: [
        { label: gettext("Building hours"), onClick: openBuildingHours },
        { label: gettext("Exceptions"), onClick: openExceptions },
      ],
    });
    reloadExceptions();
  },
});
