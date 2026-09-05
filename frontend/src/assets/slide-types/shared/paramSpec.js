// The parameter contract between a slide type and its iframe.
//
// A slide type's config is stored as typed JSON on the slide element, but it
// reaches the iframe as a query string, where every value is text. Both sides
// used to write that conversion by hand, which is how three boolean encodings,
// three list separators and three separate copies of every default appeared —
// copies that had already drifted apart (the form offered a muted video, the
// slide played it unmuted).
//
// A spec replaces all of it. The slide type encodes with it, the iframe decodes
// with it, and the form fills its blanks from it, so a default is written once
// and every value crosses the boundary the same way.

import { queryParams, queryParamsAll } from "../../utils/utils";

/**
 * @typedef {Object} ParamDef
 * @property {"string"|"bool"|"int"|"float"|"list"} [type="string"]
 * @property {*} [default] Used when neither the config nor the URL supplies a
 *   value. `default: ""` is a default like any other — the parameter is still
 *   emitted, empty. Omit the field entirely for a parameter that should simply
 *   be absent when unset.
 * @property {number} [min] Clamp applied to "int" and "float" on both sides.
 * @property {number} [max]
 * @property {string[]} [aliases] Older parameter names still accepted on read,
 *   so a rename does not break slides saved before it.
 */

/**
 * @typedef {Record<string, ParamDef>} ParamSpec
 */

/**
 * Read a list-valued query parameter. Lists cross as repeated parameters (one
 * `?key=value` per entry), so an entry may contain any character — a comma, a
 * separator, anything — without being split on the way in.
 *
 * @param {...string} names Parameter names, most preferred first.
 * @returns {string[]} Trimmed, non-empty entries (empty when none are set).
 */
export function getListParam(...names) {
  for (const name of names) {
    const values = (queryParamsAll[name] || [])
      .map((value) => value.trim())
      .filter((value) => value.length > 0);

    if (values.length > 0) return values;
  }

  return [];
}

/** A value the config does not really carry. Empty strings count: every
 *  `config.x || "default"` this replaced treated them that way. Applied to the
 *  incoming value only — see resolve() for why a declared default is different. */
function isAbsent(value) {
  return value === undefined || value === null || value === "";
}

function clamp(number, { min, max }) {
  let result = number;
  if (typeof min === "number") result = Math.max(min, result);
  if (typeof max === "number") result = Math.min(max, result);
  return result;
}

/**
 * Resolve one config value against its definition: fill in the default, coerce
 * to the declared type, clamp a number into range. Returns undefined for a
 * parameter with no value and no default, which callers drop entirely.
 */
function resolve(def, value) {
  const raw = isAbsent(value) ? def.default : value;
  // Only an *undeclared* default means "no value". `default: ""` is a real
  // default — the blank a form shows and the empty parameter the iframe used
  // to receive — so it must survive isAbsent, which the incoming value above
  // does not. Collapsing the two put the literal string "undefined" into the
  // Dreambroker URL field and sent `location=undefined` to WinKAS.
  if (raw === undefined || raw === null) {
    return def.type === "list" ? [] : undefined;
  }

  switch (def.type) {
    case "bool":
      // "false" is a string, and a truthy one: configs written before a field
      // was typed can still hold it.
      return raw !== false && raw !== "false";
    case "int":
    case "float": {
      const number = def.type === "int" ? parseInt(raw, 10) : parseFloat(raw);
      if (Number.isNaN(number)) {
        const fallback =
          def.type === "int"
            ? parseInt(def.default, 10)
            : parseFloat(def.default);
        return Number.isNaN(fallback) ? undefined : clamp(fallback, def);
      }
      return clamp(number, def);
    }
    case "list":
      return Array.isArray(raw) ? raw.filter((entry) => !isAbsent(entry)) : [];
    default:
      return String(raw);
  }
}

/**
 * Fill a partial config with the spec's defaults. This is what a slide type's
 * form reads, so the values it shows are the ones the slide will actually use.
 *
 * @param {ParamSpec} spec
 * @param {Object} [config]
 * @returns {Object}
 */
export function applyDefaults(spec, config = {}) {
  const source = config || {};
  const result = {};

  for (const [name, def] of Object.entries(spec)) {
    const value = resolve(def, source[name]);
    if (value !== undefined) result[name] = value;
  }

  return result;
}

/**
 * Turn a config into the params object generateSlideUrl serialises. Lists stay
 * arrays so they are emitted as repeated parameters; everything else becomes
 * the one string form the iframe expects.
 *
 * @param {ParamSpec} spec
 * @param {Object} [config]
 * @returns {Object}
 */
export function encodeParams(spec, config = {}) {
  const source = config || {};
  const params = {};

  for (const [name, def] of Object.entries(spec)) {
    const value = resolve(def, source[name]);
    if (value === undefined) continue;

    if (def.type === "list") {
      if (value.length > 0) params[name] = value;
    } else if (def.type === "bool") {
      params[name] = value ? "true" : "false";
    } else {
      params[name] = String(value);
    }
  }

  return params;
}

/**
 * Rebuild the config inside the iframe from its query string, typed and
 * defaulted exactly as the slide type declared it.
 *
 * @param {ParamSpec} spec
 * @returns {Object}
 */
export function decodeParams(spec) {
  const config = {};

  for (const [name, def] of Object.entries(spec)) {
    if (def.type === "list") {
      const values = getListParam(name, ...(def.aliases || []));
      config[name] = values.length > 0 ? values : resolve(def, undefined);
      continue;
    }

    const names = [name, ...(def.aliases || [])];
    const raw = names
      .map((key) => queryParams[key])
      .find((value) => !isAbsent(value));
    const value = resolve(def, raw);

    if (value !== undefined) config[name] = value;
  }

  return config;
}
