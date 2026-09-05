/************************************************************
 * drStreamsSlideType.js
 * DR Video Streams slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { drStreamsSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementValue,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const DrStreamsSlideType = {
  name: gettext("DR Video Streams"),
  description: "Live video streams from Danish Broadcasting Corporation",
  categoryId: 5, // DR Video Streams category

  ...getDefaultSlideSettings(),

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(drStreamsSpec, existingConfig);
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/dr-streams-form",
        "DR Streams Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating DR Streams form:", error);
      return getErrorTemplate(
        `Could not initialize DR Streams form: ${error.message}`,
        "DR Streams Form",
      );
    }
  },

  populateFormData(config) {
    // Set channel selection
    this.setElementValue("choose-channel", config.channel_url);

    // Set mute checkbox
    const muteCheckbox = document.getElementById("mute-toggle");
    if (muteCheckbox) {
      muteCheckbox.checked = config.mute;
    }
  },

  setElementValue(selector, value) {
    const element =
      document.getElementById(selector) || document.querySelector(selector);
    if (element) element.value = value;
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
      "/slide-types/dr-streams",
      encodeParams(drStreamsSpec, config),
      "DR Streams",
    );
  },

  extractFormData() {
    const channelUrl = getElementValue("choose-channel");
    const muteCheckbox = document.getElementById("mute-toggle");

    return {
      channel_url: channelUrl,
      mute: muteCheckbox ? muteCheckbox.checked : true, // Default to muted if checkbox not found
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    // Validate that a channel is selected
    if (!data.channel_url) {
      alert("Please select a DR channel.");
      return false;
    }

    return true;
  },

  generateSlideData() {
    return {
      backgroundColor: "transparent",
      integrationName: "DR Streams",
    };
  },
};
