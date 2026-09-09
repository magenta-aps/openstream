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
  const lang = document.documentElement.lang;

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

export function pgettext(context, key) {
  const lang = document.documentElement.lang;

  if (lang === "en") return key;

  const translated = translations[key]?.[lang];
  if (!translated) return key;

  if (typeof translated === "object") {
    return translated[context] ?? translated.default ?? key;
  }
  return translated;
}
