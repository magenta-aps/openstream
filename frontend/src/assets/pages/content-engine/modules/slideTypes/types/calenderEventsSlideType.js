// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/************************************************************
 * calenderEventsSlideType.js
 * Calendar Events slide type definition
 ************************************************************/

import { gettext, translateHTML } from "../../../../../utils/locales.js";
import { SlideTypeUtils } from "../slideTypeRegistry.js";

export const CalenderEventsSlideType = {
  name: "Calendar Events",
  description: "Display upcoming events from an ICS calendar feed",
  categoryId: 1, // API & RSS

  ...SlideTypeUtils.getDefaultSlideSettings(),

  getDefaultConfig(existingConfig = {}) {
    const config = existingConfig || {};
    return {
      icsUrl: config.icsUrl || "",
      maxDays: config.maxDays || 7,
      title: config.title || "",
    };
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await SlideTypeUtils.loadFormTemplateWithCallback(
        "/slide-types/calender-events-form",
        "Calendar Events Form",
        () => {
          translateHTML();
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Calendar Events form:", error);
      return SlideTypeUtils.getErrorTemplate(
        `Could not initialize Calendar Events form: ${error.message}`,
        "Calendar Events Form",
      );
    }
  },

  populateFormData(config) {
    this.setElementValue("calender-events-ics-url", config.icsUrl);
    this.setElementValue("calender-events-max-days", config.maxDays);
    this.setElementValue("calender-events-title", config.title);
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
      icsUrl: config.icsUrl || "",
      maxDays: config.maxDays || 7,
      title: config.title || "",
    };

    return SlideTypeUtils.generateSlideUrl(
      "/slide-types/calender-events",
      params,
      "Calendar Events",
    );
  },

  extractFormData() {
    const icsUrl = document.getElementById("calender-events-ics-url")?.value?.trim() || "";
    const maxDaysRaw = document.getElementById("calender-events-max-days")?.value;
    const maxDays = parseInt(maxDaysRaw, 10);
    const title = document.getElementById("calender-events-title")?.value?.trim() || "";

    return {
      icsUrl,
      maxDays: Number.isFinite(maxDays) && maxDays > 0 ? maxDays : 7,
      title,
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
      slideTypeId: 14,
      config,
      integrationName: "Calendar Events",
    };
  },
};
