// -------------------------------------------------------------
// FONT UTILITIES
// Handles fetching and managing custom fonts across the application
// -------------------------------------------------------------

import {
  parentOrgID,
  showToast,
  token,
  genericFetch,
  queryParams,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";
import { SPECIAL_SAVE_ENABLED } from "./specialSaveUtils.js";
import { GLOBAL_FONTS } from "./globalFonts.js";

let availableFonts = []; // Primary font list from current mode
const transientFontRegistry = new Map(); // family -> { font, slides:Set }
let fontStyleSheet = null; // Global stylesheet for @font-face rules
let fontInitializationPromise = null; // Prevent duplicate initialization
let slideKeyCounter = 0;

const FONT_PROPERTY_KEYS = ["fontFamily", "headerFontFamily", "rowFontFamily"];

function normalizeFontName(name) {
  return typeof name === "string" ? name.trim().toLowerCase() : "";
}

function getSlideKey(slide, fallbackIndex = null) {
  if (!slide || typeof slide !== "object") {
    return null;
  }
  if (slide.__fontSlideKey) {
    return slide.__fontSlideKey;
  }
  const candidate =
    slide.id ??
    slide.templateId ??
    slide.slide_id ??
    slide.uuid ??
    (typeof fallbackIndex === "number" ? `slide-${fallbackIndex}` : null) ??
    `slide-${Date.now()}-${slideKeyCounter++}`;
  slide.__fontSlideKey = String(candidate);
  return slide.__fontSlideKey;
}

function isBaseFont(name) {
  const normalized = normalizeFontName(name);
  if (!normalized) {
    return false;
  }
  return availableFonts.some(
    (font) => normalizeFontName(font.family) === normalized,
  );
}

function associateSlideWithTransientFont(fontName, slideKey) {
  if (!fontName || !slideKey) {
    return false;
  }
  const entry = transientFontRegistry.get(normalizeFontName(fontName));
  if (!entry) {
    return false;
  }
  const priorSize = entry.slides.size;
  entry.slides.add(slideKey);
  return entry.slides.size !== priorSize;
}

function getTransientFontsForSlide(slideKey) {
  if (!slideKey) {
    return [];
  }
  const fonts = [];
  transientFontRegistry.forEach((entry) => {
    if (entry.slides.has(slideKey)) {
      fonts.push(entry.font);
    }
  });
  return fonts;
}

function collectFontsFromSlide(slide) {
  const fonts = new Set();
  if (!slide || !Array.isArray(slide.elements)) {
    return fonts;
  }
  slide.elements.forEach((element) => {
    FONT_PROPERTY_KEYS.forEach((key) => {
      const value = element?.[key];
      if (typeof value === "string" && value.trim()) {
        fonts.add(value.trim());
      }
    });
  });
  return fonts;
}

function getAllFonts() {
  return [
    ...availableFonts,
    ...Array.from(transientFontRegistry.values()).map((entry) => entry.font),
  ];
}

export function fontExists(name) {
  const normalized = normalizeFontName(name);
  if (!normalized) {
    return false;
  }
  if (isBaseFont(name)) {
    return true;
  }
  return transientFontRegistry.has(normalized);
}

function normalizeFontRecord(font, source = "org", { transient = false } = {}) {
  if (!font || !font.name || !(font.font_url || font.url)) {
    return null;
  }
  const fontUrl = font.font_url || font.url;
  return {
    // Display only: manage pages and font pickers show it.
    name: font.name,
    // What slides store and the @font-face is registered under. The API gives
    // organisation fonts a stable "osf-<uuid>" family so renaming one never
    // touches slide content; global fonts have none and are stored by name.
    family: font.family || font.name,
    font_url: fontUrl,
    // No weight or style is carried: the injected @font-face deliberately
    // declares neither, so nothing would consume them. See
    // injectFontFacesIntoStylesheet.
    source,
    isTransient: Boolean(transient),
  };
}

function refreshFontFaceRules() {
  injectFontFacesIntoStylesheet(getAllFonts());
}

function notifyFontListChanged() {
  if (typeof document === "undefined") {
    return;
  }
  document.dispatchEvent(new CustomEvent("content-engine:fonts-changed"));
}

function setAvailableFonts(
  fonts = [],
  { source = "org", resetTransient = true } = {},
) {
  const normalized = fonts
    .map((font) => normalizeFontRecord(font, source))
    .filter(Boolean);
  availableFonts = normalized;
  if (resetTransient) {
    transientFontRegistry.clear();
  }
  refreshFontFaceRules();
  notifyFontListChanged();
}

function addTransientFonts(fonts = [], { source = "global" } = {}) {
  const normalized = fonts
    .map((font) => normalizeFontRecord(font, source, { transient: true }))
    .filter(Boolean)
    .filter((font) => !fontExists(font.family));

  if (normalized.length === 0) {
    return [];
  }

  normalized.forEach((font) => {
    const key = normalizeFontName(font.family);
    if (!key) {
      return;
    }
    transientFontRegistry.set(key, {
      font,
      slides: new Set(),
    });
  });

  refreshFontFaceRules();
  notifyFontListChanged();
  return normalized;
}

// The global fonts ship with the bundle, so this is a plain import. Kept async
// because every caller awaits it and a future manifest could come from elsewhere.
async function fetchGlobalFontsManifest() {
  return GLOBAL_FONTS;
}

function mapManifestEntryToFont(entry) {
  const font = normalizeFontRecord(entry, "global");
  if (!font) {
    console.warn("Skipping global font without file reference", entry);
  }
  return font;
}

async function fetchGlobalFontsFromStatic() {
  const manifest = await fetchGlobalFontsManifest();
  if (!manifest || manifest.length === 0) {
    console.warn("Global font manifest is empty. No global fonts loaded.");
    return [];
  }
  return manifest.map(mapManifestEntryToFont).filter(Boolean);
}

async function ensureGlobalFontsAvailable(
  fontNames = [],
  { transient = false } = {},
) {
  if (!fontNames || fontNames.length === 0) {
    return [];
  }

  const manifest = await fetchGlobalFontsManifest();
  if (!manifest || manifest.length === 0) {
    return [];
  }

  const normalizedNames = fontNames
    .map((name) => name?.trim())
    .filter(Boolean)
    .map((name) => name.toLowerCase());
  if (normalizedNames.length === 0) {
    return [];
  }

  const matchedFonts = manifest
    .filter((entry) =>
      normalizedNames.includes(entry.name?.trim().toLowerCase()),
    )
    .map(mapManifestEntryToFont)
    .filter(Boolean);

  if (matchedFonts.length === 0) {
    return [];
  }

  return transient ? addTransientFonts(matchedFonts) : matchedFonts;
}

/**
 * Fetches custom fonts from the API and makes them available globally
 * @returns {Promise<Array>} Array of font objects
 */
export async function fetchAndInitializeFonts() {
  // Prevent duplicate calls - return existing promise if already in progress
  if (fontInitializationPromise) {
    return await fontInitializationPromise;
  }

  // In slideshow-player mode we can't assume a user token is available.
  // Allow using an apiKey (X-API-KEY) passed via query params or localStorage.
  // For regular editor mode, prefer the Authorization Bearer token.

  fontInitializationPromise = _doFetchAndInitializeFonts();
  const result = await fontInitializationPromise;
  fontInitializationPromise = null; // Reset for future calls
  return result;
}

async function _doFetchAndInitializeFonts() {
  try {
    const fonts = SPECIAL_SAVE_ENABLED
      ? await fetchGlobalFontsFromStatic()
      : await fetchOrgFontsFromApi();

    setAvailableFonts(fonts, {
      source: SPECIAL_SAVE_ENABLED ? "global" : "org",
      resetTransient: true,
    });

    return fonts;
  } catch (error) {
    console.error("Error fetching custom fonts:", error);
    showToast(gettext("Failed to load custom fonts."), "Error");
    setAvailableFonts([], { resetTransient: true });
    return [];
  }
}

async function fetchOrgFontsFromApi() {
  const headers = {};

  if (token && queryParams.mode !== "slideshow-player") {
    headers["Authorization"] = `Bearer ${token}`;
  }

  if (queryParams.mode === "slideshow-player") {
    const apiKey = queryParams.apiKey || localStorage.getItem("apiKey");
    if (apiKey) {
      headers["X-API-KEY"] = apiKey;
    } else {
      console.warn("No API key found for slideshow-player mode");
    }
  }

  let fontsUrl = `${BASE_URL}/api/fonts/?organisation_id=${parentOrgID}`;
  if (queryParams.mode === "slideshow-player") {
    // Both builders of an /open-screen URL — connect-screen's redirect and the
    // copyable link in manage-displays — spell this `displayWebsiteId`, and no
    // other spelling has ever been emitted, so there is nothing to fall back to.
    const displayWebsiteId = queryParams.displayWebsiteId;
    if (displayWebsiteId) {
      fontsUrl = `${BASE_URL}/api/fonts/?displayWebsiteId=${displayWebsiteId}`;
    } else {
      console.warn("No displayWebsiteId found for slideshow-player mode");
    }
  }

  const fonts = await genericFetch(fontsUrl, "GET", null, headers);

  if (!Array.isArray(fonts)) {
    console.warn("No custom fonts found or invalid response:", fonts);
    return [];
  }

  // Keep legacy behavior of FontFace API attempts disabled (see previous note)
  return fonts;
}

/**
 * Injects @font-face rules into a global stylesheet for fetched fonts
 * @param {Array} fonts - Array of normalised font records (see normalizeFontRecord)
 */
function injectFontFacesIntoStylesheet(fonts = getAllFonts()) {
  const fontsToInject = Array.isArray(fonts) ? fonts : [];

  if (!fontStyleSheet) {
    const styleEl = document.createElement("style");
    styleEl.id = "custom-fonts-stylesheet";
    document.head.appendChild(styleEl);
    fontStyleSheet = styleEl.sheet;
  }

  // Clear existing rules if any
  while (fontStyleSheet.cssRules.length > 0) {
    fontStyleSheet.deleteRule(0);
  }

  fontsToInject.forEach((font) => {
    if (!font.family || !font.font_url) {
      console.warn(`Skipping font with missing family or URL:`, font);
      return;
    }

    // No format() hint: organisation fonts may be ttf/otf as well as woff2, and
    // a wrong hint makes the browser skip the src entirely.
    //
    // No font-weight or font-style descriptor, deliberately. Omitting them is
    // NOT the same as declaring "normal": the browser then derives each range
    // from the font itself, which leaves a variable font's wght/slnt axes
    // available to whatever the element asks for. So the editor's bold and
    // italic (and any future weight picker) get the font's real bold and real
    // slant instead of synthesised ones. Single-weight and italic-only uploads
    // are unaffected — they still fall back to synthesised bold/oblique,
    // exactly as "normal" gave.
    //
    // Never pin a weight or style here, and never hardcode a range like
    // `100 900` either: a range claims every font covers it, which kills bold
    // entirely for single-weight uploads.
    const rule = `
      @font-face {
        font-family: '${font.family}';
        font-display: swap;
        src: url('${font.font_url}');
      }
    `;
    try {
      fontStyleSheet.insertRule(rule, fontStyleSheet.cssRules.length);
    } catch (e) {
      console.error(`Failed to insert @font-face rule for ${font.name}:`, e);
    }
  });
}

/**
 * Gets all available custom fonts fetched from the backend
 * @returns {Array} Array of custom font objects
 */
export function getAvailableFonts({ slide = null, slideKey = null } = {}) {
  if (SPECIAL_SAVE_ENABLED) {
    return getAllFonts();
  }

  const fonts = [...availableFonts];
  const resolvedSlideKey = slideKey || (slide ? getSlideKey(slide) : null);

  if (!resolvedSlideKey) {
    return fonts;
  }

  return fonts.concat(getTransientFontsForSlide(resolvedSlideKey));
}

/**
 * Gets default system fonts. Arial is exposed only when no custom fonts exist.
 * @returns {Array} Array of default system font names
 */
export function getDefaultFonts() {
  return getAllFonts().length === 0 ? ["Arial"] : [];
}

/**
 * Gets a default font (first custom font or fallback to Arial)
 * @returns {string} Default font family, as slides store it
 */
export function getDefaultFont() {
  const fonts = getAllFonts();
  if (fonts.length > 0) {
    return fonts[0].family;
  }

  const defaults = getDefaultFonts();
  return defaults.length > 0 ? defaults[0] : "Arial";
}

/**
 * The bundled emoji family, mirroring $font-family-emoji in scss/font-family.scss.
 * The @font-face rules come from scss/emoji-font.scss, which main.scss loads on
 * every page.
 */
const EMOJI_FONT_FAMILY = "Noto Color Emoji";

/**
 * The bundled text family, mirroring $font-family-base in scss/font-family.scss.
 * Fontsource registers it as "Figtree Variable" — a bare "Figtree" never
 * matches and silently falls through to the browser default.
 */
const BASE_FONT_FAMILY = "Figtree Variable";

/**
 * Appends the bundled text and emoji families to a font stack.
 *
 * Stylesheets get this from $font-family-base, but a font chosen in the editor
 * is written as an inline `font-family` on the element, and an inline stack of
 * one custom family has no emoji coverage — an emoji typed into a textbox or a
 * table cell then renders as tofu on any device without a system emoji font,
 * which is the normal state of a bare Ubuntu Server signage box.
 *
 * Figtree comes next rather than the generic sans-serif, so a chosen font that
 * fails to load falls back to the app's own bundled face instead of whatever
 * the device happens to resolve sans-serif to.
 *
 * Emoji goes last, for the reason spelled out in font-family.scss: the browser
 * walks the whole stack, so it is still reached, and it cannot hijack digits if
 * the text font fails to load.
 *
 * @param {string} family Quoted or bare family name chosen for the element.
 * @returns {string} The same stack with the Figtree and emoji fallbacks appended.
 */
export function withEmojiFallback(family) {
  return `${family}, "${BASE_FONT_FAMILY}", "${EMOJI_FONT_FAMILY}"`;
}

/**
 * Inverse of withEmojiFallback: recovers the chosen family from a stack read
 * back out of the DOM. The editor's font dropdown and the stored element data
 * hold a bare family NAME, so the fallback this module appends on the way out
 * has to come off on the way back in — otherwise reopening a slide leaves the
 * dropdown with no matching option.
 *
 * Slides saved before the emoji fallback existed carry a bare name and pass
 * through untouched.
 *
 * @param {string} [family] Inline font-family value, quotes included.
 * @returns {string} The chosen family name, unquoted.
 */
export function stripEmojiFallback(family) {
  if (typeof family !== "string") {
    return family;
  }
  const bareFamily = family.split(",")[0].replace(/['"]/g, "").trim();
  // null, not "": callers (tiptapTextbox.js's parseHTML overrides) feed this
  // straight into a mark attribute, and DefaultFormattingExtension only
  // backfills its own default font when the attribute is == null. An element
  // with no font-family at all (e.g. pasted HTML that styled color but not
  // font) has element.style.fontFamily === "", and "" would have permanently
  // locked out the default instead of falling through to it.
  return bareFamily || null;
}

export function getFontDisplayLabel(font) {
  if (!font || !font.name) {
    return "";
  }
  if (font.isTransient && !SPECIAL_SAVE_ENABLED) {
    return `${font.name} (${gettext("Global template font")})`;
  }
  return font.name;
}

/**
 * Actually verify fonts work by measuring text rendering
 * @returns {Promise<boolean>} - True if fonts render differently than fallback
 */
async function verifyFontsActuallyWork() {
  const fonts = getAllFonts();
  if (fonts.length === 0) return true;

  try {
    // Create a hidden canvas to test font rendering
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = 200;
    canvas.height = 50;

    const testText = "Ag"; // Letters that look different in different fonts
    const fontSize = 20;

    for (const font of fonts) {
      if (!font.family) continue;

      // Measure text with custom font
      ctx.font = `${fontSize}px "${font.family}", Arial`;
      const customMetrics = ctx.measureText(testText);

      // Measure text with fallback font
      ctx.font = `${fontSize}px Arial`;
      const fallbackMetrics = ctx.measureText(testText);

      // If custom font is loading, measurements should be different
      const widthDiff = Math.abs(customMetrics.width - fallbackMetrics.width);

      // Lower threshold since SUSEMono shows 0.45px difference but works
      if (widthDiff > 0.4) {
        // intentional
      } else {
        console.warn(
          `⚠ Font "${font.name}" may not be rendering (width diff: ${widthDiff}px)`,
        );
        return false;
      }
    }

    return true;
  } catch (e) {
    console.warn("Font rendering verification failed:", e);
    return false;
  }
}

const FONT_CHECK_SIZES = ["12px", "16px", "20px"];

function checkOneFontReadiness(fontName) {
  try {
    const ready = FONT_CHECK_SIZES.every((size) =>
      document.fonts.check(`${size} "${fontName}"`),
    );
    return { name: fontName, ready };
  } catch (e) {
    console.warn(`Error checking font "${fontName}":`, e);
    return { name: fontName, ready: false, error: e.message };
  }
}

function checkAllFontsReadiness(fonts) {
  const results = [];
  let allReady = true;

  for (const font of fonts) {
    if (!font.family) continue;
    const result = checkOneFontReadiness(font.family);
    results.push(result);
    if (!result.ready) allReady = false;
  }

  return { allReady, results };
}

function haveResultsChanged(prev, curr) {
  return prev.length === 0 || JSON.stringify(curr) !== JSON.stringify(prev);
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wait for fonts to be fully ready for use
 * @param {number} maxWaitMs - Maximum time to wait in milliseconds
 * @returns {Promise<boolean>} - True if fonts are ready, false if timeout
 */
export async function waitForFontsReady(maxWaitMs = 3000) {
  const fonts = getAllFonts();
  if (fonts.length === 0) {
    return true;
  }

  const startTime = Date.now();
  const checkInterval = 100; // Check every 100ms
  let lastCheckResults = [];

  while (Date.now() - startTime < maxWaitMs) {
    const { allReady, results } = checkAllFontsReadiness(fonts);

    if (haveResultsChanged(lastCheckResults, results)) {
      lastCheckResults = results;
    }

    if (allReady) {
      // Additional verification: try to render text with custom fonts
      const verification = await verifyFontsActuallyWork();
      if (verification) {
        return true;
      } else {
        console.warn(
          "⚠ Font rendering verification failed, waiting longer...",
        );
      }
    }

    // Wait before next check
    await sleepMs(checkInterval);
  }

  const waitTime = Date.now() - startTime;
  console.warn(
    `⚠ Font readiness timeout after ${waitTime}ms - proceeding anyway`,
  );
  return false;
}

export async function registerFontsFromSlides(slides = []) {
  if (!Array.isArray(slides) || slides.length === 0 || SPECIAL_SAVE_ENABLED) {
    return;
  }

  const slideFontEntries = slides
    .map((slide, index) => ({
      slide,
      index,
      fonts: collectFontsFromSlide(slide),
    }))
    .filter((entry) => entry.fonts.size > 0);

  if (slideFontEntries.length === 0) {
    return;
  }

  const missingFonts = [];
  slideFontEntries.forEach(({ fonts }) => {
    fonts.forEach((fontName) => {
      if (!fontExists(fontName) && !missingFonts.includes(fontName)) {
        missingFonts.push(fontName);
      }
    });
  });

  if (missingFonts.length > 0) {
    await ensureGlobalFontsAvailable(missingFonts, { transient: true });
  }

  let associationsChanged = false;
  slideFontEntries.forEach(({ slide, index, fonts }) => {
    const slideKey = getSlideKey(slide, index);
    fonts.forEach((fontName) => {
      if (associateSlideWithTransientFont(fontName, slideKey)) {
        associationsChanged = true;
      }
    });
  });

  if (associationsChanged) {
    notifyFontListChanged();
  }
}

/**
 * Debug function to log current font status - useful for troubleshooting
 * Can be called from browser console: window.debugFonts()
 */
function debugFonts() {
  console.group("Font Debug Information");

  const fonts = getAllFonts();

  if (document.fonts && document.fonts.values) {
    // intentional
  }

  const customStylesheet = document.getElementById("custom-fonts-stylesheet");
  if (customStylesheet && customStylesheet.sheet) {
    // intentional
  }

  // Test font availability
  fonts.forEach((font) => {
    if (font.family) {
      try {
        document.fonts.check(`12px "${font.family}"`);
      } catch {
        // intentional
      }
    }
  });

  console.groupEnd();
}

// Make debug function available globally for easy access from browser console
if (typeof window !== "undefined") {
  window.debugFonts = debugFonts;
  window.waitForFontsReady = waitForFontsReady;

  // Add a simple visual test function
  window.testFontRendering = function (family = null) {
    const allFonts = getAllFonts();
    const testFonts = family ? [{ name: family, family }] : allFonts;

    // Create test container
    const testContainer = document.createElement("div");
    testContainer.id = "font-test-container";
    testContainer.style.cssText = `
      position: fixed;
      top: 10px;
      left: 10px;
      background: rgba(0,0,0,0.8);
      color: white;
      padding: 10px;
      border-radius: 5px;
      z-index: 10000;
      font-size: 14px;
      max-width: 400px;
      max-height: 80vh;
      overflow-y: auto;
    `;

    // Remove existing test container
    const existing = document.getElementById("font-test-container");
    if (existing) existing.remove();

    testContainer.innerHTML = `
      <div style="margin-bottom: 10px;">
        <strong>Font Rendering Test</strong>
        <button onclick="this.parentElement.parentElement.remove()" style="float: right; background: #dc3545; color: white; border: none; padding: 2px 6px; border-radius: 3px; cursor: pointer;">×</button>
      </div>
    `;

    // Add Arial reference
    const arialDiv = document.createElement("div");
    arialDiv.style.cssText = `
      font-family: Arial, sans-serif;
      margin: 5px 0;
      padding: 5px;
      background: rgba(255,255,255,0.2);
      border-radius: 3px;
      border: 1px solid rgba(255,255,255,0.3);
    `;
    arialDiv.textContent = `Arial (reference): The quick brown fox jumps over the lazy dog`;
    testContainer.appendChild(arialDiv);

    testFonts.forEach((font) => {
      if (!font.family) return;

      const testDiv = document.createElement("div");
      testDiv.style.cssText = `
        font-family: '${font.family}', Arial, sans-serif;
        margin: 5px 0;
        padding: 5px;
        background: rgba(255,255,255,0.1);
        border-radius: 3px;
      `;
      testDiv.textContent = `${font.name}: The quick brown fox jumps over the lazy dog`;
      testContainer.appendChild(testDiv);

      // Add computed style info
      const computedStyle = window.getComputedStyle(testDiv);
      const actualFont = computedStyle.fontFamily;
      const infoDiv = document.createElement("div");
      infoDiv.style.cssText = `
        font-size: 11px;
        color: #ccc;
        margin-left: 10px;
        margin-bottom: 5px;
      `;
      infoDiv.textContent = `Computed: ${actualFont}`;
      testContainer.appendChild(infoDiv);
    });

    document.body.appendChild(testContainer);
  };

  // Add function to check what's actually being used on page
  window.checkPageFonts = function () {
    console.group("Fonts Actually Used on Page");

    const elementsWithFonts = document.querySelectorAll("*");
    const usedFonts = new Set();

    elementsWithFonts.forEach((el) => {
      const computed = window.getComputedStyle(el);
      if (computed.fontFamily && computed.fontFamily !== "inherit") {
        usedFonts.add(computed.fontFamily);
      }
    });

    // Check specific slide elements that should use custom fonts
    const slideElements = document.querySelectorAll(
      ".textbox .text-content, .table-element",
    );

    slideElements.forEach((el) => {
      window.getComputedStyle(el);
    });

    // Check spans inside textboxes specifically
    const textboxSpans = document.querySelectorAll(
      ".textbox .text-content span[data-font-family]",
    );
    if (textboxSpans.length > 0) {
      textboxSpans.forEach((span) => {
        window.getComputedStyle(span);
      });
    }

    console.groupEnd();
  };

  // Add function to force-apply a custom font to test if it works
  window.forceApplyFont = function (family = null) {
    const allFonts = getAllFonts();
    const targetFont =
      family || (allFonts.length > 0 ? allFonts[0].family : null);
    if (!targetFont) {
      console.error("No font specified and no fonts available");
      return;
    }

    // Apply to textbox elements
    const textboxes = document.querySelectorAll(".textbox .text-content");
    textboxes.forEach((textbox) => {
      textbox.style.fontFamily = `"${targetFont}", Arial, sans-serif`;

      // Also apply to spans inside
      const spans = textbox.querySelectorAll("span");
      spans.forEach((span) => {
        span.style.fontFamily = `"${targetFont}", Arial, sans-serif`;
      });
    });

    // Apply to table elements
    const tables = document.querySelectorAll(".table-element table");
    tables.forEach((table) => {
      const cells = table.querySelectorAll("th, td");
      cells.forEach((cell) => {
        cell.style.fontFamily = `"${targetFont}", Arial, sans-serif`;
      });
    });
  };
}

/**
 * Find the largest font-size (in px) used in an HTML string.
 * Falls back to `fallbackSizePx` when no font-size is found.
 */
export function getMaxFontSizeFromHtml(html, fallbackSizePx) {
  const matches = [...html.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)];
  let max = 0;
  for (const m of matches) {
    const val = parseFloat(m[1]);
    if (val > max) max = val;
  }
  if (max === 0 && fallbackSizePx > 0) {
    max = fallbackSizePx;
  }
  return max;
}
