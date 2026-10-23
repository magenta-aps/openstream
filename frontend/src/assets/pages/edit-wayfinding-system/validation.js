/**
 * Live validation for the editor (WAYFINDING_SPEC.md §5.7), using the
 * frontend twin of the backend routing engine. Results are cached until the
 * draft changes.
 */
import {
  analyze,
  attachPins,
  computeRoutes,
  doorKey,
  pinKey,
  stopKey,
  unreachableMaps,
  walkwayComponents,
} from "../../utils/wayfinding/routing.js";
import { gettext } from "../../utils/locales.js";
import { state } from "./state.js";

let cache = { json: null, value: null };

/** The routing engine's view of the draft. */
function draftSnapshot(system = state.system) {
  return {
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
    connectors: system.connectors.map((c) => ({
      id: c.id,
      type: c.type,
      direction: c.direction,
      base_cost: c.base_cost,
      cost_per_level: c.cost_per_level,
      stops: c.stops,
    })),
  };
}

/** Routes, analysis, attachments and walkway components of the draft. */
export function derived() {
  const json = JSON.stringify(state.system);
  if (cache.json === json) return cache.value;
  const snapshot = draftSnapshot();
  const routes = computeRoutes(snapshot);
  const value = {
    snapshot,
    routes,
    analysis: analyze(snapshot, routes),
    attachments: attachPins(snapshot),
    components: walkwayComponents(snapshot),
    unreachableMaps: unreachableMaps(snapshot),
  };
  cache = { json, value };
  return value;
}

/**
 * The direction a place's entrance arrow points: {degrees, auto}. A manual
 * direction is the admin's; an automatic one points to where the place joins
 * the nearest walkway. Null when an automatic place isn't connected.
 */
export function entranceDirection(poi, system = state.system) {
  // Entrances drawn on the place replace its direction.
  if (poi.doors?.length) return null;
  return pointing(poi, poi.entrance_direction, pinKey("poi", poi.id), system);
}

/** The direction one of a place's entrances faces, like entranceDirection(). */
export function doorDirection(poi, index, system = state.system) {
  const door = poi.doors?.[index];
  if (!door) return null;
  return pointing(
    { ...door, map: poi.map },
    door.direction,
    doorKey(poi.id, index),
    system,
  );
}

/** A manual direction, or one pointing at where the pin joins a walkway. */
function pointing(pin, manual, key, system) {
  if (manual !== null && manual !== undefined) {
    return { degrees: manual, auto: false };
  }
  const attachment = derived().attachments.get(key);
  const map = system.maps.find((m) => String(m.id) === String(pin.map));
  if (!attachment || !map) return null;
  const dx = (attachment.x - pin.x) * (map.image_width || 1);
  const dy = (attachment.y - pin.y) * (map.image_height || 1);
  if (Math.hypot(dx, dy) < 1e-9) return { degrees: 0, auto: true };
  const degrees = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
  return { degrees: (degrees + 360) % 360, auto: true };
}

const nameOf = (list, id) =>
  list.find((item) => String(item.id) === String(id))?.name || "";

// Other modules add their own hints (e.g. translation completeness).
const issueProviders = [];
export function addIssueProvider(provider) {
  issueProviders.push(provider);
}

/**
 * Human-readable issues: [{severity: "error" | "warning" | "info", message,
 * target: {kind, id, map} | null, map}]. Errors are things visitors will
 * notice; warnings and infos are hints.
 */
export function issues() {
  const system = state.system;
  const { analysis, components, unreachableMaps: lonelyMaps } = derived();
  const list = [];

  for (const key of analysis.unconnected) {
    const [kind, ...rest] = key.split(":");
    if (kind === "stop") {
      const [connectorId, mapId] = rest;
      list.push({
        severity: "error",
        message: gettext("%(name)s isn't near a walkway.").replace(
          "%(name)s",
          nameOf(system.connectors, connectorId),
        ),
        target: { kind: "stop", id: connectorId, map: mapId },
        map: mapId,
      });
      continue;
    }
    if (kind === "door") {
      const index = rest.pop();
      const poi = system.pois.find((p) => String(p.id) === rest.join(":"));
      if (!poi) continue;
      list.push({
        severity: "error",
        message: gettext(
          "An entrance of %(name)s isn't near a walkway.",
        ).replace("%(name)s", poi.name),
        target: { kind: "door", id: poi.id, index: Number(index) },
        map: poi.map,
      });
      continue;
    }
    const item = (kind === "screen" ? system.screens : system.pois).find(
      (i) => String(i.id) === rest.join(":"),
    );
    if (!item) continue;
    list.push({
      severity: "error",
      message: gettext("%(name)s isn't near a walkway.").replace(
        "%(name)s",
        item.name,
      ),
      target: { kind, id: item.id },
      map: item.map,
    });
  }

  for (const [poiId, screens] of Object.entries(analysis.unreachable_pois)) {
    const poi = system.pois.find((p) => String(p.id) === poiId);
    if (!poi || analysis.unconnected.includes(pinKey("poi", poi.id))) continue;
    list.push({
      severity: "error",
      message: gettext("%(name)s can't be reached from: %(screens)s")
        .replace("%(name)s", poi.name)
        .replace(
          "%(screens)s",
          screens.map((id) => nameOf(system.screens, id)).join(", "),
        ),
      target: { kind: "poi", id: poi.id },
      map: poi.map,
    });
  }

  for (const connectorId of analysis.lonely_connectors) {
    const connector = system.connectors.find(
      (c) => String(c.id) === connectorId,
    );
    const stop = connector?.stops[0];
    list.push({
      severity: "warning",
      message: gettext(
        "%(name)s has a stop on one map only and connects nothing.",
      ).replace("%(name)s", connector?.name || ""),
      target: stop ? { kind: "stop", id: connector.id, map: stop.map } : null,
      map: stop?.map ?? null,
    });
  }

  for (const connectorId of analysis.two_way_escalators) {
    const connector = system.connectors.find(
      (c) => String(c.id) === connectorId,
    );
    list.push({
      severity: "warning",
      message: gettext(
        "%(name)s goes both ways. Escalators are normally one-way.",
      ).replace("%(name)s", connector?.name || ""),
      target: null,
      map: null,
    });
  }

  for (const mapId of lonelyMaps) {
    list.push({
      severity: "warning",
      message: gettext("%(name)s can't be reached from any other map.").replace(
        "%(name)s",
        nameOf(system.maps, mapId),
      ),
      target: null,
      map: mapId,
    });
  }

  for (const mapId of analysis.uncalibrated_maps) {
    list.push({
      severity: "warning",
      message: gettext(
        "%(name)s has no scale while other maps do. Walking times will be guesses.",
      ).replace("%(name)s", nameOf(system.maps, mapId)),
      target: null,
      map: mapId,
    });
  }

  for (const poiId of analysis.entrance_fallbacks) {
    const poi = system.pois.find((p) => String(p.id) === poiId);
    if (!poi) continue;
    list.push({
      severity: "warning",
      message: gettext(
        "The entrance of %(name)s doesn't face a walkway, so routes go to the nearest one.",
      ).replace("%(name)s", poi.name),
      target: { kind: "poi", id: poi.id },
      map: poi.map,
    });
  }

  for (const map of system.maps) {
    const parts = new Set(components.get(map.id)?.values() || []);
    if (parts.size > 1) {
      list.push({
        severity: "info",
        message: gettext(
          "The walkways on %(name)s are in %(count)s separate parts. That's fine if connectors join them.",
        )
          .replace("%(name)s", map.name)
          .replace("%(count)s", parts.size),
        target: null,
        map: map.id,
      });
    }
  }

  for (const screen of system.screens) {
    if (!screen.display) {
      list.push({
        severity: "info",
        message: gettext("%(name)s isn't linked to a display yet.").replace(
          "%(name)s",
          screen.name,
        ),
        target: { kind: "screen", id: screen.id },
        map: screen.map,
      });
    }
  }
  for (const provider of issueProviders) list.push(...provider());
  return list;
}

/**
 * Problem state of a pin: "error", "ok" or null (no routing info). A place's
 * entrance is identified by the place's id and `index`.
 */
export function pinStatus(kind, id, mapId, index = null) {
  const { analysis } = derived();
  const key =
    kind === "stop"
      ? stopKey(id, mapId)
      : kind === "door"
        ? doorKey(id, index)
        : pinKey(kind, id);
  if (analysis.unconnected.includes(key)) return "error";
  if (kind === "door") return "ok";
  if (kind === "poi") {
    if (!state.system.screens.length) return null;
    return analysis.unreachable_pois[String(id)] ? "error" : "ok";
  }
  return null;
}
