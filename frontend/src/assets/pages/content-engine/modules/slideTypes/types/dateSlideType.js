/**
 * @typedef {Object} DomCtx
 * @property {HTMLSelectElement} weekdaySelectEl - the selection element for the weekday value
 * @property {HTMLSelectElement} daySelectEl - the selection element for the day value
 * @property {HTMLSelectElement} monthSelectEl - the selection element for the month value
 * @property {HTMLElement} previewEl - the preview element
 * @property {() => void} resetCtx - used for reseting the contexct between form generation
 */

import { gettext } from "../../../../../utils/locales";
import { createFormattedDate } from "../../../../../utils/utils";
import { encodeParams } from "../../../../../slide-types/shared/paramSpec.js";
import { dateSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import { migrateTextSize } from "../../../../../slide-types/shared/slideTheme.js";
import {
  extractAppearanceConfig,
  extractTextColorConfig,
  populateAppearanceControls,
  populateTextColorControl,
  setupTextColorControl,
} from "./appearanceControls.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils";

/**
 * @returns {DomCtx}
 */
function initDomCtx() {
  /** @type {DomCtx} */
  const domCtxPrimitive = {
    weekdaySelectEl: undefined,
    daySelectEl: undefined,
    monthSelectEl: undefined,
    previewEl: undefined,
    resetCtx() {
      this.weekdaySelectEl = undefined;
      this.daySelectEl = undefined;
      this.monthSelectEl = undefined;
      this.previewEl = undefined;
    },
  };

  return {
    get weekdaySelectEl() {
      if (!domCtxPrimitive.weekdaySelectEl) {
        const weekdaySelectEl = document.getElementById(
          "date-format-weekday-select",
        );
        if (!(weekdaySelectEl instanceof HTMLSelectElement)) {
          console.error("Expected select element");
          return undefined;
        }

        domCtxPrimitive.weekdaySelectEl = weekdaySelectEl;
      }

      return domCtxPrimitive.weekdaySelectEl;
    },

    get daySelectEl() {
      if (!domCtxPrimitive.daySelectEl) {
        const daySelectEl = document.getElementById("date-format-day-select");
        if (!(daySelectEl instanceof HTMLSelectElement)) {
          console.error("Expected select element");
          return undefined;
        }

        domCtxPrimitive.daySelectEl = daySelectEl;
      }

      return domCtxPrimitive.daySelectEl;
    },

    get monthSelectEl() {
      if (!domCtxPrimitive.monthSelectEl) {
        const monthSelectEl = document.getElementById(
          "date-format-month-select",
        );
        if (!(monthSelectEl instanceof HTMLSelectElement)) {
          console.error("Expected select element");
          return undefined;
        }

        domCtxPrimitive.monthSelectEl = monthSelectEl;
      }

      return domCtxPrimitive.monthSelectEl;
    },

    get previewEl() {
      if (!domCtxPrimitive.previewEl) {
        domCtxPrimitive.previewEl = document.getElementById(
          "date-format-preview",
        );
      }

      return domCtxPrimitive.previewEl;
    },
    resetCtx() {
      domCtxPrimitive.resetCtx();
    },
  };
}

/** @typedef {"narrow" | "short" | "long"} WeekdayValues */
/** @typedef {"2-digit" | "numeric"} DayValues */
/** @typedef {"narrow" | "short" | "long" | "2-digit" | "numeric"} MonthValues */

/**
 * @typedef {Object} CurrentData
 * @property {WeekdayValues} [CurrentData.weekday]
 * @property {DayValues} [CurrentData.day]
 * @property {MonthValues} [CurrentData.month]
 * @property {string} [CurrentData.lang] Language the slide was configured in.
 */

/**
 * @returns {CurrentData}
 */
function initCurrentData() {
  /** @type {CurrentData} */
  const currentDataPrimitive = {
    weekday: undefined,
    day: undefined,
    month: undefined,
  };

  return {
    get weekday() {
      return currentDataPrimitive.weekday;
    },

    set weekday(value) {
      // if the value is taken from a element value, then we need to check and cant depend on types
      if (value?.length === 0) {
        currentDataPrimitive.weekday = undefined;
        return;
      }
      if (!["narrow", "short", "long"].includes(value)) {
        console.error(
          "Expected string value to have characters equal to a weekday value",
        );
        return;
      }

      currentDataPrimitive.weekday = value;
    },

    get day() {
      return currentDataPrimitive.day;
    },

    set day(value) {
      // if the value is taken from a element value, then we need to check and cant depend on types
      if (value?.length === 0) {
        currentDataPrimitive.day = undefined;
        return;
      }
      if (!["2-digit", "numeric"].includes(value)) {
        console.error(
          "Expected string value to have characters equal to a day value",
        );
        return;
      }

      currentDataPrimitive.day = value;
    },

    get month() {
      return currentDataPrimitive.month;
    },

    set month(value) {
      // if the value is taken from a element value, then we need to check and cant depend on types
      if (value?.length === 0) {
        currentDataPrimitive.month = undefined;
        return;
      }
      if (!["2-digit", "numeric", "narrow", "short", "long"].includes(value)) {
        console.error(
          "Expected string value to have characters equal to a day value",
        );
        return;
      }

      currentDataPrimitive.month = value;
    },
  };
}

export const DateSlideType = {
  name: gettext("Date"),
  description: "Date widget with formatting functionality",
  categoryId: 4,

  /** @type {AbortController | null} */
  _controller: null,
  /** @type {DomCtx} */
  _domCtx: initDomCtx(),
  /** @type {CurrentData} */
  _currentData: initCurrentData(),

  // Slidetype functions

  /**
   * @param {CurrentData} existingConfig
   */
  async generateForm(existingConfig = null) {
    return await loadFormTemplateWithCallback(
      "/slide-types/date-form",
      "Date Form",
      () => {
        // reset between forms
        this._domCtx.resetCtx();

        if (!existingConfig) {
          this.initDateWidget();
        } else {
          this.useExistingConfig(existingConfig);
        }

        this.populateAppearance(existingConfig);
        this.initEventListeners();

        // initial render of preview
        this.updatePreview();
      },
    );
  },

  /**
   * @returns {CurrentData & {lang: string}}
   */
  extractFormData() {
    return {
      ...this._currentData,
      ...extractAppearanceConfig(),
      ...extractTextColorConfig(),
      // Captured while the slide is configured: the weekday and month names
      // have to be formatted in the language of the person setting the date up,
      // not in the language of the screen that ends up showing it. See
      // generateSlide.
      lang: document.documentElement.lang,
    };
  },

  validateSlide() {
    const data = this.extractFormData();
    if (!data.weekday && !data.day && !data.month) {
      alert(gettext("At least one selected format option is required"));

      return false;
    }

    return true;
  },

  /**
   * @param {CurrentData} config
   */
  generateSlide(config) {
    // The parts the user left out have no default, so encodeParams drops them
    // and the widget renders only what was chosen.
    return generateSlideUrl(
      "/slide-types/date",
      encodeParams(dateSpec, {
        ...migrateLegacyConfig(config),
        // The slide URL is regenerated on whatever device renders the slide
        // (see _renderIframe), and a screen running in slideshow-player mode
        // has no user language, so the language travels with the config.
        // Slides saved before that was the case fall back to the rendering
        // document.
        lang: config.lang || document.documentElement.lang,
      }),
      "Date widget",
    );
  },

  generateSlideData() {
    return {
      ...getDefaultSlideSettings(),
      gridWidth: 400,
    };
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
  },

  // component functions

  initDateWidget() {
    // date format
    const weekdaySelectEl = this._domCtx.weekdaySelectEl;
    // @ts-ignore-error - weekday select element value is a string, the value is checked in the .weekday select
    this._currentData.weekday = weekdaySelectEl.value;

    const daySelectEl = this._domCtx.daySelectEl;
    // @ts-ignore-error - day select element value is a string, the value is checked in the .day select
    this._currentData.day = daySelectEl.value;

    const monthSelectEl = this._domCtx.monthSelectEl;
    // @ts-ignore-error - month select element value is a string, the value is checked in the .month select
    this._currentData.month = monthSelectEl.value;
  },

  /**
   * @param {CurrentData} existingConfig
   */
  useExistingConfig(existingConfig) {
    // date format
    const weekdaySelectEl = this._domCtx.weekdaySelectEl;
    if (existingConfig.weekday) {
      this._currentData.weekday = existingConfig.weekday;
      weekdaySelectEl.value = this._currentData.weekday;
    }

    const daySelectEl = this._domCtx.daySelectEl;
    if (existingConfig.day) {
      this._currentData.day = existingConfig.day;
      daySelectEl.value = existingConfig.day;
    }

    const monthSelectEl = this._domCtx.monthSelectEl;
    if (existingConfig.month) {
      this._currentData.month = existingConfig.month;
      monthSelectEl.value = existingConfig.month;
    }
  },

  /**
   * Fill the appearance controls from a config (or their defaults). The date
   * takes a colour rather than a theme — it is a transparent overlay, so a
   * theme would reach it as one value — but it does take the shared text-size
   * step, which populateAppearanceControls fills. The theme select is not on
   * this form, and that call skips what is not there.
   */
  populateAppearance(existingConfig) {
    const config = migrateLegacyConfig(existingConfig);

    populateAppearanceControls(config, { spec: dateSpec });
    populateTextColorControl(config, dateSpec.color.default);
    this.updatePreviewColor(config.color || dateSpec.color.default);
  },

  /**
   * Paint the preview in the chosen colour. The preview sits in the editor's
   * document rather than the slide's, so it is coloured directly.
   *
   * @param {string} color
   */
  updatePreviewColor(color) {
    const previewEl = this._domCtx.previewEl;
    if (!previewEl) return;

    previewEl.style.color = color;
  },

  initEventListeners() {
    this._controller = new AbortController();
    const { signal } = this._controller;
    this._domCtx.weekdaySelectEl.addEventListener("change", setWeekday, {
      signal,
    });
    this._domCtx.daySelectEl.addEventListener("change", setDay, { signal });
    this._domCtx.monthSelectEl.addEventListener("change", setMonth, { signal });

    setupTextColorControl({
      signal,
      onChange: (color) => this.updatePreviewColor(color),
    });
  },

  /**
   * @description
   * Will set the weekday value, expected to be called by an event listener function
   * @param {string} value
   */
  setWeekday(value) {
    // @ts-ignore-error - weekday select element value is a string, the value is checked in the .weekday select
    this._currentData.weekday = value;
    this.updatePreview();
  },

  /**
   * @description
   * Will set the day value, expected to be called by an event listener function
   * @param {string} value
   */
  setDay(value) {
    // @ts-ignore-error - day select element value is a string, the value is checked in the .day select
    this._currentData.day = value;
    this.updatePreview();
  },

  /**
   * @description
   * Will set the month value, expected to be called by an event listener function
   * @param {string} value
   */
  setMonth(value) {
    // @ts-ignore-error - month select element value is a string, the value is checked in the .month select
    this._currentData.month = value;
    this.updatePreview();
  },

  updatePreview() {
    const previewEl = this._domCtx.previewEl;
    let text;

    if (
      !this._currentData.weekday &&
      !this._currentData.day &&
      !this._currentData.month
    ) {
      text = gettext("At least one selected format option is required");
    } else {
      const lang = document.documentElement.lang;
      text = createFormattedDate(lang, {
        weekday: this._currentData.weekday,
        day: this._currentData.day,
        month: this._currentData.month,
      });
    }

    previewEl.textContent = text;
  },
};

// Event listeners

/**
 * @param {Event} event
 */
function setWeekday(event) {
  // expecting a select element
  const target = /** @type {HTMLSelectElement} */ (event.target);

  DateSlideType.setWeekday(target.value);
}

/**
 * @param {Event} event
 */
function setDay(event) {
  // expecting a select element
  const target = /** @type {HTMLSelectElement} */ (event.target);

  DateSlideType.setDay(target.value);
}

/**
 * @param {Event} event
 */
function setMonth(event) {
  // expecting a select element
  const target = /** @type {HTMLSelectElement} */ (event.target);

  DateSlideType.setMonth(target.value);
}

/**
 * Read the px font size this widget saved before the shared text-size step as
 * the closest step. The date renders at 100px at the `md` step, the same as
 * the old input's default. That input went up to 500px; anything past 200px is
 * capped at the largest step.
 */
function migrateLegacyConfig(existingConfig) {
  return migrateTextSize(existingConfig, "fontSize", 100);
}
