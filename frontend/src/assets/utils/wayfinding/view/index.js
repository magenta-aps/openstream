/**
 * The wayfinding display (WAYFINDING_SPEC.md §7): a touch kiosk view with a
 * map and a panel. Used full screen by the player, inside slides by the
 * wayfinding element, and in the editor's previews.
 *
 *   const view = new WayfindingView(container, { onBusyChange });
 *   view.setData(payload);   // applied straight away when idle, else queued
 *   view.isIdle();
 *   view.destroy();
 *
 * The layout follows the container's shape: wider than tall gives a side
 * panel, otherwise the panel goes below the map. After the idle timeout
 * without touch everything resets, and queued data is applied.
 */
import "./style.scss";
import { viewRotation } from "../geometry.js";
import {
  getDisplayLanguage,
  localized,
  setDisplayLanguage,
  wgettext,
} from "../i18n.js";
import { readableOn, themeColors } from "../theme.js";
import { MapView } from "./mapView.js";
import { WayfindingModel } from "./model.js";
import { renderPanel, transitionText } from "./panel.js";

const AUTO_ADVANCE_MS = 7000;
const STATUS_REFRESH_MS = 60 * 1000;
const DEFAULT_IDLE_SECONDS = 30;

const initialState = () => ({
  screen: "home",
  query: "",
  keyboard: false,
  categoryId: null,
  poiIds: [],
  routePoi: null,
  nearestOf: null,
  // Other places the route card lists (same-named places in other spots).
  alternatives: [],
  optionIndex: 0,
  legIndex: 0,
  mapId: null,
  history: [],
});

export class WayfindingView {
  /**
   * options: onBusyChange(busy), imageUrl(url, map) -> url (for caching),
   * now() -> Date (for tests), interactive (false for static previews).
   */
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this.root = document.createElement("div");
    this.root.className = "wfv";
    this.root.innerHTML = `
      <div class="wfv-map">
        <div class="wfv-map-canvas"></div>
        <div class="wfv-floors"></div>
        <div class="wfv-map-controls"></div>
        <div class="wfv-transition" hidden></div>
        <div class="wfv-strip" hidden></div>
        <div class="wfv-attract" hidden></div>
      </div>
      <div class="wfv-panel"></div>`;
    container.appendChild(this.root);
    this.mapEl = this.root.querySelector(".wfv-map");
    this.panelEl = this.root.querySelector(".wfv-panel");
    this.mapView = new MapView(this.root.querySelector(".wfv-map-canvas"), {
      // A tapped pin is where the visitor wants to go: show the route there
      // (the place card when there is none).
      onPoiTap: (poi) => this.showRoute(poi),
      onActivity: () => this.activity(),
      imageUrl: options.imageUrl,
    });
    this.state = initialState();
    this.accessible = false;
    this.idle = true;
    this.pending = null;
    this.model = null;

    // The first touch wakes the display up and also does what it touched:
    // a visitor who taps a shop on the map expects to see the way there.
    this.onPointer = () => this.activity();
    this.root.addEventListener("pointerdown", this.onPointer, true);
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.root);
    this.statusTimer = setInterval(() => {
      if (this.model && !this.state.keyboard) this.renderPanel();
    }, STATUS_REFRESH_MS);
    this.renderControls();
  }

  /** Move the view into another container, keeping its state. */
  attachTo(container) {
    if (this.root.parentElement === container) return;
    this.container = container;
    container.appendChild(this.root);
  }

  destroy() {
    clearInterval(this.statusTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.advanceTimer);
    this.resizeObserver.disconnect();
    this.root.removeEventListener("pointerdown", this.onPointer, true);
    this.mapView.destroy();
    this.root.remove();
  }

  now() {
    return this.options.now ? this.options.now() : new Date();
  }

  get lang() {
    return getDisplayLanguage();
  }

  isIdle() {
    return this.idle;
  }

  /** New data: applied now when idle, otherwise at the next idle reset. */
  setData(payload) {
    if (this.model && !this.idle) {
      this.pending = payload;
      return;
    }
    this.apply(payload);
  }

  apply(payload) {
    this.pending = null;
    this.model = new WayfindingModel(payload);
    this.applyTheme();
    this.resetState();
    this.render({ fit: true });
  }

  applyTheme() {
    const theme = this.model.theme;
    const colors = themeColors(theme.colors);
    const style = this.root.style;
    style.setProperty("--wfv-primary", colors.primary);
    style.setProperty("--wfv-on-primary", readableOn(colors.primary));
    style.setProperty("--wfv-accent", colors.accent);
    style.setProperty("--wfv-on-accent", readableOn(colors.accent));
    style.setProperty("--wfv-background", colors.background);
    style.setProperty("--wfv-text", colors.text);
    this.root.classList.toggle("is-panel-right", theme.panel_side === "right");
    if (theme.font?.family) {
      if (
        theme.font.url &&
        !document.getElementById(`wfv-font-${theme.font.family}`)
      ) {
        const fontStyle = document.createElement("style");
        fontStyle.id = `wfv-font-${theme.font.family}`;
        fontStyle.textContent = `@font-face{font-family:'${theme.font.family}';font-display:swap;src:url('${theme.font.url}')}`;
        document.head.appendChild(fontStyle);
      }
      style.setProperty("--wfv-font", `'${theme.font.family}', sans-serif`);
    } else {
      style.removeProperty("--wfv-font");
    }
  }

  resetState() {
    this.state = initialState();
    this.state.mapId = this.model?.homeMap?.id ?? null;
    this.accessible = false;
    this.root.classList.remove("is-accessible");
    if (this.model) setDisplayLanguage(this.model.system.default_language);
  }

  // ---------------------------------------------------------------------
  // Idle handling
  // ---------------------------------------------------------------------

  idleSeconds() {
    return this.model?.theme.idle_timeout || DEFAULT_IDLE_SECONDS;
  }

  activity() {
    if (this.options.interactive === false) return;
    if (this.idle) {
      this.idle = false;
      this.options.onBusyChange?.(true);
      this.root.querySelector(".wfv-attract").hidden = true;
    }
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.goIdle(), this.idleSeconds() * 1000);
  }

  goIdle() {
    clearTimeout(this.idleTimer);
    clearTimeout(this.advanceTimer);
    this.idle = true;
    if (this.pending) {
      this.apply(this.pending);
    } else {
      this.resetState();
      this.render({ fit: true });
    }
    this.options.onBusyChange?.(false);
  }

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------

  setState(changes) {
    const leaving = changes.screen && changes.screen !== this.state.screen;
    if (leaving && !changes.history) {
      this.state.history = [
        ...this.state.history,
        { ...this.state, history: [] },
      ].slice(-10);
    }
    Object.assign(this.state, changes);
    return this.render();
  }

  back() {
    const previous = this.state.history.pop();
    clearTimeout(this.advanceTimer);
    if (!previous) {
      this.home();
      return;
    }
    Object.assign(this.state, previous, { history: this.state.history });
    if (this.state.screen !== "route") this.state.routePoi = null;
    this.render({ fit: true });
  }

  home() {
    clearTimeout(this.advanceTimer);
    const lang = this.lang;
    const accessible = this.accessible;
    this.state = initialState();
    this.state.mapId = this.model.homeMap?.id ?? null;
    setDisplayLanguage(lang);
    this.accessible = accessible;
    this.render({ fit: true });
  }

  async openPlace(poiIds) {
    const pois = poiIds.map((id) => this.model.poi(id)).filter(Boolean);
    if (!pois.length) return;
    clearTimeout(this.advanceTimer);
    const poi =
      this.model.nearest(pois, this.accessible, this.now()) || pois[0];
    const changesMap = String(poi.map) !== String(this.state.mapId);
    if (changesMap) this.state.mapId = this.model.map(poi.map).id;
    await this.setState({
      screen: "place",
      poiIds,
      keyboard: false,
      routePoi: null,
    });
    if (changesMap) await this.render({ fit: true });
    this.mapView.centerOn(poi.x, poi.y);
  }

  /**
   * Go to one of `poiIds` (a list row: same-named places): the route to the
   * nearest, listing the others, or the place card when none has a route.
   */
  goTo(poiIds) {
    const pois = poiIds.map((id) => this.model.poi(id)).filter(Boolean);
    const reachable = pois.filter((p) => this.model.options(p).length);
    const poi = this.model.nearest(reachable, this.accessible, this.now());
    if (!poi) {
      this.openPlace(poiIds);
      return;
    }
    this.showRoute(poi, {
      alternatives: reachable.filter((p) => p !== poi).map((p) => p.id),
    });
  }

  showRoute(poi, { nearestOf = null, alternatives = [] } = {}) {
    const options = this.model.options(poi);
    if (!options.length) {
      this.openPlace([poi.id]);
      return;
    }
    this.setState({
      screen: "route",
      routePoi: poi.id,
      nearestOf,
      alternatives,
      keyboard: false,
      optionIndex: this.model.preferredOption(poi, this.accessible),
    });
    this.showLeg(0);
  }

  routeToNearest(category) {
    const candidates = this.model.poisIn(category.id);
    const poi = this.model.nearest(candidates, this.accessible, this.now());
    if (!poi) {
      this.setState({ screen: "category", categoryId: category.id });
      return;
    }
    this.showRoute(poi, { nearestOf: category.id });
  }

  chooseOption(index) {
    this.state.optionIndex = index;
    this.showLeg(0);
  }

  currentOption() {
    const poi = this.model.poi(this.state.routePoi);
    if (!poi) return null;
    const options = this.model.options(poi);
    return options[this.state.optionIndex] || options[0] || null;
  }

  showLeg(index) {
    const option = this.currentOption();
    if (!option) return;
    const legs = option.legs.filter((leg) => !("via" in leg));
    this.state.legIndex = Math.max(0, Math.min(legs.length - 1, index));
    this.state.mapId = this.model.map(legs[this.state.legIndex].map)?.id;
    this.render({ fit: true });
    clearTimeout(this.advanceTimer);
    if (this.state.legIndex < legs.length - 1) {
      this.advanceTimer = setTimeout(
        () => this.showLeg(this.state.legIndex + 1),
        AUTO_ADVANCE_MS,
      );
    }
  }

  setLanguage(lang) {
    setDisplayLanguage(lang);
    this.render();
  }

  toggleAccessible() {
    this.accessible = !this.accessible;
    this.root.classList.toggle("is-accessible", this.accessible);
    if (this.state.screen === "route") {
      const poi = this.model.poi(this.state.routePoi);
      this.state.optionIndex = this.model.preferredOption(poi, this.accessible);
      this.showLeg(0);
      return;
    }
    this.render();
  }

  showMap(mapId) {
    clearTimeout(this.advanceTimer);
    this.state.mapId = mapId;
    this.render({ fit: true });
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------

  layout() {
    // Layout sizes, not client rects: the view may be inside a scaled slide.
    const rect = {
      width: this.root.clientWidth,
      height: this.root.clientHeight,
    };
    const landscape = rect.width > rect.height;
    this.root.classList.toggle("is-landscape", landscape);
    this.root.classList.toggle("is-portrait", !landscape);
    // Type scales with the display: 1080p landscape gives 20px body text.
    const base = Math.max(
      12,
      Math.min(28, Math.min(rect.width, rect.height) / 54),
    );
    this.root.style.setProperty("--wfv-base", `${base}px`);
  }

  render({ fit = false } = {}) {
    if (!this.model) return Promise.resolve();
    // The display language, so long names hyphenate correctly.
    this.root.lang = this.lang;
    this.layout();
    this.renderPanel();
    const mapRendered = this.renderMap(fit);
    this.renderFloors();
    this.renderTransition();
    this.renderStrip();
    const attract = this.root.querySelector(".wfv-attract");
    attract.hidden = !this.idle || this.options.interactive === false;
    attract.replaceChildren();
    const hand = document.createElement("span");
    hand.className = "material-symbols-outlined";
    hand.textContent = "touch_app";
    const text = document.createElement("span");
    text.textContent = wgettext("Touch to find your way");
    attract.append(hand, text);
    return mapRendered;
  }

  renderPanel() {
    // The panel body scrolls, and so does the home screen's place list.
    const scrolling = ".wfv-panel-body, .wfv-tab-list";
    const scrolls = [...this.panelEl.querySelectorAll(scrolling)].map(
      (element) => element.scrollTop,
    );
    renderPanel(this, this.panelEl);
    if (!this.panelScreenChanged()) {
      this.panelEl.querySelectorAll(scrolling).forEach((element, index) => {
        element.scrollTop = scrolls[index] || 0;
      });
    }
    this.lastScreen = `${this.state.screen}|${this.state.categoryId}|${this.state.poiIds}`;
  }

  panelScreenChanged() {
    return (
      this.lastScreen !==
      `${this.state.screen}|${this.state.categoryId}|${this.state.poiIds}`
    );
  }

  scene() {
    const model = this.model;
    const map = model.map(this.state.mapId) || model.homeMap;
    const angle = viewRotation(model.pov, model.povMap, map);
    const option = this.state.screen === "route" ? this.currentOption() : null;
    const legs = option ? option.legs.filter((leg) => !("via" in leg)) : [];
    const leg = legs[this.state.legIndex];
    const route = leg && String(leg.map) === String(map.id) ? leg.points : null;
    const transitions = option ? option.legs.filter((l) => "via" in l) : [];
    const activeStops = new Set(
      transitions
        .filter(
          (t) =>
            String(t.from_map) === String(map.id) ||
            String(t.to_map) === String(map.id),
        )
        .map((t) => String(t.via)),
    );
    const highlighted = new Set(
      this.state.screen === "route"
        ? [String(this.state.routePoi)]
        : this.state.screen === "place"
          ? this.state.poiIds.map(String)
          : [],
    );
    return {
      map,
      angle,
      dim: model.theme.map_dim ?? 0.15,
      route,
      padTop: transitions[this.state.legIndex] ? 0.12 : 0,
      padBottom: legs.length > 1 ? 0.14 : 0,
      pov:
        model.pov && String(model.pov.map) === String(map.id)
          ? model.pov
          : null,
      hereLabel: wgettext("You are here"),
      pois: model.pois
        .filter((poi) => String(poi.map) === String(map.id))
        .map((poi) => {
          const category = model.category(poi.category);
          return {
            poi,
            category,
            highlighted: highlighted.has(String(poi.id)),
            amenity: Boolean(category?.is_amenity),
            name: localized(poi, "name", this.lang),
            marker: poi.marker || map.poi_marker || "pin",
          };
        }),
      stops: model.connectors.flatMap((connector) =>
        connector.stops
          .filter((stop) => String(stop.map) === String(map.id))
          .map((stop) => ({
            connector,
            stop,
            active: activeStops.has(String(connector.id)),
          })),
      ),
    };
  }

  async renderMap(fit) {
    const scene = this.scene();
    await this.mapView.show(scene);
    if (fit) {
      const keep = scene.pov
        ? [scene.pov.x * this.mapView.width, scene.pov.y * this.mapView.height]
        : null;
      if (scene.route) {
        this.mapView.fit(this.mapView.focusPoints(), {
          keep: this.state.legIndex === 0 ? keep : null,
        });
      } else if (scene.pov) {
        // Idle: the map around "You are here".
        this.mapView.fit(this.mapView.focusPoints(), { keep });
      } else {
        this.mapView.fit();
      }
    }
  }

  renderFloors() {
    const container = this.root.querySelector(".wfv-floors");
    container.replaceChildren();
    container.hidden = this.model.maps.length < 2;
    for (const map of this.model.floorOrder) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `wfv-floor${String(map.id) === String(this.state.mapId) ? " is-active" : ""}`;
      button.textContent = map.name;
      if (
        this.model.povMap &&
        String(map.id) === String(this.model.povMap.id)
      ) {
        const dot = document.createElement("span");
        dot.className = "wfv-floor-here";
        dot.title = wgettext("You are here");
        button.appendChild(dot);
      }
      button.addEventListener("click", () => this.showMap(map.id));
      container.appendChild(button);
    }
  }

  renderControls() {
    const controls = this.root.querySelector(".wfv-map-controls");
    const button = (name, label, onTap) => {
      const node = document.createElement("button");
      node.type = "button";
      node.className = "wfv-control";
      node.setAttribute("aria-label", label);
      node.innerHTML = `<span class="material-symbols-outlined">${name}</span>`;
      node.addEventListener("click", onTap);
      return node;
    };
    controls.append(
      button("add", "+", () => this.mapView.zoomBy(1.4)),
      button("remove", "−", () => this.mapView.zoomBy(1 / 1.4)),
      button("my_location", "⌖", () => this.recenter()),
    );
  }

  recenter() {
    const home = this.model.homeMap;
    if (String(this.state.mapId) !== String(home?.id)) {
      this.showMap(home.id);
      return;
    }
    const pov = this.model.pov;
    if (pov) this.mapView.centerOn(pov.x, pov.y);
    else this.mapView.fit();
  }

  /** The instruction card shown on the map at a floor change. */
  renderTransition() {
    const card = this.root.querySelector(".wfv-transition");
    const option = this.state.screen === "route" ? this.currentOption() : null;
    const transitions = option ? option.legs.filter((l) => "via" in l) : [];
    const transition = transitions[this.state.legIndex];
    card.hidden = !transition;
    if (!transition) return;
    card.replaceChildren();
    const symbol = document.createElement("span");
    symbol.className = "material-symbols-outlined";
    symbol.textContent =
      {
        elevator: "elevator",
        stairs: "stairs",
        escalator: "escalator",
        ramp: "accessible_forward",
        exit: "door_open",
      }[transition.type] || "swap_vert";
    const text = document.createElement("span");
    text.textContent = transitionText(this, transition);
    card.append(symbol, text);
  }

  /** Thumbnails of every leg of a multi-floor route. */
  renderStrip() {
    const strip = this.root.querySelector(".wfv-strip");
    const option = this.state.screen === "route" ? this.currentOption() : null;
    const legs = option ? option.legs.filter((l) => !("via" in l)) : [];
    strip.hidden = legs.length < 2;
    strip.replaceChildren();
    legs.forEach((leg, index) => {
      const map = this.model.map(leg.map);
      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.className = `wfv-thumb${index === this.state.legIndex ? " is-active" : ""}`;
      const frame = document.createElement("div");
      frame.className = "wfv-thumb-frame";
      const ratio = (map.image_width || 1) / (map.image_height || 1);
      frame.style.aspectRatio = String(ratio);
      const image = document.createElement("img");
      image.alt = "";
      Promise.resolve(this.mapView.imageUrl(map.image_url, map)).then(
        (url) => (image.src = url),
      );
      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 1 1");
      svg.setAttribute("preserveAspectRatio", "none");
      const line = document.createElementNS(svgNS, "polyline");
      line.setAttribute(
        "points",
        leg.points.map(([x, y]) => `${x},${y}`).join(" "),
      );
      line.setAttribute("vector-effect", "non-scaling-stroke");
      svg.appendChild(line);
      frame.append(image, svg);
      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${map.name}`;
      thumb.append(frame, label);
      thumb.addEventListener("click", () => this.showLeg(index));
      strip.appendChild(thumb);
    });
  }
}
