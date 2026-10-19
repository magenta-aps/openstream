/************************************************************
 * clockSlideType.js
 * Clock Widget slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import { formatClockTime } from "../../../../../utils/utils.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { clockSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  extractTextColorConfig,
  populateTextColorControl,
  setupTextColorControl,
} from "./appearanceControls.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const ClockSlideType = {
  name: gettext("Clock"),
  description: "Digital clock widget that updates every second",
  categoryId: 4, // Widgets category
  /** @type {AbortController | null} */
  _controller: null,

  ...getDefaultSlideSettings(),

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(clockSpec, existingConfig);
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/clock-form",
        "Clock Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Clock form:", error);
      return getErrorTemplate(
        `Could not initialize Clock form: ${error.message}`,
        "Clock Form",
      );
    }
  },

  populateFormData(config) {
    populateTextColorControl(config, clockSpec.color.default);
    this.updatePreviewColor(config.color || clockSpec.color.default);
  },

  /**
   * Paint the preview in the chosen colour. The preview sits in the editor's
   * document rather than the slide's, so it is coloured directly instead of
   * through the token the iframe reads.
   *
   * @param {string} color
   */
  updatePreviewColor(color) {
    const clockPreview = document.getElementById("clock-preview");
    if (!clockPreview) return;

    clockPreview.style.color = color;
  },

  updateClockPreview() {
    const clockPreview = document.getElementById("clock-preview");
    if (!clockPreview) return;

    clockPreview.textContent = formatClockTime();
  },

  setupFormEventListeners() {
    if (!document.getElementById("slide-text-color")) {
      setTimeout(() => this.setupFormEventListeners(), 100);
      return;
    }

    this._controller = new AbortController();
    const { signal } = this._controller;

    setupTextColorControl({
      signal,
      onChange: (color) => this.updatePreviewColor(color),
    });

    this.updateClockPreview();
    this.clockInterval = setInterval(() => this.updateClockPreview(), 1000);
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
  },

  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/clock",
      encodeParams(clockSpec, config),
      "Clock",
    );
  },

  extractFormData() {
    return extractTextColorConfig();
  },

  validateSlide() {
    // The only field is a colour taken from the organisation's palette, so
    // there is nothing a user can get wrong.
    return true;
  },

  generateSlideData() {
    return {
      backgroundColor: "transparent",
      integrationName: "Clock",
    };
  },
};
