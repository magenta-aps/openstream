/************************************************************
 * calendarEventsSlideType.js
 * Calendar Events slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { calendarEventsSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import { migrateTextSize } from "../../../../../slide-types/shared/slideTheme.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "./appearanceControls.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const CalendarEventsSlideType = {
  name: gettext("Calendar Events (ICS)"),
  description: "Display upcoming events from an ICS calendar feed",
  categoryId: 1, // API & RSS

  ...getDefaultSlideSettings(),

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(
      calendarEventsSpec,
      migrateLegacyConfig(existingConfig),
    );
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/calendar-events-form",
        "Calendar Events Form",
        () => {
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
    this.setElementValue("scroll-speed-input", config.scrollSpeed);
    this.setElementValue("layout-behavior", config.layout);
    populateAppearanceControls(config, { spec: calendarEventsSpec });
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

  // The slide is rendered from the saved config as-is, not through
  // getDefaultConfig, so the migration has to run here as well.
  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/calendar-events",
      encodeParams(calendarEventsSpec, migrateLegacyConfig(config)),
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
      scrollSpeed: scrollSpeed || 4,
      layout: get("layout-behavior") || "scroll",
      ...extractAppearanceConfig(),
      // Saved with the current theme names; see migrateLegacyThemeNames.
      hasMigratedTheme: true,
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
    return {
      backgroundColor: "transparent",
      integrationName: "Calendar Events",
    };
  },
};

/**
 * Read the px font size this slide saved before the shared text-size step as
 * the closest step. It had two selects, one for the day header and one for
 * the events; the events' is the one read, since they are most of the text,
 * and its old default, 18px, is what an event title renders at the `md` step
 * today.
 */
function migrateLegacyConfig(existingConfig) {
  return migrateTextSize(
    migrateLegacyThemeNames(existingConfig),
    "eventHeaderFontSize",
    18,
  );
}

/**
 * This slide used to have a "Light" and "Dark" theme, but these themes are now called "frost" and "graphite".
 * A config saved with the old names should be migrated to the new names.
 *
 * The shared themes are also called "light" and "dark", so the name alone
 * cannot tell an old config from a new one. extractFormData stamps
 * `hasMigratedTheme` on every config saved from the current form, and only
 * configs without it are migrated.
 */
function migrateLegacyThemeNames(existingConfig) {
  const themeMapping = {
    light: "frost",
    dark: "graphite",
  };

  const legacyTheme = themeMapping[existingConfig?.theme];
  if (!existingConfig?.hasMigratedTheme && legacyTheme) {
    return { ...existingConfig, theme: legacyTheme, hasMigratedTheme: true };
  }

  return existingConfig;
}
