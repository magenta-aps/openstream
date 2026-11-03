/**
 * Wayfinding routing engine, the JavaScript twin of
 * backend/openstream/app/wayfinding/routing.py.
 *
 * The editor uses it for live validation and preview; the backend's output is
 * what displays show. Both are tested against the fixtures in
 * backend/openstream/app/tests/fixtures/wayfinding/, so a change here must be
 * made there too (and the other way round). Every step is deterministic:
 * Dijkstra breaks ties by node key, iteration orders match the Python code,
 * and results are rounded with roundHalfUp (Python's round_half_up).
 *
 * See routing.py for the snapshot format and the meaning of each function.
 */

const NEUTRAL_CONNECTOR_TYPES = ["ramp", "exit"];
const OPTION_CONNECTOR_TYPES = ["elevator", "stairs", "escalator"];
const MAX_CONNECTOR_FRACTION = 0.15;
const DEFAULT_METRES_PER_WIDTH = 100;
const EPSILON = 1e-9;

export function roundHalfUp(value, digits) {
  const factor = 10 ** digits;
  return Math.floor(value * factor + 0.5) / factor;
}

const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byNumericId = (a, b) =>
  typeof a.id === "number" && typeof b.id === "number"
    ? a.id - b.id
    : compareStrings(String(a.id), String(b.id));

function mapById(snapshot) {
  const maps = new Map();
  for (const map of snapshot.maps || []) maps.set(map.id, map);
  return maps;
}

function isCalibrated(map) {
  return Boolean(map.metres_per_width) && Boolean(map.width);
}

/** Metres per aspect-correct pixel for every map, keyed by map id. */
function metresPerPixel(snapshot) {
  const maps = snapshot.maps || [];
  const calibrated = maps
    .filter((m) => m.metres_per_width && m.width)
    .map((m) => m.metres_per_width / m.width);
  let fallback;
  if (calibrated.length) {
    fallback = calibrated.reduce((sum, v) => sum + v, 0) / calibrated.length;
  } else {
    const withWidth = maps.filter((m) => m.width);
    const reference = withWidth.length
      ? [...withWidth].sort(byNumericId)[0]
      : null;
    fallback = reference ? DEFAULT_METRES_PER_WIDTH / reference.width : 1;
  }
  const scales = new Map();
  for (const m of maps) {
    scales.set(
      m.id,
      m.metres_per_width && m.width ? m.metres_per_width / m.width : fallback,
    );
  }
  return scales;
}

function pixel(map, x, y) {
  return [x * (map.width || 1), y * (map.height || 1)];
}

function project(point, a, b) {
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  let t;
  if (lengthSq <= EPSILON) {
    t = 0;
  } else {
    t = ((point[0] - ax) * dx + (point[1] - ay) * dy) / lengthSq;
    t = Math.max(0, Math.min(1, t));
  }
  const px = ax + t * dx;
  const py = ay + t * dy;
  return {
    t,
    point: [px, py],
    distance: Math.hypot(point[0] - px, point[1] - py),
  };
}

export const pinKey = (kind, id) => `${kind}:${id}`;

/** Where a ray from origin first crosses segment a-b, or null. */
function rayHit(origin, direction, a, b) {
  const [dx, dy] = direction;
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const denominator = dx * ey - dy * ex;
  if (Math.abs(denominator) <= EPSILON) return null;
  const wx = a[0] - origin[0];
  const wy = a[1] - origin[1];
  const s = (wx * ey - wy * ex) / denominator;
  let t = (wx * dy - wy * dx) / denominator;
  if (s < -EPSILON || t < -EPSILON || t > 1 + EPSILON) return null;
  t = Math.max(0, Math.min(1, t));
  return {
    distance: Math.max(0, s),
    t,
    point: [a[0] + t * ex, a[1] + t * ey],
  };
}

/** Entrance directions of POIs that have one: Map(pin key -> unit vector). */
const hasValue = (value) => value !== null && value !== undefined;

function facing(degrees) {
  const angle = (degrees * Math.PI) / 180;
  return [Math.sin(angle), -Math.cos(angle)];
}

/** Directions of POIs and doors that face one: Map(pin key -> unit vector). */
function entrances(snapshot) {
  const result = new Map();
  for (const poi of snapshot.pois || []) {
    if (hasValue(poi.entrance)) {
      result.set(pinKey("poi", poi.id), facing(poi.entrance));
    }
    (poi.doors || []).forEach((door, index) => {
      if (hasValue(door.direction)) {
        result.set(doorKey(poi.id, index), facing(door.direction));
      }
    });
  }
  return result;
}

/** The pin keys of a POI that have a direction (the POI, or its doors). */
function facedPins(poi) {
  const doors = poi.doors || [];
  if (doors.length) {
    return doors
      .map((door, index) =>
        hasValue(door.direction) ? doorKey(poi.id, index) : null,
      )
      .filter(Boolean);
  }
  return hasValue(poi.entrance) ? [pinKey("poi", poi.id)] : [];
}

function attachment(map, edgeId, t, point, distance) {
  return {
    edge: edgeId,
    t,
    x: point[0] / (map.width || 1),
    y: point[1] / (map.height || 1),
    distance,
  };
}
export const stopKey = (connectorId, mapId) => `stop:${connectorId}:${mapId}`;
export const doorKey = (poiId, index) => `door:${poiId}:${index}`;

/** The pin keys a route to a POI may end at: its doors, else the POI. */
function poiTargets(poi) {
  const doors = poi.doors || [];
  if (doors.length) return doors.map((_, index) => doorKey(poi.id, index));
  return [pinKey("poi", poi.id)];
}
const nodeKey = (mapId, nodeId) => `n:${mapId}:${nodeId}`;

class Graph {
  constructor() {
    this.nodes = new Map();
    this.adjacency = new Map();
  }

  addNode(key, map, x, y) {
    this.nodes.set(key, { map, x, y });
    if (!this.adjacency.has(key)) this.adjacency.set(key, []);
  }

  addEdge(a, b, weight, transfer = null) {
    this.adjacency.get(a).push([b, weight, transfer]);
  }

  addUndirected(a, b, weight) {
    this.addEdge(a, b, weight);
    this.addEdge(b, a, weight);
  }
}

/** Every pin that joins the walkway network: [key, map id, x, y]. */
function pins(snapshot) {
  const result = [];
  for (const screen of snapshot.screens || []) {
    result.push([pinKey("screen", screen.id), screen.map, screen.x, screen.y]);
  }
  for (const poi of snapshot.pois || []) {
    const doors = poi.doors || [];
    if (!doors.length)
      result.push([pinKey("poi", poi.id), poi.map, poi.x, poi.y]);
    doors.forEach((door, index) => {
      result.push([doorKey(poi.id, index), poi.map, door.x, door.y]);
    });
  }
  for (const connector of snapshot.connectors || []) {
    for (const stop of connector.stops || []) {
      result.push([stopKey(connector.id, stop.map), stop.map, stop.x, stop.y]);
    }
  }
  return result;
}

/**
 * Where each pin joins its map's walkway network:
 * Map(pin key -> {edge, t, x, y, distance, facing?}). Unconnected pins are
 * left out. A POI with an entrance direction joins where it faces (see
 * attach_pins() in routing.py).
 */
export function attachPins(snapshot) {
  const maps = mapById(snapshot);
  const directions = entrances(snapshot);
  const attachments = new Map();
  for (const [key, mapId, x, y] of pins(snapshot)) {
    const map = maps.get(mapId);
    if (!map) continue;
    const walkways = map.walkways || {};
    const nodes = new Map((walkways.nodes || []).map((n) => [n.id, n]));
    const point = pixel(map, x, y);
    const direction = directions.get(key);
    let nearest = null;
    let facing = null;
    const edges = [...(walkways.edges || [])].sort((a, b) =>
      compareStrings(String(a.id), String(b.id)),
    );
    for (const edge of edges) {
      const a = nodes.get(edge.a);
      const b = nodes.get(edge.b);
      if (!a || !b) continue;
      const pa = pixel(map, a.x, a.y);
      const pb = pixel(map, b.x, b.y);
      const projection = project(point, pa, pb);
      if (
        nearest === null ||
        projection.distance < nearest.distance - EPSILON
      ) {
        nearest = attachment(
          map,
          edge.id,
          projection.t,
          projection.point,
          projection.distance,
        );
      }
      const hit = direction && rayHit(point, direction, pa, pb);
      if (
        hit &&
        (facing === null || hit.distance < facing.distance - EPSILON)
      ) {
        facing = attachment(map, edge.id, hit.t, hit.point, hit.distance);
      }
    }
    const diagonal = Math.hypot(map.width || 1, map.height || 1);
    const reach = MAX_CONNECTOR_FRACTION * diagonal + EPSILON;
    if (facing !== null && facing.distance <= reach) {
      attachments.set(key, { ...facing, facing: true });
    } else if (nearest !== null && nearest.distance <= reach) {
      attachments.set(key, nearest);
    }
  }
  return attachments;
}

/** The routing graph: walkways, pins joined to them, and transfer edges. */
function buildGraph(snapshot, attachments = attachPins(snapshot)) {
  const maps = mapById(snapshot);
  const scales = metresPerPixel(snapshot);
  const graph = new Graph();

  const length = (mapId, a, b) => {
    const map = maps.get(mapId);
    const pa = pixel(map, a[0], a[1]);
    const pb = pixel(map, b[0], b[1]);
    return Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) * scales.get(mapId);
  };

  const splits = new Map();
  for (const [key, attachment] of attachments) {
    if (!splits.has(attachment.edge)) splits.set(attachment.edge, []);
    splits.get(attachment.edge).push([attachment.t, key]);
  }

  const mapIds = [...maps.keys()].sort((a, b) =>
    typeof a === "number" && typeof b === "number"
      ? a - b
      : compareStrings(String(a), String(b)),
  );
  for (const mapId of mapIds) {
    const map = maps.get(mapId);
    const walkways = map.walkways || {};
    const nodes = new Map((walkways.nodes || []).map((n) => [n.id, n]));
    for (const node of walkways.nodes || []) {
      graph.addNode(nodeKey(mapId, node.id), mapId, node.x, node.y);
    }
    for (const edge of walkways.edges || []) {
      const a = nodes.get(edge.a);
      const b = nodes.get(edge.b);
      if (!a || !b) continue;
      const chain = [[nodeKey(mapId, a.id), [a.x, a.y]]];
      const edgeSplits = [...(splits.get(edge.id) || [])].sort(
        (p, q) => p[0] - q[0] || compareStrings(p[1], q[1]),
      );
      for (const [t, key] of edgeSplits) {
        const attachment = attachments.get(key);
        if (t <= EPSILON) {
          attachment.node = chain[0][0];
          continue;
        }
        if (t >= 1 - EPSILON) {
          attachment.node = nodeKey(mapId, b.id);
          continue;
        }
        const splitKey = `split:${key}`;
        graph.addNode(splitKey, mapId, attachment.x, attachment.y);
        attachment.node = splitKey;
        chain.push([splitKey, [attachment.x, attachment.y]]);
      }
      chain.push([nodeKey(mapId, b.id), [b.x, b.y]]);
      for (let i = 0; i < chain.length - 1; i += 1) {
        graph.addUndirected(
          chain[i][0],
          chain[i + 1][0],
          length(mapId, chain[i][1], chain[i + 1][1]),
        );
      }
    }
  }

  for (const [key, mapId, x, y] of pins(snapshot)) {
    if (!maps.has(mapId)) continue;
    graph.addNode(key, mapId, x, y);
    const attachment = attachments.get(key);
    if (!attachment) continue;
    graph.addUndirected(
      key,
      attachment.node,
      length(mapId, [x, y], [attachment.x, attachment.y]),
    );
  }

  for (const connector of snapshot.connectors || []) {
    const stops = (connector.stops || []).filter((s) => maps.has(s.map));
    for (const stopA of stops) {
      for (const stopB of stops) {
        if (stopA === stopB) continue;
        const difference =
          (maps.get(stopB.map).level || 0) - (maps.get(stopA.map).level || 0);
        const direction = connector.direction || "both";
        if (direction === "up_only" && difference <= 0) continue;
        if (direction === "down_only" && difference >= 0) continue;
        const cost =
          (connector.base_cost || 0) +
          (connector.cost_per_level || 0) * Math.abs(difference);
        graph.addEdge(
          stopKey(connector.id, stopA.map),
          stopKey(connector.id, stopB.map),
          cost,
          { connector: connector.id, type: connector.type, levels: difference },
        );
      }
    }
  }
  return graph;
}

/** A binary heap ordered by [distance, key], like Python's heapq on tuples. */
class Heap {
  constructor() {
    this.items = [];
  }

  static less(a, b) {
    return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  }

  push(item) {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!Heap.less(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && Heap.less(items[left], items[smallest])) {
          smallest = left;
        }
        if (right < items.length && Heap.less(items[right], items[smallest])) {
          smallest = right;
        }
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest], items[i]];
        i = smallest;
      }
    }
    return top;
  }

  get size() {
    return this.items.length;
  }
}

/** Distances and predecessors from source, optionally limiting transfer types. */
function dijkstra(graph, source, allowedTypes = null) {
  const distances = new Map([[source, 0]]);
  const previous = new Map();
  const heap = new Heap();
  heap.push([0, source]);
  const visited = new Set();
  while (heap.size) {
    const [distance, key] = heap.pop();
    if (visited.has(key)) continue;
    visited.add(key);
    for (const [target, weight, transfer] of graph.adjacency.get(key) || []) {
      if (transfer && allowedTypes && !allowedTypes.has(transfer.type)) {
        continue;
      }
      const candidate = distance + weight;
      const current = distances.get(target);
      if (current === undefined || candidate < current - EPSILON) {
        distances.set(target, candidate);
        previous.set(target, [key, weight, transfer]);
        heap.push([candidate, target]);
      }
    }
  }
  return { distances, previous };
}

function collinear(a, b, c) {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const bcx = c[0] - b[0];
  const bcy = c[1] - b[1];
  const cross = abx * bcy - aby * bcx;
  const dot = abx * bcx + aby * bcy;
  const scale = Math.max(Math.hypot(abx, aby) * Math.hypot(bcx, bcy), EPSILON);
  return Math.abs(cross) / scale < 1e-6 && dot >= 0;
}

function simplify(points, map) {
  const result = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (
      last &&
      Math.abs(last[0] - point[0]) < EPSILON &&
      Math.abs(last[1] - point[1]) < EPSILON
    ) {
      continue;
    }
    result.push(point);
  }
  const simplified = result.slice(0, 1);
  for (let i = 1; i < result.length - 1; i += 1) {
    const a = pixel(map, ...simplified[simplified.length - 1]);
    const b = pixel(map, ...result[i]);
    const c = pixel(map, ...result[i + 1]);
    if (collinear(a, b, c)) continue;
    simplified.push(result[i]);
  }
  if (result.length > 1) simplified.push(result[result.length - 1]);
  return simplified;
}

const roundPoint = (point) => [
  roundHalfUp(point[0], 6),
  roundHalfUp(point[1], 6),
];

function routeFromPath(graph, maps, steps) {
  const legs = [];
  let currentMap = graph.nodes.get(steps[0][0]).map;
  let currentPoints = [];
  let cost = 0;
  let distance = 0;
  const types = [];
  let calibrated = true;

  steps.forEach(([key, weight, transfer], index) => {
    const node = graph.nodes.get(key);
    if (transfer) {
      legs.push({ map: currentMap, points: currentPoints });
      const previousTransition =
        legs.length >= 2 ? legs[legs.length - 2] : null;
      if (
        previousTransition &&
        previousTransition.via === transfer.connector &&
        currentPoints.length <= 1
      ) {
        legs.pop();
        previousTransition.to_map = node.map;
        previousTransition.levels += transfer.levels;
      } else {
        legs.push({
          via: transfer.connector,
          type: transfer.type,
          from_map: currentMap,
          to_map: node.map,
          levels: transfer.levels,
        });
      }
      if (
        !NEUTRAL_CONNECTOR_TYPES.includes(transfer.type) &&
        !types.includes(transfer.type)
      ) {
        types.push(transfer.type);
      }
      currentMap = node.map;
      currentPoints = [];
      cost += weight;
    } else if (index > 0) {
      cost += weight;
      distance += weight;
    }
    currentPoints.push([node.x, node.y]);
    if (!isCalibrated(maps.get(node.map))) calibrated = false;
  });

  legs.push({ map: currentMap, points: currentPoints });
  const cleaned = legs.map((leg) =>
    "via" in leg
      ? leg
      : {
          map: leg.map,
          points: simplify(leg.points, maps.get(leg.map)).map(roundPoint),
        },
  );
  const result = [];
  for (const leg of cleaned) {
    const last = result[result.length - 1];
    if (last && !("via" in leg) && !("via" in last)) {
      last.points.push(...leg.points);
      continue;
    }
    result.push(leg);
  }
  return {
    types,
    cost: roundHalfUp(cost, 3),
    distance: roundHalfUp(distance, 3),
    calibrated,
    legs: result,
  };
}

function pathSteps(previous, source, target) {
  const steps = [];
  let key = target;
  while (key !== source) {
    const [previousKey, weight, transfer] = previous.get(key);
    steps.push([key, weight, transfer]);
    key = previousKey;
  }
  steps.push([source, 0, null]);
  return steps.reverse();
}

const sameRoute = (a, b) => JSON.stringify(a.legs) === JSON.stringify(b.legs);
const changesMap = (route) => route.legs.some((leg) => "via" in leg);

/**
 * Route options from every screen to every reachable POI:
 * {"<screen id>": {"<poi id>": [option, ...]}}. See compute_routes in
 * routing.py for the option format.
 */
export function computeRoutes(snapshot) {
  const maps = mapById(snapshot);
  const graph = buildGraph(snapshot);
  const optionSets = [
    ["default", null],
    ...OPTION_CONNECTOR_TYPES.map((kind) => [
      kind,
      new Set([kind, ...NEUTRAL_CONNECTOR_TYPES]),
    ]),
  ];
  const routes = {};
  const screens = [...(snapshot.screens || [])].sort((a, b) =>
    compareStrings(String(a.id), String(b.id)),
  );
  for (const screen of screens) {
    const source = pinKey("screen", screen.id);
    if (!graph.nodes.has(source)) continue;
    const results = {};
    for (const [kind, allowed] of optionSets) {
      const { distances, previous } = dijkstra(graph, source, allowed);
      for (const poi of snapshot.pois || []) {
        // The nearest of the POI's doors (the first on a tie).
        let target = null;
        for (const key of poiTargets(poi)) {
          if (
            distances.has(key) &&
            (target === null ||
              distances.get(key) < distances.get(target) - EPSILON)
          ) {
            target = key;
          }
        }
        if (target === null) continue;
        const route = {
          kind,
          ...routeFromPath(graph, maps, pathSteps(previous, source, target)),
        };
        const poiId = String(poi.id);
        if (!results[poiId]) results[poiId] = [];
        const options = results[poiId];
        if (kind === "default") {
          options.push(route);
          continue;
        }
        if (!options.length) continue;
        if (!changesMap(options[0]) || !changesMap(route)) continue;
        if (options.some((existing) => sameRoute(route, existing))) continue;
        options.push(route);
      }
    }
    if (Object.keys(results).length) routes[String(screen.id)] = results;
  }
  return routes;
}

/** Problems worth showing to the admin; same format as analyze() in routing.py. */
export function analyze(snapshot, routes = computeRoutes(snapshot)) {
  const attachments = attachPins(snapshot);
  const unconnected = pins(snapshot)
    .map(([key]) => key)
    .filter((key) => !attachments.has(key))
    .sort(compareStrings);
  const screens = (snapshot.screens || []).map((s) => String(s.id));
  const unreachable = {};
  for (const poi of snapshot.pois || []) {
    const missing = screens
      .filter((screen) => !(routes[screen] || {})[String(poi.id)])
      .sort(compareStrings);
    if (missing.length) unreachable[String(poi.id)] = missing;
  }
  const connectors = snapshot.connectors || [];
  const maps = snapshot.maps || [];
  const anyCalibrated = maps.some(isCalibrated);
  return {
    unconnected,
    unreachable_pois: unreachable,
    lonely_connectors: connectors
      .filter((c) => (c.stops || []).length < 2)
      .map((c) => String(c.id))
      .sort(compareStrings),
    two_way_escalators: connectors
      .filter((c) => c.type === "escalator" && c.direction === "both")
      .map((c) => String(c.id))
      .sort(compareStrings),
    uncalibrated_maps: anyCalibrated
      ? maps
          .filter((m) => !isCalibrated(m))
          .map((m) => String(m.id))
          .sort(compareStrings)
      : [],
    entrance_fallbacks: (snapshot.pois || [])
      .filter((poi) =>
        facedPins(poi).some((key) => {
          const attached = attachments.get(key);
          return attached && !attached.facing;
        }),
      )
      .map((poi) => String(poi.id))
      .sort(compareStrings),
  };
}

/**
 * Connected parts of each map's walkway network, for tinting in the editor:
 * Map(map id -> Map(node id -> component index)).
 */
export function walkwayComponents(snapshot) {
  const result = new Map();
  for (const map of snapshot.maps || []) {
    const walkways = map.walkways || {};
    const parent = new Map((walkways.nodes || []).map((n) => [n.id, n.id]));
    const find = (id) => {
      while (parent.get(id) !== id) {
        parent.set(id, parent.get(parent.get(id)));
        id = parent.get(id);
      }
      return id;
    };
    for (const edge of walkways.edges || []) {
      if (!parent.has(edge.a) || !parent.has(edge.b)) continue;
      parent.set(find(edge.a), find(edge.b));
    }
    const indexes = new Map();
    const components = new Map();
    for (const node of walkways.nodes || []) {
      const root = find(node.id);
      if (!indexes.has(root)) indexes.set(root, indexes.size);
      components.set(node.id, indexes.get(root));
    }
    result.set(map.id, components);
  }
  return result;
}

/**
 * Maps that can't be reached from the reference map (lowest id) through any
 * connector, ignoring direction.
 */
export function unreachableMaps(snapshot) {
  const maps = [...(snapshot.maps || [])].sort(byNumericId);
  if (maps.length < 2) return [];
  const linked = new Map(maps.map((m) => [m.id, new Set()]));
  for (const connector of snapshot.connectors || []) {
    const stopMaps = (connector.stops || [])
      .map((s) => s.map)
      .filter((id) => linked.has(id));
    for (const a of stopMaps) {
      for (const b of stopMaps) if (a !== b) linked.get(a).add(b);
    }
  }
  const seen = new Set([maps[0].id]);
  const queue = [maps[0].id];
  while (queue.length) {
    for (const next of linked.get(queue.shift())) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return maps.filter((m) => !seen.has(m.id)).map((m) => m.id);
}
