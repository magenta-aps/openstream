/************************************************************
 * newstickerSlideType.js
 * News Ticker slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { newstickerSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "./appearanceControls.js";
import {
  elementValueSetters,
  fetchSlideTypeJson,
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
  getElementValue,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const NewstickerSlideType = {
  name: gettext("Newsticker"),
  description: "Scrolling news ticker with clock and weather",
  categoryId: 3, // Newsfeed category

  ...getDefaultSlideSettings(),
  ...elementValueSetters,

  _weatherLocations: null,

  async fetchWeatherLocations() {
    if (this._weatherLocations) return this._weatherLocations;

    try {
      const data = await fetchSlideTypeJson(
        "/api/rss/weather/locations/",
        "weather locations",
      );
      this._weatherLocations = data.locations || [];
      return this._weatherLocations;
    } catch (error) {
      console.error("Error fetching weather locations:", error);
      return [];
    }
  },

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(newstickerSpec, migrateLightMode(existingConfig));
  },

  async generateForm(existingConfig = null) {
    try {
      const weatherLocations = await this.fetchWeatherLocations();
      this.currentWeatherLocations = weatherLocations;
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/newsticker-form",
        "Newsticker Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Newsticker form:", error);
      return getErrorTemplate(
        `Could not initialize Newsticker form: ${error.message}`,
        "Newsticker Form",
      );
    }
  },

  populateFormData(config) {
    this.populateWeatherLocationOptions(config.selectedLocation);

    // Set form values
    this.setElementChecked("showNews-input", config.showNews);
    this.setElementChecked("showClock-input", config.showClock);
    this.setElementChecked("showWeather-input", config.showWeather);
    this.setElementValue("ticker-speed-input", config.tickerSpeed);
    this.setElementValue("weather-location-input", config.selectedLocation);
    populateAppearanceControls(config, { spec: newstickerSpec });
  },

  populateWeatherLocationOptions(selectedLocation) {
    const locationSelect = document.getElementById("weather-location-input");
    if (!locationSelect || !this.currentWeatherLocations) return;

    locationSelect.innerHTML = `<option value="">${gettext("Select location...")}</option>`;

    this.currentWeatherLocations.forEach((location) => {
      const option = document.createElement("option");
      option.value = location;
      option.textContent = location;
      option.selected = location === selectedLocation;
      locationSelect.appendChild(option);
    });
  },

  setupFormEventListeners() {
    // No specific event listeners needed for this slide type
    // but keeping the structure for consistency
  },

  cleanupFormEventListeners() {
    this.currentWeatherLocations = null;
  },

  // The slide is rendered from the saved config as-is, not through
  // getDefaultConfig, so the lightMode migration has to run here as well.
  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/newsticker",
      encodeParams(newstickerSpec, migrateLightMode(config)),
      "Newsticker",
    );
  },

  extractFormData() {
    return {
      showNews: getElementChecked("showNews-input"),
      showClock: getElementChecked("showClock-input"),
      showWeather: getElementChecked("showWeather-input"),
      selectedLocation: getElementValue("weather-location-input"),
      tickerSpeed: Number(getElementValue("ticker-speed-input")) || 80,
      ...extractAppearanceConfig(),
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    // At least one component must be enabled
    if (!data.showNews && !data.showClock && !data.showWeather) {
      alert("Please enable at least one component (News, Clock, or Weather).");
      return false;
    }

    // If weather is enabled, location must be selected
    if (data.showWeather && !data.selectedLocation) {
      alert("Please select a weather location when weather is enabled.");
      return false;
    }

    return true;
  },

  generateSlideData() {
    const defaults = getDefaultSlideSettings();

    // Don't hardcode sizes - let the aspect ratio presets handle it
    return {
      backgroundColor: defaults.backgroundColor,
      integrationName: "Newsticker",
    };
  },
};

/**
 * This slide used to be themed by a "Light Mode" checkbox rather than the
 * shared theme select. A config saved with it on means `mist`, and with it off
 * `onyx` — the two themes that reproduce those looks; without this, every light
 * ticker already out on a display would come back dark.
 *
 * The spec's `aliases` cannot express it — that renames a parameter, and this
 * changes a boolean into a theme name. The mapping is applied both when the
 * form reads the config and when the slide is rendered from it, so a ticker
 * shows light whether or not anyone has opened its form since. The next time
 * the slide is saved it carries `theme` and this stops mattering.
 */
function migrateLightMode(existingConfig) {
  const config = existingConfig || {};
  if (config.theme || config.lightMode === undefined) return config;

  return {
    ...config,
    theme:
      config.lightMode === true || config.lightMode === "true"
        ? "mist"
        : "onyx",
  };
}
