/************************************************************
 * countdownSlideType.js
 * Countdown Widget slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import { getCountdownSegments } from "../../../../../utils/utils.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { countdownSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  getClientTimezone,
  populateTimezoneSelect,
  wallClockToInstant,
} from "../../../../../utils/timezones.js";
import {
  elementValueSetters,
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

const PRESET_COLORS = [
  "white",
  "black",
  "red",
  "blue",
  "green",
  "yellow",
  "orange",
  "purple",
];

/** Retries while waiting for the form template to reach the DOM. */
const SETUP_RETRY_LIMIT = 20;
const SETUP_RETRY_DELAY_MS = 100;

/**
 * Resolve a countdown config to the absolute instant it counts down to.
 *
 * With no `timezone` the target is a bare wall clock and every screen resolves
 * it against its own clock, so there is no single instant to resolve to until
 * some device reads it — which is exactly the point of that mode. Resolving
 * against the local zone is therefore the honest answer for the device asking.
 * @param {{target?: string, timezone?: string}} config
 * @returns {Date | null}
 */
function resolveTargetInstant(config) {
  return wallClockToInstant(config?.target, config?.timezone || undefined);
}

export const CountdownSlideType = {
  name: gettext("Countdown"),
  description: "Counts down to a chosen date and time",
  categoryId: 4, // Widgets category

  ...elementValueSetters,

  /** @type {AbortController | null} */
  _controller: null,
  /** @type {ReturnType<typeof setInterval> | null} */
  _previewInterval: null,
  /** @type {ReturnType<typeof setTimeout> | null} */
  _setupRetry: null,
  _setupAttempts: 0,

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(countdownSpec, existingConfig);
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/countdown-form",
        "Countdown Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Countdown form:", error);
      return getErrorTemplate(
        `Could not initialize Countdown form: ${error.message}`,
        "Countdown Form",
      );
    }
  },

  populateFormData(config) {
    this.setElementValue("countdown-target", config.target);
    this.setElementValue("countdown-message", config.message);
    this.populateLanguage(config.lang);
    this.populateTimezoneMode(config);

    const colorSelect = document.getElementById("countdown-color-select");
    const colorPickerWrapper = document.getElementById(
      "countdown-color-picker-wrapper",
    );
    const colorPicker = document.getElementById("countdown-color-picker");
    if (!colorSelect) return;

    if (PRESET_COLORS.includes(config.color)) {
      colorSelect.value = config.color;
      colorPickerWrapper?.classList.add("d-none");
    } else {
      colorSelect.value = "custom";
      colorPickerWrapper?.classList.remove("d-none");
      if (colorPicker) colorPicker.value = config.color;
    }
  },

  /**
   * Select the saved language. A new countdown starts in the configuring
   * user's own language, which is also what slides saved before the setting
   * existed captured.
   * @param {string} [lang]
   */
  populateLanguage(lang) {
    const select = document.getElementById("countdown-language-select");
    if (!select) return;

    const options = [...select.options].map((option) => option.value);
    const pageLang = document.documentElement.lang;
    select.value =
      [lang, pageLang].find((value) => options.includes(value)) ??
      // The page itself can be in a language the widget has no labels for.
      "en";
  },

  /**
   * Select the saved timezone mode, and fill the zone picker if that mode needs
   * it. The default mode doesn't, and the picker holds every IANA zone, so it
   * is only built once the user actually asks for a fixed zone.
   */
  populateTimezoneMode(config) {
    const isFixed = Boolean(config.timezone);
    const modeInput = document.getElementById(
      isFixed
        ? "countdown-timezone-mode-fixed"
        : "countdown-timezone-mode-local",
    );
    if (modeInput) modeInput.checked = true;

    if (isFixed) this.ensureTimezoneSelect(config.timezone);

    document
      .getElementById("countdown-timezone-wrapper")
      ?.classList.toggle("d-none", !isFixed);
  },

  /**
   * Build the zone picker on first use, defaulting to the configuring user's
   * own zone.
   * @param {string} [selected]
   */
  ensureTimezoneSelect(selected) {
    const select = document.getElementById("countdown-timezone");
    if (!select || select.options.length > 0) return;

    populateTimezoneSelect(select, selected || getClientTimezone());
  },

  /** @returns {string} The chosen IANA zone, or "" for each screen's own time. */
  getSelectedTimezone() {
    const isFixed = document.getElementById(
      "countdown-timezone-mode-fixed",
    )?.checked;
    if (!isFixed) return "";

    return document.getElementById("countdown-timezone")?.value || "";
  },

  /**
   * Spell out what the chosen date, mode and zone actually mean, so the two
   * modes are distinguishable without having to reason about timezones.
   */
  updateTargetSummary() {
    const summaryEl = document.getElementById("countdown-target-summary");
    if (!summaryEl) return;

    const config = this.extractFormData();
    summaryEl.classList.remove("text-danger");

    const instant = resolveTargetInstant(config);
    if (!instant) {
      summaryEl.textContent = "";
      return;
    }

    if (instant.getTime() <= Date.now()) {
      summaryEl.classList.add("text-danger");
      summaryEl.textContent = gettext(
        "This time has already passed, so the message will show right away.",
      );
      return;
    }

    if (!config.timezone) {
      summaryEl.textContent = gettext(
        "Every screen reaches zero at %(time)s on its own clock.",
      ).replace("%(time)s", this.formatWallClock(config.target));
      return;
    }

    // The instant is the same everywhere, so showing it in the configuring
    // user's own zone is what tells them whether the pinned zone is the one
    // they meant.
    let summary = gettext("Every screen reaches zero at %(time)s in %(zone)s.")
      .replace("%(time)s", this.formatWallClock(config.target))
      .replace("%(zone)s", config.timezone.replace(/_/g, " "));

    const clientZone = getClientTimezone();
    if (clientZone && clientZone !== config.timezone) {
      summary += ` ${gettext("That is %(time)s where you are.").replace(
        "%(time)s",
        instant.toLocaleString(document.documentElement.lang || undefined, {
          dateStyle: "short",
          timeStyle: "short",
        }),
      )}`;
    }

    summaryEl.textContent = summary;
  },

  /**
   * Render a datetime-local value in the user's own locale format, without
   * shifting it into any timezone (it is a bare wall clock).
   * @param {string} value
   */
  formatWallClock(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? "");
    if (!match) return value ?? "";

    const [, year, month, day, hour, minute] = match.map(Number);
    return new Date(year, month - 1, day, hour, minute).toLocaleString(
      document.documentElement.lang || undefined,
      { dateStyle: "short", timeStyle: "short" },
    );
  },

  getSelectedColor() {
    const colorSelect = document.getElementById("countdown-color-select");
    if (!colorSelect) return "white";

    if (colorSelect.value === "custom") {
      return (
        document.getElementById("countdown-color-picker")?.value || "#ffffff"
      );
    }

    return colorSelect.value;
  },

  updatePreview() {
    const previewEl = document.getElementById("countdown-preview");
    if (!previewEl) return;

    const config = this.extractFormData();
    previewEl.style.color = config.color;
    this.updateTargetSummary();

    // Resolved the same way the widget will resolve it, so the preview and the
    // screen agree in both timezone modes.
    const instant = resolveTargetInstant(config);
    if (!instant) {
      previewEl.replaceChildren(
        this.createPreviewMessage(gettext("Choose a date and time")),
      );
      return;
    }

    const remaining = instant.getTime() - Date.now();
    if (remaining <= 0) {
      previewEl.replaceChildren(
        this.createPreviewMessage(
          config.message || gettext("Countdown finished"),
        ),
      );
      return;
    }

    previewEl.replaceChildren(
      // In the chosen language, so the preview matches the screen.
      ...getCountdownSegments(remaining, config.lang).map((segment) => {
        const segmentEl = document.createElement("div");

        const valueEl = document.createElement("div");
        valueEl.className = "fs-2 lh-1";
        valueEl.textContent = segment.value;

        const labelEl = document.createElement("div");
        labelEl.className = "small text-uppercase fw-normal";
        labelEl.textContent = segment.label;

        segmentEl.append(valueEl, labelEl);
        return segmentEl;
      }),
    );
  },

  createPreviewMessage(text) {
    const messageEl = document.createElement("div");
    messageEl.className = "fs-4";
    messageEl.textContent = text;
    return messageEl;
  },

  setupFormEventListeners() {
    const targetInput = document.getElementById("countdown-target");
    const messageInput = document.getElementById("countdown-message");
    const languageSelect = document.getElementById("countdown-language-select");
    const colorSelect = document.getElementById("countdown-color-select");
    const colorPickerWrapper = document.getElementById(
      "countdown-color-picker-wrapper",
    );
    const colorPicker = document.getElementById("countdown-color-picker");
    const timezoneSelect = document.getElementById("countdown-timezone");
    const timezoneWrapper = document.getElementById(
      "countdown-timezone-wrapper",
    );
    const modeInputs = document.querySelectorAll(
      "input[name='countdown-timezone-mode']",
    );

    if (!targetInput || !colorSelect) {
      // The form template may not have reached the DOM yet. Keep the handle so
      // cleanup can cancel the retry — otherwise closing the modal inside this
      // window leaves a preview interval running with nothing to clear it.
      if (this._setupAttempts >= SETUP_RETRY_LIMIT) {
        console.warn("Countdown form did not appear; skipping form listeners");
        return;
      }

      this._setupAttempts++;
      this._setupRetry = setTimeout(
        () => this.setupFormEventListeners(),
        SETUP_RETRY_DELAY_MS,
      );
      return;
    }

    this.cleanupFormEventListeners();
    this._controller = new AbortController();
    const { signal } = this._controller;

    const update = () => this.updatePreview();

    targetInput.addEventListener("input", update, { signal });
    messageInput?.addEventListener("input", update, { signal });
    languageSelect?.addEventListener("change", update, { signal });
    colorPicker?.addEventListener("input", update, { signal });
    timezoneSelect?.addEventListener("change", update, { signal });

    modeInputs.forEach((input) =>
      input.addEventListener(
        "change",
        (event) => {
          const isFixed = event.target.value === "fixed";
          // Build the picker before revealing it — and before reading a zone
          // out of it, since it starts empty in the default mode.
          if (isFixed) this.ensureTimezoneSelect();
          timezoneWrapper?.classList.toggle("d-none", !isFixed);
          update();
        },
        { signal },
      ),
    );

    colorSelect.addEventListener(
      "change",
      (event) => {
        colorPickerWrapper?.classList.toggle(
          "d-none",
          event.target.value !== "custom",
        );
        update();
      },
      { signal },
    );

    this.updatePreview();
    this._previewInterval = setInterval(update, 1000);
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
    if (this._previewInterval) {
      clearInterval(this._previewInterval);
      this._previewInterval = null;
    }
    if (this._setupRetry) {
      clearTimeout(this._setupRetry);
      this._setupRetry = null;
    }
    this._setupAttempts = 0;
  },

  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/countdown",
      encodeParams(countdownSpec, {
        ...config,
        // Two shapes, both of which `new Date()` parses in the widget:
        //
        // - no timezone: the bare wall clock travels as typed and each screen
        //   resolves it against its own clock, so screens in different
        //   countries reach zero at their own local time (a New Year
        //   countdown).
        // - a timezone: resolved to an absolute instant with its UTC offset
        //   here, so every screen reaches zero at the same moment (a live
        //   stream).
        //
        // The conversion is deterministic given (wall clock, zone), so doing it
        // here rather than at save time keeps the stored config readable and
        // cannot drift out of sync with the wall clock the user typed.
        //
        // `lang` comes from the stored config only: the slide URL is
        // regenerated on whatever device renders the slide (see
        // _renderIframe), and the labels must follow the language chosen in
        // the form, not that device's.
        target: this.resolveTargetParam(config),
      }),
      "Countdown",
    );
  },

  /**
   * @param {{target?: string, timezone?: string}} config
   * @returns {string} A wall clock or an absolute instant, per the mode.
   */
  resolveTargetParam(config) {
    if (!config.target) return "";
    if (!config.timezone) return config.target;

    // Unresolvable means a target the form would not accept, or a saved zone
    // the rendering browser does not know. Sending the wall clock as typed
    // makes the screen count to that time on its own clock — off by the zone
    // difference at worst, which beats a slide that does not render.
    const instant = wallClockToInstant(config.target, config.timezone);
    return instant ? instant.toISOString() : config.target;
  },

  extractFormData() {
    return {
      target: document.getElementById("countdown-target")?.value || "",
      // "" keeps the wall clock relative to each screen; an IANA zone pins it.
      timezone: this.getSelectedTimezone(),
      message:
        document.getElementById("countdown-message")?.value?.trim() || "",
      color: this.getSelectedColor(),
      // Chosen in the form rather than taken from whoever configures the slide
      // or whichever screen shows it: a screen in slideshow-player mode has no
      // user language, and the audience is not necessarily the editor.
      lang:
        document.getElementById("countdown-language-select")?.value ||
        document.documentElement.lang,
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    if (!resolveTargetInstant(data)) {
      // A valid date and time that only fails in its zone is the zone's fault,
      // and the user should be told so rather than to pick a date again.
      const zoneIsTheProblem =
        data.timezone && wallClockToInstant(data.target) !== null;

      alert(
        zoneIsTheProblem
          ? gettext(
              "This browser does not support the chosen timezone. Please choose another.",
            )
          : gettext("Please choose when the countdown should be finished."),
      );
      return false;
    }

    if (!data.message) {
      alert(
        gettext(
          "Please provide a message to show when the countdown is finished.",
        ),
      );
      return false;
    }

    return true;
  },

  generateSlideData() {
    return {
      ...getDefaultSlideSettings(),
      gridWidth: 800,
      gridHeight: 250,
    };
  },
};
