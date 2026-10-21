/**
 * "View as screen" (WAYFINDING_SPEC.md §5.8): the real display UI, built from
 * the unsaved draft, at a chosen resolution and point of view. It can be used
 * with the mouse as if it were the touch screen. The same view is the live
 * preview in the display settings.
 */
import { gettext } from "../../utils/locales.js";
import { WayfindingView } from "../../utils/wayfinding/view/index.js";
import { payloadFromDraft } from "../../utils/wayfinding/view/model.js";
import { openDialog } from "./dialog.js";
import {
  addSettingsPreview,
  getCustomColors,
  getCustomFonts,
} from "./displaySettings.js";
import { addAction } from "./menus.js";
import { getExceptions } from "./openingHours.js";
import { state } from "./state.js";
import { registerModule } from "./toolRegistry.js";
import { element, field, selectInput } from "./ui.js";

const PRESETS = [
  ["1920x1080", () => gettext("Landscape (1920 × 1080)")],
  ["1080x1920", () => gettext("Portrait (1080 × 1920)")],
  ["1280x800", () => gettext("Small landscape (1280 × 800)")],
];

let views = [];

function draftPayload(screenId) {
  return payloadFromDraft(state.system, {
    screenId,
    colors: getCustomColors(),
    fonts: getCustomFonts(),
    exceptions: getExceptions(),
  });
}

/** A display view at width x height, scaled down to fit `host`. */
function mountScaled(
  host,
  width,
  height,
  screenId,
  { interactive = true } = {},
) {
  const frame = element("div", "wf-screen-frame");
  const screen = element("div", "wf-screen");
  screen.style.width = `${width}px`;
  screen.style.height = `${height}px`;
  frame.appendChild(screen);
  host.appendChild(frame);
  const fitFrame = () => {
    const available = host.getBoundingClientRect().width;
    if (!available) return;
    const maxHeight = window.innerHeight * 0.65;
    const scale = Math.min(available / width, maxHeight / height, 1);
    screen.style.transform = `scale(${scale})`;
    frame.style.width = `${width * scale}px`;
    frame.style.height = `${height * scale}px`;
  };
  // The dialog may still be opening: fit again whenever the host resizes.
  const observer = new ResizeObserver(fitFrame);
  observer.observe(host);
  fitFrame();
  const view = new WayfindingView(screen, { interactive });
  const destroy = view.destroy.bind(view);
  view.destroy = () => {
    observer.disconnect();
    destroy();
  };
  view.setData(draftPayload(screenId));
  views.push(view);
  return view;
}

function destroyViews() {
  for (const view of views) view.destroy();
  views = [];
}

const screenOptions = () => state.system.screens.map((s) => [s.id, s.name]);

export function openViewAsScreen() {
  let preset = PRESETS[0][0];
  let screenId = state.system.screens[0]?.id ?? "";
  openDialog({
    id: "wfViewAsScreen",
    title: gettext("View as screen"),
    iconName: "tv",
    size: "modal-fullscreen-lg-down modal-xl",
    onHidden: destroyViews,
    render(body, dialog) {
      destroyViews();
      const controls = element("div", "d-flex gap-3 flex-wrap mb-3");
      const screenSelect = selectInput(
        [["", gettext("No screen (no You are here)")], ...screenOptions()],
        screenId,
        (value) => {
          screenId =
            state.system.screens.find((s) => String(s.id) === value)?.id ?? "";
          dialog.refresh();
        },
      );
      const presetSelect = selectInput(
        PRESETS.map(([value, label]) => [value, label()]),
        preset,
        (value) => {
          preset = value;
          dialog.refresh();
        },
      );
      controls.append(
        field(gettext("Screen"), screenSelect),
        field(gettext("Resolution"), presetSelect),
      );
      body.appendChild(controls);
      const host = element("div", "wf-screen-host");
      body.appendChild(host);
      const [width, height] = preset.split("x").map(Number);
      requestAnimationFrame(() =>
        mountScaled(host, width, height, screenId || null),
      );
      body.appendChild(
        element(
          "p",
          "small text-muted mt-2",
          gettext(
            "This uses your unsaved changes. Click and drag as if it were the touch screen.",
          ),
        ),
      );
    },
  });
}

addSettingsPreview((container) => {
  container.appendChild(element("div", "form-label", gettext("Preview")));
  const host = element("div", "wf-screen-host");
  container.appendChild(host);
  requestAnimationFrame(() =>
    mountScaled(host, 1920, 1080, state.system.screens[0]?.id ?? null),
  );
});

registerModule({
  init() {
    addAction({
      label: gettext("View as screen"),
      iconName: "tv",
      onClick: openViewAsScreen,
    });
    document
      .getElementById("wfDisplaySettingsModal")
      ?.addEventListener("hidden.bs.modal", destroyViews);
  },
});
