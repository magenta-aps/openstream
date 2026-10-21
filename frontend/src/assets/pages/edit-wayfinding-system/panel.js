/**
 * The right panel: properties of the selection, or the getting-started
 * checklist when nothing is selected (WAYFINDING_SPEC.md §5.9). Object kinds
 * register their own property editors; tabs below (objects, issues) do the
 * same.
 */
import { gettext } from "../../utils/locales.js";
import { findSelected, setTool, state } from "./state.js";

const propertyEditors = new Map();
const tabs = [];
let activeTab = null;

export function registerProperties(kind, render) {
  propertyEditors.set(kind, render);
}

/** Add a tab below the properties: {id, label, icon, badge(), render(el)}. */
export function registerTab(tab) {
  tabs.push(tab);
  if (!activeTab) activeTab = tab.id;
}

export function showTab(id) {
  activeTab = id;
  renderTabs();
}

// Set by the preview mode when a route has been shown.
export const progress = { previewed: false };

function checklistSteps() {
  const system = state.system;
  return [
    {
      done: system.maps.length > 0,
      title: gettext("Upload a floor plan"),
      text: gettext("Add a map from the media library or import a PDF."),
      tool: null,
    },
    {
      done: system.maps.some((m) => m.walkways.edges.length > 0),
      title: gettext("Draw the walkways"),
      text: gettext(
        "Draw lines along the corridors people can walk. Lines that cross are joined automatically.",
      ),
      tool: "walkway",
    },
    {
      done: system.screens.length > 0,
      title: gettext("Place your screens and set their direction"),
      text: gettext(
        "Put a marker where each physical screen stands, and turn its arrow to the way the viewer faces.",
      ),
      tool: "screen",
    },
    {
      done: system.pois.length > 0,
      title: gettext("Add places"),
      text: gettext("Mark the destinations visitors can be guided to."),
      tool: "poi",
    },
    {
      done: progress.previewed,
      title: gettext("Preview a route"),
      text: gettext("Click a screen, then a place, to see the route."),
      tool: "preview",
    },
  ];
}

function renderChecklist(container) {
  const steps = checklistSteps();
  const heading = document.createElement("h6");
  heading.className = "fw-semibold";
  heading.textContent = gettext("Getting started");
  const list = document.createElement("ol");
  list.className = "wf-checklist";
  for (const step of steps) {
    const item = document.createElement("li");
    item.className = step.done ? "is-done" : "";
    const icon = document.createElement("span");
    icon.className = "material-symbols-outlined";
    icon.textContent = step.done ? "check_circle" : "radio_button_unchecked";
    const body = document.createElement("div");
    const title = document.createElement("div");
    title.className = "fw-semibold";
    title.textContent = step.title;
    const text = document.createElement("div");
    text.className = "small text-muted";
    text.textContent = step.text;
    body.append(title, text);
    if (step.tool && !step.done) {
      const link = document.createElement("button");
      link.type = "button";
      link.className = "btn btn-link btn-sm p-0";
      link.textContent = gettext("Show me");
      link.addEventListener("click", () => setTool(step.tool));
      body.appendChild(link);
    }
    item.append(icon, body);
    list.appendChild(item);
  }
  container.append(heading, list);
  return steps.every((step) => step.done);
}

export function renderProperties() {
  const container = document.getElementById("wf-properties");
  container.replaceChildren();
  const selection = state.selection.filter((item) => findSelected(item));
  if (!selection.length) {
    // Tools can show their own panel while nothing is selected.
    const toolPanel = propertyEditors.get(`${state.tool}-tool`);
    if (toolPanel) {
      container.classList.remove("is-collapsed");
      toolPanel(container);
      return;
    }
    const done = renderChecklist(container);
    container.classList.toggle("is-collapsed", done);
    return;
  }
  container.classList.remove("is-collapsed");
  const kinds = new Set(selection.map((item) => item.kind));
  const editor =
    selection.length > 1
      ? propertyEditors.get("multiple")
      : propertyEditors.get([...kinds][0]);
  if (editor) {
    editor(container, selection);
  } else {
    const text = document.createElement("p");
    text.className = "text-muted small";
    text.textContent = gettext("%(count)s selected").replace(
      "%(count)s",
      selection.length,
    );
    container.appendChild(text);
  }
}

export function renderTabs() {
  const container = document.getElementById("wf-panel-tabs");
  if (!tabs.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.replaceChildren();
  const nav = document.createElement("div");
  nav.className = "nav nav-tabs wf-tabs";
  for (const tab of tabs) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `nav-link${tab.id === activeTab ? " active" : ""}`;
    button.textContent = tab.label;
    const badge = tab.badge?.();
    if (badge) {
      const count = document.createElement("span");
      count.className = `badge ms-1 ${badge.className || "text-bg-secondary"}`;
      count.textContent = badge.text;
      button.appendChild(count);
    }
    button.addEventListener("click", () => showTab(tab.id));
    nav.appendChild(button);
  }
  const body = document.createElement("div");
  body.className = "wf-tab-body";
  tabs.find((tab) => tab.id === activeTab)?.render(body);
  container.append(nav, body);
}
