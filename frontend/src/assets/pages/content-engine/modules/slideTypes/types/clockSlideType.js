// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * clockSlideType.js
 * Clock Widget slide type definition
 ************************************************************/

import { gettext, translateHTML } from "../../../../../utils/locales.js";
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
    const config = existingConfig || {};
    return {
      color: config.color || "white",
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/clock-form",
        "Clock Form",
        () => {
          translateHTML(); // Translate after loading template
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
    // Set color selection
    const colorSelect = document.getElementById("choose-color");
    const customColorSection = document.getElementById("custom-color-section");
    const customColorPicker = document.getElementById("custom-color-picker");

    if (colorSelect) {
      // Check if the color is a standard option
      const isStandardColor = [...colorSelect.options].some(
        (opt) => opt.value === config.color,
      );

      if (isStandardColor) {
        colorSelect.value = config.color;
        if (customColorSection) customColorSection.style.display = "none";
      } else {
        // It's a custom color
        colorSelect.value = "custom";
        if (customColorSection) customColorSection.style.display = "block";
        if (customColorPicker) customColorPicker.value = config.color;
      }
    }

    // Update preview
    this.updatePreviewColor(config.color);
  },

  setElementValue(selector, value) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.value = value;
  },

  updatePreviewColor(color) {
    const clockPreview = document.getElementById("clock-preview");
    if (clockPreview) {
      clockPreview.style.color = color;
    }
  },

  updateClockPreview() {
    const clockPreview = document.getElementById("clock-preview");
    if (!clockPreview) return;

    const now = new Date();
    let hours = now.getHours();
    let minutes = now.getMinutes();
    let seconds = now.getSeconds();

    hours = hours < 10 ? "0" + hours : hours;
    minutes = minutes < 10 ? "0" + minutes : minutes;
    seconds = seconds < 10 ? "0" + seconds : seconds;

    clockPreview.textContent = `${hours}:${minutes}:${seconds}`;
  },

  setupFormEventListeners() {
    const colorSelect = document.getElementById("choose-color");
    const customColorSection = document.getElementById("custom-color-section");
    const customColorPicker = document.getElementById("custom-color-picker");

    if (!colorSelect) {
      setTimeout(() => this.setupFormEventListeners(), 100);
      return;
    }

    this._controller = new AbortController();
    const { signal } = this._controller;

    colorSelect.addEventListener(
      "change",
      (event) => {
        if (event.target.value === "custom") {
          if (customColorSection) customColorSection.style.display = "block";
          this.updatePreviewColor(customColorPicker?.value || "#ffffff");
        } else {
          if (customColorSection) customColorSection.style.display = "none";
          this.updatePreviewColor(event.target.value);
        }
      },
      { signal },
    );

    customColorPicker?.addEventListener(
      "input",
      (event) => {
        if (colorSelect.value === "custom") {
          this.updatePreviewColor(event.target.value);
        }
      },
      { signal },
    );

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

  async generateSlide(config) {
    const params = {
      color: config.color || "white",
    };

    return generateSlideUrl("/slide-types/clock", params, "Clock");
  },

  extractFormData() {
    const colorSelect = document.getElementById("choose-color");
    const customColorPicker = document.getElementById("custom-color-picker");

    let color = "white";
    if (colorSelect) {
      if (colorSelect.value === "custom") {
        color = customColorPicker?.value || "#ffffff";
      } else {
        color = colorSelect.value;
      }
    }

    return {
      color: color,
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    // Basic validation - color should be set
    if (!data.color) {
      alert("Please select a color for the clock.");
      return false;
    }

    return true;
  },

  generateSlideData() {
    const config = this.extractFormData();

    return {
      backgroundColor: "transparent",
      slideTypeId: 7,
      config: config,
      integrationName: "Clock",
    };
  },
};
