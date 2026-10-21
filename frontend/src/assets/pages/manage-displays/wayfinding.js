/**
 * Wayfinding in manage-displays (WAYFINDING_SPEC.md §8.1, §8.3): wayfinding
 * systems as a group's default content, and which screen marker each display
 * in a group stands at (its point of view) for every system the group's
 * content uses.
 */
import * as bootstrap from "bootstrap";
import { gettext } from "../../utils/locales";
import { BASE_URL } from "../../utils/constants";
import {
  createUrl,
  genericFetch,
  selectedBranchID,
  showToast,
} from "../../utils/utils";

let systems = []; // the branch's wayfinding systems (id, name)
let povData = { groups: [], systems: [] };

export async function loadWayfinding() {
  try {
    const [list, pov] = await Promise.all([
      genericFetch(
        `${BASE_URL}/api/wayfinding-systems/?branch_id=${selectedBranchID}`,
        "GET",
      ),
      genericFetch(
        `${BASE_URL}/api/wayfinding/display-groups/?branch_id=${selectedBranchID}`,
        "GET",
      ),
    ]);
    systems = list;
    povData = pov;
  } catch (error) {
    console.error("Failed to load wayfinding systems:", error);
    systems = [];
    povData = { groups: [], systems: [] };
  }
}

/** Fill a <select> with the branch's wayfinding systems. */
export function populateWayfindingDropdown(select, selectedId = null) {
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.disabled = true;
  placeholder.selected = selectedId === null;
  placeholder.textContent = systems.length
    ? gettext("Select a wayfinding system")
    : gettext("No wayfinding systems yet");
  select.appendChild(placeholder);
  for (const system of systems) {
    const option = document.createElement("option");
    option.value = system.id;
    option.textContent = system.name;
    option.selected = system.id === selectedId;
    select.appendChild(option);
  }
}

const systemIdsOf = (group) =>
  povData.groups.find((g) => g.id === group.id)?.system_ids || [];

const povSystem = (id) => povData.systems.find((s) => s.id === id);

/** The screen marker a display stands at in a system, if any. */
function markerOf(systemId, displayId) {
  return (
    povSystem(systemId)?.screens.find((s) => s.display === displayId) || null
  );
}

/** Display x system pairs in the group without a point of view. */
export function missingPoints(group) {
  const missing = [];
  for (const systemId of systemIdsOf(group)) {
    for (const display of group.displays || []) {
      if (!markerOf(systemId, display.id)) missing.push({ systemId, display });
    }
  }
  return missing;
}

/** A warning badge for the group header when displays have no position. */
export function buildMissingBadge(group) {
  const missing = missingPoints(group);
  if (!missing.length) return null;
  const badge = document.createElement("span");
  badge.className = "badge text-bg-warning ms-2 wayfinding-badge";
  badge.style.fontSize = "0.65rem";
  badge.innerHTML =
    '<span class="material-symbols-outlined" style="font-size: 0.8rem">explore</span>';
  badge.title = gettext(
    "Some displays have no position on the wayfinding map, so they show it without “You are here”.",
  );
  badge.append(document.createTextNode(` ${missing.length}`));
  return badge;
}

/** The Wayfinding row inside a group, or null when its content has none. */
export function buildWayfindingSection(group, onChange) {
  const ids = systemIdsOf(group);
  if (!ids.length) return null;
  const section = document.createElement("div");
  section.className = "group-wayfinding";
  const total = ids.length * (group.displays || []).length;
  const missing = missingPoints(group).length;
  const text = document.createElement("span");
  text.className = "small";
  text.innerHTML =
    '<span class="material-symbols-outlined align-middle me-1" style="font-size: 1rem">explore</span>';
  text.append(
    document.createTextNode(
      gettext("Wayfinding: %(placed)s of %(total)s positions set")
        .replace("%(placed)s", total - missing)
        .replace("%(total)s", total),
    ),
  );
  const button = document.createElement("button");
  button.type = "button";
  button.className = `btn btn-sm ${missing ? "btn-warning" : "btn-outline-secondary"}`;
  button.textContent = gettext("Set positions");
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openPositionsModal(group, onChange);
  });
  section.append(text, button);
  return section;
}

function modalElement() {
  let modal = document.getElementById("wayfindingPositionsModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.className = "modal fade";
  modal.id = "wayfindingPositionsModal";
  modal.tabIndex = -1;
  modal.innerHTML = `
    <div class="modal-dialog modal-xl modal-dialog-scrollable">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title"></h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body"></div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal"></button>
        </div>
      </div>
    </div>`;
  modal.querySelector(".modal-footer .btn").textContent = gettext("Close");
  modal
    .querySelector(".btn-close")
    .setAttribute("aria-label", gettext("Close"));
  document.body.appendChild(modal);
  return modal;
}

async function assign(group, display, systemId, screenId) {
  const data = await genericFetch(
    `${BASE_URL}/api/wayfinding/display-groups/${group.id}/?branch_id=${selectedBranchID}`,
    "PUT",
    {
      assignments: [
        { display: display.id, system: systemId, screen: screenId },
      ],
    },
  );
  povData = data;
}

/** The table of displays x systems where each display's position is chosen. */
export function openPositionsModal(group, onChange) {
  const modalEl = modalElement();
  modalEl.querySelector(".modal-title").textContent = gettext(
    "Wayfinding positions · %(group)s",
  ).replace("%(group)s", group.name);
  const render = () => {
    const body = modalEl.querySelector(".modal-body");
    body.innerHTML = "";
    const intro = document.createElement("p");
    intro.className = "text-muted small";
    intro.textContent = gettext(
      "Choose where each display stands on the map. The display then shows “You are here” and routes from there. Positions belong to the display, so they stay when it moves to another group.",
    );
    body.appendChild(intro);
    const ids = systemIdsOf(group);
    if (!(group.displays || []).length) {
      const empty = document.createElement("p");
      empty.textContent = gettext("This group has no displays yet.");
      body.appendChild(empty);
      return;
    }
    const table = document.createElement("table");
    table.className = "table align-middle";
    const head = document.createElement("tr");
    const first = document.createElement("th");
    first.textContent = gettext("Display");
    head.appendChild(first);
    for (const systemId of ids) {
      const th = document.createElement("th");
      th.textContent = povSystem(systemId)?.name || "";
      head.appendChild(th);
    }
    const thead = document.createElement("thead");
    thead.appendChild(head);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    for (const display of group.displays) {
      const row = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = display.name;
      row.appendChild(name);
      for (const systemId of ids) {
        const system = povSystem(systemId);
        const cell = document.createElement("td");
        const wrapper = document.createElement("div");
        wrapper.className = "d-flex gap-2 align-items-center";
        const select = document.createElement("select");
        select.className = "form-select form-select-sm";
        const current = markerOf(systemId, display.id);
        const none = document.createElement("option");
        none.value = "";
        none.textContent = gettext("Not set");
        select.appendChild(none);
        for (const map of system?.maps || []) {
          const group = document.createElement("optgroup");
          group.label = map.name;
          for (const screen of system.screens.filter((s) => s.map === map.id)) {
            const option = document.createElement("option");
            option.value = screen.id;
            const other =
              screen.display && screen.display !== display.id
                ? ` (${gettext("now another display")})`
                : "";
            option.textContent = `${screen.name}${other}`;
            group.appendChild(option);
          }
          if (group.childElementCount) select.appendChild(group);
        }
        select.value = current ? String(current.id) : "";
        if (!current) select.classList.add("is-invalid");
        select.addEventListener("change", async () => {
          const screenId = select.value ? Number(select.value) : null;
          const target = system.screens.find((s) => s.id === screenId);
          if (
            target?.display &&
            target.display !== display.id &&
            !window.confirm(
              gettext(
                "Another display stands at this screen marker. Move it to this display?",
              ),
            )
          ) {
            select.value = current ? String(current.id) : "";
            return;
          }
          try {
            await assign(group, display, systemId, screenId);
            render();
            onChange?.();
          } catch (error) {
            showToast(
              (
                error?.errors || [gettext("The position couldn't be saved.")]
              ).join(" "),
              "Error",
            );
            render();
          }
        });
        wrapper.appendChild(select);
        if (current) {
          const link = document.createElement("a");
          link.className = "btn btn-sm btn-outline-secondary text-nowrap";
          link.href = createUrl(
            `edit-wayfinding-system?id=${systemId}&screen=${current.id}`,
            true,
            true,
          );
          link.target = "_blank";
          link.innerHTML =
            '<span class="material-symbols-outlined" style="font-size: 1rem">map</span>';
          link.title = gettext("Show on map");
          wrapper.appendChild(link);
        }
        cell.appendChild(wrapper);
        row.appendChild(cell);
      }
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    body.appendChild(table);
  };
  render();
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

/** True when the group's default content is wayfinding (override only). */
export const isWayfindingGroup = (group) =>
  Boolean(group?.default_wayfinding_system);
