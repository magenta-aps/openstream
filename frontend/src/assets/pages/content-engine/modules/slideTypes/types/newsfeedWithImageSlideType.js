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
import { migrateTextSize } from "../../../../../slide-types/shared/slideTheme.js";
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
    return applyDefaults(
      newsfeedWithImageSpec,
      migrateLegacyConfig(existingConfig),
    );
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

  // The slide is rendered from the saved config as-is, not through
  // getDefaultConfig, so the migration has to run here as well.
  generateSlide(config) {
    return generateSlideUrl(
      "/slide-types/newsfeed-with-image",
      encodeParams(newsfeedWithImageSpec, migrateLegacyConfig(config)),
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

/**
 * Read the free rem font sizes this slide saved before the shared text-size
 * step as the closest step. It had five, one per element; the title is the
 * one read, since it is the slide's main text and its old default, 2.5rem, is
 * the 40px the title renders at the `md` step today.
 */
function migrateLegacyConfig(existingConfig) {
  return migrateTextSize(existingConfig, "titleFontSize", 2.5);
}
