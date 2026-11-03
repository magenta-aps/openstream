/**
 * The data behind the wayfinding display: the player payload (from
 * /api/wayfinding-systems/<id>/player/, or built from the editor's draft for
 * previews) plus lookups and derived values the view needs.
 */
import { isOpen, openingStatus } from "../hours.js";
import { localized } from "../i18n.js";
import { computeRoutes } from "../routing.js";
import { buildSearchIndex, nearest } from "../search.js";
import { walkingMinutes } from "../walking.js";

export class WayfindingModel {
  constructor(payload) {
    this.payload = payload;
    this.system = payload.system;
    this.maps = payload.maps;
    this.categories = [...payload.categories].sort(
      (a, b) => a.position - b.position,
    );
    this.pois = payload.pois;
    this.connectors = payload.connectors;
    this.exceptions = payload.exceptions || [];
    this.pov = payload.pov;
    this.routes = payload.routes || {};
    this.searchIndexes = new Map();
  }

  get theme() {
    return this.system.theme || {};
  }

  map(id) {
    return this.maps.find((m) => String(m.id) === String(id)) || null;
  }

  category(id) {
    return this.categories.find((c) => String(c.id) === String(id)) || null;
  }

  poi(id) {
    return this.pois.find((p) => String(p.id) === String(id)) || null;
  }

  connector(id) {
    return this.connectors.find((c) => String(c.id) === String(id)) || null;
  }

  /** Maps ordered like elevator buttons: highest level first. */
  get floorOrder() {
    return [...this.maps].sort(
      (a, b) =>
        (a.building || "").localeCompare(b.building || "") || b.level - a.level,
    );
  }

  get povMap() {
    return this.pov ? this.map(this.pov.map) : null;
  }

  /** The map shown when idle: the POV's, else the lowest indoor floor. */
  get homeMap() {
    if (this.povMap) return this.povMap;
    const indoor = this.maps.filter((m) => m.kind !== "outdoor");
    const candidates = indoor.length ? indoor : this.maps;
    return [...candidates].sort((a, b) => a.level - b.level)[0] || null;
  }

  amenities() {
    return this.categories.filter(
      (c) =>
        c.is_amenity &&
        this.pois.some((p) => String(p.category) === String(c.id)),
    );
  }

  tiles() {
    return this.categories.filter(
      (c) =>
        !c.is_amenity &&
        this.pois.some((p) => String(p.category) === String(c.id)),
    );
  }

  poisIn(categoryId) {
    return this.pois.filter((p) => String(p.category) === String(categoryId));
  }

  /** Route options to a POI ([] when unreachable or without a POV). */
  options(poi) {
    return this.routes[String(poi.id)] || [];
  }

  /**
   * The option to show first: the cheapest, or in accessibility mode the
   * elevator option when there is one.
   */
  preferredOption(poi, accessible = false) {
    const options = this.options(poi);
    if (accessible) {
      const elevator = options.findIndex((o) => o.kind === "elevator");
      if (elevator >= 0) return elevator;
    }
    return 0;
  }

  cost(poi, accessible = false) {
    const options = this.options(poi);
    if (!options.length) return null;
    return options[this.preferredOption(poi, accessible)].cost;
  }

  minutes(poi, accessible = false) {
    const options = this.options(poi);
    if (!options.length) return null;
    return walkingMinutes(options[this.preferredOption(poi, accessible)]);
  }

  status(poi, now = new Date()) {
    return openingStatus(poi, this.system, this.exceptions, now);
  }

  isOpen(poi, now = new Date()) {
    return isOpen(poi, this.system, this.exceptions, now);
  }

  /** The nearest (open, if any) POI among candidates. */
  nearest(candidates, accessible = false, now = new Date()) {
    return nearest(
      candidates,
      (poi) => this.cost(poi, accessible),
      (poi) => this.isOpen(poi, now),
    );
  }

  searchIndex(lang) {
    if (!this.searchIndexes.has(lang)) {
      this.searchIndexes.set(
        lang,
        buildSearchIndex(
          this.pois,
          this.categories,
          lang,
          this.system.default_language,
        ),
      );
    }
    return this.searchIndexes.get(lang);
  }

  name(item, lang) {
    return localized(item, "name", lang);
  }
}

/**
 * A player payload built from the editor's draft, for "View as screen" and
 * the display settings preview. Routes are computed with the frontend
 * engine, so unsaved changes show up.
 */
export function payloadFromDraft(
  system,
  { screenId = null, colors = [], fonts = [], exceptions = [] } = {},
) {
  const snapshot = {
    maps: system.maps.map((m) => ({
      id: m.id,
      level: m.level,
      width: m.image_width,
      height: m.image_height,
      metres_per_width: m.metres_per_width,
      walkways: m.walkways,
    })),
    screens: system.screens.map((s) => ({
      id: s.id,
      map: s.map,
      x: s.x,
      y: s.y,
    })),
    pois: system.pois.map((p) => ({
      id: p.id,
      map: p.map,
      x: p.x,
      y: p.y,
      entrance: p.entrance_direction ?? null,
      doors: p.doors || [],
    })),
    connectors: system.connectors,
  };
  const screen =
    system.screens.find((s) => String(s.id) === String(screenId)) || null;
  const routes = screen ? computeRoutes(snapshot)[String(screen.id)] || {} : {};
  const settings = system.display_settings || {};
  const hex = (id) => colors.find((c) => c.id === id)?.hex_value || null;
  const font = settings.font
    ? {
        family: settings.font,
        url: fonts.find((f) => f.family === settings.font)?.font_url || null,
      }
    : null;
  return {
    system: {
      id: system.id,
      name: system.name,
      updated_at: system.updated_at,
      default_language: system.default_language,
      languages: system.languages,
      timezone: system.timezone,
      building_hours: system.building_hours,
      logo_url: system.logo_url,
      reference_map: system.reference_map,
      theme: {
        ...settings,
        colors: Object.fromEntries(
          Object.entries(settings.colors || {}).map(([role, id]) => [
            role,
            hex(id),
          ]),
        ),
        font,
      },
    },
    maps: system.maps.map((m) => ({
      id: m.id,
      name: m.name,
      level: m.level,
      kind: m.kind,
      building: m.building,
      rotation: m.rotation,
      image_url: m.display_image_url || m.image_url,
      image_width: m.image_width,
      image_height: m.image_height,
      metres_per_width: m.metres_per_width,
      poi_marker: m.poi_marker || "pin",
    })),
    categories: system.categories,
    pois: screen
      ? system.pois.filter((p) => routes[String(p.id)])
      : system.pois,
    connectors: system.connectors.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      stops: c.stops,
    })),
    exceptions,
    pov: screen
      ? {
          id: screen.id,
          name: screen.name,
          map: screen.map,
          x: screen.x,
          y: screen.y,
          rotation: screen.rotation,
        }
      : null,
    routes,
  };
}
