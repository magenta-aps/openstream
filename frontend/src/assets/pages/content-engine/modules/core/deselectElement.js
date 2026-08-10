import { store } from "./slideStore.js";
import { deselectElement } from "./elementSelector.js";

export function initDeselectElement() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && store.selectedElement) {
      const activeElement = document.activeElement;

      // Handle text box edit mode specially
      if (activeElement && activeElement.isContentEditable) {
        // Exit edit mode by blurring the element, but keep it selected.
        // CodeMirror manages its own contenteditable state, so blur only —
        // force-clearing it would leave the HTML-element editor uneditable.
        activeElement.blur();
        if (!activeElement.closest(".cm-editor")) {
          activeElement.contentEditable = false;
        }
        return;
      }

      // Don't deselect if user is typing in regular input fields
      if (
        activeElement &&
        (activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA")
      ) {
        return;
      }

      // Deselect the element
      deselectElement();
    }
  });
}
