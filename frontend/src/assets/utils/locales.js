// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import translations from "./translations.json";
import {
  isNumeric,
  makeTransTagRegex,
  makePgettextTagRegex,
} from "./translation-patterns.js";

function getLanguageCookie() {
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

    const pgettextTagRx = makePgettextTagRegex();
    let match;
    while ((match = pgettextTagRx.exec(text)) !== null) {
      const { context, key } = match.groups;
      newText = newText.replace(match[0], pgettext(context, key));
    }

    const transTagRx = makeTransTagRegex();
    while ((match = transTagRx.exec(newText)) !== null) {
      newText = newText.replace(match[0], gettext(match.groups.key));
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
          makePgettextTagRegex(),
          (match, q1, context, q2, key) => pgettext(context, key),
        );
        newValue = newValue.replace(makeTransTagRegex(), (match, quote, key) =>
          gettext(key),
        );
        if (newValue !== value) {
          attr.value = newValue;
        }
      }
    });
  }

  replaceTransInAttributes();

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = gettext(el.textContent.trim());
    el.removeAttribute("data-i18n"); // Remove attribute after translation to prevent re-translation if translateHTML is called again
  });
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
