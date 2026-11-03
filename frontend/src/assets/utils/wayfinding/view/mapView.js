/**
 * The map on the wayfinding display (WAYFINDING_SPEC.md §7.2, §7.3): the map
 * image rotated so the viewer's facing direction points up, with "You are
 * here", place pins, connector stops and the route drawn on top. Pins and
 * labels are counter-rotated and counter-scaled so they stay upright and the
 * same size. Visitors can pan and pinch-zoom but not rotate.
 *
 * The stage holds everything in image pixels and is transformed with
 * translate(pan) scale(zoom) rotate(angle).
 */
import { CONNECTOR_ICONS, placeIcon } from "../icons.js";
import { rotatePoint } from "../geometry.js";

const SVG = "http://www.w3.org/2000/svg";
// Room around what is framed, for the cards and controls over the map.
const MARGIN = 64;
const MAX_ZOOM_FACTOR = 5;
// The idle map zooms in until the pins nearest "You are here" are this far
// apart on screen (a pin is 44px).
const PIN_SPACING = 72;
const SPACING_NEIGHBOURS = 10;
const ROUTE_WIDTH = 10;
// Where a pin's label may go, in order of preference.
const LABEL_SIDES = ["below", "right", "left", "above"];
// Room kept free around a label, in screen px.
const LABEL_GAP = 2;

function svg(name, attributes = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, value);
  return node;
}

/** Area of a polygon of normalized {x, y} points (0 for fewer than 3). */
function polygonArea(points) {
  if (points.length < 3) return 0;
  let sum = 0;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  });
  return Math.abs(sum) / 2;
}

export class MapView {
  constructor(
    container,
    { onPoiTap, onActivity, imageUrl = (url) => url } = {},
  ) {
    this.container = container;
    this.onPoiTap = onPoiTap || (() => {});
    this.onActivity = onActivity || (() => {});
    this.imageUrl = imageUrl;
    this.viewport = document.createElement("div");
    this.viewport.className = "wfv-viewport";
    this.stage = document.createElement("div");
    this.stage.className = "wfv-stage";
    this.image = document.createElement("img");
    this.image.className = "wfv-map-image";
    this.image.alt = "";
    this.image.draggable = false;
    this.overlay = svg("svg", { class: "wfv-overlay" });
    this.pins = document.createElement("div");
    this.pins.className = "wfv-pins";
    this.stage.append(this.image, this.overlay, this.pins);
    this.viewport.appendChild(this.stage);
    container.appendChild(this.viewport);

    this.width = 1;
    this.height = 1;
    this.angle = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.fitZoom = 1;
    this.pointers = new Map();
    this.gesture = null;
    this.moved = false;
    this.bindGestures();
    this.resizeObserver = new ResizeObserver(() => this.refit());
    this.resizeObserver.observe(this.viewport);
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.viewport.remove();
  }

  /**
   * The viewport's size in its own (unscaled) pixels, and how to turn a
   * pointer's client position into those pixels. The view may sit inside a
   * scaled element (a slide, an editor preview), where client rects are
   * scaled but transforms are not.
   */
  box() {
    const rect = this.viewport.getBoundingClientRect();
    const width = this.viewport.clientWidth;
    const height = this.viewport.clientHeight;
    const scale = width && rect.width ? rect.width / width : 1;
    return {
      width,
      height,
      scale,
      local: (clientX, clientY) => [
        (clientX - rect.left) / scale,
        (clientY - rect.top) / scale,
      ],
    };
  }

  /**
   * Show a map. `scene` = {map, angle, pois: [{poi, category, highlighted}],
   * stops: [{connector, stop}], pov, route: [[x, y], ...] | null,
   * routeEnd: {x, y} | null, dim}.
   */
  async show(scene) {
    this.scene = scene;
    const map = scene.map;
    this.width = map.image_width || 1000;
    this.height = map.image_height || 1000;
    this.angle = scene.angle || 0;
    this.image.style.width = `${this.width}px`;
    this.image.style.height = `${this.height}px`;
    this.image.style.filter = scene.dim
      ? `brightness(${1 - scene.dim * 0.5}) saturate(${1 - scene.dim})`
      : "";
    this.overlay.setAttribute("width", this.width);
    this.overlay.setAttribute("height", this.height);
    this.overlay.setAttribute("viewBox", `0 0 ${this.width} ${this.height}`);
    this.pins.style.width = `${this.width}px`;
    this.pins.style.height = `${this.height}px`;
    const url = await this.imageUrl(map.image_url, map);
    if (this.image.getAttribute("src") !== url) this.image.src = url;
    this.drawOverlay();
    this.drawPins();
  }

  /** Pins of the current scene in image px, "You are here" included. */
  pinPoints() {
    const scene = this.scene;
    return [
      ...(scene?.pois || []).map(({ poi }) => poi),
      ...(scene?.stops || []).map(({ stop }) => stop),
      ...(scene?.pov ? [scene.pov] : []),
    ].map(({ x, y }) => [x * this.width, y * this.height]);
  }

  /**
   * Points of the current scene to frame: the route, else "You are here"
   * (at spacingZoom: a big mall can't be shown whole; the sidebar finds the
   * rest), else all pins (floor plans often have wide empty margins), else
   * the whole map.
   */
  focusPoints() {
    const scene = this.scene;
    if (scene?.route?.length) {
      return scene.route.map(([x, y]) => [x * this.width, y * this.height]);
    }
    if (scene?.pov)
      return [[scene.pov.x * this.width, scene.pov.y * this.height]];
    const pins = this.pinPoints();
    if (pins.length > 1) return pins;
    return [
      [0, 0],
      [this.width, 0],
      [0, this.height],
      [this.width, this.height],
    ];
  }

  /** Zoom and pan so `points` (image px) fit, keeping `keep` visible. */
  fit(points = this.focusPoints(), { animate = true, keep = null } = {}) {
    const rect = this.box();
    if (!rect.width || !rect.height) return;
    const all = keep ? [...points, keep] : points;
    const rotated = all.map(([x, y]) => rotatePoint(x, y, 0, 0, this.angle));
    const xs = rotated.map((p) => p[0]);
    const ys = rotated.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const boxWidth = Math.max(maxX - minX, this.width * 0.15);
    const boxHeight = Math.max(maxY - minY, this.height * 0.15);
    // Extra room for cards over the map (the floor-change card at the top,
    // the leg thumbnails at the bottom), as fractions of the height.
    const padTop = MARGIN + (this.scene?.padTop || 0) * rect.height;
    const padBottom = MARGIN + (this.scene?.padBottom || 0) * rect.height;
    const zoom = Math.min(
      (rect.width - MARGIN * 2) / boxWidth,
      (rect.height - padTop - padBottom) / boxHeight,
    );
    // The whole map's fit zoom bounds how far visitors can zoom out and in.
    const corners = [
      [0, 0],
      [this.width, 0],
      [0, this.height],
      [this.width, this.height],
    ].map(([x, y]) => rotatePoint(x, y, 0, 0, this.angle));
    const mapWidth =
      Math.max(...corners.map((c) => c[0])) -
      Math.min(...corners.map((c) => c[0]));
    const mapHeight =
      Math.max(...corners.map((c) => c[1])) -
      Math.min(...corners.map((c) => c[1]));
    this.fitZoom = Math.min(
      (rect.width - MARGIN) / mapWidth,
      (rect.height - MARGIN) / mapHeight,
    );
    const idle = !this.scene?.route?.length && this.scene?.pov;
    this.zoom = Math.min(
      idle ? Math.max(this.spacingZoom(), this.fitZoom) : zoom,
      this.fitZoom * MAX_ZOOM_FACTOR,
    );
    this.panX = rect.width / 2 - (this.zoom * (minX + maxX)) / 2;
    this.panY =
      padTop +
      (rect.height - padTop - padBottom) / 2 -
      (this.zoom * (minY + maxY)) / 2;
    this.apply(animate);
  }

  /**
   * The zoom at which the pins around "You are here" are at least
   * PIN_SPACING screen px from their nearest neighbour.
   */
  spacingZoom() {
    const pins = this.pinPoints();
    const [hx, hy] = [
      this.scene.pov.x * this.width,
      this.scene.pov.y * this.height,
    ];
    const gaps = pins
      .map(([x, y], i) => ({
        away: Math.hypot(x - hx, y - hy),
        gap: Math.min(
          ...pins
            .filter((_, j) => j !== i)
            .map(([u, v]) => Math.hypot(u - x, v - y)),
        ),
      }))
      .sort((a, b) => a.away - b.away)
      .slice(0, SPACING_NEIGHBOURS)
      .map(({ gap }) => gap)
      .filter((gap) => gap > 0);
    return gaps.length ? PIN_SPACING / Math.min(...gaps) : 0;
  }

  refit() {
    if (this.scene)
      this.fit(this.focusPoints(), { animate: false, keep: this.keepPoint() });
  }

  keepPoint() {
    const pov = this.scene?.pov;
    return pov ? [pov.x * this.width, pov.y * this.height] : null;
  }

  /** Centre on a normalized point at the current zoom. */
  centerOn(x, y) {
    const rect = this.box();
    const [rx, ry] = rotatePoint(
      x * this.width,
      y * this.height,
      0,
      0,
      this.angle,
    );
    this.panX = rect.width / 2 - this.zoom * rx;
    this.panY = rect.height / 2 - this.zoom * ry;
    this.apply(true);
  }

  zoomBy(factor) {
    const rect = this.box();
    this.zoomAround(factor, rect.width / 2, rect.height / 2, true);
  }

  zoomAround(factor, x, y, animate = false) {
    const zoom = Math.max(
      this.fitZoom * 0.8,
      Math.min(this.fitZoom * MAX_ZOOM_FACTOR, this.zoom * factor),
    );
    const scale = zoom / this.zoom;
    this.panX = x - (x - this.panX) * scale;
    this.panY = y - (y - this.panY) * scale;
    this.zoom = zoom;
    this.apply(animate);
  }

  apply(animate) {
    this.stage.classList.toggle("is-animated", animate);
    this.stage.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom}) rotate(${this.angle}deg)`;
    this.stage.style.setProperty("--wfv-zoom", this.zoom);
    this.stage.style.setProperty("--wfv-angle", `${this.angle}deg`);
    // Strokes are in image pixels: keep them a constant width on screen.
    for (const line of this.overlay.querySelectorAll("[data-width]")) {
      line.setAttribute("stroke-width", Number(line.dataset.width) / this.zoom);
      if (line.dataset.dash) {
        const dash = Number(line.dataset.dash) / this.zoom;
        line.setAttribute("stroke-dasharray", `${dash} ${dash}`);
        line.style.setProperty("--wfv-dash-offset", `${-dash * 2}`);
      }
    }
    clearTimeout(this.labelTimer);
    this.labelTimer = setTimeout(
      () => this.resolveLabels(),
      animate ? 350 : 50,
    );
  }

  drawOverlay() {
    this.overlay.replaceChildren();
    // Places' shapes: tapping inside one opens the place, and the chosen
    // place's shape is highlighted.
    for (const { poi, highlighted } of this.scene.pois || []) {
      if ((poi.outline || []).length < 3) continue;
      const shape = svg("polygon", {
        points: poi.outline
          .map(({ x, y }) => `${x * this.width},${y * this.height}`)
          .join(" "),
        class: `wfv-shape${highlighted ? " is-highlighted" : ""}`,
        "data-width": highlighted ? 3 : 0,
        "data-poi": poi.id,
      });
      this.overlay.appendChild(shape);
    }
    const route = this.scene.route;
    if (!route?.length) return;
    const points = route
      .map(([x, y]) => `${x * this.width},${y * this.height}`)
      .join(" ");
    const outline = svg("polyline", {
      points,
      class: "wfv-route-outline",
      "data-width": ROUTE_WIDTH + 6,
    });
    const line = svg("polyline", {
      points,
      class: "wfv-route-line",
      "data-width": ROUTE_WIDTH,
    });
    const arrows = svg("polyline", {
      points,
      class: "wfv-route-flow",
      "data-width": ROUTE_WIDTH / 2.5,
      "data-dash": ROUTE_WIDTH * 1.2,
    });
    this.overlay.append(outline, line, arrows);
  }

  pin(className, x, y, content, data = {}) {
    const pin = document.createElement("div");
    pin.className = `wfv-pin ${className}`;
    pin.style.left = `${x * this.width}px`;
    pin.style.top = `${y * this.height}px`;
    const inner = document.createElement("div");
    inner.className = "wfv-pin-inner";
    inner.append(...content);
    pin.appendChild(inner);
    Object.assign(pin.dataset, data);
    this.pins.appendChild(pin);
    return pin;
  }

  drawPins() {
    this.pins.replaceChildren();
    const scene = this.scene;
    const icon = (name) => {
      const span = document.createElement("span");
      span.className = "material-symbols-outlined";
      span.textContent = name;
      return span;
    };
    const label = (text) => {
      const span = document.createElement("span");
      span.className = "wfv-pin-label";
      span.textContent = text;
      return span;
    };

    for (const { connector, stop, active } of scene.stops || []) {
      const body = document.createElement("span");
      body.className = "wfv-pin-body";
      body.appendChild(icon(CONNECTOR_ICONS[connector.type] || "swap_vert"));
      this.pin(`wfv-pin-stop${active ? " is-active" : ""}`, stop.x, stop.y, [
        body,
      ]);
    }

    for (const {
      poi,
      category,
      highlighted,
      name,
      amenity,
      marker,
    } of scene.pois || []) {
      // A chosen place always shows, whatever its marker.
      if (marker === "none" && !highlighted) continue;
      if (marker === "text" && !highlighted) {
        const text = label(name);
        text.classList.add("is-text");
        this.pin("wfv-pin-poi wfv-pin-text", poi.x, poi.y, [text], {
          poi: poi.id,
        });
        continue;
      }
      const body = document.createElement("span");
      body.className = "wfv-pin-body";
      if (category?.color) body.style.background = category.color;
      if (poi.logo_url && highlighted) {
        const logo = document.createElement("img");
        logo.src = poi.logo_url;
        logo.alt = "";
        body.appendChild(logo);
      } else {
        body.appendChild(icon(placeIcon(poi, category)));
      }
      const content = [body];
      if (!amenity || highlighted) content.push(label(name));
      this.pin(
        `wfv-pin-poi${highlighted ? " is-highlighted" : ""}`,
        poi.x,
        poi.y,
        content,
        { poi: poi.id },
      );
    }

    if (scene.pov) {
      const dot = document.createElement("span");
      dot.className = "wfv-here-dot";
      const cone = document.createElement("span");
      cone.className = "wfv-here-cone";
      this.pin("wfv-pin-here", scene.pov.x, scene.pov.y, [
        cone,
        dot,
        label(scene.hereLabel),
      ]);
    }
  }

  /**
   * Place labels so they don't cover each other or other pins: the most
   * important first (the chosen place and "You are here", then names shown
   * instead of a pin, then places with a shape, biggest first), each on the
   * first free side of its pin. Labels with no free side are hidden, except
   * the most important ones. Zooming in makes room, so more labels show.
   */
  resolveLabels() {
    const labels = [...this.pins.querySelectorAll(".wfv-pin-label")];
    const area = (label) => {
      const id = label.closest("[data-poi]")?.dataset.poi;
      const poi = this.scene?.pois?.find((e) => String(e.poi.id) === id)?.poi;
      return poi ? polygonArea(poi.outline || []) : 0;
    };
    const rank = (label) => {
      if (label.closest(".is-highlighted, .wfv-pin-here")) return 0;
      if (label.classList.contains("is-text")) return 1;
      return area(label) > 0 ? 2 : 3;
    };
    const ranked = labels
      .map((label, order) => ({
        label,
        order,
        rank: rank(label),
        area: area(label),
      }))
      .sort((a, b) => a.rank - b.rank || b.area - a.area || a.order - b.order);
    const grow = (rect) => ({
      left: rect.left - LABEL_GAP,
      right: rect.right + LABEL_GAP,
      top: rect.top - LABEL_GAP,
      bottom: rect.bottom + LABEL_GAP,
    });
    const overlaps = (rect, others) =>
      others.some(
        (other) =>
          rect.left < other.right &&
          rect.right > other.left &&
          rect.top < other.bottom &&
          rect.bottom > other.top,
      );
    const bodies = [
      ...this.pins.querySelectorAll(".wfv-pin-body, .wfv-here-dot"),
    ].map((body) => ({ body, rect: grow(body.getBoundingClientRect()) }));
    const taken = [];
    for (const { label, rank: importance } of ranked) {
      label.hidden = false;
      const own = label.parentElement.querySelector(
        ".wfv-pin-body, .wfv-here-dot",
      );
      const blockers = [
        ...taken,
        ...bodies.filter((b) => b.body !== own).map((b) => b.rect),
      ];
      // A name shown instead of a pin sits on its point; others try each side.
      const sides = label.classList.contains("is-text") ? [null] : LABEL_SIDES;
      let placed = null;
      for (const side of sides) {
        if (side) label.dataset.side = side;
        const rect = grow(label.getBoundingClientRect());
        if (!overlaps(rect, blockers)) {
          placed = rect;
          break;
        }
      }
      if (!placed && importance === 0) {
        if (sides[0]) label.dataset.side = sides[0];
        placed = grow(label.getBoundingClientRect());
      }
      if (placed) taken.push(placed);
      else label.hidden = true;
    }
  }

  bindGestures() {
    const viewport = this.viewport;
    // Taps on pins are detected here rather than with click events: the
    // viewport captures the pointer, and a captured pointer's click goes to
    // the viewport.
    viewport.addEventListener("pointerdown", (event) => {
      this.onActivity();
      viewport.setPointerCapture?.(event.pointerId);
      this.pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      this.moved = false;
      this.tapped =
        this.pointers.size === 1
          ? event.target.closest?.(".wfv-pin-poi, .wfv-shape")
          : null;
      this.startGesture();
    });
    viewport.addEventListener("pointermove", (event) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      this.moveGesture();
    });
    const end = (event) => {
      this.pointers.delete(event.pointerId);
      if (
        event.type === "pointerup" &&
        this.tapped &&
        !this.moved &&
        !this.pointers.size
      ) {
        const poi = this.scene?.pois?.find(
          (entry) => String(entry.poi.id) === this.tapped.dataset.poi,
        )?.poi;
        if (poi) this.onPoiTap(poi);
      }
      this.tapped = null;
      this.startGesture();
    };
    viewport.addEventListener("pointerup", end);
    viewport.addEventListener("pointercancel", end);
    viewport.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.onActivity();
        const [x, y] = this.box().local(event.clientX, event.clientY);
        this.zoomAround(Math.exp(-event.deltaY * 0.0015), x, y);
      },
      { passive: false },
    );
  }

  startGesture() {
    const points = [...this.pointers.values()];
    this.gesture = points.length
      ? {
          points,
          panX: this.panX,
          panY: this.panY,
          zoom: this.zoom,
        }
      : null;
  }

  moveGesture() {
    if (!this.gesture) return;
    const box = this.box();
    const now = [...this.pointers.values()];
    const start = this.gesture.points;
    if (now.length === 1 && start.length === 1) {
      const dx = (now[0].x - start[0].x) / box.scale;
      const dy = (now[0].y - start[0].y) / box.scale;
      if (Math.hypot(dx, dy) * box.scale > 6) this.moved = true;
      if (!this.moved) return;
      this.panX = this.gesture.panX + dx;
      this.panY = this.gesture.panY + dy;
      this.apply(false);
      return;
    }
    if (now.length >= 2 && start.length >= 2) {
      this.moved = true;
      const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const middle = (a, b) => {
        const [x, y] = box.local((a.x + b.x) / 2, (a.y + b.y) / 2);
        return { x, y };
      };
      const factor =
        distance(now[0], now[1]) / Math.max(distance(start[0], start[1]), 1);
      const from = middle(start[0], start[1]);
      const to = middle(now[0], now[1]);
      this.panX = this.gesture.panX;
      this.panY = this.gesture.panY;
      this.zoom = this.gesture.zoom;
      this.zoomAround(factor, from.x, from.y);
      this.panX += to.x - from.x;
      this.panY += to.y - from.y;
      this.apply(false);
    }
  }
}
