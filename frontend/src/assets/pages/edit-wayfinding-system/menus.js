/**
 * Top bar menus (WAYFINDING_SPEC.md §5.9): Categories, Opening hours,
 * Languages, Display settings, ... Feature modules add their entries.
 */
import { element, icon } from "./ui.js";

/** A top bar button, or a dropdown when `items` ([{label, onClick}]) is given. */
export function addMenu({ label, iconName, onClick, items, order = 0 }) {
  const container = document.getElementById("wf-menus");
  let node;
  if (items) {
    node = element("div", "dropdown");
    const toggle = element(
      "button",
      "btn btn-sm btn-outline-secondary dropdown-toggle",
    );
    toggle.type = "button";
    toggle.dataset.bsToggle = "dropdown";
    toggle.title = label;
    toggle.append(
      icon(iconName),
      element("span", "wf-menu-label", ` ${label}`),
    );
    const menu = element("ul", "dropdown-menu");
    for (const item of items) {
      const li = element("li");
      const entry = element("button", "dropdown-item", item.label);
      entry.type = "button";
      entry.addEventListener("click", item.onClick);
      li.appendChild(entry);
      menu.appendChild(li);
    }
    node.append(toggle, menu);
  } else {
    node = element("button", "btn btn-sm btn-outline-secondary");
    node.type = "button";
    node.title = label;
    node.append(icon(iconName), element("span", "wf-menu-label", ` ${label}`));
    node.addEventListener("click", onClick);
  }
  node.dataset.order = order;
  const after = [...container.children].find(
    (child) => Number(child.dataset.order) > order,
  );
  container.insertBefore(node, after || null);
  return node;
}

/** A button in the right-hand action group of the top bar (before Save). */
export function addAction({ label, iconName, onClick, id }) {
  const container = document.getElementById("wf-actions");
  const node = element("button", "btn btn-sm btn-outline-primary");
  node.type = "button";
  if (id) node.id = id;
  node.title = label;
  node.append(icon(iconName), element("span", "wf-menu-label", ` ${label}`));
  node.addEventListener("click", onClick);
  container.insertBefore(node, document.getElementById("wf-save"));
  return node;
}
