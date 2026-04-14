// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Returns true for keys that are purely numeric (integers or decimals).
 * Translation functions suppress missing-key errors for these.
 */
export const isNumeric = (key) =>
  key.trim() !== "" && !Number.isNaN(Number(key.trim()));

/**
 * Matches {% trans "key" %} or {% trans 'key' %} in compiled HTML.
 * Named groups: key
 */
export const makeTransTagRegex = () =>
  /{%\s*trans\s+(?<q>["'])(?<key>.*?)\k<q>\s*%}/g;

/**
 * Matches {% pgettext "context" "key" %} in compiled HTML.
 * Named groups: context, key
 */
export const makePgettextTagRegex = () =>
  /{%\s*pgettext\s+(?<q1>["'])(?<context>.*?)\k<q1>\s+(?<q2>["'])(?<key>.*?)\k<q2>\s*%}/g;

/**
 * Matches gettext("key") or gettext('key') in JS source.
 * Handles single quotes inside double-quoted strings (and vice versa),
 * and trailing commas from multi-line calls: gettext(\n  "key",\n).
 * Named group: key
 */
export const makeGettextCallRegex = () =>
  /gettext\s*\(\s*(?<q>["'])(?<key>(?:(?!\k<q>)[^])*)\k<q>\s*,?\s*\)/g;

/**
 * Matches pgettext("context", "key") in JS source.
 * Handles single quotes inside double-quoted strings (and vice versa),
 * and trailing commas from multi-line calls.
 * Named groups: context, key
 */
export const makePgettextCallRegex = () =>
  /pgettext\s*\(\s*(?<q1>["'])(?<context>(?:(?!\k<q1>)[^])*)\k<q1>\s*,\s*(?<q2>["'])(?<key>(?:(?!\k<q2>)[^])*)\k<q2>\s*,?\s*\)/g;

/**
 * Matches <element data-i18n>content</element> in compiled HTML.
 * Named group: content
 */
export const makeDataI18nRegex = () =>
  /<[^>]+\bdata-i18n\b[^>]*>(?<content>[^<]+)<\/[^>]+>/g;
