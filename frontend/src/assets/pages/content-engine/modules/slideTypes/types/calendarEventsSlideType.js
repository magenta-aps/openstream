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
  name: "Calendar Events",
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
      scrollSpeed: config.scrollSpeed || 5,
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
    // No specific event listeners needed for this slide type
    // but keeping the structure for consistency
  },

  cleanupFormEventListeners() {
    // No cleanup needed for this slide type
  },

  async generateSlide(config) {
    const params = {
      mode: queryParams.mode,
      icsUrl: config.icsUrl || "",
      maxDays: config.maxDays || 7,
      dayHeaderFontSize: config.dayHeaderFontSize || "20",
      eventHeaderFontSize: config.eventHeaderFontSize || "18",
      theme: config.theme || "light",
      scrollSpeed: config.scrollSpeed || 5,
      layout: config.layout || "scroll",
    };

    return generateSlideUrl(
      "/slide-types/calendar-events",
      params,
      "Calendar Events",
    );
  },

  extractFormData() {
    const icsUrl =
      document.getElementById("calendar-events-ics-url")?.value?.trim() || "";
    const maxDaysRaw = document.getElementById(
      "calendar-events-max-days",
    )?.value;
    const maxDays = parseInt(maxDaysRaw, 10);
    const dayHeaderFontSize = document.getElementById(
      "calendar-events-day-header-font-size",
    )?.value;
    const eventHeaderFontSize = document.getElementById(
      "calendar-events-event-header-font-size",
    )?.value;
    const theme = document.getElementById("calendar-events-theme")?.value;
    const scrollSpeed = parseInt(
      document.getElementById("scroll-speed-input")?.value,
      10,
    );
    const layout = document.getElementById("layout-behavior")?.value;

    return {
      icsUrl,
      maxDays: Number.isFinite(maxDays) && maxDays > 0 ? maxDays : 7,
      dayHeaderFontSize: dayHeaderFontSize || "20",
      eventHeaderFontSize: eventHeaderFontSize || "18",
      theme: theme || "light",
      scrollSpeed: scrollSpeed || 5,
      layout: layout || "scroll",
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
