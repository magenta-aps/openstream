/**
 * Finding places on the wayfinding display (WAYFINDING_SPEC.md §7.6):
 * results-as-you-type search, places with the same name on several floors
 * grouped into one entry, and "nearest" for amenities.
 */
import MiniSearch from "minisearch";
import { localized } from "./i18n.js";

/** Lowercase, without accents, so "café" and "cafe" match. */
export function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

const tokenize = (text) => normalize(text).split(/[\s,.;:!?/()'"&+-]+/);

/**
 * Index the places for search in the display language and the default
 * language, so names entered only once are always found.
 */
export function buildSearchIndex(pois, categories, lang, defaultLang) {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const languages = [...new Set([lang, defaultLang])];
  const index = new MiniSearch({
    fields: ["name", "category", "keywords"],
    storeFields: ["poiId"],
    tokenize,
    processTerm: (term) => (term ? normalize(term) : null),
    searchOptions: {
      boost: { name: 3, keywords: 2 },
      prefix: true,
      fuzzy: (term) => (term.length > 3 ? 0.2 : 0),
      combineWith: "AND",
    },
  });
  index.addAll(
    pois.map((poi) => {
      const category = categoryById.get(poi.category);
      return {
        id: poi.id,
        poiId: poi.id,
        name: languages.map((l) => localized(poi, "name", l)).join(" "),
        category: languages
          .map((l) => localized(category, "name", l))
          .join(" "),
        keywords: languages.map((l) => localized(poi, "keywords", l)).join(" "),
      };
    }),
  );
  return index;
}

/** POI ids matching the query, best match first. */
export function searchPlaces(index, query) {
  if (!normalize(query).trim()) return [];
  return index.search(query).map((result) => result.poiId);
}

/**
 * Group POIs with the same name (e.g. "Toilet" on every floor) into one
 * entry: [{name, pois: [poi, ...]}] in the order of first appearance.
 */
export function groupByName(pois, lang) {
  const groups = new Map();
  for (const poi of pois) {
    const name = localized(poi, "name", lang);
    const key = normalize(name);
    if (!groups.has(key)) groups.set(key, { name, pois: [] });
    groups.get(key).pois.push(poi);
  }
  return [...groups.values()];
}

/**
 * The POI with the cheapest route, preferring open ones: if every candidate
 * is closed, the nearest closed one is returned. `cost(poi)` gives the route
 * cost (null when unreachable) and `isOpen(poi)` the opening status.
 */
export function nearest(pois, cost, isOpen) {
  const reachable = pois
    .map((poi) => ({ poi, cost: cost(poi) }))
    .filter((entry) => entry.cost !== null && entry.cost !== undefined)
    .sort((a, b) => a.cost - b.cost);
  const open = reachable.find((entry) => isOpen(entry.poi));
  return (open || reachable[0])?.poi || null;
}
