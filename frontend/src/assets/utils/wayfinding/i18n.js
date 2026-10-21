/**
 * Language handling for the wayfinding display (WAYFINDING_SPEC.md §7.7).
 *
 * The display follows the visitor's language choice, which is independent of
 * the page language, so its strings go through wgettext() instead of
 * gettext(). Content (place names, descriptions, ...) is entered in the
 * system's default language, with optional translations that fall back to it
 * field by field.
 */
import { translateTo } from "../locales.js";

// Each supported language listed by its own name, not by a flag.
export const LANGUAGE_NAMES = { da: "Dansk", en: "English" };

let displayLanguage = "da";

export function setDisplayLanguage(lang) {
  displayLanguage = lang;
}

export function getDisplayLanguage() {
  return displayLanguage;
}

/** gettext in the display's current language. */
export function wgettext(key) {
  return translateTo(displayLanguage, key);
}

/** A content field in the display language, falling back to the default. */
export function localized(item, field, lang = displayLanguage) {
  const translated = item?.translations?.[lang]?.[field];
  return translated || item?.[field] || "";
}

/** Locale tag for Intl formatting of day names and times. */
export function localeFor(lang = displayLanguage) {
  return { da: "da-DK", en: "en-GB" }[lang] || lang;
}

/** "Monday" etc. for a weekday index (0 = Monday) in the display language. */
export function weekdayName(index, lang = displayLanguage) {
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(localeFor(lang), {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, 0, 1 + index)));
}

/** A short date like "24 Dec" in the display language. */
export function shortDate(isoDate, lang = displayLanguage) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat(localeFor(lang), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
