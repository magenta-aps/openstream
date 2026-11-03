/**
 * The wayfinding display's theme (WAYFINDING_SPEC.md §7.7): the neutral
 * built-in colours, used for any role without a custom colour, and the
 * WCAG contrast check for text on the panel background.
 */

export const DEFAULT_THEME_COLORS = {
  primary: "#e00099",
  accent: "#2c285a",
  background: "#ffffff",
  text: "#363839",
};

/** Theme colours with the built-in default for every missing role. */
export function themeColors(colors = {}) {
  return Object.fromEntries(
    Object.entries(DEFAULT_THEME_COLORS).map(([role, fallback]) => [
      role,
      colors?.[role] || fallback,
    ]),
  );
}

function luminance(hex) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map(
    (i) => parseInt(value.slice(i, i + 2), 16) / 255,
  );
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #RRGGBB colours (1 to 21). */
export function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** True when text in `foreground` on `background` meets WCAG AA (4.5:1). */
export const meetsAA = (foreground, background) =>
  contrastRatio(foreground, background) >= 4.5;

/** Black or white, whichever reads better on `background`. */
export function readableOn(background) {
  return contrastRatio("#ffffff", background) >=
    contrastRatio("#000000", background)
    ? "#ffffff"
    : "#000000";
}
