import {
  token,
  selectedBranchID,
  genericFetch,
  showToast,
  parentOrgID,
  comparePositionThenName,
} from "../../../../utils/utils.js";
import { BASE_URL } from "../../../../utils/constants.js";
import { gettext } from "../../../../utils/locales.js";

// Initialize baseColors with default black and white colors
let baseColors = [
  {
    id: -2, // Using negative IDs to ensure they stay at the top when sorting
    name: "Black",
    hexValue: "#000000",
    type: "Standard",
    position: 0,
  },
  {
    id: -1,
    name: "White",
    hexValue: "#FFFFFF",
    type: "Standard",
    position: 1,
  },
];

/**
 * Fetches custom colors from the API based on the selected branch's organisation.
 */
async function fetchCustomColors() {
  if (!selectedBranchID) {
    console.warn("No branch selected, cannot fetch custom colors.");
    // Keep only the default black and white colors
    return;
  }

  try {
    const colors = await genericFetch(
      `${BASE_URL}/api/custom-colors/?organisation_id=${parentOrgID}`,
      "GET",
      null, // No body for GET
      { Authorization: `Bearer ${token}` }, // Pass token for auth
    );

    if (colors && Array.isArray(colors)) {
      // Get default colors
      const defaultColors = baseColors.filter((color) => color.id < 0);

      // Map the fetched data to include name, hexValue, and type.
      const customColors = colors
        .map((color) => ({
          id: color.id,
          name: color.name,
          hexValue: color.hex_value ?? color.hexValue ?? null,
          type: color.type,
          position: typeof color.position === "number" ? color.position : null,
        }))
        .filter((color) => Boolean(color.hexValue));

      customColors.sort(comparePositionThenName);

      // Combine default colors with custom colors
      baseColors = [...defaultColors, ...customColors];
    } else {
      console.warn("No custom colors returned from API or invalid format.");
      // Keep only the default black and white colors
    }
  } catch (error) {
    console.error("Error fetching custom colors:", error);
    showToast(gettext("Failed to load custom colors."), "Error");
    // Keep only the default black and white colors
    baseColors = baseColors.filter((color) => color.id < 0);
  }
}

// Fetch colors when the module loads.
// Consider if this needs to be awaited or handled differently depending on usage.
fetchCustomColors();

export function hexToRGBA(hex, alpha) {
  hex = hex.replace("#", "");
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Hex (RGBA) value for a fully transparent color. Valid both as a CSS color and
// as a qrcode `color.light` (the QR library reads the alpha channel), so the
// "Transparent" palette option can hand the same value to either consumer.
const TRANSPARENT_COLOR = "#00000000";

export function isTransparentColor(value) {
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  return v === "transparent" || v === "#00000000" || v === "#0000";
}

/**
 * Mark one palette entry as the colour currently in force.
 *
 * Bootstrap's `.active` carries the highlight, but the muted details line and
 * the swatch border are both set inline above against a white row, so they are
 * lightened here to stay legible once the row is filled. The check is what
 * makes it read as "this is the current one" rather than as a hover.
 */
function markSelected(item, detailsSpan, swatch) {
  item.classList.add("active");
  item.setAttribute("aria-current", "true");

  detailsSpan.style.color = "rgba(255, 255, 255, 0.75)";
  swatch.style.border = "1px solid rgba(255, 255, 255, 0.65)";

  const check = document.createElement("i");
  check.className = "material-symbols-outlined ms-2";
  check.style.flexShrink = "0";
  check.textContent = "check";
  item.appendChild(check);
}

/** Compare two colour values ignoring case and the #RGB/#RRGGBB spelling. */
function sameColor(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;

  const expand = (value) => {
    const v = value.trim().toLowerCase();
    const short = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
    return short
      ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
      : v;
  };

  return expand(a) === expand(b);
}

/**
 * @param {HTMLElement} button
 * @param {(color: string|null) => void} callback
 * @param {Object} [options]
 * @param {string} [options.selected] The colour in force, highlighted and
 *   scrolled to when the palette opens. Without it the palette opens showing
 *   nothing as current, which is what every caller did before.
 */
export function showColorPalette(button, callback, options = {}) {
  // Remove any existing palettes first
  document
    .querySelectorAll(".custom-color-palette.popover")
    .forEach((p) => p.remove());

  let selectedItem = null;

  const palette = document.createElement("div");
  // Use list-group for Bootstrap styling
  palette.className = "custom-color-palette popover list-group";
  palette.style.position = "fixed"; // Ensure positioning context
  palette.style.zIndex = options.zIndex || "1060"; // Use custom z-index if provided
  palette.style.width = "250px"; // Adjust width as needed
  palette.style.maxHeight = "75vh"; // Limit height and allow scrolling
  palette.style.overflowY = "auto";

  baseColors.forEach((color) => {
    // Use list-group-item for each color entry
    const colorItem = document.createElement("a"); // Use <a> for list-group-item styling
    colorItem.href = "#"; // Prevent page jump
    colorItem.className =
      "list-group-item list-group-item-action d-flex align-items-center";
    colorItem.style.cursor = "pointer";

    // Color Swatch
    const swatch = document.createElement("span");
    swatch.style.display = "inline-block";
    swatch.style.width = "20px";
    swatch.style.height = "20px";
    swatch.style.backgroundColor = color.hexValue;
    swatch.style.border = "1px solid #ccc";
    swatch.style.marginRight = "10px";
    swatch.style.flexShrink = "0"; // Prevent swatch from shrinking

    // Color Info (Name, Hex, Type)
    const infoDiv = document.createElement("div");
    infoDiv.style.flexGrow = "1"; // Allow text to take remaining space
    infoDiv.style.overflow = "hidden"; // Prevent long text overflow
    infoDiv.style.whiteSpace = "nowrap";
    infoDiv.style.textOverflow = "ellipsis";

    const nameSpan = document.createElement("span");
    nameSpan.textContent = color.name;
    nameSpan.style.fontWeight = "bold";
    nameSpan.style.display = "block"; // Ensure name is on its own line if needed

    const detailsSpan = document.createElement("span");
    // Format the type to have first letter capitalized and rest lowercase
    const formattedType = color.type
      ? color.type.toLowerCase().charAt(0).toUpperCase() +
        color.type.toLowerCase().slice(1)
      : "N/A";
    detailsSpan.textContent = `${color.hexValue} (${formattedType})`;
    detailsSpan.style.fontSize = "0.85em";
    detailsSpan.style.color = "#6c757d"; // Muted color for details
    detailsSpan.style.display = "block";

    infoDiv.appendChild(nameSpan);
    infoDiv.appendChild(detailsSpan);

    colorItem.appendChild(swatch);
    colorItem.appendChild(infoDiv);

    if (!selectedItem && sameColor(color.hexValue, options.selected)) {
      markSelected(colorItem, detailsSpan, swatch);
      selectedItem = colorItem;
    }

    colorItem.addEventListener("click", (e) => {
      e.preventDefault(); // Prevent default anchor action
      e.stopPropagation();
      callback(color.hexValue);
      if (document.body.contains(palette)) {
        document.body.removeChild(palette);
      }
    });
    palette.appendChild(colorItem);
  });

  if (options.allowTransparent) {
    // A "Transparent" entry (checkerboard swatch) for backgrounds that should
    // let what's behind them show through. Hands back TRANSPARENT_COLOR, valid
    // as both a CSS color and a qrcode light color.
    const transparentLink = document.createElement("a");
    transparentLink.href = "#";
    transparentLink.className =
      "list-group-item list-group-item-action d-flex align-items-center";
    transparentLink.style.cursor = "pointer";

    const swatch = document.createElement("span");
    swatch.style.display = "inline-block";
    swatch.style.width = "20px";
    swatch.style.height = "20px";
    swatch.style.marginRight = "10px";
    swatch.style.flexShrink = "0";
    swatch.style.border = "1px solid #ccc";
    swatch.style.backgroundImage =
      "linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)";
    swatch.style.backgroundSize = "10px 10px";
    swatch.style.backgroundPosition = "0 0, 0 5px, 5px -5px, -5px 0";

    const label = document.createElement("span");
    label.textContent = gettext("Transparent");
    label.style.fontWeight = "bold";

    transparentLink.appendChild(swatch);
    transparentLink.appendChild(label);

    if (!selectedItem && isTransparentColor(options.selected)) {
      // No details line on this entry, so only the swatch border needs easing.
      markSelected(transparentLink, label, swatch);
      label.style.color = "";
      selectedItem = transparentLink;
    }

    transparentLink.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      callback(TRANSPARENT_COLOR);
      if (document.body.contains(palette)) {
        document.body.removeChild(palette);
      }
    });
    palette.appendChild(transparentLink);
  }

  if (options.allowRemove) {
    // Add a "Remove Color" option
    const removeLink = document.createElement("a");
    removeLink.href = "#";
    removeLink.className =
      "list-group-item list-group-item-action list-group-item-danger d-flex align-items-center";
    removeLink.style.cursor = "pointer";

    const removeIcon = document.createElement("i");
    removeIcon.className = "material-symbols-outlined me-2";
    removeIcon.textContent = "delete_forever";

    const removeText = document.createElement("span");
    removeText.textContent = gettext("Remove Color");

    removeLink.appendChild(removeIcon);
    removeLink.appendChild(removeText);

    removeLink.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      callback(null);
      if (document.body.contains(palette)) {
        document.body.removeChild(palette);
      }
    });
    palette.appendChild(removeLink);
  }

  // Positioning logic (simplified, adjust as needed)
  const rect = button.getBoundingClientRect();

  // Check if we're positioning to the right (custom positioning)
  if (rect.width === 0 && rect.left > window.innerWidth / 2) {
    // Position to the right side
    palette.style.top = rect.top + "px";
    palette.style.left = rect.left + "px";
  } else {
    // Default positioning (below button)
    palette.style.top = rect.bottom + 5 + "px";
    palette.style.left = rect.left + "px";
  }

  document.body.appendChild(palette);

  // Adjust positioning if overflowing viewport
  const paletteRect = palette.getBoundingClientRect();
  if (paletteRect.right > window.innerWidth) {
    palette.style.left = window.innerWidth - paletteRect.width - 10 + "px";
  }
  if (paletteRect.left < 0) {
    palette.style.left = "10px";
  }

  // Adjust top if overflowing viewport
  if (paletteRect.bottom > window.innerHeight) {
    palette.style.top = window.innerHeight - paletteRect.height - 10 + "px";
  }
  if (paletteRect.top < 0) {
    palette.style.top = "10px";
  }

  // An organisation's palette runs to dozens of colours in a list that scrolls,
  // so highlighting the current one is only half the job -- it has to be on
  // screen when the palette opens.
  selectedItem?.scrollIntoView({ block: "nearest" });

  // Remove palette when clicking outside
  const removePalette = (e) => {
    if (!palette.contains(e.target) && e.target !== button) {
      if (document.body.contains(palette)) {
        document.body.removeChild(palette);
      }
      document.removeEventListener("click", removePalette, true); // Use capture phase
    }
  };

  // Use setTimeout to add listener after current event cycle
  setTimeout(() => {
    document.addEventListener("click", removePalette, true); // Use capture phase
  }, 0);
}
