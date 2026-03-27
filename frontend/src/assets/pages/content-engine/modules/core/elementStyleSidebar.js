// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { pushCurrentSlideState } from "./undoRedo.js";
import { showColorPalette, hexToRGBA } from "../utils/colorUtils.js";
import { gettext } from "../../../../utils/locales.js";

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
  offset: true,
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
      // ignore
    }
  });
}

// ─── Apply helpers ────────────────────────────────────────────────────────────

function safePush() {
  try {
    pushCurrentSlideState();
  } catch (err) {
    // ignore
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
    element.style.borderBottomRightRadius = corners.bottomRight ? `${radius}px` : "0";
    element.style.borderBottomLeftRadius = corners.bottomLeft ? `${radius}px` : "0";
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
    thickness: 1,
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

  const rotation =
    typeof elData.rotation === "number" ? elData.rotation : 0;
  const blur = typeof elData.blur === "number" ? elData.blur : 0;
  const grayscale =
    typeof elData.grayscale === "number" ? elData.grayscale : 0;
  const scale = elData.scale ? parseFloat(elData.scale) : 1;
  const offsetH = elData.left ? parseFloat(elData.left) : 0;
  const offsetV = elData.top ? parseFloat(elData.top) : 0;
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
        ${bgColor ? `<button type="button" class="btn btn-outline-secondary btn-sm py-0 px-1" style="font-size:11px;" data-role="bg-color-remove">${gettext("Remove")}</button>` : ""}
      </div>`,
    ) +
    section(
      "opacity",
      "opacity",
      gettext("Opacity"),
      `<div class="mb-2">
        <label class="form-label small mb-1">${gettext("Background")}: <span data-role="bg-opacity-val">${Math.round(bgOpacity * 100)}%</span></label>
        <input type="range" class="form-range" min="0" max="1" step="0.01" value="${bgOpacity}" data-role="bg-opacity-slider">
      </div>
      <div>
        <label class="form-label small mb-1">${gettext("Element")}: <span data-role="el-opacity-val">${Math.round(elementOpacity * 100)}%</span></label>
        <input type="range" class="form-range" min="0" max="1" step="0.01" value="${elementOpacity}" data-role="el-opacity-slider">
      </div>`,
    ) +
    section(
      "border",
      "border_style",
      gettext("Border"),
      `<div class="mb-2">
        <label class="form-label small mb-1">${gettext("Thickness")}: <span data-role="border-thickness-val">${bd.thickness}px</span></label>
        <input type="range" class="form-range" min="1" max="60" value="${bd.thickness}" data-role="border-thickness-slider">
      </div>
      <div class="mb-2 d-flex align-items-center gap-2">
        <span class="small">${gettext("Color")}:</span>
        <div class="style-color-swatch" data-role="border-color-swatch" data-color="${bd.color}" style="${swatchStyle(bd.color)}"></div>
        <span class="small text-muted" data-role="border-color-text">${bd.color}</span>
      </div>
      <div class="mb-2">
        <span class="small">${gettext("Sides")}:</span>
        <div class="d-flex gap-2 flex-wrap mt-1">
          <label class="small"><input type="checkbox" data-role="border-side-top" ${bd.sides?.top ? "checked" : ""}> ${gettext("Top")}</label>
          <label class="small"><input type="checkbox" data-role="border-side-right" ${bd.sides?.right ? "checked" : ""}> ${gettext("Right")}</label>
          <label class="small"><input type="checkbox" data-role="border-side-bottom" ${bd.sides?.bottom ? "checked" : ""}> ${gettext("Bottom")}</label>
          <label class="small"><input type="checkbox" data-role="border-side-left" ${bd.sides?.left ? "checked" : ""}> ${gettext("Left")}</label>
        </div>
      </div>
      <button type="button" class="btn btn-outline-danger btn-sm w-100" data-role="border-remove">${gettext("Remove Border")}</button>`,
    ) +
    section(
      "borderRadius",
      "rounded_corner",
      gettext("Border Radius"),
      `<div class="mb-2">
        <label class="form-label small mb-1">${gettext("Radius")}: <span data-role="border-radius-val">${borderRadius}px</span></label>
        <input type="range" class="form-range" min="0" max="100" value="${borderRadius}" data-role="border-radius-slider">
      </div>
      <div class="mb-2">
        <label class="small"><input type="checkbox" data-role="br-corner-all" ${brc.all ? "checked" : ""}> <strong>${gettext("All corners")}</strong></label>
      </div>
      <div data-role="br-individual-corners" class="${brc.all ? "d-none" : ""}">
        <div class="d-flex gap-2 flex-wrap ps-2">
          <label class="small"><input type="checkbox" data-role="br-corner-tl" ${brc.topLeft && !brc.all ? "checked" : ""}> ${gettext("Top Left")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-tr" ${brc.topRight && !brc.all ? "checked" : ""}> ${gettext("Top Right")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-br" ${brc.bottomRight && !brc.all ? "checked" : ""}> ${gettext("Bottom Right")}</label>
          <label class="small"><input type="checkbox" data-role="br-corner-bl" ${brc.bottomLeft && !brc.all ? "checked" : ""}> ${gettext("Bottom Left")}</label>
        </div>
      </div>
      <button type="button" class="btn btn-outline-danger btn-sm w-100 mt-2" data-role="border-radius-remove">${gettext("Remove")}</button>`,
    ) +
    section(
      "boxShadow",
      "shadow",
      gettext("Box Shadow"),
      `<div class="mb-2">
        <label class="form-label small mb-1">${gettext("Horizontal")}: <span data-role="shadow-h-val">${sd.horizontalOffset}px</span></label>
        <input type="range" class="form-range" min="-50" max="50" value="${sd.horizontalOffset}" data-role="shadow-h-slider">
      </div>
      <div class="mb-2">
        <label class="form-label small mb-1">${gettext("Vertical")}: <span data-role="shadow-v-val">${sd.verticalOffset}px</span></label>
        <input type="range" class="form-range" min="-50" max="50" value="${sd.verticalOffset}" data-role="shadow-v-slider">
      </div>
      <div class="mb-2">
        <label class="form-label small mb-1">${gettext("Blur")}: <span data-role="shadow-blur-val">${sd.blurRadius}px</span></label>
        <input type="range" class="form-range" min="0" max="50" value="${sd.blurRadius}" data-role="shadow-blur-slider">
      </div>
      <div class="mb-2">
        <label class="form-label small mb-1">${gettext("Spread")}: <span data-role="shadow-spread-val">${sd.spreadRadius}px</span></label>
        <input type="range" class="form-range" min="-20" max="20" value="${sd.spreadRadius}" data-role="shadow-spread-slider">
      </div>
      <div class="mb-2 d-flex align-items-center gap-2">
        <span class="small">${gettext("Color")}:</span>
        <div class="style-color-swatch" data-role="shadow-color-swatch" data-color="${sd.color}" style="${swatchStyle(sd.color)}"></div>
        <span class="small text-muted" data-role="shadow-color-text">${sd.color}</span>
      </div>
      <button type="button" class="btn btn-outline-danger btn-sm w-100" data-role="shadow-remove">${gettext("Remove Shadow")}</button>`,
    ) +
    section(
      "rotate",
      "rotate_right",
      gettext("Rotate"),
      `<div>
        <label class="form-label small mb-1">${gettext("Rotation")}: <span data-role="rotate-val">${rotation}°</span></label>
        <input type="range" class="form-range" min="-180" max="180" step="1" value="${rotation}" data-role="rotate-slider">
      </div>`,
    ) +
    section(
      "blur",
      "blur_on",
      gettext("Blur"),
      `<div>
        <label class="form-label small mb-1">${gettext("Blur")}: <span data-role="blur-val">${blur}px</span></label>
        <input type="range" class="form-range" min="0" max="50" step="1" value="${blur}" data-role="blur-slider">
      </div>`,
    ) +
    section(
      "grayscale",
      "filter_b_and_w",
      gettext("Grayscale"),
      `<div>
        <label class="form-label small mb-1">${gettext("Grayscale")}: <span data-role="grayscale-val">${grayscale}%</span></label>
        <input type="range" class="form-range" min="0" max="100" step="1" value="${grayscale}" data-role="grayscale-slider">
      </div>`,
    ) +
    section(
      "scale",
      "zoom_in",
      gettext("Scale"),
      `<div>
        <label class="form-label small mb-1">${gettext("Scale")}: <span data-role="scale-val">${scale}x</span></label>
        <input type="range" class="form-range" min="1" max="5" step="0.1" value="${scale}" data-role="scale-slider">
      </div>`,
    ) +
    section(
      "offset",
      "open_with",
      gettext("Offset"),
      `<div class="mb-2">
        <label class="form-label small mb-1">${gettext("Horizontal")}: <span data-role="offset-h-val">${offsetH}%</span></label>
        <input type="range" class="form-range" min="-100" max="100" step="1" value="${offsetH}" data-role="offset-h-slider">
      </div>
      <div>
        <label class="form-label small mb-1">${gettext("Vertical")}: <span data-role="offset-v-val">${offsetV}%</span></label>
        <input type="range" class="form-range" min="-100" max="100" step="1" value="${offsetV}" data-role="offset-v-slider">
      </div>`,
    ) +
    section(
      "padding",
      "padding",
      gettext("Padding"),
      `<div>
        <label class="form-label small mb-1">${gettext("Padding")}: <span data-role="padding-val">${paddingPct}%</span></label>
        <input type="range" class="form-range" min="0" max="100" step="1" value="${paddingSliderVal}" data-role="padding-slider">
      </div>`,
    ) +
    section(
      "mirror",
      "flip",
      gettext("Mirror"),
      `<div class="d-flex gap-2">
        <button type="button" class="btn btn-sm ${mirror.horizontal ? "btn-primary" : "btn-outline-primary"} flex-fill" data-role="mirror-h">
          <span class="material-symbols-outlined align-middle" style="font-size:14px;">flip</span> ${gettext("Horizontal")}
        </button>
        <button type="button" class="btn btn-sm ${mirror.vertical ? "btn-primary" : "btn-outline-primary"} flex-fill" data-role="mirror-v">
          <span class="material-symbols-outlined align-middle" style="font-size:14px;display:inline-block;transform:rotate(90deg);">flip</span> ${gettext("Vertical")}
        </button>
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
      if (chevron) chevron.textContent = nowCollapsed ? "chevron_right" : "expand_more";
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

  const bgRemoveBtn = panel.querySelector('[data-role="bg-color-remove"]');
  registerListener(bgRemoveBtn, "click", (e) => {
    e.stopPropagation();
    if (!el()) return;
    safePush();
    el().style.backgroundColor = "";
    data().backgroundColor = "";
  });

  // ── Opacity ───────────────────────────────────────────────────────────────
  const bgOpacitySlider = panel.querySelector('[data-role="bg-opacity-slider"]');
  const bgOpacityVal = panel.querySelector('[data-role="bg-opacity-val"]');
  const elOpacitySlider = panel.querySelector('[data-role="el-opacity-slider"]');
  const elOpacityVal = panel.querySelector('[data-role="el-opacity-val"]');

  registerListener(bgOpacitySlider, "pointerdown", safePush);
  registerListener(bgOpacitySlider, "input", () => {
    const val = parseFloat(bgOpacitySlider.value);
    if (bgOpacityVal) bgOpacityVal.textContent = Math.round(val * 100) + "%";
    if (!data() || !el()) return;
    data().backgroundOpacity = val;
    if (data().backgroundColor) {
      el().style.backgroundColor = hexToRGBA(data().backgroundColor, val);
    }
  });

  registerListener(elOpacitySlider, "pointerdown", safePush);
  registerListener(elOpacitySlider, "input", () => {
    const val = parseFloat(elOpacitySlider.value);
    if (elOpacityVal) elOpacityVal.textContent = Math.round(val * 100) + "%";
    if (!data() || !el()) return;
    data().opacity = val;
    el().style.setProperty("opacity", val, "important");
  });

  // ── Border ────────────────────────────────────────────────────────────────
  const borderThicknessSlider = panel.querySelector('[data-role="border-thickness-slider"]');
  const borderThicknessVal = panel.querySelector('[data-role="border-thickness-val"]');
  const borderColorSwatch = panel.querySelector('[data-role="border-color-swatch"]');
  const borderColorText = panel.querySelector('[data-role="border-color-text"]');
  const borderSideTop = panel.querySelector('[data-role="border-side-top"]');
  const borderSideRight = panel.querySelector('[data-role="border-side-right"]');
  const borderSideBottom = panel.querySelector('[data-role="border-side-bottom"]');
  const borderSideLeft = panel.querySelector('[data-role="border-side-left"]');
  const borderRemoveBtn = panel.querySelector('[data-role="border-remove"]');

  const applyBorder = () => {
    if (!el() || !data()) return;
    const thickness = parseInt(borderThicknessSlider?.value || 1);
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
    if (borderThicknessVal) borderThicknessVal.textContent = borderThicknessSlider.value + "px";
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
    (cb) => registerListener(cb, "change", () => { safePush(); applyBorder(); }),
  );

  registerListener(borderRemoveBtn, "click", (e) => {
    e.stopPropagation();
    if (!el() || !data()) return;
    safePush();
    el().style.border = "";
    el().style.borderTop = "";
    el().style.borderRight = "";
    el().style.borderBottom = "";
    el().style.borderLeft = "";
    data().border = false;
    data().borderData = null;
  });

  // ── Border Radius ─────────────────────────────────────────────────────────
  const brSlider = panel.querySelector('[data-role="border-radius-slider"]');
  const brVal = panel.querySelector('[data-role="border-radius-val"]');
  const brCornerAll = panel.querySelector('[data-role="br-corner-all"]');
  const brIndividual = panel.querySelector('[data-role="br-individual-corners"]');
  const brCornerTL = panel.querySelector('[data-role="br-corner-tl"]');
  const brCornerTR = panel.querySelector('[data-role="br-corner-tr"]');
  const brCornerBR = panel.querySelector('[data-role="br-corner-br"]');
  const brCornerBL = panel.querySelector('[data-role="br-corner-bl"]');
  const brRemoveBtn = panel.querySelector('[data-role="border-radius-remove"]');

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
    if (brVal) brVal.textContent = brSlider.value + "px";
    applyBR();
  });

  registerListener(brCornerAll, "change", () => {
    if (brIndividual) brIndividual.classList.toggle("d-none", brCornerAll.checked);
    safePush();
    applyBR();
  });

  [brCornerTL, brCornerTR, brCornerBR, brCornerBL].forEach(
    (cb) => registerListener(cb, "change", () => { safePush(); applyBR(); }),
  );

  registerListener(brRemoveBtn, "click", (e) => {
    e.stopPropagation();
    if (!el() || !data()) return;
    safePush();
    el().style.borderRadius = "";
    el().style.borderTopLeftRadius = "";
    el().style.borderTopRightRadius = "";
    el().style.borderBottomRightRadius = "";
    el().style.borderBottomLeftRadius = "";
    data().borderRadius = null;
    data().borderRadiusCorners = null;
  });

  // ── Box Shadow ────────────────────────────────────────────────────────────
  const shadowH = panel.querySelector('[data-role="shadow-h-slider"]');
  const shadowHVal = panel.querySelector('[data-role="shadow-h-val"]');
  const shadowV = panel.querySelector('[data-role="shadow-v-slider"]');
  const shadowVVal = panel.querySelector('[data-role="shadow-v-val"]');
  const shadowBlurSlider = panel.querySelector('[data-role="shadow-blur-slider"]');
  const shadowBlurVal = panel.querySelector('[data-role="shadow-blur-val"]');
  const shadowSpread = panel.querySelector('[data-role="shadow-spread-slider"]');
  const shadowSpreadVal = panel.querySelector('[data-role="shadow-spread-val"]');
  const shadowColorSwatch = panel.querySelector('[data-role="shadow-color-swatch"]');
  const shadowColorText = panel.querySelector('[data-role="shadow-color-text"]');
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

  const bindShadowSlider = (slider, valEl, suffix) => {
    registerListener(slider, "pointerdown", safePush);
    registerListener(slider, "input", () => {
      if (valEl) valEl.textContent = slider.value + suffix;
      applyShadow();
    });
  };
  bindShadowSlider(shadowH, shadowHVal, "px");
  bindShadowSlider(shadowV, shadowVVal, "px");
  bindShadowSlider(shadowBlurSlider, shadowBlurVal, "px");
  bindShadowSlider(shadowSpread, shadowSpreadVal, "px");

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
  });

  // ── Rotate ────────────────────────────────────────────────────────────────
  const rotateSlider = panel.querySelector('[data-role="rotate-slider"]');
  const rotateValEl = panel.querySelector('[data-role="rotate-val"]');

  registerListener(rotateSlider, "pointerdown", safePush);
  registerListener(rotateSlider, "input", () => {
    const deg = parseFloat(rotateSlider.value);
    if (rotateValEl) rotateValEl.textContent = deg + "°";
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
    if (blurValEl) blurValEl.textContent = px + "px";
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
    if (grayscaleValEl) grayscaleValEl.textContent = pct + "%";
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
    if (scaleValEl) scaleValEl.textContent = val.toFixed(1) + "x";
    if (!data() || !el()) return;
    data().scale = val.toString();
    el().style.scale = val.toString();
  });

  // ── Offset ────────────────────────────────────────────────────────────────
  const offsetHSlider = panel.querySelector('[data-role="offset-h-slider"]');
  const offsetHVal = panel.querySelector('[data-role="offset-h-val"]');
  const offsetVSlider = panel.querySelector('[data-role="offset-v-slider"]');
  const offsetVVal = panel.querySelector('[data-role="offset-v-val"]');

  registerListener(offsetHSlider, "pointerdown", safePush);
  registerListener(offsetHSlider, "input", () => {
    const val = parseInt(offsetHSlider.value);
    if (offsetHVal) offsetHVal.textContent = val + "%";
    if (!data() || !el()) return;
    el().style.position = "relative";
    el().style.left = val + "%";
    data().left = val + "%";
  });

  registerListener(offsetVSlider, "pointerdown", safePush);
  registerListener(offsetVSlider, "input", () => {
    const val = parseInt(offsetVSlider.value);
    if (offsetVVal) offsetVVal.textContent = val + "%";
    if (!data() || !el()) return;
    el().style.position = "relative";
    el().style.top = val + "%";
    data().top = val + "%";
  });

  // ── Padding ───────────────────────────────────────────────────────────────
  const paddingSliderEl = panel.querySelector('[data-role="padding-slider"]');
  const paddingValEl = panel.querySelector('[data-role="padding-val"]');

  registerListener(paddingSliderEl, "pointerdown", safePush);
  registerListener(paddingSliderEl, "input", () => {
    const effective = parseFloat(paddingSliderEl.value) / 5;
    if (paddingValEl) paddingValEl.textContent = effective + "%";
    if (!data() || !el()) return;
    data().padding = effective + "%";
    el().style.padding = effective + "%";
  });

  // ── Mirror ────────────────────────────────────────────────────────────────
  const mirrorHBtn = panel.querySelector('[data-role="mirror-h"]');
  const mirrorVBtn = panel.querySelector('[data-role="mirror-v"]');

  registerListener(mirrorHBtn, "click", (e) => {
    e.stopPropagation();
    if (!data() || !el()) return;
    safePush();
    const mirror = data().mirror || { horizontal: false, vertical: false };
    const newMirror = { horizontal: !mirror.horizontal, vertical: mirror.vertical };
    data().mirror = newMirror;
    applyMirrorTransform(el(), newMirror);
    mirrorHBtn.className = `btn btn-sm ${newMirror.horizontal ? "btn-primary" : "btn-outline-primary"} flex-fill`;
  });

  registerListener(mirrorVBtn, "click", (e) => {
    e.stopPropagation();
    if (!data() || !el()) return;
    safePush();
    const mirror = data().mirror || { horizontal: false, vertical: false };
    const newMirror = { horizontal: mirror.horizontal, vertical: !mirror.vertical };
    data().mirror = newMirror;
    applyMirrorTransform(el(), newMirror);
    mirrorVBtn.className = `btn btn-sm ${newMirror.vertical ? "btn-primary" : "btn-outline-primary"} flex-fill`;
  });
}

// ─── Main render ──────────────────────────────────────────────────────────────

export function renderElementStyleSidebar() {
  const panel = document.getElementById("element-style-panel");
  if (!panel) return;

  const elData = store.selectedElementData;

  // Suppress rebuild while a color palette is open (it lives outside the panel)
  const isColorPickerOpen = !!document.querySelector(".custom-color-palette.popover");
  const isFocused = panel.contains(document.activeElement) || isColorPickerOpen;

  if (!elData) {
    if (!isFocused) {
      panel.innerHTML = `<div class="text-muted small py-2">${gettext("Select an element to view its styling")}</div>`;
    }
    return;
  }

  // Only rebuild HTML when not focused — preserves slider positions mid-drag.
  // Always re-attach listeners because beginRenderLifecycle() clears them every poll.
  if (!isFocused) {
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
