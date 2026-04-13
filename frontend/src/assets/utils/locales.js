// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import translations from "./translations.json";

export function getLanguageCookie() {
  return document.cookie
    .split("; ")
    .find((row) => row.startsWith("django_language="))
    ?.split("=")[1];
}

export function setLanguageCookie(lang) {
  document.cookie = `django_language=${lang};path=/;max-age=31536000;SameSite=Lax`;
}

try {
  const cookieLanguage = getLanguageCookie();
  if (cookieLanguage) {
    document.documentElement.lang = cookieLanguage;
  }
} catch {
  // Ignore cookie access errors and fall back to the default document language.
}

export function translateHTML() {
  function replaceTransTags(textNode) {
    let text = textNode.nodeValue;
    let newText = text;

    const pgettextRegex = /{%\s*pgettext\s+(["'])(.*?)\1\s+(["'])(.*?)\3\s*%}/g;
    let match;
    while ((match = pgettextRegex.exec(text)) !== null) {
      const context = match[2];
      const key = match[4];
      newText = newText.replace(match[0], pgettext(context, key));
    }

    const transRegex = /{%\s*trans\s+(["'])(.*?)\1\s*%}/g;
    while ((match = transRegex.exec(newText)) !== null) {
      const key = match[2];
      newText = newText.replace(match[0], gettext(key));
    }

    if (newText !== text) {
      textNode.nodeValue = newText;
    }
  }
  function walkDOM(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      replaceTransTags(node);
    } else {
      for (let child of node.childNodes) {
        walkDOM(child);
      }
    }
  }
  walkDOM(document.documentElement);

  function replaceTransInAttributes() {
    const elements = document.querySelectorAll("*");
    elements.forEach((element) => {
      for (let attr of element.attributes) {
        const value = attr.value;
        let newValue = value.replace(
          /{%\s*pgettext\s+(["'])(.*?)\1\s+(["'])(.*?)\3\s*%}/g,
          (match, q1, context, q2, key) => pgettext(context, key),
        );
        newValue = newValue.replace(
          /{%\s*trans\s+(["'])(.*?)\1\s*%}/g,
          (match, quote, key) => gettext(key),
        );
        if (newValue !== value) {
          attr.value = newValue;
        }
      }
    });
  }

  replaceTransInAttributes();

  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = gettext(el.textContent.trim());
  });
}

export function gettext(key) {
  const lang = document.documentElement.lang;

  if (lang === "en") return key;

  if (!translations[key]) {
    const num = Number(key);
    const isKeyNaN = Number.isNaN(num);

    if (isKeyNaN) {
      console.error(`Translation not found for key: "${key}"`);
    }
    return key;
  }

  const translated = translations[key][lang];
  if (!translated) {
    // don't log errors for keys that are just numbers
    if (!/^\s*\d+\s*$/.test(String(key))) {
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

export async function fetchUserLangugage() {
  document.documentElement.lang = getLanguageCookie() || "en";
}
