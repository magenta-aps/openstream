/**
 * Pure operations on a map's walkway network ({nodes, edges}), so drawing
 * stays simple for the admin (WAYFINDING_SPEC.md §5.2): new points snap onto
 * existing nodes and edges, crossings get a node automatically, and nodes
 * left without edges disappear. Coordinates are normalized; `aspect` is the
 * image's width / height, so distances along x and y are comparable.
 */

const EPSILON = 1e-9;

export const emptyWalkways = () => ({ nodes: [], edges: [] });

function clone(walkways) {
  return {
    nodes: (walkways?.nodes || []).map((n) => ({ ...n })),
    edges: (walkways?.edges || []).map((e) => ({ ...e })),
  };
}

const scaled = ([x, y], aspect) => [x * aspect, y];

/** Closest point on segment a-b to p: {t, point, distance} in scaled space. */
export function projectOnSegment(p, a, b, aspect = 1) {
  const [px, py] = scaled(p, aspect);
  const [ax, ay] = scaled(a, aspect);
  const [bx, by] = scaled(b, aspect);
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  let t =
    lengthSq <= EPSILON ? 0 : ((px - ax) * dx + (py - ay) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return {
    t,
    point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
    distance: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)),
  };
}

/** Where segments p1-p2 and q1-q2 cross strictly inside both, or null. */
export function segmentIntersection(p1, p2, q1, q2) {
  const rx = p2[0] - p1[0];
  const ry = p2[1] - p1[1];
  const sx = q2[0] - q1[0];
  const sy = q2[1] - q1[1];
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < EPSILON) return null;
  const qpx = q1[0] - p1[0];
  const qpy = q1[1] - p1[1];
  const t = (qpx * sy - qpy * sx) / denominator;
  const u = (qpx * ry - qpy * rx) / denominator;
  const margin = 1e-6;
  if (t <= margin || t >= 1 - margin || u <= margin || u >= 1 - margin) {
    return null;
  }
  return { t, u, point: [p1[0] + t * rx, p1[1] + t * ry] };
}

const position = (node) => [node.x, node.y];

/**
 * Where a new point should go: an existing node within `nodeRadius`, else a
 * point on an existing edge within `edgeRadius`, else the point itself.
 * Radii are in scaled units. Returns {type: "node", id} | {type: "edge", id,
 * point} | {type: "free", point}.
 */
export function snapTarget(walkways, point, aspect, nodeRadius, edgeRadius) {
  let best = null;
  for (const node of walkways.nodes) {
    const distance = Math.hypot(
      (node.x - point[0]) * aspect,
      node.y - point[1],
    );
    if (distance <= nodeRadius && (!best || distance < best.distance)) {
      best = { type: "node", id: node.id, distance };
    }
  }
  if (best) return best;
  const nodes = new Map(walkways.nodes.map((n) => [n.id, n]));
  for (const edge of walkways.edges) {
    const a = nodes.get(edge.a);
    const b = nodes.get(edge.b);
    if (!a || !b) continue;
    const projection = projectOnSegment(
      point,
      position(a),
      position(b),
      aspect,
    );
    if (
      projection.distance <= edgeRadius &&
      (!best || projection.distance < best.distance)
    ) {
      best = {
        type: "edge",
        id: edge.id,
        point: projection.point,
        distance: projection.distance,
      };
    }
  }
  return best || { type: "free", point };
}

/** Split an edge at a point, returning the new node's id. */
function splitEdge(walkways, edgeId, point, newId) {
  const index = walkways.edges.findIndex((e) => e.id === edgeId);
  const edge = walkways.edges[index];
  const nodeId = newId("n");
  walkways.nodes.push({ id: nodeId, x: point[0], y: point[1] });
  walkways.edges.splice(
    index,
    1,
    { id: newId("e"), a: edge.a, b: nodeId },
    { id: newId("e"), a: nodeId, b: edge.b },
  );
  return nodeId;
}

/** The node at a snap target, creating or splitting as needed. */
export function resolveTarget(walkways, target, newId) {
  if (target.type === "node") return target.id;
  if (target.type === "edge") {
    return splitEdge(walkways, target.id, target.point, newId);
  }
  const nodeId = newId("n");
  walkways.nodes.push({ id: nodeId, x: target.point[0], y: target.point[1] });
  return nodeId;
}

const edgeExists = (walkways, a, b) =>
  walkways.edges.some(
    (e) => (e.a === a && e.b === b) || (e.a === b && e.b === a),
  );

/**
 * Add a segment from node `fromId` to node `toId`. Where it crosses existing
 * edges, nodes are inserted and both segments are split. Returns
 * {walkways, created: [ids of nodes created at crossings]}.
 */
export function addSegment(input, fromId, toId, newId) {
  const walkways = clone(input);
  if (fromId === toId) return { walkways, created: [] };
  const nodes = () => new Map(walkways.nodes.map((n) => [n.id, n]));
  const from = position(nodes().get(fromId));
  const to = position(nodes().get(toId));

  const crossings = [];
  for (const edge of [...walkways.edges]) {
    if ([edge.a, edge.b].some((id) => id === fromId || id === toId)) continue;
    const current = nodes();
    const hit = segmentIntersection(
      from,
      to,
      position(current.get(edge.a)),
      position(current.get(edge.b)),
    );
    if (hit) crossings.push({ edgeId: edge.id, t: hit.t, point: hit.point });
  }
  crossings.sort((a, b) => a.t - b.t);

  const chain = [fromId];
  const created = [];
  for (const crossing of crossings) {
    const nodeId = splitEdge(walkways, crossing.edgeId, crossing.point, newId);
    created.push(nodeId);
    chain.push(nodeId);
  }
  chain.push(toId);
  for (let i = 0; i < chain.length - 1; i += 1) {
    if (!edgeExists(walkways, chain[i], chain[i + 1])) {
      walkways.edges.push({ id: newId("e"), a: chain[i], b: chain[i + 1] });
    }
  }
  return { walkways, created };
}

/** Remove nodes (with their edges) and edges, then nodes left alone. */
export function removeItems(input, nodeIds = [], edgeIds = []) {
  const walkways = clone(input);
  const nodes = new Set(nodeIds);
  const edges = new Set(edgeIds);
  walkways.edges = walkways.edges.filter(
    (e) => !edges.has(e.id) && !nodes.has(e.a) && !nodes.has(e.b),
  );
  walkways.nodes = walkways.nodes.filter((n) => !nodes.has(n.id));
  return removeOrphans(walkways);
}

/** Drop nodes without edges. */
export function removeOrphans(input) {
  const walkways = clone(input);
  const used = new Set(walkways.edges.flatMap((e) => [e.a, e.b]));
  walkways.nodes = walkways.nodes.filter((n) => used.has(n.id));
  return walkways;
}

/** Constrain `point` relative to `from` to 0°/45°/90° directions. */
export function constrainAngle(from, point, aspect) {
  const dx = (point[0] - from[0]) * aspect;
  const dy = point[1] - from[1];
  const length = Math.hypot(dx, dy);
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return [
    from[0] + (Math.cos(angle) * length) / aspect,
    from[1] + Math.sin(angle) * length,
  ];
}
