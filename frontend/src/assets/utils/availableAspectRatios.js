// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { gettext } from "./locales";
import { greatestCommonDivisor } from "./utils.js";

export const ORIENTATION = {
  LANDSCAPE: "landscape",
  PORTRAIT: "portrait",
  SQUARE: "square",
};

const ORIENTATION_LABEL = {
  [ORIENTATION.LANDSCAPE]: gettext("Landscape"),
  [ORIENTATION.PORTRAIT]: gettext("Portrait"),
  [ORIENTATION.SQUARE]: gettext("Square"),
};

const NOTE_LABELS = {
  "Most Common": gettext("Most Common"),
};

const SMALL_MENU_PREVIEW_MAX_DIMENSION = 160;
const MEDIUM_MENU_PREVIEW_MAX_DIMENSION = 240;

function calculatePreviewDimensions(width, height, maxDimension) {
  if (
    !width ||
    !height ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return { width: maxDimension, height: maxDimension };
  }

  if (width >= height) {
    const scaledHeight = Math.round((height / width) * maxDimension);
    return { width: maxDimension, height: Math.max(scaledHeight, 1) };
  }

  const scaledWidth = Math.round((width / height) * maxDimension);
  return { width: Math.max(scaledWidth, 1), height: maxDimension };
}

function buildLabel(ratioValue, orientation, noteKey) {
  const orientationText = ORIENTATION_LABEL[orientation] || "";
  const noteText = noteKey ? NOTE_LABELS[noteKey] || noteKey : "";
  const suffix = noteText ? ` - ${noteText}` : "";
  return `${ratioValue} (${orientationText}${suffix})`;
}

function invertRatioString(value) {
  if (!value || typeof value !== "string") {
    return value;
  }

  const parts = value.split(":").map((part) => part.trim());
  if (parts.length !== 2) {
    return value;
  }

  return `${parts[1]}:${parts[0]}`;
}

const BASE_ASPECT_RATIOS = [
  {
    value: "16:9",
    width: 1920,
    height: 1080,
    note: "Most Common",
    inUI: true,
    isDefault: true,
    defaultCellSnap: 24,
  },
  {
    value: "4:3",
    width: 1024,
    height: 768,
    note: "",
    inUI: true,
    defaultCellSnap: 16,
  },
];

function createDefinitionsForBase(baseRatio) {
  const {
    value,
    width,
    height,
    note = "",
    inUI = true,
    isDefault = false,
    allowPortrait = true,
    defaultCellSnap = null,
  } = baseRatio;

  const isSquare = Math.round(width) === Math.round(height);
  const definitions = [];

  const landscapeSmallPreview = calculatePreviewDimensions(
    width,
    height,
    SMALL_MENU_PREVIEW_MAX_DIMENSION,
  );
  const landscapeMediumPreview = calculatePreviewDimensions(
    width,
    height,
    MEDIUM_MENU_PREVIEW_MAX_DIMENSION,
  );

  definitions.push({
    value,
    width,
    height,
    orientation: isSquare ? ORIENTATION.SQUARE : ORIENTATION.LANDSCAPE,
    noteKey: note,
    get note() {
      return this.noteKey ? NOTE_LABELS[this.noteKey] || this.noteKey : "";
    },
    get label() {
      return buildLabel(this.value, this.orientation, this.noteKey);
    },
    inUI,
    isDefault,
    defaultCellSnap,
    smallMenuPreviewWidth: landscapeSmallPreview.width,
    smallMenuPreviewHeight: landscapeSmallPreview.height,
    mediumMenuPreviewWidth: landscapeMediumPreview.width,
    mediumMenuPreviewHeight: landscapeMediumPreview.height,
  });

  if (!isSquare && allowPortrait) {
    const swappedWidth = height;
    const swappedHeight = width;
    const portraitValue = invertRatioString(value);
    const portraitSmallPreview = calculatePreviewDimensions(
      swappedWidth,
      swappedHeight,
      SMALL_MENU_PREVIEW_MAX_DIMENSION,
    );
    const portraitMediumPreview = calculatePreviewDimensions(
      swappedWidth,
      swappedHeight,
      MEDIUM_MENU_PREVIEW_MAX_DIMENSION,
    );

    definitions.push({
      value: portraitValue,
      width: swappedWidth,
      height: swappedHeight,
      orientation: ORIENTATION.PORTRAIT,
      noteKey: note,
      get note() {
        return this.noteKey ? NOTE_LABELS[this.noteKey] || this.noteKey : "";
      },
      get label() {
        return buildLabel(this.value, this.orientation, this.noteKey);
      },
      inUI,
      isDefault: false,
      defaultCellSnap,
      smallMenuPreviewWidth: portraitSmallPreview.width,
      smallMenuPreviewHeight: portraitSmallPreview.height,
      mediumMenuPreviewWidth: portraitMediumPreview.width,
      mediumMenuPreviewHeight: portraitMediumPreview.height,
    });
  }

  return definitions;
}

const AVAILABLE_ASPECT_RATIOS = BASE_ASPECT_RATIOS.flatMap(
  createDefinitionsForBase,
);

const ratioValueToDefinition = new Map(
  AVAILABLE_ASPECT_RATIOS.map((ratio) => [ratio.value, ratio]),
);

const resolutionToDefinition = new Map(
  AVAILABLE_ASPECT_RATIOS.map((ratio) => [
    `${Math.round(ratio.width)}x${Math.round(ratio.height)}`,
    ratio,
  ]),
);

const defaultRatioDefinition =
  AVAILABLE_ASPECT_RATIOS.find((ratio) => ratio.isDefault) ||
  AVAILABLE_ASPECT_RATIOS[0];

export const DEFAULT_ASPECT_RATIO = defaultRatioDefinition.value;

export const DISPLAYABLE_ASPECT_RATIOS = AVAILABLE_ASPECT_RATIOS.filter(
  (ratio) => ratio.inUI,
);

export function getAspectRatioDefinition(value) {
  return ratioValueToDefinition.get(value) || null;
}

export function getResolutionForAspectRatio(value) {
  const definition =
    ratioValueToDefinition.get(value) || defaultRatioDefinition;
  return { width: definition.width, height: definition.height };
}

export function getDefaultCellSnapForResolution(width, height) {
  const key = `${Math.round(width)}x${Math.round(height)}`;
  const definition = resolutionToDefinition.get(key);
  if (!definition || !Number.isFinite(definition.defaultCellSnap)) {
    return null;
  }
  return definition.defaultCellSnap;
}

export function findAspectRatioValueByDimensions(width, height) {
  const exactMatch = AVAILABLE_ASPECT_RATIOS.find(
    (ratio) => ratio.width === width && ratio.height === height,
  );
  if (exactMatch) {
    return exactMatch.value;
  }

  const divisor = greatestCommonDivisor(width, height);
  if (divisor === 0) {
    return `${width}:${height}`;
  }
  const reducedWidth = Math.round(width / divisor);
  const reducedHeight = Math.round(height / divisor);
  return `${reducedWidth}:${reducedHeight}`;
}

/**
 * Apply the standard resolution `data-*` attributes (dimensions, ratio value
 * and menu preview sizes) from an aspect ratio definition onto an option
 * element.
 */
export function setResolutionOptionDataAttributes(option, ratio) {
  option.setAttribute("data-width", ratio.width);
  option.setAttribute("data-height", ratio.height);
  option.setAttribute("data-ratio", ratio.value);
  option.setAttribute("data-small-preview-width", ratio.smallMenuPreviewWidth);
  option.setAttribute(
    "data-small-preview-height",
    ratio.smallMenuPreviewHeight,
  );
  option.setAttribute(
    "data-medium-preview-width",
    ratio.mediumMenuPreviewWidth,
  );
  option.setAttribute(
    "data-medium-preview-height",
    ratio.mediumMenuPreviewHeight,
  );
}

export function getAspectRatiosByOrientation(orientation) {
  return DISPLAYABLE_ASPECT_RATIOS.filter(
    (ratio) => ratio.orientation === orientation,
  );
}

/**
 * Get the displayable aspect ratios for a known orientation, or all
 * displayable ratios when the orientation is missing/unknown.
 */
export function getAspectRatiosForOrientation(orientation) {
  if (Object.values(ORIENTATION).includes(orientation)) {
    return getAspectRatiosByOrientation(orientation);
  }

  return DISPLAYABLE_ASPECT_RATIOS;
}
