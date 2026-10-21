/** Small DOM builders for the editor's panels and dialogs. */

let fieldCounter = 0;

export function element(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

export function icon(name, className = "") {
  return element("span", `material-symbols-outlined ${className}`.trim(), name);
}

/** A labelled form field wrapping `control`. */
export function field(label, control, help = "") {
  fieldCounter += 1;
  const wrapper = element("div", "mb-2");
  const id = control.id || `wf-field-${fieldCounter}`;
  control.id = id;
  const labelEl = element("label", "form-label", label);
  labelEl.htmlFor = id;
  wrapper.append(labelEl, control);
  if (help) wrapper.appendChild(element("div", "form-text", help));
  return wrapper;
}

export function textInput(
  value,
  onInput,
  { maxLength = 255, placeholder = "" } = {},
) {
  const input = element("input", "form-control form-control-sm");
  input.type = "text";
  input.value = value ?? "";
  input.maxLength = maxLength;
  input.placeholder = placeholder;
  input.addEventListener("input", () => onInput(input.value));
  return input;
}

export function textArea(value, onInput, { maxLength = 255, rows = 3 } = {}) {
  const input = element("textarea", "form-control form-control-sm");
  input.value = value ?? "";
  input.maxLength = maxLength;
  input.rows = rows;
  input.addEventListener("input", () => onInput(input.value));
  return input;
}

export function numberInput(value, onInput, { min, max, step = 1 } = {}) {
  const input = element("input", "form-control form-control-sm");
  input.type = "number";
  input.value = value ?? "";
  if (min !== undefined) input.min = min;
  if (max !== undefined) input.max = max;
  input.step = step;
  input.addEventListener("input", () => {
    if (input.value === "") return;
    const number = Number(input.value);
    if (Number.isFinite(number)) onInput(number);
  });
  return input;
}

/** A <select>; options are [value, label] pairs. */
export function selectInput(options, value, onChange) {
  const select = element("select", "form-select form-select-sm");
  for (const [optionValue, label, disabled] of options) {
    const option = element("option", "", label);
    option.value = optionValue ?? "";
    option.disabled = Boolean(disabled);
    select.appendChild(option);
  }
  select.value = value ?? "";
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

export function checkbox(label, checked, onChange) {
  fieldCounter += 1;
  const wrapper = element("div", "form-check");
  const input = element("input", "form-check-input");
  input.type = "checkbox";
  input.id = `wf-check-${fieldCounter}`;
  input.checked = Boolean(checked);
  input.addEventListener("change", () => onChange(input.checked));
  const labelEl = element("label", "form-check-label", label);
  labelEl.htmlFor = input.id;
  wrapper.append(input, labelEl);
  return wrapper;
}

export function button(
  label,
  iconName,
  onClick,
  className = "btn-outline-secondary",
) {
  const node = element("button", `btn btn-sm ${className}`);
  node.type = "button";
  if (iconName) node.appendChild(icon(iconName));
  if (label) node.append(document.createTextNode(` ${label}`));
  node.addEventListener("click", onClick);
  return node;
}

export function heading(text, iconName) {
  const node = element(
    "h6",
    "fw-semibold d-flex align-items-center gap-2 mb-3",
  );
  if (iconName) node.appendChild(icon(iconName));
  node.append(document.createTextNode(text));
  return node;
}
