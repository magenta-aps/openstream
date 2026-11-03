/**
 * The editor canvas: a map image that can be panned and zoomed, with an SVG
 * layer (walkways, connector lines) and an HTML layer (pins) on top.
 *
 * The overlay layers are drawn in viewport coordinates, not image
 * coordinates, so pins and lines keep their size whatever the zoom. Objects
 * are stored with normalized (0..1) coordinates; toScreen()/toNormalized()
 * convert between the two.
 */

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;

export class Canvas {
  constructor(viewport) {
    this.viewport = viewport;
    this.stage = viewport.querySelector(".wf-stage");
    this.image = viewport.querySelector(".wf-map-image");
    this.svg = viewport.querySelector(".wf-overlay");
    this.pins = viewport.querySelector(".wf-pins");
    this.width = 1;
    this.height = 1;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.listeners = new Set();
    this.panning = null;
    this.spaceDown = false;

    viewport.addEventListener("wheel", (event) => this.onWheel(event), {
      passive: false,
    });
    new ResizeObserver(() => this.changed()).observe(viewport);
  }

  onChange(listener) {
    this.listeners.add(listener);
  }

  changed() {
    this.stage.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    for (const listener of this.listeners) listener();
  }

  /** Show a map image; resolves when its size is known. */
  setImage(url, width, height) {
    return new Promise((resolve) => {
      const done = () => {
        this.width = width || this.image.naturalWidth || 1000;
        this.height = height || this.image.naturalHeight || 1000;
        this.image.style.width = `${this.width}px`;
        this.image.style.height = `${this.height}px`;
        this.fit();
        resolve({
          width: this.image.naturalWidth,
          height: this.image.naturalHeight,
        });
      };
      if (!url) {
        this.image.removeAttribute("src");
        this.image.hidden = true;
        done();
        return;
      }
      this.image.hidden = false;
      if (this.image.getAttribute("src") === url && this.image.complete) {
        done();
        return;
      }
      this.image.onload = done;
      this.image.onerror = done;
      this.image.src = url;
    });
  }

  setOpacity(opacity) {
    this.image.style.opacity = opacity;
  }

  /** Zoom so the whole map fits with a margin. */
  fit() {
    const rect = this.viewport.getBoundingClientRect();
    const margin = 32;
    const zoom = Math.min(
      (rect.width - margin * 2) / this.width,
      (rect.height - margin * 2) / this.height,
    );
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom || 1));
    this.panX = (rect.width - this.width * this.zoom) / 2;
    this.panY = (rect.height - this.height * this.zoom) / 2;
    this.changed();
  }

  zoomAt(factor, screenX, screenY) {
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const scale = zoom / this.zoom;
    this.panX = screenX - (screenX - this.panX) * scale;
    this.panY = screenY - (screenY - this.panY) * scale;
    this.zoom = zoom;
    this.changed();
  }

  zoomCentered(factor) {
    const rect = this.viewport.getBoundingClientRect();
    this.zoomAt(factor, rect.width / 2, rect.height / 2);
  }

  /** Centre the view on a normalized point. */
  centerOn(x, y) {
    const rect = this.viewport.getBoundingClientRect();
    this.panX = rect.width / 2 - x * this.width * this.zoom;
    this.panY = rect.height / 2 - y * this.height * this.zoom;
    this.changed();
  }

  onWheel(event) {
    event.preventDefault();
    const rect = this.viewport.getBoundingClientRect();
    const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
    this.zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
  }

  startPan(event) {
    this.panning = {
      x: event.clientX,
      y: event.clientY,
      panX: this.panX,
      panY: this.panY,
    };
    this.viewport.classList.add("is-panning");
  }

  movePan(event) {
    if (!this.panning) return false;
    this.panX = this.panning.panX + event.clientX - this.panning.x;
    this.panY = this.panning.panY + event.clientY - this.panning.y;
    this.changed();
    return true;
  }

  endPan() {
    if (!this.panning) return false;
    this.panning = null;
    this.viewport.classList.remove("is-panning");
    return true;
  }

  /** Viewport pixel position of a normalized point. */
  toScreen(x, y) {
    return [
      this.panX + x * this.width * this.zoom,
      this.panY + y * this.height * this.zoom,
    ];
  }

  /** Normalized position of a pointer event (may lie outside 0..1). */
  toNormalized(event) {
    const rect = this.viewport.getBoundingClientRect();
    return [
      (event.clientX - rect.left - this.panX) / (this.width * this.zoom),
      (event.clientY - rect.top - this.panY) / (this.height * this.zoom),
    ];
  }

  /** Screen distance in pixels between two normalized points. */
  screenDistance(a, b) {
    return Math.hypot(
      (a[0] - b[0]) * this.width * this.zoom,
      (a[1] - b[1]) * this.height * this.zoom,
    );
  }
}

export const clamp01 = (value) => Math.max(0, Math.min(1, value));
