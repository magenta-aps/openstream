"""Shortest routes from every screen marker to every POI in a wayfinding system.

The engine works on a plain-data snapshot of a system, so it doesn't touch
the database and can be mirrored exactly in the frontend
(frontend/src/assets/utils/wayfinding/routing.js). Snapshot format:

    {
      "maps": [{"id", "level", "width", "height", "metres_per_width",
                "walkways": {"nodes": [{"id", "x", "y"}],
                             "edges": [{"id", "a", "b"}]}}],
      "screens": [{"id", "map", "x", "y"}],
      "pois": [{"id", "map", "x", "y", "entrance",
                "doors": [{"x", "y", "direction"}]}],
      "connectors": [{"id", "type", "direction", "base_cost",
                      "cost_per_level", "stops": [{"map", "x", "y"}]}],
    }

A POI's optional "entrance" is the direction its entrance faces, degrees
clockwise relative to the image (0 = up). A POI with "doors" (entrances drawn
on its outline) joins the walkways at each door instead, and its route ends at
the nearest one; "entrance" is then unused. A door's optional "direction"
works like "entrance" for that door. Positions are normalized (0..1) to
their map image. Distances are measured in
metres: x * width and y * height give aspect-correct pixels, and the map's
scale turns pixels into metres (see metres_per_pixel()).

Both implementations must produce identical output, so every step is
deterministic: ties in Dijkstra are broken by node key, and results are
rounded with round_half_up(), which matches JavaScript's Math.round().
"""

import heapq
import math

# Connector types that nobody needs to avoid; allowed in every route option.
NEUTRAL_CONNECTOR_TYPES = ("ramp", "exit")
# One route option per non-neutral type, in this order.
OPTION_CONNECTOR_TYPES = ("elevator", "stairs", "escalator")

# Defaults the connector form is prefilled with (WAYFINDING_SPEC.md §5.5).
# Costs are "equivalent walking metres".
CONNECTOR_DEFAULTS = {
    "elevator": {
        "direction": "both",
        "step_free": True,
        "base_cost": 30.0,
        "cost_per_level": 5.0,
    },
    "stairs": {
        "direction": "both",
        "step_free": False,
        "base_cost": 0.0,
        "cost_per_level": 15.0,
    },
    "escalator": {
        "direction": "up_only",
        "step_free": False,
        "base_cost": 0.0,
        "cost_per_level": 8.0,
    },
    "ramp": {
        "direction": "both",
        "step_free": True,
        "base_cost": 0.0,
        "cost_per_level": 10.0,
    },
    "exit": {
        "direction": "both",
        "step_free": True,
        "base_cost": 5.0,
        "cost_per_level": 0.0,
    },
}

# A pin further than this fraction of the image diagonal from any walkway is
# "not connected".
MAX_CONNECTOR_FRACTION = 0.15
# Uncalibrated systems assume each map is this wide (in metres), so that
# walking distances and connector costs are of comparable size.
DEFAULT_METRES_PER_WIDTH = 100.0

EPSILON = 1e-9


def round_half_up(value, digits):
    """Round like JavaScript's Math.round(value * 10**digits) / 10**digits."""
    factor = 10**digits
    return math.floor(value * factor + 0.5) / factor


def _map_by_id(snapshot):
    return {m["id"]: m for m in snapshot.get("maps", [])}


def metres_per_pixel(snapshot):
    """Metres per (aspect-correct) pixel for every map, keyed by map id.

    Calibrated maps use their own scale. Uncalibrated maps use the mean scale
    of the calibrated ones, or, when nothing is calibrated, assume the
    reference map (lowest id) is DEFAULT_METRES_PER_WIDTH wide and that all
    maps share its pixels-per-metre.
    """
    maps = snapshot.get("maps", [])
    calibrated = [
        m["metres_per_width"] / m["width"]
        for m in maps
        if m.get("metres_per_width") and m.get("width")
    ]
    if calibrated:
        fallback = sum(calibrated) / len(calibrated)
    else:
        widths = [m for m in maps if m.get("width")]
        reference = min(widths, key=lambda m: m["id"]) if widths else None
        fallback = DEFAULT_METRES_PER_WIDTH / reference["width"] if reference else 1.0
    scales = {}
    for m in maps:
        if m.get("metres_per_width") and m.get("width"):
            scales[m["id"]] = m["metres_per_width"] / m["width"]
        else:
            scales[m["id"]] = fallback
    return scales


def is_calibrated(map_):
    return bool(map_.get("metres_per_width")) and bool(map_.get("width"))


def _pixel(map_, x, y):
    return (x * (map_.get("width") or 1), y * (map_.get("height") or 1))


def _project(point, a, b):
    """Closest point on segment a-b to point: (t, (px, py), distance)."""
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    if length_sq <= EPSILON:
        t = 0.0
    else:
        t = ((point[0] - ax) * dx + (point[1] - ay) * dy) / length_sq
        t = max(0.0, min(1.0, t))
    px, py = ax + t * dx, ay + t * dy
    return t, (px, py), math.hypot(point[0] - px, point[1] - py)


def _ray_hit(origin, direction, a, b):
    """Where a ray from origin first crosses segment a-b: (s, t, (px, py)).

    s is the distance along the ray (direction is a unit vector), t the
    position along a->b. None when the ray misses or runs parallel.
    """
    dx, dy = direction
    ex, ey = b[0] - a[0], b[1] - a[1]
    denominator = dx * ey - dy * ex
    if abs(denominator) <= EPSILON:
        return None
    wx, wy = a[0] - origin[0], a[1] - origin[1]
    s = (wx * ey - wy * ex) / denominator
    t = (wx * dy - wy * dx) / denominator
    if s < -EPSILON or t < -EPSILON or t > 1 + EPSILON:
        return None
    t = max(0.0, min(1.0, t))
    return max(0.0, s), t, (a[0] + t * ex, a[1] + t * ey)


def _facing(degrees):
    angle = math.radians(degrees)
    return (math.sin(angle), -math.cos(angle))


def _entrances(snapshot):
    """Directions of POIs and doors that face one: {pin key: unit vector}."""
    entrances = {}
    for poi in snapshot.get("pois", []):
        if poi.get("entrance") is not None:
            entrances[pin_key("poi", poi["id"])] = _facing(poi["entrance"])
        for index, door in enumerate(poi.get("doors") or []):
            if door.get("direction") is not None:
                entrances[door_key(poi["id"], index)] = _facing(door["direction"])
    return entrances


def _faced_pins(poi):
    """The pin keys of a POI that have a direction (the POI, or its doors)."""
    doors = poi.get("doors") or []
    if doors:
        return [
            door_key(poi["id"], index)
            for index, door in enumerate(doors)
            if door.get("direction") is not None
        ]
    return [pin_key("poi", poi["id"])] if poi.get("entrance") is not None else []


def pin_key(kind, pin_id):
    return f"{kind}:{pin_id}"


def door_key(poi_id, index):
    return f"door:{poi_id}:{index}"


def poi_targets(poi):
    """The pin keys a route to a POI may end at: its doors, else the POI."""
    doors = poi.get("doors") or []
    if doors:
        return [door_key(poi["id"], index) for index in range(len(doors))]
    return [pin_key("poi", poi["id"])]


def stop_key(connector_id, map_id):
    return f"stop:{connector_id}:{map_id}"


def _node_key(map_id, node_id):
    return f"n:{map_id}:{node_id}"


class Graph:
    """Directed weighted graph with node positions."""

    def __init__(self):
        self.nodes = {}  # key -> {"map", "x", "y"} (normalized)
        self.adjacency = {}  # key -> list of (target, weight, transfer)

    def add_node(self, key, map_id, x, y):
        self.nodes[key] = {"map": map_id, "x": x, "y": y}
        self.adjacency.setdefault(key, [])

    def add_edge(self, a, b, weight, transfer=None):
        self.adjacency[a].append((b, weight, transfer))

    def add_undirected(self, a, b, weight):
        self.add_edge(a, b, weight)
        self.add_edge(b, a, weight)


def _pins(snapshot):
    """Every pin that joins the walkway network: (key, map id, x, y)."""
    pins = []
    for screen in snapshot.get("screens", []):
        pins.append(
            (pin_key("screen", screen["id"]), screen["map"], screen["x"], screen["y"])
        )
    for poi in snapshot.get("pois", []):
        doors = poi.get("doors") or []
        if not doors:
            pins.append((pin_key("poi", poi["id"]), poi["map"], poi["x"], poi["y"]))
        for index, door in enumerate(doors):
            pins.append((door_key(poi["id"], index), poi["map"], door["x"], door["y"]))
    for connector in snapshot.get("connectors", []):
        for stop in connector.get("stops", []):
            pins.append(
                (
                    stop_key(connector["id"], stop["map"]),
                    stop["map"],
                    stop["x"],
                    stop["y"],
                )
            )
    return pins


def attach_pins(snapshot):
    """Where each pin joins its map's walkway network.

    Returns {pin key: {"edge": edge id, "t": position along a->b,
    "x", "y": normalized projection, "distance": pixels}} for connected pins;
    pins with no walkway within reach are left out. A POI with an entrance
    direction joins where a ray in that direction first hits a walkway
    ("facing": True), so a shop opens onto the hall it faces even when a
    narrow side path is closer; when the ray hits nothing within reach, it
    falls back to the nearest walkway.
    """
    maps = _map_by_id(snapshot)
    entrances = _entrances(snapshot)
    attachments = {}
    for key, map_id, x, y in _pins(snapshot):
        map_ = maps.get(map_id)
        if map_ is None:
            continue
        walkways = map_.get("walkways") or {}
        nodes = {n["id"]: n for n in walkways.get("nodes", [])}
        point = _pixel(map_, x, y)
        direction = entrances.get(key)
        nearest = None
        facing = None
        for edge in sorted(walkways.get("edges", []), key=lambda e: str(e["id"])):
            a, b = nodes.get(edge["a"]), nodes.get(edge["b"])
            if a is None or b is None:
                continue
            pa, pb = _pixel(map_, a["x"], a["y"]), _pixel(map_, b["x"], b["y"])
            t, projection, distance = _project(point, pa, pb)
            if nearest is None or distance < nearest["distance"] - EPSILON:
                nearest = _attachment(map_, edge["id"], t, projection, distance)
            hit = direction and _ray_hit(point, direction, pa, pb)
            if hit and (facing is None or hit[0] < facing["distance"] - EPSILON):
                facing = _attachment(map_, edge["id"], hit[1], hit[2], hit[0])
        diagonal = math.hypot(map_.get("width") or 1, map_.get("height") or 1)
        reach = MAX_CONNECTOR_FRACTION * diagonal + EPSILON
        if facing is not None and facing["distance"] <= reach:
            attachments[key] = {**facing, "facing": True}
        elif nearest is not None and nearest["distance"] <= reach:
            attachments[key] = nearest
    return attachments


def _attachment(map_, edge_id, t, point, distance):
    return {
        "edge": edge_id,
        "t": t,
        "x": point[0] / (map_.get("width") or 1),
        "y": point[1] / (map_.get("height") or 1),
        "distance": distance,
    }


def build_graph(snapshot, attachments=None):
    """The routing graph: walkways, pins joined to them, and transfer edges."""
    maps = _map_by_id(snapshot)
    scales = metres_per_pixel(snapshot)
    if attachments is None:
        attachments = attach_pins(snapshot)
    graph = Graph()

    def length(map_id, a, b):
        map_ = maps[map_id]
        pa, pb = _pixel(map_, a[0], a[1]), _pixel(map_, b[0], b[1])
        return math.hypot(pa[0] - pb[0], pa[1] - pb[1]) * scales[map_id]

    # Projection points per edge, so an edge with several pins on it is split
    # into a chain: a -> p1 -> p2 -> ... -> b.
    splits = {}
    for key, attachment in attachments.items():
        splits.setdefault(attachment["edge"], []).append((attachment["t"], key))

    for map_id in sorted(maps):
        map_ = maps[map_id]
        walkways = map_.get("walkways") or {}
        nodes = {n["id"]: n for n in walkways.get("nodes", [])}
        for node in walkways.get("nodes", []):
            graph.add_node(_node_key(map_id, node["id"]), map_id, node["x"], node["y"])
        for edge in walkways.get("edges", []):
            a, b = nodes.get(edge["a"]), nodes.get(edge["b"])
            if a is None or b is None:
                continue
            chain = [(_node_key(map_id, a["id"]), (a["x"], a["y"]))]
            for t, key in sorted(splits.get(edge["id"], [])):
                attachment = attachments[key]
                if t <= EPSILON:
                    attachment["node"] = chain[0][0]
                    continue
                if t >= 1 - EPSILON:
                    attachment["node"] = _node_key(map_id, b["id"])
                    continue
                split_key = f"split:{key}"
                graph.add_node(split_key, map_id, attachment["x"], attachment["y"])
                attachment["node"] = split_key
                chain.append((split_key, (attachment["x"], attachment["y"])))
            chain.append((_node_key(map_id, b["id"]), (b["x"], b["y"])))
            for (key_a, pos_a), (key_b, pos_b) in zip(chain, chain[1:]):
                graph.add_undirected(key_a, key_b, length(map_id, pos_a, pos_b))

    # Pins and their connector edges.
    for key, map_id, x, y in _pins(snapshot):
        if map_id not in maps:
            continue
        graph.add_node(key, map_id, x, y)
        attachment = attachments.get(key)
        if attachment is None:
            continue
        graph.add_undirected(
            key,
            attachment["node"],
            length(map_id, (x, y), (attachment["x"], attachment["y"])),
        )

    # Transfer edges between the stops of each connector.
    for connector in snapshot.get("connectors", []):
        stops = [s for s in connector.get("stops", []) if s["map"] in maps]
        for stop_a in stops:
            for stop_b in stops:
                if stop_a is stop_b:
                    continue
                difference = maps[stop_b["map"]].get("level", 0) - maps[
                    stop_a["map"]
                ].get("level", 0)
                direction = connector.get("direction", "both")
                if direction == "up_only" and difference <= 0:
                    continue
                if direction == "down_only" and difference >= 0:
                    continue
                cost = connector.get("base_cost", 0) + connector.get(
                    "cost_per_level", 0
                ) * abs(difference)
                graph.add_edge(
                    stop_key(connector["id"], stop_a["map"]),
                    stop_key(connector["id"], stop_b["map"]),
                    cost,
                    {
                        "connector": connector["id"],
                        "type": connector.get("type"),
                        "levels": difference,
                    },
                )
    return graph


def dijkstra(graph, source, allowed_types=None):
    """Distances and predecessors from source.

    allowed_types limits which connector types transfer edges may use; None
    allows all. Ties are broken by node key so results are deterministic.
    """
    distances = {source: 0.0}
    previous = {}
    heap = [(0.0, source)]
    visited = set()
    while heap:
        distance, key = heapq.heappop(heap)
        if key in visited:
            continue
        visited.add(key)
        for target, weight, transfer in graph.adjacency.get(key, []):
            if (
                transfer is not None
                and allowed_types is not None
                and transfer["type"] not in allowed_types
            ):
                continue
            candidate = distance + weight
            current = distances.get(target)
            if current is None or candidate < current - EPSILON:
                distances[target] = candidate
                previous[target] = (key, weight, transfer)
                heapq.heappush(heap, (candidate, target))
    return distances, previous


def _collinear(a, b, c):
    """True if b lies on the straight line from a to c, between them."""
    abx, aby = b[0] - a[0], b[1] - a[1]
    bcx, bcy = c[0] - b[0], c[1] - b[1]
    cross = abx * bcy - aby * bcx
    dot = abx * bcx + aby * bcy
    scale = max(math.hypot(abx, aby) * math.hypot(bcx, bcy), EPSILON)
    return abs(cross) / scale < 1e-6 and dot >= 0


def _simplify(points, map_):
    """Drop repeated points and points in the middle of a straight line."""
    result = []
    for point in points:
        if (
            result
            and abs(result[-1][0] - point[0]) < EPSILON
            and (abs(result[-1][1] - point[1]) < EPSILON)
        ):
            continue
        result.append(point)
    simplified = result[:1]
    for index in range(1, len(result) - 1):
        a = _pixel(map_, *simplified[-1])
        b = _pixel(map_, *result[index])
        c = _pixel(map_, *result[index + 1])
        if _collinear(a, b, c):
            continue
        simplified.append(result[index])
    if len(result) > 1:
        simplified.append(result[-1])
    return simplified


def _round_point(point):
    return [round_half_up(point[0], 6), round_half_up(point[1], 6)]


def _route_from_path(graph, maps, path_steps):
    """Legs, cost, walking distance and connector types for one path."""
    legs = []
    current_map = graph.nodes[path_steps[0][0]]["map"]
    current_points = []
    cost = 0.0
    distance = 0.0
    types = []
    calibrated = True

    for index, (key, weight, transfer) in enumerate(path_steps):
        node = graph.nodes[key]
        if transfer is not None:
            # Close the leg on the map we're leaving and add the transition.
            legs.append({"map": current_map, "points": current_points})
            previous_transition = legs[-2] if len(legs) >= 2 else None
            if (
                previous_transition is not None
                and previous_transition.get("via") == transfer["connector"]
                and len(current_points) <= 1
            ):
                # Same connector twice in a row: one longer ride.
                legs.pop()
                previous_transition["to_map"] = node["map"]
                previous_transition["levels"] += transfer["levels"]
            else:
                legs.append(
                    {
                        "via": transfer["connector"],
                        "type": transfer["type"],
                        "from_map": current_map,
                        "to_map": node["map"],
                        "levels": transfer["levels"],
                    }
                )
            if transfer["type"] not in NEUTRAL_CONNECTOR_TYPES and (
                transfer["type"] not in types
            ):
                types.append(transfer["type"])
            current_map = node["map"]
            current_points = []
            cost += weight
        elif index > 0:
            cost += weight
            distance += weight
        current_points.append((node["x"], node["y"]))
        if not is_calibrated(maps[node["map"]]):
            calibrated = False

    legs.append({"map": current_map, "points": current_points})
    # Drop the empty leg a collapsed transition can leave behind, then
    # simplify each walking leg.
    cleaned = []
    for leg in legs:
        if "via" in leg:
            cleaned.append(leg)
            continue
        points = _simplify(leg["points"], maps[leg["map"]])
        cleaned.append({"map": leg["map"], "points": [_round_point(p) for p in points]})
    # Transitions that were merged leave a leg with a single point between
    # them; keep the structure leg, transition, leg, ... intact.
    result = []
    for leg in cleaned:
        if result and "via" not in leg and "via" not in result[-1]:
            result[-1]["points"].extend(leg["points"])
            continue
        result.append(leg)
    return {
        "types": types,
        "cost": round_half_up(cost, 3),
        "distance": round_half_up(distance, 3),
        "calibrated": calibrated,
        "legs": result,
    }


def _path_steps(previous, source, target):
    """[(node key, weight of the edge into it, transfer)] from source to target."""
    steps = []
    key = target
    while key != source:
        prev_key, weight, transfer = previous[key]
        steps.append((key, weight, transfer))
        key = prev_key
    steps.append((source, 0.0, None))
    steps.reverse()
    return steps


def _same_route(a, b):
    return a["legs"] == b["legs"]


def compute_routes(snapshot):
    """Route options from every screen to every reachable POI.

    Returns {"<screen id>": {"<poi id>": [option, ...]}} where each option is
    {"kind": "default" | "elevator" | "stairs" | "escalator", "types": [...],
     "cost", "distance", "calibrated", "legs": [...]}. The first option is the
    cheapest route ("default"); further options only use one connector type
    (plus neutral ones) to change floors and are only listed when they differ
    from the options before them. Legs alternate between walking legs
    {"map", "points"} and transitions {"via", "type", "from_map", "to_map",
    "levels"}.
    """
    maps = _map_by_id(snapshot)
    graph = build_graph(snapshot)
    option_sets = [("default", None)] + [
        (kind, {kind, *NEUTRAL_CONNECTOR_TYPES}) for kind in OPTION_CONNECTOR_TYPES
    ]
    routes = {}
    for screen in sorted(snapshot.get("screens", []), key=lambda s: str(s["id"])):
        source = pin_key("screen", screen["id"])
        if source not in graph.nodes:
            continue
        results = {}
        for kind, allowed in option_sets:
            distances, previous = dijkstra(graph, source, allowed)
            for poi in snapshot.get("pois", []):
                # The nearest of the POI's doors (the first on a tie).
                target = None
                for key in poi_targets(poi):
                    if key in distances and (
                        target is None or distances[key] < distances[target] - EPSILON
                    ):
                        target = key
                if target is None:
                    continue
                route = _route_from_path(
                    graph, maps, _path_steps(previous, source, target)
                )
                route = {"kind": kind, **route}
                options = results.setdefault(str(poi["id"]), [])
                if kind == "default":
                    options.append(route)
                    continue
                if not options:
                    continue
                # A route that stays on one map has only the default option.
                if not any("via" in leg for leg in options[0]["legs"]):
                    continue
                if not any("via" in leg for leg in route["legs"]):
                    continue
                if any(_same_route(route, existing) for existing in options):
                    continue
                options.append(route)
        if results:
            routes[str(screen["id"])] = results
    return routes


def analyze(snapshot):
    """Problems worth showing to the admin (WAYFINDING_SPEC.md §5.7).

    Returns {"unconnected": [pin keys], "unreachable_pois": {poi id: [screen
    ids that can't reach it]}, "lonely_connectors": [connector ids with fewer
    than two stops], "two_way_escalators": [connector ids],
    "uncalibrated_maps": [map ids, only when some maps are calibrated],
    "entrance_fallbacks": [POI ids whose entrance, or one of whose doors,
    faces no walkway, so it uses the nearest one]}.
    """
    attachments = attach_pins(snapshot)
    unconnected = sorted(
        key for key, _map, _x, _y in _pins(snapshot) if key not in attachments
    )
    routes = compute_routes(snapshot)
    screens = [str(s["id"]) for s in snapshot.get("screens", [])]
    unreachable = {}
    for poi in snapshot.get("pois", []):
        missing = [
            screen for screen in screens if str(poi["id"]) not in routes.get(screen, {})
        ]
        if missing:
            unreachable[str(poi["id"])] = sorted(missing)
    connectors = snapshot.get("connectors", [])
    maps = snapshot.get("maps", [])
    calibrated = [m for m in maps if is_calibrated(m)]
    return {
        "unconnected": unconnected,
        "unreachable_pois": unreachable,
        "lonely_connectors": sorted(
            str(c["id"]) for c in connectors if len(c.get("stops", [])) < 2
        ),
        "two_way_escalators": sorted(
            str(c["id"])
            for c in connectors
            if c.get("type") == "escalator" and c.get("direction") == "both"
        ),
        "uncalibrated_maps": (
            sorted(str(m["id"]) for m in maps if not is_calibrated(m))
            if calibrated
            else []
        ),
        "entrance_fallbacks": sorted(
            str(poi["id"])
            for poi in snapshot.get("pois", [])
            if any(
                key in attachments and not attachments[key].get("facing")
                for key in _faced_pins(poi)
            )
        ),
    }


def issue_count(analysis):
    """Number of problems in an analyze() result (for list badges)."""
    return (
        len(analysis["unconnected"])
        + len(analysis["unreachable_pois"])
        + len(analysis["lonely_connectors"])
        + len(analysis["two_way_escalators"])
        + len(analysis["uncalibrated_maps"])
        + len(analysis["entrance_fallbacks"])
    )
