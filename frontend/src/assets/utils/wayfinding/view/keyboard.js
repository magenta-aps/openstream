/**
 * The on-screen keyboard for searching on touch displays (WAYFINDING_SPEC.md
 * §7.6). Kiosks have no physical keyboard. Layouts are data: adding a
 * supported language means adding its rows here.
 */
import { wgettext } from "../i18n.js";

export const KEYBOARD_LAYOUTS = {
  da: ["1234567890", "qwertyuiopå", "asdfghjklæø", "zxcvbnm-'"],
  en: ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm-'"],
};

export function keyboardLayout(lang) {
  return KEYBOARD_LAYOUTS[lang] || KEYBOARD_LAYOUTS.en;
}

/**
 * Render a keyboard into `container`. onKey(text) gets the new value after
 * each key; onClose() is called by the close key.
 */
export function renderKeyboard(container, { lang, value, onKey, onClose }) {
  container.replaceChildren();
  let text = value || "";
  const press = (next) => {
    text = next;
    onKey(text);
  };
  const key = (label, onPress, className = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `wfv-key ${className}`.trim();
    button.textContent = label;
    button.addEventListener("click", onPress);
    return button;
  };
  for (const row of keyboardLayout(lang)) {
    const rowEl = document.createElement("div");
    rowEl.className = "wfv-key-row";
    for (const character of row) {
      rowEl.appendChild(key(character, () => press(text + character)));
    }
    container.appendChild(rowEl);
  }
  const last = document.createElement("div");
  last.className = "wfv-key-row";
  const backspace = key("⌫", () => press(text.slice(0, -1)), "wfv-key-wide");
  backspace.setAttribute("aria-label", wgettext("Delete"));
  const space = key(
    wgettext("Space"),
    () => press(`${text} `),
    "wfv-key-space",
  );
  const clear = key(wgettext("Clear"), () => press(""), "wfv-key-wide");
  const close = key("⌄", onClose, "wfv-key-wide");
  close.setAttribute("aria-label", wgettext("Close"));
  last.append(clear, space, backspace, close);
  container.appendChild(last);
}
