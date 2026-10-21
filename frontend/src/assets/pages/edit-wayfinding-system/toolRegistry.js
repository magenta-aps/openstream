/**
 * The tool rail's buttons and the modules that add editor features. Each
 * feature module exports init({canvas, scheduleRender, save}); listing it
 * here wires it in.
 */
import { gettext } from "../../utils/locales.js";

export const TOOL_DEFINITIONS = [
  {
    id: "select",
    icon: "arrow_selector_tool",
    key: "v",
    label: () => gettext("Select and move"),
    hint: () =>
      gettext(
        "Click to select, drag to move. Shift-click adds to the selection, Shift-drag selects an area. Drag empty space to pan.",
      ),
  },
  {
    id: "pan",
    icon: "pan_tool",
    key: "h",
    label: () => gettext("Pan"),
    hint: () =>
      gettext("Drag to move the map. Hold Space to pan with any tool."),
  },
];

const modules = [];

/** Register a feature module and, optionally, its tool rail buttons. */
export function registerModule(module, tools = []) {
  modules.push(module);
  TOOL_DEFINITIONS.push(...tools);
}

export function initToolModules(context) {
  for (const module of modules) module.init?.(context);
}
