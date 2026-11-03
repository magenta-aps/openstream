import "./style.scss";
import * as bootstrap from "bootstrap";
import {
  buildActionsMenu,
  createUrl,
  genericFetch,
  makeActiveInNav,
  promptDelete,
  selectedBranchID,
  showToast,
} from "../../utils/utils";
import { gettext } from "../../utils/locales";
import { BASE_URL } from "../../utils/constants";

makeActiveInNav("/manage-wayfinding-systems");

const api = (path = "") =>
  `${BASE_URL}/api/wayfinding-systems/${path}?branch_id=${selectedBranchID}`;

let systems = [];

function editorUrl(id) {
  return createUrl(`edit-wayfinding-system?id=${id}`, true, true);
}

function statusBadge(system) {
  const badge = document.createElement("span");
  if (!system.map_count) {
    badge.className = "badge text-bg-secondary";
    badge.textContent = gettext("Not set up");
  } else if (system.issue_count) {
    badge.className = "badge text-bg-warning";
    badge.textContent =
      system.issue_count === 1
        ? gettext("1 issue")
        : gettext("%(count)s issues").replace("%(count)s", system.issue_count);
  } else {
    badge.className = "badge text-bg-success";
    badge.textContent = gettext("OK");
  }
  return badge;
}

function cell(content) {
  const td = document.createElement("td");
  if (content instanceof Node) td.appendChild(content);
  else td.textContent = content ?? "";
  return td;
}

function renderTable() {
  const tbody = document.querySelector("#wayfinding-systems-table tbody");
  const query = document
    .getElementById("wayfinding-search")
    .value.trim()
    .toLowerCase();
  const rows = systems.filter((s) => s.name.toLowerCase().includes(query));
  tbody.innerHTML = "";
  document
    .getElementById("wayfinding-empty")
    .classList.toggle("d-none", rows.length > 0);

  for (const system of rows) {
    const tr = document.createElement("tr");

    const thumbnail = document.createElement("div");
    thumbnail.className = "wayfinding-thumbnail";
    if (system.thumbnail_url) {
      const img = document.createElement("img");
      img.src = system.thumbnail_url;
      img.alt = "";
      img.loading = "lazy";
      thumbnail.appendChild(img);
    } else {
      thumbnail.innerHTML =
        '<span class="material-symbols-outlined">map</span>';
    }
    tr.appendChild(cell(thumbnail));

    const link = document.createElement("a");
    link.href = editorUrl(system.id);
    link.className = "fw-semibold";
    link.textContent = system.name;
    tr.appendChild(cell(link));
    tr.appendChild(cell(String(system.map_count)));
    tr.appendChild(cell(String(system.screen_count)));
    tr.appendChild(cell(String(system.poi_count)));
    tr.appendChild(cell(statusBadge(system)));
    tr.appendChild(cell(new Date(system.updated_at).toLocaleString()));

    const actions = document.createElement("div");
    actions.className = "d-flex gap-2";
    const edit = document.createElement("a");
    edit.className = "btn btn-primary btn-sm";
    edit.href = editorUrl(system.id);
    edit.innerHTML = `<span class="material-symbols-outlined">edit</span> ${gettext("Edit")}`;
    actions.appendChild(edit);
    actions.appendChild(
      buildActionsMenu([
        {
          icon: "content_copy",
          label: gettext("Duplicate"),
          onClick: () => duplicateSystem(system),
        },
        {
          icon: "delete",
          label: gettext("Delete"),
          iconColor: "var(--bs-danger)",
          onClick: () => promptDelete(system.name, () => deleteSystem(system)),
        },
      ]),
    );
    tr.appendChild(cell(actions));
    tbody.appendChild(tr);
  }
}

async function loadSystems() {
  try {
    systems = await genericFetch(api(), "GET");
    renderTable();
  } catch {
    showToast(gettext("Failed to load wayfinding systems."), "Error");
  }
}

async function duplicateSystem(system) {
  try {
    await genericFetch(api(`${system.id}/duplicate/`), "POST");
    showToast(gettext("Wayfinding system duplicated."), "Success");
    await loadSystems();
  } catch {
    showToast(gettext("Failed to duplicate the wayfinding system."), "Error");
  }
}

/** "Kiosks, Lobby" from a usage payload ({display_groups, slideshows}). */
function describeUsage(usage = {}) {
  const parts = [];
  const groups = (usage.display_groups || []).map((g) => g.name);
  const slideshows = (usage.slideshows || []).map((s) => s.name);
  if (groups.length) {
    parts.push(`${gettext("Display groups")}: ${groups.join(", ")}`);
  }
  if (slideshows.length) {
    parts.push(`${gettext("Slideshows")}: ${slideshows.join(", ")}`);
  }
  return parts.join(". ");
}

async function deleteSystem(system) {
  try {
    await genericFetch(api(`${system.id}/`), "DELETE");
    showToast(gettext("Wayfinding system deleted."), "Success");
    await loadSystems();
  } catch (error) {
    if (error?.status === 409) {
      showToast(
        `${gettext("The wayfinding system is still in use and can't be deleted.")} ${describeUsage(error.usage)}`,
        "Error",
      );
      return;
    }
    showToast(gettext("Failed to delete the wayfinding system."), "Error");
  }
}

function initCreateModal() {
  const modalEl = document.getElementById("createWayfindingSystemModal");
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  const input = document.getElementById("wayfinding-system-name");
  const error = document.getElementById("wayfinding-system-name-error");

  document
    .getElementById("create-wayfinding-system-button")
    .addEventListener("click", () => {
      input.value = "";
      input.classList.remove("is-invalid");
      modal.show();
    });
  modalEl.addEventListener("shown.bs.modal", () => input.focus());

  document
    .getElementById("create-wayfinding-system-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) {
        input.classList.add("is-invalid");
        error.textContent = gettext("Name is required.");
        return;
      }
      try {
        const system = await genericFetch(api(), "POST", {
          name,
          default_language:
            document.documentElement.lang === "en" ? "en" : "da",
        });
        window.location.href = editorUrl(system.id);
      } catch (failure) {
        input.classList.add("is-invalid");
        error.textContent =
          failure?.errors?.[0] ||
          gettext("Failed to create the wayfinding system.");
      }
    });
}

document
  .getElementById("wayfinding-search")
  .addEventListener("input", renderTable);
initCreateModal();
loadSystems();
