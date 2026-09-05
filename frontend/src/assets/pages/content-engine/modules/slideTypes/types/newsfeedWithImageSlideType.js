/************************************************************
 * newsfeedWithImageSlideType.js
 * Newsfeed with Image slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { newsfeedWithImageSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "./appearanceControls.js";
import {
  elementValueSetters,
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
  getElementValue,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const NewsfeedWithImageSlideType = {
  name: gettext("Newsfeed with Image"),
  description: "DR-style news carousel with optional weather and clock",
  categoryId: 3, // Newsfeed category

  ...getDefaultSlideSettings(),
  ...elementValueSetters,

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(newsfeedWithImageSpec, existingConfig);
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/newsfeed-with-image-form",
        "Newsfeed with Image Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Newsfeed with Image form:", error);
      return getErrorTemplate(
        `Could not initialize Newsfeed with Image form: ${error.message}`,
        "Newsfeed with Image Form",
      );
    }
  },

  populateFormData(config) {
    this.setElementChecked("include-clock", config.includeClock);
    this.setElementChecked("include-weather", config.includeWeather);
    this.setElementValue("story-duration", config.storyDuration);
    populateAppearanceControls(config, { spec: newsfeedWithImageSpec });
  },

  setupFormEventListeners() {
    // No specific event listeners needed for this slide type
    // but keeping the structure for consistency
  },

  cleanupFormEventListeners() {
    // No cleanup needed for this slide type
  },

  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/newsfeed-with-image",
      encodeParams(newsfeedWithImageSpec, config),
      "Newsfeed with Image",
    );
  },

  extractFormData() {
    return {
      includeClock: getElementChecked("include-clock"),
      includeWeather: getElementChecked("include-weather"),
      storyDuration: parseInt(getElementValue("story-duration")) || 10,
      ...extractAppearanceConfig(),
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    if (data.storyDuration < 3 || data.storyDuration > 30) {
      alert(gettext("Story duration must be between 3 and 30 seconds."));
      return false;
    }

    return true;
  },

  generateSlideData() {
    return {
      backgroundColor: "transparent",
      integrationName: "Newsfeed with Image",
    };
  },
};
