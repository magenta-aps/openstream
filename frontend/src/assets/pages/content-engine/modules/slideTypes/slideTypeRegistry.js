/************************************************************
 * slideTypeRegistry.js
 * Simple frontend slide type system
 ************************************************************/

import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import {
  token,
  queryParams,
  selectedBranchID,
  parentOrgID,
} from "../../../../utils/utils.js";

/**
 * Slide types are open to every organisation unless their definition sets
 * `restricted: true` (closed integrations such as WinKAS, KMD and Frontdesk).
 * The backend decides which restricted types an organisation has been granted;
 * this set holds the ids it hands back.
 */
const grantedSlideTypes = new Set();

async function fetchGrantedSlideTypes() {
  try {
    // Build headers based on authentication mode
    const headers = {
      "Content-Type": "application/json",
    };

    // Check if we're in slideshow-player mode and have an API key
    if (queryParams.mode === "slideshow-player" && queryParams.apiKey) {
      headers["X-API-KEY"] = queryParams.apiKey;
    } else if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    } else {
      console.error("No authentication method available for slide types");
      return;
    }

    // Build URL based on authentication mode
    let url;
    if (queryParams.mode === "slideshow-player" && queryParams.apiKey) {
      // For API key authentication, no org_id needed - it's derived from the branch
      url = `${BASE_URL}/api/organisations/slide-types/`;
      if (selectedBranchID) {
        url += `?branch_id=${selectedBranchID}`;
      }
    } else {
      // For user authentication, org_id is required
      url = `${BASE_URL}/api/organisations/slide-types/?org_id=${parentOrgID}`;
    }

    const res = await fetch(url, {
      method: "GET",
      headers,
    });

    if (!res.ok) {
      console.error("Failed to fetch slide types:", res.statusText);
      return;
    }

    const data = await res.json();
    data.forEach((slideType) => {
      grantedSlideTypes.add(slideType.slide_type_id);
    });
  } catch (error) {
    // Open slide types stay available; only restricted ones are lost.
    console.error("Error fetching slide types:", error);
  }
}

class SlideTypeRegistry {
  constructor() {
    this.slideTypes = new Map();
    this.categories = new Map();
    this.initialized = false;
    this._initPromise = null;
  }

  async initialize() {
    if (this.initialized) return;
    if (!this._initPromise) {
      this._initPromise = this._doInitialize();
    }
    return this._initPromise;
  }

  async _doInitialize() {
    try {
      // Define categories
      this.registerCategory(1, {
        name: gettext("API & RSS"),
        materialIcon: "event",
      });

      this.registerCategory(2, {
        name: gettext("Video"),
        materialIcon: "movie",
      });

      this.registerCategory(3, {
        name: gettext("Newsfeed"),
        materialIcon: "article",
      });

      this.registerCategory(4, {
        name: gettext("Widgets"),
        materialIcon: "widgets",
      });

      this.registerCategory(5, {
        name: gettext("DR News Feed"),
        materialIcon: "news",
      });

      // Load slide types
      await this.loadSlideTypes();

      // Find out which restricted slide types this organisation may use
      await fetchGrantedSlideTypes();

      this.initialized = true;
    } catch (err) {
      this._initPromise = null;
      throw err;
    }
  }

  registerCategory(id, categoryData) {
    this.categories.set(id, {
      id,
      ...categoryData,
      slideTypes: [],
    });
  }

  registerSlideType(id, slideTypeData) {
    this.slideTypes.set(id, {
      id,
      ...slideTypeData,
    });

    // Add to category
    const category = this.categories.get(slideTypeData.categoryId);
    if (category) {
      category.slideTypes.push({
        id,
        ...slideTypeData,
      });
    }
  }

  getCategories() {
    return Array.from(this.categories.values());
  }

  /**
   * Ids of the slide types this organisation may use: every open slide type,
   * plus the restricted ones the backend has granted.
   */
  getAllowedSlideTypes() {
    return Array.from(this.slideTypes.values())
      .filter(
        (slideType) =>
          !slideType.restricted || grantedSlideTypes.has(slideType.id),
      )
      .map((slideType) => slideType.id);
  }

  getSlideType(id) {
    return this.slideTypes.get(id);
  }

  async generateForm(slideTypeId, existingConfig = null) {
    const slideType = this.slideTypes.get(slideTypeId);
    if (!slideType) {
      throw new Error(`Slide type ${slideTypeId} not found`);
    }

    return await slideType.generateForm(existingConfig);
  }

  async generateSlide(slideTypeId, config) {
    const slideType = this.slideTypes.get(slideTypeId);
    if (!slideType) {
      throw new Error(`Slide type ${slideTypeId} not found`);
    }

    return await slideType.generateSlide(config);
  }

  extractFormData(slideTypeId) {
    const slideType = this.slideTypes.get(slideTypeId);
    if (!slideType) return {};

    return slideType.extractFormData();
  }

  /**
   * @returns {{validationType: "required"} | {validationType: "internal", isSuccess: boolean}} validationType will indicate if the slideType handles validation itself (internal) or only uses required fields
   */
  validateSlide(slideTypeId) {
    const slideType = this.slideTypes.get(slideTypeId);
    if (!slideType) return null;
    if (!slideType.validateSlide) return { validationType: "required" };

    const isSuccess = slideType.validateSlide();

    return { validationType: "internal", isSuccess };
  }

  generateSlideData(slideTypeId) {
    const slideType = this.slideTypes.get(slideTypeId);
    if (!slideType) return null;

    return slideType.generateSlideData();
  }

  async loadSlideTypes() {
    // Import and register slide types from their own files
    await this.loadSlideTypesFromFiles();
  }

  async loadSlideTypesFromFiles() {
    try {
      // Import DDF Events API slide type
      const { DDFEventsApiSlideType } = await import(
        "./types/ddfEventsApiSlideType.js"
      );
      this.registerSlideType(1, DDFEventsApiSlideType);

      // Import Newsfeed with Image slide type
      const { NewsfeedWithImageSlideType } = await import(
        "./types/newsfeedWithImageSlideType.js"
      );
      this.registerSlideType(3, NewsfeedWithImageSlideType);

      // Import Dreambroker slide type
      const { DreambrokerSlideType } = await import(
        "./types/dreambrokerSlideType.js"
      );
      this.registerSlideType(4, DreambrokerSlideType);

      // Import Newsticker slide type
      const { NewstickerSlideType } = await import(
        "./types/newstickerSlideType.js"
      );
      this.registerSlideType(5, NewstickerSlideType);

      // Import Clock slide type
      const { ClockSlideType } = await import("./types/clockSlideType.js");
      this.registerSlideType(7, ClockSlideType);

      // Import DR Streams slide type
      const { DrStreamsSlideType } = await import(
        "./types/drStreamsSlideType.js"
      );
      this.registerSlideType(8, DrStreamsSlideType);

      // Import WinKAS slide type
      const { WinkasSlideType } = await import("./types/winkasSlideType.js");
      this.registerSlideType(11, WinkasSlideType);

      // Import KMD Foreningsportalen slide type
      const { KmdForeningsportalenSlideType } = await import(
        "./types/kmdForeningsportalenSlideType.js"
      );
      this.registerSlideType(9, KmdForeningsportalenSlideType);

      // Import Frontdesk LTK Borgerservice slide type
      const { FrontdeskLtkBorgerserviceSlideType } = await import(
        "./types/frontdeskLtkBorgerserviceSlideType.js"
      );
      this.registerSlideType(10, FrontdeskLtkBorgerserviceSlideType);

      // Import date slide type
      const { DateSlideType } = await import("./types/dateSlideType.js");
      this.registerSlideType(12, DateSlideType);

      // Import DDF opening hours slide type
      const { DDFOpeningHoursSlideType: DDFOpeningHoursSlideType } =
        await import("./types/ddfOpeningHoursSlideType.js");
      this.registerSlideType(13, DDFOpeningHoursSlideType);

      // Import DDF rolling slide type
      const { DDFEventsRolling: DDFEventsMarquee } = await import(
        "./types/ddfEventsMarqueeSlideType.js"
      );
      this.registerSlideType(14, DDFEventsMarquee);

      // Import Calendar Events slide type
      const { CalendarEventsSlideType } = await import(
        "./types/calendarEventsSlideType.js"
      );
      this.registerSlideType(15, CalendarEventsSlideType);

      // Import Countdown slide type
      const { CountdownSlideType } = await import(
        "./types/countdownSlideType.js"
      );
      this.registerSlideType(16, CountdownSlideType);
    } catch (error) {
      console.warn("Some slide types could not be loaded:", error);
    }
  }
}

// Create singleton instance
export const slideTypeRegistry = new SlideTypeRegistry();
