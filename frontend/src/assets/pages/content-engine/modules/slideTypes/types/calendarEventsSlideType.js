// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * calendarEventsSlideType.js
 * Calendar Events slide type definition
 ************************************************************/

import { gettext, translateHTML } from "../../../../../utils/locales.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";
import { queryParams } from "../../../../../utils/utils.js";

export const CalendarEventsSlideType = {
  name: gettext("Calendar Events (ICS)"),
  description: "Display upcoming events from an ICS calendar feed",
  categoryId: 1, // API & RSS

  ...getDefaultSlideSettings(),

  getDefaultConfig(existingConfig = {}) {
    const config = existingConfig || {};
    return {
      icsUrl: config.icsUrl || "",
      maxDays: config.maxDays || 7,
      dayHeaderFontSize: config.dayHeaderFontSize || "20",
      eventHeaderFontSize: config.eventHeaderFontSize || "18",
      theme: config.theme || "light",
      scrollSpeed: config.scrollSpeed || 4,
      layout: config.layout || "scroll",
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/calendar-events-form",
        "Calendar Events Form",
        () => {
          translateHTML();
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Calendar Events form:", error);
      return getErrorTemplate(
        `Could not initialize Calendar Events form: ${error.message}`,
        "Calendar Events Form",
      );
    }
  },

  populateFormData(config) {
    this.setElementValue("calendar-events-ics-url", config.icsUrl);
    this.setElementValue("calendar-events-max-days", config.maxDays);
    this.setElementValue(
      "calendar-events-day-header-font-size",
      config.dayHeaderFontSize,
    );
    this.setElementValue(
      "calendar-events-event-header-font-size",
      config.eventHeaderFontSize,
    );
    this.setElementValue("calendar-events-theme", config.theme);
    this.setElementValue("scroll-speed-input", config.scrollSpeed);
    this.setElementValue("layout-behavior", config.layout);
  },

  setElementValue(id, value) {
    const element = document.getElementById(id);
    if (element) element.value = value ?? "";
  },

  setupFormEventListeners() {
    const layoutSelect = document.getElementById("layout-behavior");
    const scrollSpeedContainer = document.getElementById(
      "scroll-speed-container",
    );
    if (!layoutSelect || !scrollSpeedContainer) return;

    this._controller?.abort();
    this._controller = new AbortController();
    const { signal } = this._controller;

    const toggleScrollSpeed = () => {
      scrollSpeedContainer.style.display =
        layoutSelect.value === "static" ? "none" : "";
    };

    toggleScrollSpeed();
    layoutSelect.addEventListener("change", toggleScrollSpeed, { signal });

    const scrollSpeedInput = document.getElementById("scroll-speed-input");
    const scrollSpeedDisplay = document.getElementById("scroll-speed-display");
    if (scrollSpeedInput && scrollSpeedDisplay) {
      scrollSpeedDisplay.textContent = scrollSpeedInput.value;
      scrollSpeedInput.addEventListener(
        "input",
        () => {
          scrollSpeedDisplay.textContent = scrollSpeedInput.value;
        },
        { signal },
      );
    }
  },

  cleanupFormEventListeners() {
    this._controller?.abort();
    this._controller = null;
  },

  async generateSlide(config) {
    const params = {
      mode: queryParams.mode,
      icsUrl: config.icsUrl || "",
      maxDays: config.maxDays || 7,
      dayHeaderFontSize: config.dayHeaderFontSize || "20",
      eventHeaderFontSize: config.eventHeaderFontSize || "18",
      theme: config.theme || "light",
      scrollSpeed: config.scrollSpeed || 4,
      layout: config.layout || "scroll",
    };

    return generateSlideUrl(
      "/slide-types/calendar-events",
      params,
      "Calendar Events",
    );
  },

  extractFormData() {
    const get = (id) => document.getElementById(id)?.value;
    const maxDays = parseInt(get("calendar-events-max-days"), 10);
    const scrollSpeed = parseInt(get("scroll-speed-input"), 10);

    return {
      icsUrl: get("calendar-events-ics-url")?.trim() || "",
      maxDays:
        Number.isFinite(maxDays) && maxDays >= 1 && maxDays <= 365
          ? maxDays
          : 7,
      dayHeaderFontSize: get("calendar-events-day-header-font-size") || "20",
      eventHeaderFontSize:
        get("calendar-events-event-header-font-size") || "18",
      theme: get("calendar-events-theme") || "light",
      scrollSpeed: scrollSpeed || 4,
      layout: get("layout-behavior") || "scroll",
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    if (!data.icsUrl) {
      alert(gettext("Please provide an ICS calendar URL."));
      return false;
    }

    try {
      new URL(data.icsUrl);
    } catch {
      alert(gettext("Please provide a valid ICS calendar URL."));
      return false;
    }

    return true;
  },

  generateSlideData() {
    const config = this.extractFormData();

    return {
      backgroundColor: "transparent",
      config,
      integrationName: "Calendar Events",
    };
  },
};
