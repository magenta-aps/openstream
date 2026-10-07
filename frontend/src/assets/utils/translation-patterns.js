/**
 * Returns true for keys that are purely numeric (integers or decimals).
 * Translation functions suppress missing-key errors for these.
 */
export const isNumeric = (key) =>
  key.trim() !== "" && !Number.isNaN(Number(key.trim()));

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
 * trailing commas from multi-line calls, and the optional third argument
 * that names a language: pgettext("context", "key", lang).
 * Named groups: context, key
 */
export const makePgettextCallRegex = () =>
  /pgettext\s*\(\s*(?<q1>["'])(?<context>(?:(?!\k<q1>)[^])*)\k<q1>\s*,\s*(?<q2>["'])(?<key>(?:(?!\k<q2>)[^])*)\k<q2>\s*(?:,[^()]*)?\)/g;
