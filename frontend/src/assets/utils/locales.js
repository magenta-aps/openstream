import translations from "./translations.json";
import { isNumeric } from "./translation-patterns.js";

// Markup is translated on the server by the {{t}} helper (see
// server/render.js), which also sets <html lang> from this cookie. What is left
// here are the strings JS builds at runtime, which the server never sees.
export function setLanguageCookie(lang) {
  document.cookie = `django_language=${lang};path=/;max-age=31536000;SameSite=Lax`;
}

export function getLanguageCookie() {
  return document.cookie
    .split("; ")
    .find((row) => row.startsWith("django_language="))
    ?.split("=")[1];
}

export function gettext(key) {
  return translateTo(document.documentElement.lang, key);
}

/**
 * gettext for an explicit language instead of the page's. The wayfinding
 * display uses it (through wgettext) to follow the visitor's language choice
 * without changing the page language.
 */
export function translateTo(lang, key) {
  if (lang === "en") return key;

  if (!translations[key]) {
    if (!isNumeric(key)) {
      console.error(`Translation not found for key: "${key}"`);
    }
    return key;
  }

  const translated = translations[key][lang];
  if (!translated) {
    if (!isNumeric(key)) {
      console.error(
        `Translation not found for key: "${key}" in language: "${lang}"`,
      );
    }
    return key;
  }

  if (typeof translated === "object") return translated.default ?? key;
  return translated;
}

/**
 * @param {string} context
 * @param {string} key
 * @param {string} [lang] Translate into this language instead of the page's —
 *   for content shown in a language chosen for it, such as a countdown's unit
 *   labels, rather than in the language of whoever is looking at it.
 */
export function pgettext(context, key, lang = document.documentElement.lang) {
  if (lang === "en") return key;

  const translated = translations[key]?.[lang];
  if (!translated) return key;

  if (typeof translated === "object") {
    return translated[context] ?? translated.default ?? key;
  }
  return translated;
}
