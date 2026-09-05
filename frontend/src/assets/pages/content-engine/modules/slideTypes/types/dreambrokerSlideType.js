/************************************************************
 * dreambrokerSlideType.js
 * Dreambroker Video slide type definition
 ************************************************************/

import { gettext } from "../../../../../utils/locales.js";
import {
  applyDefaults,
  encodeParams,
} from "../../../../../slide-types/shared/paramSpec.js";
import { dreambrokerSpec } from "../../../../../slide-types/shared/paramSpecs.js";
import {
  elementValueSetters,
  generateSlideUrl,
  getDefaultSlideSettings,
  getElementChecked,
  getElementValue,
  getErrorTemplate,
  loadFormTemplateWithCallback,
} from "../slideTypeUtils.js";

export const DreambrokerSlideType = {
  name: gettext("Dreambroker"),
  description: "Video player for Dreambroker video content",
  categoryId: 2, // Video category

  ...getDefaultSlideSettings(),
  ...elementValueSetters,

  getDefaultConfig(existingConfig = {}) {
    return applyDefaults(dreambrokerSpec, existingConfig);
  },

  async generateForm(existingConfig = null) {
    try {
      const config = this.getDefaultConfig(existingConfig);

      return await loadFormTemplateWithCallback(
        "/slide-types/dreambroker-form",
        "Dreambroker Form",
        () => {
          this.populateFormData(config);
          this.setupFormEventListeners();
        },
      );
    } catch (error) {
      console.error("Error generating Dreambroker form:", error);
      return getErrorTemplate(
        `Could not initialize Dreambroker form: ${error.message}`,
        "Dreambroker Form",
      );
    }
  },

  populateFormData(config) {
    // Set URL input
    this.setElementValue("dreambroker-video-url", config.userInputUrl);

    // Set mute checkbox
    this.setElementChecked("mute-checkbox", config.muted);
  },

  /**
   * Extracts the direct video URL from the simpler Dreambroker URL.
   * For example, converts:
   *   https://dreambroker.com/channel/v0fmvsex/3hhn4c7v
   * into:
   *   https://dreambroker.com/channel/v0fmvsex/3hhn4c7v/get/normal.mp4
   */
  extractVideoLink(url) {
    try {
      const parsedUrl = new URL(url);
      const parts = parsedUrl.pathname.split("/"); // ["", "channel", "v0fmvsex", "3hhn4c7v"]
      if (parts.length < 4 || parts[1] !== "channel") return null;

      const channelId = parts[2];
      const videoId = parts[3];

      return `https://dreambroker.com/channel/${channelId}/${videoId}/get/normal.mp4`;
    } catch {
      return null;
    }
  },

  setupFormEventListeners() {
    // No specific event listeners needed for this slide type
    // but keeping the structure for consistency
  },

  cleanupFormEventListeners() {
    // No cleanup needed for this slide type
  },

  generateSlide(config) {
    const videoLink = this.extractVideoLink(config.userInputUrl);

    if (!videoLink) {
      throw new Error("Invalid Dreambroker URL provided");
    }

    return generateSlideUrl(
      "/slide-types/dreambroker",
      encodeParams(dreambrokerSpec, { ...config, video_url: videoLink }),
      "Dreambroker",
    );
  },

  extractFormData() {
    return {
      userInputUrl: getElementValue("dreambroker-video-url"),
      muted: getElementChecked("mute-checkbox"),
    };
  },

  validateSlide() {
    const data = this.extractFormData();

    // Validate that a URL is provided
    if (!data.userInputUrl || data.userInputUrl.trim() === "") {
      alert("Please provide a Dreambroker video URL.");
      return false;
    }

    // Validate that the URL is a valid Dreambroker URL
    const videoLink = this.extractVideoLink(data.userInputUrl);
    if (!videoLink) {
      alert(
        "Invalid Dreambroker URL provided. Please use a valid Dreambroker channel URL.",
      );
      return false;
    }

    return true;
  },

  generateSlideData() {
    return {
      backgroundColor: "transparent",
      integrationName: "Dreambroker Video",
    };
  },
};
