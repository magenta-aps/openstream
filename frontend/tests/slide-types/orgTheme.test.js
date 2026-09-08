import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  FONT_ROLES,
  applyOrgTheme,
  isOrgThemeId,
  orgThemeId,
  orgThemePk,
  resolveThemeValue,
  themeCssText,
  themeTokens,
} from "../../src/assets/slide-types/shared/orgTheme.js";

// An organisation theme is the half of the theme system that is not in the
// build. Everything the built-ins get from compiled CSS it has to get at
// runtime, over the same `--st-*` names — so these tests are mostly about the
// two halves staying interchangeable: the same role names, the same token
// names, and a slide that cannot tell where its colours came from.

const aTheme = (overrides = {}) => ({
  id: 7,
  name: "Brand",
  colors: {
    bg: "#101010",
    surface: "#202020",
    text: "#ffffff",
    "header-bg": "#003366",
    "header-text": "#ffffff",
    accent: "#ffcc00",
    ink: "#fff",
  },
  fonts: {},
  ...overrides,
});

describe("organisation theme ids", () => {
  // `theme` has always been a name ("dark", "frost"), it lives in slideshow
  // JSON that nothing validates server-side, and both kinds travel through one
  // query parameter. The prefix is the whole of what tells them apart.
  it("round-trips a primary key", () => {
    expect(orgThemePk(orgThemeId(7))).toBe(7);
  });

  it("does not mistake a built-in name for one", () => {
    expect(isOrgThemeId("dark")).toBe(false);
    expect(isOrgThemeId("catppuccin-mocha")).toBe(false);
    expect(orgThemePk("dark")).toBeNull();
  });

  it("refuses an id whose key is not a number", () => {
    expect(orgThemePk("org-frost")).toBeNull();
  });
});

describe("turning a theme into custom properties", () => {
  it("names each colour role the way the stylesheet does", () => {
    const tokens = themeTokens(aTheme());

    expect(tokens["--st-bg"]).toBe("#101010");
    expect(tokens["--st-header-text"]).toBe("#ffffff");
    expect(tokens["--st-ink"]).toBe("#fff");
  });

  it("emits a font token only for the roles that name a font", () => {
    // A role left blank must keep resolving to `var(--st-font)` from the
    // stylesheet, so that it follows the theme's default font without this
    // having to repeat it — and so that changing the default changes it.
    const tokens = themeTokens(
      aTheme({
        fonts: {
          default: {
            name: "Brand Regular",
            font_url: "https://x.test/r.woff2",
          },
          "header-text": {
            name: "Brand Bold",
            font_url: "https://x.test/b.woff2",
          },
        },
      }),
    );

    expect(tokens["--st-font"]).toContain("'Brand Regular'");
    expect(tokens["--st-font-header-text"]).toContain("'Brand Bold'");
    for (const role of FONT_ROLES.filter((r) => r !== "header-text")) {
      expect(tokens).not.toHaveProperty(`--st-font-${role}`);
    }
  });

  it("gives every family somewhere to fall back to", () => {
    const tokens = themeTokens(
      aTheme({
        fonts: {
          default: { name: "Brand", font_url: "https://x.test/b.woff2" },
        },
      }),
      "Figtree Variable, sans-serif",
    );

    expect(tokens["--st-font"]).toBe("'Brand', Figtree Variable, sans-serif");
  });

  it("survives a theme with nothing in it", () => {
    expect(themeTokens(undefined)).toEqual({});
  });
});

describe("the stylesheet block", () => {
  // This is what lets the editor's theme picker treat both kinds of theme
  // alike: its swatches carry `data-slide-theme` and read var(--st-…), so a
  // block of this shape means no special case anywhere downstream.
  it("is keyed on data-slide-theme, like the built-in blocks", () => {
    const css = themeCssText(aTheme());

    expect(css.startsWith('[data-slide-theme="org-7"]{')).toBe(true);
    expect(css).toContain("--st-bg: #101010;");
  });
});

describe("applying a theme to a document", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("style");
    document.getElementById("org-theme-fonts")?.remove();
  });

  it("writes the roles as inline properties, which outrank every block", () => {
    // Inline, because applyTheme has already set data-slide-theme to an id no
    // compiled block matches — so without this the slide would paint in the
    // :root fallback.
    applyOrgTheme(aTheme());

    const root = document.documentElement;
    expect(root.style.getPropertyValue("--st-bg")).toBe("#101010");
    expect(root.style.getPropertyValue("--st-accent")).toBe("#ffcc00");
  });

  it("injects a @font-face for each font the theme names, once", () => {
    applyOrgTheme(
      aTheme({
        fonts: {
          default: { name: "Brand", font_url: "https://x.test/b.woff2" },
          // The same font in two roles must not produce two rules.
          text: { name: "Brand", font_url: "https://x.test/b.woff2" },
          "header-text": {
            name: "Brand Bold",
            font_url: "https://x.test/h.woff2",
          },
        },
      }),
    );

    const sheet = document.getElementById("org-theme-fonts");
    expect(sheet).not.toBeNull();
    expect(sheet.sheet.cssRules).toHaveLength(2);
  });

  it("keeps its fonts in a different stylesheet from the editor's", () => {
    // Both can be present in one document, and each rewrites the whole of its
    // own sheet when it refreshes — so they must not share an element.
    applyOrgTheme(
      aTheme({
        fonts: {
          default: { name: "Brand", font_url: "https://x.test/b.woff2" },
        },
      }),
    );

    expect(document.getElementById("org-theme-fonts")).not.toBeNull();
    expect(document.getElementById("custom-fonts-stylesheet")).toBeNull();
  });

  it("does nothing at all when there is no theme", () => {
    applyOrgTheme(null);

    expect(document.documentElement.getAttribute("style")).toBeNull();
  });
});

describe("resolving a saved theme against the organisation's policy", () => {
  const themes = [
    { id: 3, position: 2 },
    { id: 5, position: 1 },
  ];

  it("leaves a built-in alone while the built-ins are on offer", () => {
    expect(resolveThemeValue("dark", { mode: "additive", themes })).toBe(
      "dark",
    );
  });

  it("redirects a built-in to the default once they are turned off", () => {
    // Turning the mode on is a statement that the built-in palettes are not
    // this organisation's. Leaving existing slides on them would make it a
    // statement about new slides only.
    expect(
      resolveThemeValue("dark", {
        mode: "only",
        defaultThemeId: 3,
        themes,
      }),
    ).toBe("org-3");
  });

  it("falls back to the first theme by position with no default set", () => {
    expect(resolveThemeValue("dark", { mode: "only", themes })).toBe("org-5");
  });

  it("keeps the built-in when the organisation has no themes at all", () => {
    // An empty settings page must never blank a screen.
    expect(resolveThemeValue("dark", { mode: "only", themes: [] })).toBe(
      "dark",
    );
  });

  it("keeps an organisation theme that still exists", () => {
    expect(resolveThemeValue("org-5", { mode: "additive", themes })).toBe(
      "org-5",
    );
  });

  it("redirects an organisation theme that has been deleted", () => {
    expect(
      resolveThemeValue("org-99", { mode: "only", defaultThemeId: 3, themes }),
    ).toBe("org-3");
  });

  it("returns a deleted theme untouched in additive mode, for applyTheme to reject", () => {
    // The fallback-to-built-in decision lives in applyTheme and is not
    // duplicated here.
    expect(resolveThemeValue("org-99", { mode: "additive", themes })).toBe(
      "org-99",
    );
  });
});

describe("fetching the organisation's themes", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  const load = async () => {
    const module = await import(
      "../../src/assets/slide-types/shared/orgThemeSource.js"
    );
    module.resetOrgThemes();
    return module;
  };

  it("asks by display website in preference to organisation", async () => {
    // On a player both may be present, and the screen id is the one the API key
    // is actually checked against.
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        mode: "additive",
        default_theme_id: null,
        themes: [],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { fetchOrgThemes } = await load();
    await fetchOrgThemes({
      baseUrl: "http://backend.test",
      organisationId: "magenta",
      displayWebsiteId: "42",
      apiKey: "key-1",
    });

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toContain("displayWebsiteId=42");
    expect(url).not.toContain("organisation_id");
    expect(options.headers["X-API-KEY"]).toBe("key-1");
  });

  it("makes no request when nothing identifies the organisation", async () => {
    // A slide-type page is served without an organisation, so this is the
    // ordinary case for a slide on a built-in theme.
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { fetchOrgThemes } = await load();
    const result = await fetchOrgThemes({ baseUrl: "http://backend.test" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.themes).toEqual([]);
  });

  it("shares one request between concurrent callers", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        mode: "additive",
        default_theme_id: null,
        themes: [],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { fetchOrgThemes } = await load();
    const options = {
      baseUrl: "http://backend.test",
      organisationId: "magenta",
    };
    await Promise.all([fetchOrgThemes(options), fetchOrgThemes(options)]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to no themes when the request fails", async () => {
    // A screen whose network hiccups must keep rendering on the built-in theme,
    // not stop rendering.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { fetchOrgThemes } = await load();
    const result = await fetchOrgThemes({
      baseUrl: "http://backend.test",
      organisationId: "magenta",
    });

    expect(result).toEqual({
      mode: "additive",
      defaultThemeId: null,
      themes: [],
    });
  });
});
