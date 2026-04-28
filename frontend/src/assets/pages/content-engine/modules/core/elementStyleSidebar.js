// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { showColorPalette, hexToRGBA } from "../utils/colorUtils.js";
import { gettext } from "../../../../utils/locales.js";

// Track which element was last rendered so we can force a rebuild on element change.
let _lastRenderedElementId = null;

// Persist collapse state across rebuilds. All collapsed by default.
const _sectionCollapsed = {
  backgroundColor: true,
  opacity: true,
  border: true,
  borderRadius: true,
  boxShadow: true,
  rotate: true,
  blur: true,
  grayscale: true,
  scale: true,
  padding: true,
  mirror: true,
};

// ─── Shared cleanup helpers ───────────────────────────────────────────────────
// Shares the same global array as slideElementsSidebar so beginRenderLifecycle
// cleans up our listeners too, and we re-register them every cycle.

function registerCleanup(fn) {
  window.__popoverCleanupFunctions = window.__popoverCleanupFunctions || [];
  window.__popoverCleanupFunctions.push(fn);
}

function registerListener(target, eventName, handler, options) {
  if (!target) return;
  target.addEventListener(eventName, handler, options);
  registerCleanup(() => {
    try {
      target.removeEventListener(eventName, handler, options);
    } catch (err) {
      console.warn("Failed to remove event listener:", err);
    }
  });
}

// ─── Apply helpers ────────────────────────────────────────────────────────────

/**
 * Safely pushes the current slide state, catching and warning on any errors.
 * This prevents style updates from crashing if the push operation fails.
 */
function safePush() {
  try {
    pushCurrentSlideState();
  } catch (err) {
    console.warn("Failed to push slide state:", err);
  }
}

function applyFilter(el, property, value) {
  const prev = el.style.getPropertyValue("filter") || "";
  const regex = new RegExp(`${property}\\([^)]*\\)`, "g");
  const cleaned = prev.replace(regex, "").trim();
  const newFilter = value ? `${cleaned} ${value}`.trim() : cleaned;
  el.style.setProperty("filter", newFilter, "important");
}

function applyBorderToElement(element, thickness, color, sides) {
  if (!thickness) {
    element.style.border = "";
    element.style.borderTop = "";
    element.style.borderRight = "";
    element.style.borderBottom = "";
    element.style.borderLeft = "";
    return;
  }
  const borderValue = `${thickness}px solid ${color}`;
  element.style.border = "";
  element.style.borderTop = sides.top ? borderValue : "";
  element.style.borderRight = sides.right ? borderValue : "";
  element.style.borderBottom = sides.bottom ? borderValue : "";
  element.style.borderLeft = sides.left ? borderValue : "";
}

function applyBorderRadiusToElement(element, radius, corners) {
  if (corners.all) {
    element.style.borderRadius = `${radius}px`;
  } else {
    element.style.borderTopLeftRadius = corners.topLeft ? `${radius}px` : "0";
    element.style.borderTopRightRadius = corners.topRight ? `${radius}px` : "0";
    element.style.borderBottomRightRadius = corners.bottomRight
      ? `${radius}px`
      : "0";
    element.style.borderBottomLeftRadius = corners.bottomLeft
      ? `${radius}px`
      : "0";
  }
}

function applyBoxShadow(element, data) {
  element.style.boxShadow = `${data.horizontalOffset}px ${data.verticalOffset}px ${data.blurRadius}px ${data.spreadRadius}px ${data.color}`;
}

function applyMirrorTransform(element, mirror) {
  const scaleX = mirror.horizontal ? -1 : 1;
  const scaleY = mirror.vertical ? -1 : 1;
  let existing = (element.style.transform || "")
    .replace(/scale[XY]?\([^)]*\)/g, "")
    .trim();
  const newScale = `scale(${scaleX}, ${scaleY})`;
  element.style.transform = existing ? `${existing} ${newScale}` : newScale;
}

// ─── HTML builder ─────────────────────────────────────────────────────────────

function buildStylePanelHtml(elData) {
  const bgColor = elData.backgroundColor || "";
  const bgOpacity =
    typeof elData.backgroundOpacity === "number" ? elData.backgroundOpacity : 1;
  const elementOpacity =
    typeof elData.opacity === "number" ? elData.opacity : 1;

  const bd = elData.borderData || {
    thickness: 0,
    color: "#000000",
    sides: { top: true, right: true, bottom: true, left: true },
  };
  const borderRadius =
    typeof elData.borderRadius === "number" ? elData.borderRadius : 0;
  const brc = elData.borderRadiusCorners || {
    all: true,
    topLeft: true,
    topRight: true,
    bottomRight: true,
    bottomLeft: true,
  };

  const sd = elData.boxShadowData || {
    horizontalOffset: 0,
    verticalOffset: 4,
    blurRadius: 8,
    spreadRadius: 0,
    color: "#000000",
  };

  const rotation = typeof elData.rotation === "number" ? elData.rotation : 0;
  const blur = typeof elData.blur === "number" ? elData.blur : 0;
  const grayscale = typeof elData.grayscale === "number" ? elData.grayscale : 0;
  const scale = elData.scale ? parseFloat(elData.scale) : 1;
  const paddingPct = elData.padding ? parseFloat(elData.padding) : 0;
  const paddingSliderVal = paddingPct * 5;
  const mirror = elData.mirror || { horizontal: false, vertical: false };

  const section = (id, icon, label, content) => {
    const collapsed = _sectionCollapsed[id];
    return `
      <div class="style-section border-bottom">
        <button type="button" class="style-section-btn d-flex align-items-center gap-1 w-100 py-2 px-1 border-0 bg-transparent text-start" data-style-section="${id}">
          <span class="material-symbols-outlined" style="font-size:14px;">${collapsed ? "chevron_right" : "expand_more"}</span>
          <span class="material-symbols-outlined" style="font-size:14px;">${icon}</span>
          <span class="small fw-semibold">${label}</span>
        </button>
        <div class="style-section-body px-2 pb-2${collapsed ? " d-none" : ""}">
          ${content}
        </div>
      </div>`;
  };

  const swatchStyle = (color) =>
    `width:24px;height:24px;border-radius:3px;border:1px solid #ccc;background:${color || "transparent"};cursor:pointer;flex-shrink:0;`;

  return (
    section(
      "backgroundColor",
      "palette",
      gettext("Background Color"),
      `<div class="d-flex align-items-center gap-2">
        <div class="style-color-swatch" data-role="bg-color-swatch" data-color="${bgColor}" style="${swatchStyle(bgColor)}" title="${gettext("Choose color")}"></div>
        <span class="small text-muted flex-fill" data-role="bg-color-text">${bgColor || gettext("None")}</span>
      </div>`,
    ) +
    section(
      "opacity",
      "opacity",
      gettext("Opacity"),
      `<div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="bg-opacity-val">${gettext("Background")} (%)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="100" step="1" value="${Math.round(bgOpacity * 100)}" data-role="bg-opacity-val" id="bg-opacity-val">
        </div>
        <input type="range" class="form-range" min="0" max="1" step="0.01" value="${bgOpacity}" data-role="bg-opacity-slider">
      </div>
      <div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="el-opacity-val">${gettext("Element")} (%)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="100" step="1" value="${Math.round(elementOpacity * 100)}" data-role="el-opacity-val" id="el-opacity-val">
        </div>
        <input type="range" class="form-range" min="0" max="1" step="0.01" value="${elementOpacity}" data-role="el-opacity-slider">
      </div>`,
    ) +
    section(
      "border",
      "border_style",
      gettext("Border"),
      `<div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="border-thickness-val">${gettext("Thickness")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="60" step="1" value="${bd.thickness}" data-role="border-thickness-val" id="border-thickness-val">
        </div>
        <input type="range" class="form-range" min="0" max="60" value="${bd.thickness}" data-role="border-thickness-slider">
      </div>
      <div class="mb-2 d-flex align-items-center gap-2">
        <span class="small">${gettext("Color")}:</span>
        <div class="style-color-swatch" data-role="border-color-swatch" data-color="${bd.color}" style="${swatchStyle(bd.color)}"></div>
        <span class="small text-muted" data-role="border-color-text">${bd.color}</span>
      </div>
      <div class="mb-2">
        <span class="small">${gettext("Sides")}:</span>
        <div class="d-flex flex-wrap mt-1">
          <label class="small w-50"><input type="checkbox" data-role="border-side-top" class="form-check-input" ${bd.sides?.top ? "checked" : ""}> ${gettext("Top")}</label>
          <label class="small w-50"><input type="checkbox" data-role="border-side-right" class="form-check-input" ${bd.sides?.right ? "checked" : ""}> ${gettext("Right")}</label>
          <label class="small w-50"><input type="checkbox" data-role="border-side-bottom" class="form-check-input" ${bd.sides?.bottom ? "checked" : ""}> ${gettext("Bottom")}</label>
          <label class="small w-50"><input type="checkbox" data-role="border-side-left" class="form-check-input" ${bd.sides?.left ? "checked" : ""}> ${gettext("Left")}</label>
        </div>
      </div>
`,
    ) +
    section(
      "borderRadius",
      "rounded_corner",
      gettext("Border Radius"),
      `<div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="border-radius-val">${gettext("Radius")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="100" step="1" value="${borderRadius}" data-role="border-radius-val" id="border-radius-val">
        </div>
        <input type="range" class="form-range" min="0" max="100" value="${borderRadius}" data-role="border-radius-slider">
      </div>
      <div class="mb-2">
        <label class="small"><input type="checkbox" data-role="br-corner-all" class="form-check-input" ${brc.all ? "checked" : ""}> <strong>${gettext("All corners")}</strong></label>
      </div>
      <div data-role="br-individual-corners" class="${brc.all ? "d-none" : ""}">
        <div class="d-flex gap-2 flex-wrap ps-2">
          <label class="small"><input type="checkbox" data-role="br-corner-tl" class="form-check-input" ${brc.topLeft && !brc.all ? "checked" : ""}> ${gettext("Top Left")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-tr" class="form-check-input" ${brc.topRight && !brc.all ? "checked" : ""}> ${gettext("Top Right")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-br" class="form-check-input" ${brc.bottomRight && !brc.all ? "checked" : ""}> ${gettext("Bottom Right")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-bl" class="form-check-input" ${brc.bottomLeft && !brc.all ? "checked" : ""}> ${gettext("Bottom Left")}</label>
        </div>
      </div>
`,
    ) +
    section(
      "boxShadow",
      "shadow",
      gettext("Box Shadow"),
      `<div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="shadow-h-val">${gettext("Horizontal")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="-50" max="50" step="1" value="${sd.horizontalOffset}" data-role="shadow-h-val" id="shadow-h-val">
        </div>
        <input type="range" class="form-range" min="-50" max="50" value="${sd.horizontalOffset}" data-role="shadow-h-slider">
      </div>
      <div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="shadow-v-val">${gettext("Vertical")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="-50" max="50" step="1" value="${sd.verticalOffset}" data-role="shadow-v-val" id="shadow-v-val">
        </div>
        <input type="range" class="form-range" min="-50" max="50" value="${sd.verticalOffset}" data-role="shadow-v-slider">
      </div>
      <div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="shadow-blur-val">${gettext("Blur")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="50" step="1" value="${sd.blurRadius}" data-role="shadow-blur-val" id="shadow-blur-val">
        </div>
        <input type="range" class="form-range" min="0" max="50" value="${sd.blurRadius}" data-role="shadow-blur-slider">
      </div>
      <div class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="shadow-spread-val">${gettext("Spread")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="-20" max="20" step="1" value="${sd.spreadRadius}" data-role="shadow-spread-val" id="shadow-spread-val">
        </div>
        <input type="range" class="form-range" min="-20" max="20" value="${sd.spreadRadius}" data-role="shadow-spread-slider">
      </div>
      <div class="mb-2 d-flex align-items-center gap-2">
        <span class="small">${gettext("Color")}:</span>
        <div class="style-color-swatch" data-role="shadow-color-swatch" data-color="${sd.color}" style="${swatchStyle(sd.color)}"></div>
        <span class="small text-muted" data-role="shadow-color-text">${sd.color}</span>
      </div>
      <button type="button" style="font-size: 0.7rem !important;" class="btn btn-outline-danger btn-sm w-100" data-role="shadow-remove">${gettext("Remove Shadow")}</button>`,
    ) +
    section(
      "rotate",
      "rotate_right",
      gettext("Rotate"),
      `<div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="rotate-val">${gettext("Rotation")} (°)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="-180" max="180" step="1" value="${rotation}" data-role="rotate-val" id="rotate-val">
        </div>
        <input type="range" class="form-range" min="-180" max="180" step="5" value="${rotation}" data-role="rotate-slider">
      </div>`,
    ) +
    section(
      "blur",
      "blur_on",
      gettext("Blur"),
      `<div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="blur-val">${gettext("Blur")} (px)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="50" step="1" value="${blur}" data-role="blur-val" id="blur-val">
        </div>
        <input type="range" class="form-range" min="0" max="50" step="1" value="${blur}" data-role="blur-slider">
      </div>`,
    ) +
    section(
      "grayscale",
      "filter_b_and_w",
      gettext("Grayscale"),
      `<div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="grayscale-val">${gettext("Grayscale")} (%)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="100" step="1" value="${grayscale}" data-role="grayscale-val" id="grayscale-val">
        </div>
        <input type="range" class="form-range" min="0" max="100" step="1" value="${grayscale}" data-role="grayscale-slider">
      </div>`,
    ) +
    section(
      "scale",
      "zoom_in",
      gettext("Scale"),
      `<div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="scale-val">${gettext("Scale")} (×)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="1" max="5" step="0.1" value="${scale.toFixed(1)}" data-role="scale-val" id="scale-val">
        </div>
        <input type="range" class="form-range" min="1" max="5" step="0.1" value="${scale}" data-role="scale-slider">
      </div>`,
    ) +
    section(
      "padding",
      "padding",
      gettext("Padding"),
      `<div>
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label small mb-0" for="padding-val">${gettext("Padding")} (%)</label>
          <input type="number" class="form-control form-control-sm" style="width:60px;" min="0" max="20" step="0.2" value="${paddingPct}" data-role="padding-val" id="padding-val">
        </div>
        <input type="range" class="form-range" min="0" max="100" step="1" value="${paddingSliderVal}" data-role="padding-slider">
      </div>`,
    ) +
    section(
      "mirror",
      "flip",
      gettext("Mirror"),
      `<div class="d-flex flex-column gap-1">
        <label class="d-flex align-items-center gap-2 small" style="cursor:pointer;">
          <input type="checkbox" data-role="mirror-h" class="form-check-input" ${mirror.horizontal ? "checked" : ""}>
          <span class="material-symbols-outlined" style="font-size:16px;">flip</span>
          ${gettext("Horizontal")}
        </label>
        <label class="d-flex align-items-center gap-2 small" style="cursor:pointer;">
          <input type="checkbox" data-role="mirror-v" class="form-check-input" ${mirror.vertical ? "checked" : ""}>
          <span class="material-symbols-outlined" style="font-size:16px;transform:rotate(90deg) !important;">flip</span>
          ${gettext("Vertical")}
        </label>
      </div>`,
    )
  );
}

// ─── Section toggle listeners ─────────────────────────────────────────────────

function attachSectionToggles(panel) {
  panel.querySelectorAll("[data-style-section]").forEach((btn) => {
    registerListener(btn, "click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.styleSection;
      const body = btn.nextElementSibling;
      if (!body) return;
      const nowCollapsed = body.classList.toggle("d-none");
      _sectionCollapsed[id] = nowCollapsed;
      const chevron = btn.querySelector(".material-symbols-outlined");
      if (chevron)
        chevron.textContent = nowCollapsed ? "chevron_right" : "expand_more";
    });
  });
}

// ─── Style property listeners ─────────────────────────────────────────────────

function attachStyleListeners(panel) {
  const el = () => store.selectedElement;
  const data = () => store.selectedElementData;

  // ── Background Color ──────────────────────────────────────────────────────
  const bgSwatch = panel.querySelector('[data-role="bg-color-swatch"]');
  const bgColorText = panel.querySelector('[data-role="bg-color-text"]');

  registerListener(bgSwatch, "click", (e) => {
    e.stopPropagation();
    showColorPalette(
      bgSwatch,
      (color) => {
        if (!data() || !el()) return;
        safePush();
        if (color === null) {
          el().style.backgroundColor = "";
          data().backgroundColor = "";
          bgSwatch.style.background = "transparent";
          bgSwatch.dataset.color = "";
          if (bgColorText) bgColorText.textContent = gettext("None");
        } else {
          const opacity =
            typeof data().backgroundOpacity === "number"
              ? data().backgroundOpacity
              : 1;
          el().style.backgroundColor = hexToRGBA(color, opacity);
          data().backgroundColor = color;
          bgSwatch.style.background = color;
          bgSwatch.dataset.color = color;
          if (bgColorText) bgColorText.textContent = color;
        }
      },
      { allowRemove: true },
    );
  });

  // ── Opacity ───────────────────────────────────────────────────────────────
  const bgOpacitySlider = panel.querySelector(
    '[data-role="bg-opacity-slider"]',
  );
  const bgOpacityVal = panel.querySelector('[data-role="bg-opacity-val"]');
  const elOpacitySlider = panel.querySelector(
    '[data-role="el-opacity-slider"]',
  );
  const elOpacityVal = panel.querySelector('[data-role="el-opacity-val"]');

  registerListener(bgOpacitySlider, "pointerdown", safePush);
  registerListener(bgOpacitySlider, "input", () => {
    const val = parseFloat(bgOpacitySlider.value);
    if (bgOpacityVal) bgOpacityVal.value = Math.round(val * 100);
    if (!data() || !el()) return;
    data().backgroundOpacity = val;
    if (data().backgroundColor) {
      el().style.backgroundColor = hexToRGBA(data().backgroundColor, val);
    }
  });
  registerListener(bgOpacityVal, "focus", safePush);
  registerListener(bgOpacityVal, "input", () => {
    let pct = parseInt(bgOpacityVal.value);
    if (isNaN(pct)) return;
    pct = Math.min(100, Math.max(0, pct));
    const val = pct / 100;
    bgOpacitySlider.value = val;
    bgOpacityVal.value = pct;
    if (!data() || !el()) return;
    data().backgroundOpacity = val;
    if (data().backgroundColor) {
      el().style.backgroundColor = hexToRGBA(data().backgroundColor, val);
    }
  });

  registerListener(elOpacitySlider, "pointerdown", safePush);
  registerListener(elOpacitySlider, "input", () => {
    const val = parseFloat(elOpacitySlider.value);
    if (elOpacityVal) elOpacityVal.value = Math.round(val * 100);
    if (!data() || !el()) return;
    data().opacity = val;
    el().style.setProperty("opacity", val, "important");
  });
  registerListener(elOpacityVal, "focus", safePush);
  registerListener(elOpacityVal, "input", () => {
    let pct = parseInt(elOpacityVal.value);
    if (isNaN(pct)) return;
    pct = Math.min(100, Math.max(0, pct));
    const val = pct / 100;
    elOpacitySlider.value = val;
    elOpacityVal.value = pct;
    if (!data() || !el()) return;
    data().opacity = val;
    el().style.setProperty("opacity", val, "important");
  });

  // ── Border ────────────────────────────────────────────────────────────────
  const borderThicknessSlider = panel.querySelector(
    '[data-role="border-thickness-slider"]',
  );
  const borderThicknessVal = panel.querySelector(
    '[data-role="border-thickness-val"]',
  );
  const borderColorSwatch = panel.querySelector(
    '[data-role="border-color-swatch"]',
  );
  const borderColorText = panel.querySelector(
    '[data-role="border-color-text"]',
  );
  const borderSideTop = panel.querySelector('[data-role="border-side-top"]');
  const borderSideRight = panel.querySelector(
    '[data-role="border-side-right"]',
  );
  const borderSideBottom = panel.querySelector(
    '[data-role="border-side-bottom"]',
  );
  const borderSideLeft = panel.querySelector('[data-role="border-side-left"]');

  const applyBorder = () => {
    if (!el() || !data()) return;
    const thickness = parseInt(borderThicknessSlider?.value ?? 0);
    const color = borderColorSwatch?.dataset.color || "#000000";
    const sides = {
      top: borderSideTop?.checked ?? true,
      right: borderSideRight?.checked ?? true,
      bottom: borderSideBottom?.checked ?? true,
      left: borderSideLeft?.checked ?? true,
    };
    applyBorderToElement(el(), thickness, color, sides);
    data().borderData = { thickness, color, sides };
    data().border = true;
  };

  registerListener(borderThicknessSlider, "pointerdown", safePush);
  registerListener(borderThicknessSlider, "input", () => {
    if (borderThicknessVal)
      borderThicknessVal.value = borderThicknessSlider.value;
    applyBorder();
  });
  registerListener(borderThicknessVal, "focus", safePush);
  registerListener(borderThicknessVal, "input", () => {
    let v = parseInt(borderThicknessVal.value);
    if (isNaN(v)) return;
    v = Math.min(60, Math.max(0, v));
    borderThicknessSlider.value = v;
    borderThicknessVal.value = v;
    applyBorder();
  });

  registerListener(borderColorSwatch, "click", (e) => {
    e.stopPropagation();
    showColorPalette(borderColorSwatch, (color) => {
      if (!color) return;
      borderColorSwatch.style.background = color;
      borderColorSwatch.dataset.color = color;
      if (borderColorText) borderColorText.textContent = color;
      safePush();
      applyBorder();
    });
  });

  [borderSideTop, borderSideRight, borderSideBottom, borderSideLeft].forEach(
    (cb) =>
      registerListener(cb, "change", () => {
        safePush();
        applyBorder();
      }),
  );

  // ── Border Radius ─────────────────────────────────────────────────────────
  const brSlider = panel.querySelector('[data-role="border-radius-slider"]');
  const brVal = panel.querySelector('[data-role="border-radius-val"]');
  const brCornerAll = panel.querySelector('[data-role="br-corner-all"]');
  const brIndividual = panel.querySelector(
    '[data-role="br-individual-corners"]',
  );
  const brCornerTL = panel.querySelector('[data-role="br-corner-tl"]');
  const brCornerTR = panel.querySelector('[data-role="br-corner-tr"]');
  const brCornerBR = panel.querySelector('[data-role="br-corner-br"]');
  const brCornerBL = panel.querySelector('[data-role="br-corner-bl"]');
  const applyBR = () => {
    if (!el() || !data()) return;
    const radius = parseInt(brSlider?.value || 0);
    const allChecked = brCornerAll?.checked ?? true;
    const corners = {
      all: allChecked,
      topLeft: allChecked || (brCornerTL?.checked ?? false),
      topRight: allChecked || (brCornerTR?.checked ?? false),
      bottomRight: allChecked || (brCornerBR?.checked ?? false),
      bottomLeft: allChecked || (brCornerBL?.checked ?? false),
    };
    applyBorderRadiusToElement(el(), radius, corners);
    data().borderRadius = radius;
    data().borderRadiusCorners = corners;
  };

  registerListener(brSlider, "pointerdown", safePush);
  registerListener(brSlider, "input", () => {
    if (brVal) brVal.value = brSlider.value;
    applyBR();
  });
  registerListener(brVal, "focus", safePush);
  registerListener(brVal, "input", () => {
    let v = parseInt(brVal.value);
    if (isNaN(v)) return;
    v = Math.min(100, Math.max(0, v));
    brSlider.value = v;
    brVal.value = v;
    applyBR();
  });

  registerListener(brCornerAll, "change", () => {
    if (brIndividual)
      brIndividual.classList.toggle("d-none", brCornerAll.checked);
    safePush();
    applyBR();
  });

  [brCornerTL, brCornerTR, brCornerBR, brCornerBL].forEach((cb) =>
    registerListener(cb, "change", () => {
      safePush();
      applyBR();
    }),
  );

  // ── Box Shadow ────────────────────────────────────────────────────────────
  const shadowH = panel.querySelector('[data-role="shadow-h-slider"]');
  const shadowHVal = panel.querySelector('[data-role="shadow-h-val"]');
  const shadowV = panel.querySelector('[data-role="shadow-v-slider"]');
  const shadowVVal = panel.querySelector('[data-role="shadow-v-val"]');
  const shadowBlurSlider = panel.querySelector(
    '[data-role="shadow-blur-slider"]',
  );
  const shadowBlurVal = panel.querySelector('[data-role="shadow-blur-val"]');
  const shadowSpread = panel.querySelector(
    '[data-role="shadow-spread-slider"]',
  );
  const shadowSpreadVal = panel.querySelector(
    '[data-role="shadow-spread-val"]',
  );
  const shadowColorSwatch = panel.querySelector(
    '[data-role="shadow-color-swatch"]',
  );
  const shadowColorText = panel.querySelector(
    '[data-role="shadow-color-text"]',
  );
  const shadowRemoveBtn = panel.querySelector('[data-role="shadow-remove"]');

  const applyShadow = () => {
    if (!el() || !data()) return;
    const shadowData = {
      horizontalOffset: parseInt(shadowH?.value ?? 0),
      verticalOffset: parseInt(shadowV?.value ?? 4),
      blurRadius: parseInt(shadowBlurSlider?.value ?? 8),
      spreadRadius: parseInt(shadowSpread?.value ?? 0),
      color: shadowColorSwatch?.dataset.color || "#000000",
    };
    applyBoxShadow(el(), shadowData);
    data().boxShadowData = shadowData;
    data().boxShadow = shadowData.color;
  };

  const bindShadowSlider = (slider, valEl, min, max) => {
    registerListener(slider, "pointerdown", safePush);
    registerListener(slider, "input", () => {
      if (valEl) valEl.value = slider.value;
      applyShadow();
    });
    registerListener(valEl, "focus", safePush);
    registerListener(valEl, "input", () => {
      let v = parseInt(valEl.value);
      if (isNaN(v)) return;
      v = Math.min(max, Math.max(min, v));
      slider.value = v;
      valEl.value = v;
      applyShadow();
    });
  };
  bindShadowSlider(shadowH, shadowHVal, -50, 50);
  bindShadowSlider(shadowV, shadowVVal, -50, 50);
  bindShadowSlider(shadowBlurSlider, shadowBlurVal, 0, 50);
  bindShadowSlider(shadowSpread, shadowSpreadVal, -20, 20);

  registerListener(shadowColorSwatch, "click", (e) => {
    e.stopPropagation();
    showColorPalette(shadowColorSwatch, (color) => {
      if (!color) return;
      shadowColorSwatch.style.background = color;
      shadowColorSwatch.dataset.color = color;
      if (shadowColorText) shadowColorText.textContent = color;
      safePush();
      applyShadow();
    });
  });

  registerListener(shadowRemoveBtn, "click", (e) => {
    e.stopPropagation();
    if (!el() || !data()) return;
    safePush();
    el().style.boxShadow = "";
    data().boxShadow = "";
    data().boxShadowData = null;
    if (shadowH) shadowH.value = 0;
    if (shadowHVal) shadowHVal.value = 0;
    if (shadowV) shadowV.value = 4;
    if (shadowVVal) shadowVVal.value = 4;
    if (shadowBlurSlider) shadowBlurSlider.value = 8;
    if (shadowBlurVal) shadowBlurVal.value = 8;
    if (shadowSpread) shadowSpread.value = 0;
    if (shadowSpreadVal) shadowSpreadVal.value = 0;
    const defaultColor = "#000000";
    if (shadowColorSwatch) {
      shadowColorSwatch.style.background = defaultColor;
      shadowColorSwatch.dataset.color = defaultColor;
    }
    if (shadowColorText) shadowColorText.textContent = defaultColor;
  });

  // ── Rotate ────────────────────────────────────────────────────────────────
  const rotateSlider = panel.querySelector('[data-role="rotate-slider"]');
  const rotateValEl = panel.querySelector('[data-role="rotate-val"]');

  registerListener(rotateSlider, "pointerdown", safePush);
  registerListener(rotateSlider, "input", () => {
    const deg = parseFloat(rotateSlider.value);
    if (rotateValEl) rotateValEl.value = deg;
    if (!data() || !el()) return;
    data().rotation = deg;
    el().style.rotate = `${deg}deg`;
  });
  registerListener(rotateValEl, "focus", safePush);
  registerListener(rotateValEl, "input", () => {
    let deg = parseFloat(rotateValEl.value);
    if (isNaN(deg)) return;
    deg = Math.min(180, Math.max(-180, deg));
    rotateSlider.value = deg;
    rotateValEl.value = deg;
    if (!data() || !el()) return;
    data().rotation = deg;
    el().style.rotate = `${deg}deg`;
  });

  // ── Blur ──────────────────────────────────────────────────────────────────
  const blurSlider = panel.querySelector('[data-role="blur-slider"]');
  const blurValEl = panel.querySelector('[data-role="blur-val"]');

  registerListener(blurSlider, "pointerdown", safePush);
  registerListener(blurSlider, "input", () => {
    const px = parseInt(blurSlider.value);
    if (blurValEl) blurValEl.value = px;
    if (!data() || !el()) return;
    data().blur = px;
    applyFilter(el(), "blur", `blur(${px}px)`);
  });
  registerListener(blurValEl, "focus", safePush);
  registerListener(blurValEl, "input", () => {
    let px = parseInt(blurValEl.value);
    if (isNaN(px)) return;
    px = Math.min(50, Math.max(0, px));
    blurSlider.value = px;
    blurValEl.value = px;
    if (!data() || !el()) return;
    data().blur = px;
    applyFilter(el(), "blur", `blur(${px}px)`);
  });

  // ── Grayscale ─────────────────────────────────────────────────────────────
  const grayscaleSlider = panel.querySelector('[data-role="grayscale-slider"]');
  const grayscaleValEl = panel.querySelector('[data-role="grayscale-val"]');

  registerListener(grayscaleSlider, "pointerdown", safePush);
  registerListener(grayscaleSlider, "input", () => {
    const pct = parseInt(grayscaleSlider.value);
    if (grayscaleValEl) grayscaleValEl.value = pct;
    if (!data() || !el()) return;
    data().grayscale = pct;
    applyFilter(el(), "grayscale", `grayscale(${pct}%)`);
  });
  registerListener(grayscaleValEl, "focus", safePush);
  registerListener(grayscaleValEl, "input", () => {
    let pct = parseInt(grayscaleValEl.value);
    if (isNaN(pct)) return;
    pct = Math.min(100, Math.max(0, pct));
    grayscaleSlider.value = pct;
    grayscaleValEl.value = pct;
    if (!data() || !el()) return;
    data().grayscale = pct;
    applyFilter(el(), "grayscale", `grayscale(${pct}%)`);
  });

  // ── Scale ─────────────────────────────────────────────────────────────────
  const scaleSlider = panel.querySelector('[data-role="scale-slider"]');
  const scaleValEl = panel.querySelector('[data-role="scale-val"]');

  registerListener(scaleSlider, "pointerdown", safePush);
  registerListener(scaleSlider, "input", () => {
    const val = parseFloat(scaleSlider.value);
    if (scaleValEl) scaleValEl.value = val.toFixed(1);
    if (!data() || !el()) return;
    data().scale = val.toString();
    el().style.scale = val.toString();
  });
  registerListener(scaleValEl, "focus", safePush);
  registerListener(scaleValEl, "input", () => {
    let val = parseFloat(scaleValEl.value);
    if (isNaN(val)) return;
    val = Math.min(5, Math.max(1, val));
    scaleSlider.value = val;
    scaleValEl.value = val.toFixed(1);
    if (!data() || !el()) return;
    data().scale = val.toString();
    el().style.scale = val.toString();
  });

  // ── Padding ───────────────────────────────────────────────────────────────
  const paddingSliderEl = panel.querySelector('[data-role="padding-slider"]');
  const paddingValEl = panel.querySelector('[data-role="padding-val"]');

  registerListener(paddingSliderEl, "pointerdown", safePush);
  registerListener(paddingSliderEl, "input", () => {
    const effective = parseFloat(paddingSliderEl.value) / 5;
    if (paddingValEl) paddingValEl.value = effective;
    if (!data() || !el()) return;
    data().padding = effective + "%";
    el().style.padding = effective + "%";
  });
  registerListener(paddingValEl, "focus", safePush);
  registerListener(paddingValEl, "input", () => {
    let pct = parseFloat(paddingValEl.value);
    if (isNaN(pct)) return;
    pct = Math.min(20, Math.max(0, pct));
    paddingSliderEl.value = pct * 5;
    paddingValEl.value = pct;
    if (!data() || !el()) return;
    data().padding = pct + "%";
    el().style.padding = pct + "%";
  });

  // ── Mirror ────────────────────────────────────────────────────────────────
  const mirrorHBtn = panel.querySelector('[data-role="mirror-h"]');
  const mirrorVBtn = panel.querySelector('[data-role="mirror-v"]');

  registerListener(mirrorHBtn, "change", () => {
    if (!data() || !el()) return;
    safePush();
    const mirror = data().mirror || { horizontal: false, vertical: false };
    const newMirror = {
      horizontal: mirrorHBtn.checked,
      vertical: mirror.vertical,
    };
    data().mirror = newMirror;
    applyMirrorTransform(el(), newMirror);
  });

  registerListener(mirrorVBtn, "change", () => {
    if (!data() || !el()) return;
    safePush();
    const mirror = data().mirror || { horizontal: false, vertical: false };
    const newMirror = {
      horizontal: mirror.horizontal,
      vertical: mirrorVBtn.checked,
    };
    data().mirror = newMirror;
    applyMirrorTransform(el(), newMirror);
  });
}

// ─── Main render ──────────────────────────────────────────────────────────────

export function renderElementStyleSidebar() {
  const panel = document.getElementById("element-style-panel");
  if (!panel) return;

  const elData = store.selectedElementData;
  const currentId = elData ? elData.id : null;
  const elementChanged = currentId !== _lastRenderedElementId;

  // Suppress rebuild while a color palette is open (it lives outside the panel)
  const isColorPickerOpen = !!document.querySelector(
    ".custom-color-palette.popover",
  );
  const isFocused = panel.contains(document.activeElement) || isColorPickerOpen;

  if (!elData) {
    if (!isFocused || elementChanged) {
      _lastRenderedElementId = null;
      panel.innerHTML = `<div class="text-muted small py-2">${gettext("Select an element to view its styling")}</div>`;
    }
    return;
  }

  // Always rebuild when the selected element changes; otherwise only rebuild
  // when not focused — preserves slider positions mid-drag on the same element.
  if (elementChanged || !isFocused) {
    _lastRenderedElementId = currentId;
    panel.innerHTML = buildStylePanelHtml(elData);
  }

  attachSectionToggles(panel);
  attachStyleListeners(panel);
}

// ─── Sidebar collapse toggle ──────────────────────────────────────────────────

function attachElementStyleSidebarToggleHandler() {
  const sidebar = document.querySelector(".element-styling-sidebar");
  if (!sidebar) return;
  const btn = sidebar.querySelector(".sidebar-collapse-btn");
  if (!btn || btn.__osStyleToggleAttached) return;
  btn.__osStyleToggleAttached = true;

  const initIcon = (icon, collapsed) => {
    if (!icon) return;
    if (!icon.classList.contains("material-symbols-outlined")) {
      icon.classList.add("material-symbols-outlined");
    }
    icon.textContent = collapsed ? "chevron_left" : "chevron_right";
  };

  initIcon(
    btn.querySelector(".collapse-icon"),
    sidebar.classList.contains("collapsed"),
  );

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = sidebar.classList.toggle("collapsed");
    initIcon(btn.querySelector(".collapse-icon"), collapsed);
    btn.setAttribute("aria-pressed", collapsed ? "true" : "false");
  });
}

export function initElementStyleSidebar() {
  renderElementStyleSidebar();
  attachElementStyleSidebarToggleHandler();
}
