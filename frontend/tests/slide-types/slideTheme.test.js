import { readFileSync } from "node:fs";

import { globSync } from "glob";
import { compile } from "sass-embedded";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  THEMES,
  TEXT_SIZES,
  DEFAULT_THEME,
  THEME_PENDING_ATTRIBUTE,
  applyTheme,
  applyTextColor,
  applyTextSize,
  isKnownTheme,
  textSizeScale,
  themeInk,
} from "../../src/assets/slide-types/shared/slideTheme.js";
import { NewstickerSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/newstickerSlideType.js";
import {
  extractAppearanceConfig,
  populateAppearanceControls,
} from "../../src/assets/pages/content-engine/modules/slideTypes/types/appearanceControls.js";
import * as specs from "../../src/assets/slide-types/shared/paramSpecs.js";

// The theme system has one list of themes and one list of size steps, but they
// have to exist in two languages: the SCSS that paints them and the JS that
// offers them in the form and applies them to the iframe. These tests are what
// stops the two halves drifting — the failure mode otherwise is a theme that a
// user can pick and that renders as nothing at all.
//
// The checks below read the *compiled* stylesheet rather than its source: the
// compiled output is what the browser resolves, and one of these — the order
// the fallback and the themes are emitted in — is a property only the output
// has.

// Paths are resolved against the working directory (frontend/, where vitest
// runs) rather than import.meta.url, which is not a file URL under jsdom.
const THEME_STYLESHEET = "src/assets/slide-types/shared/_slideTheme.scss";

const scss = readFileSync(THEME_STYLESHEET, "utf8");
const css = compile(THEME_STYLESHEET, { style: "compressed" }).css.toString();

/** The `--st-*` names a CSS rule body declares. */
const tokensIn = (body) =>
  [...body.matchAll(/(--st-[\w-]+)\s*:/g)].map((match) => match[1]);

/** Every `[data-slide-theme=x]` block in the compiled sheet, name -> tokens. */
const themeBlocks = new Map(
  [...css.matchAll(/\[data-slide-theme=([\w"-]+)\]\{([^}]*)\}/g)].map(
    (match) => [match[1].replace(/"/g, ""), tokensIn(match[2])],
  ),
);

/** Everything the fallback `:root` block declares. */
const rootTokens = [...css.matchAll(/(?:^|})\s*:root\{([^}]*)\}/g)].flatMap(
  (match) => tokensIn(match[1]),
);

describe("the theme lists in SCSS and JS agree", () => {
  it("ships CSS for every theme the form offers", () => {
    expect([...themeBlocks.keys()].sort()).toEqual(
      THEMES.map((theme) => theme.id).sort(),
    );
  });

  it("ships a scale for every text-size step the form offers", () => {
    // $text-sizes is never emitted as CSS — applyTheme() reads it from the JS
    // side and writes --st-scale — so this one has to come from the source.
    const start = scss.indexOf("$text-sizes: (");
    expect(start, "$text-sizes not found").toBeGreaterThan(-1);
    const body = scss.slice(start, scss.indexOf(");", start));

    expect(
      [...body.matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1]).sort(),
    ).toEqual(TEXT_SIZES.map((size) => size.id).sort());
  });

  it("uses the same scale value on both sides", () => {
    for (const { id, scale } of TEXT_SIZES) {
      const declared = scss.match(new RegExp(`\\n  ${id}: ([\\d.]+),`));
      expect(declared, `no $text-sizes entry for "${id}"`).not.toBeNull();
      expect(Number(declared[1])).toBe(scale);
    }
  });

  it("emits every role in every theme", () => {
    // A theme that skips a role would leave that part of a slide painted in
    // the fallback's colour — a navy header on a red theme, and no error.
    const [first, ...rest] = [...themeBlocks.entries()];

    for (const [name, tokens] of rest) {
      expect(tokens.slice().sort(), `the "${name}" theme`).toEqual(
        first[1].slice().sort(),
      );
    }
  });

  it("sizes everything in px", () => {
    // A slide is a canvas with exact pixel dimensions, scaled as a whole by a
    // transform. A length that resolves against anything else — rem against
    // the iframe's root font size, em against an inherited one — puts an
    // element out of step with the rest of the slide. It happens to render
    // correctly today only because html-container.hbs pins the root to 16px.
    const relative = [];
    for (const file of globSync("src/assets/slide-types/**/*.scss")) {
      for (const match of readFileSync(file, "utf8").matchAll(
        /([\d.]+r?em)\b/g,
      )) {
        relative.push(`${match[1]} (${file})`);
      }
    }

    expect(relative).toEqual([]);
  });

  it("defines every token the slide stylesheets read", () => {
    // A var(--st-typo) resolves to nothing and the declaration is dropped, so a
    // mistyped token name is invisible until someone looks at a display. This
    // is the check that would otherwise need a browser.
    const defined = new Set([...rootTokens, ...themeBlocks.values()].flat());

    const undefinedTokens = [];
    for (const file of globSync("src/assets/slide-types/**/*.scss")) {
      for (const match of readFileSync(file, "utf8").matchAll(
        /var\((--st-[\w-]+)\)/g,
      )) {
        if (!defined.has(match[1]))
          undefinedTokens.push(`${match[1]} (${file})`);
      }
    }

    expect(undefinedTokens).toEqual([]);
  });
});

// The role names now exist in three languages: the SCSS that paints them, the
// JS that offers them, and the Python that validates an organisation's own
// theme against them. Two of those were already kept together by the checks
// above; this adds the third, because a role the backend rejects but the form
// asks for is a theme that cannot be saved, and a role the backend accepts but
// no stylesheet reads is a colour that silently does nothing.
// The rule that makes the role vocabulary usable: a role is either a surface
// something is painted on, or an ink written onto a surface — never both.
//
// `accent` used to be both. A slide coloured its emphasised text with it (the
// booking list's times, a price) while another painted it as a badge and wrote
// `accent-text` on top. That asks one colour to be readable *on* the surface and
// readable *underneath* its own foreground at the same time, and no colour
// reliably is: across the shipped themes the accent was unreadable as text in
// two of them and unreadable as a fill in two others, never the same two. It is
// a surface now, and `text-accent` is the ink.
//
// This matters most for organisation themes, where the person choosing the
// colours is an administrator picking a brand colour, not someone who has read
// _slideTheme.scss. The theme form tells them what each colour has to contrast
// with, and that advice is only true while this property holds.
describe("no colour role is both a surface and an ink", () => {
  const usage = { ink: new Map(), fill: new Map() };

  for (const file of globSync("src/assets/slide-types/**/*.scss")) {
    // The stylesheet that defines the roles necessarily mentions them all.
    if (file.endsWith("_slideTheme.scss")) continue;

    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(
      /([a-z-]+)\s*:\s*([^;{}]*var\(--st-[^;{}]*)/g,
    )) {
      const property = match[1];

      // Scrollbar chrome is not slide content: the thumb borrows a mid-tone to
      // sit against its track, and on a display there is no pointer to drag it
      // with. Judging it by the same rule as a headline would say nothing.
      const before = source.slice(0, match.index);
      if (/scrollbar[^{}]*\{[^{}]*$/.test(before)) continue;

      for (const token of match[2].matchAll(/var\(--st-([\w-]+)\)/g)) {
        const role = token[1];
        // The type ramp and the font tokens are neither.
        if (/^(fs-|scale$|font)/.test(role)) continue;

        const kind =
          property === "color"
            ? "ink"
            : property.startsWith("background")
              ? "fill"
              : null;
        if (!kind) continue;

        const where = `${file}: ${property}`;
        usage[kind].set(role, [...(usage[kind].get(role) ?? []), where]);
      }
    }
  }

  it("classifies every role that a slide actually paints", () => {
    // A guard on the guard: if the scan matched nothing, the check below would
    // pass by finding no conflicts in an empty set.
    expect([...usage.ink.keys()].length).toBeGreaterThan(4);
    expect([...usage.fill.keys()].length).toBeGreaterThan(4);
  });

  it("never uses one role as both", () => {
    const both = [...usage.ink.keys()]
      .filter((role) => usage.fill.has(role))
      .map(
        (role) =>
          `--st-${role} is ink in [${usage.ink.get(role).join(", ")}] ` +
          `and fill in [${usage.fill.get(role).join(", ")}]`,
      );

    expect(both).toEqual([]);
  });

  it("keeps the pairs the theme form promises an administrator", () => {
    // These are exactly what the hints under each colour in the theme editor
    // say, so a change here has to be a change there.
    expect([...usage.fill.keys()].sort()).toContain("accent");
    expect([...usage.ink.keys()].sort()).toContain("accent-text");
    expect([...usage.ink.keys()].sort()).toContain("text-accent");
    expect([...usage.ink.keys()].sort()).toContain("text-alt");
    expect([...usage.fill.keys()]).not.toContain("text-accent");
    expect([...usage.fill.keys()]).not.toContain("text-alt");
  });
});

describe("the role lists in SCSS and Python agree", () => {
  const models = readFileSync("../backend/openstream/app/models.py", "utf8");

  /** The tuple assigned to `name` in models.py, as a list of strings. */
  const pythonTuple = (name) => {
    const body = models.match(new RegExp(`${name} = \\(([^)]*)\\)`))[1];
    return [...body.matchAll(/"([\w-]+)"/g)].map((match) => match[1]);
  };

  /** The roles of the first theme in the compiled stylesheet. */
  const scssRoles = [...themeBlocks.values()][0].map((token) =>
    token.replace("--st-", ""),
  );

  it("asks for every colour role a theme fills, except the derived one", () => {
    // `ink` is not among them on purpose: it is pure black or white derived
    // from `surface`, and letting an administrator choose it is what would
    // break the contrast check further down.
    expect(pythonTuple("THEME_COLOR_ROLES").sort()).toEqual(
      scssRoles.filter((role) => role !== "ink").sort(),
    );
  });

  it("offers a font for exactly the roles the stylesheet gives one to", () => {
    const fontTokens = rootTokens
      .filter((token) => token.startsWith("--st-font-"))
      .map((token) => token.replace("--st-font-", ""));

    expect(pythonTuple("THEME_FONT_ROLES").sort()).toEqual(fontTokens.sort());
  });

  it("gives a font only to roles that are also colour roles", () => {
    // A font role names a kind of text, and every kind of text a slide paints
    // is already a colour role — a font for something with no colour would have
    // nothing to attach to in any stylesheet.
    for (const role of pythonTuple("THEME_FONT_ROLES")) {
      expect(scssRoles).toContain(role);
    }
  });
});

describe("the compiled stylesheet", () => {
  // `:root` and `[data-slide-theme="..."]` both have specificity (0,1,0), so
  // the cascade is settled by source order alone. When the fallback :root block
  // was emitted *after* the theme blocks, every slide painted the fallback
  // theme no matter what applyTheme() set — the theme select worked, wrote the
  // right attribute, and changed nothing on screen. Nothing else here catches
  // that: the tokens are all defined, the names all match, and only a browser
  // resolving the cascade shows it.

  it("declares the fallback roles before any theme overrides them", () => {
    const lastFallback = css.lastIndexOf(":root");
    const firstTheme = css.indexOf("[data-slide-theme");

    expect(firstTheme, "no theme blocks were emitted").toBeGreaterThan(-1);
    expect(lastFallback).toBeLessThan(firstTheme);
  });

  it("emits the themes in the order the form offers them", () => {
    const emitted = [...themeBlocks.keys()];
    expect(emitted).toEqual(THEMES.map((theme) => theme.id));
  });

  it("gives every theme an ink that contrasts with its surface", () => {
    // The QR code is drawn onto a canvas in this colour. Get it the wrong way
    // round and the code is a dark square on a dark panel — still a valid QR,
    // still unreadable by any camera pointed at the screen.
    const luminance = (hex) => {
      const full =
        hex.length === 4
          ? hex.replace(/[\da-f]/gi, (char) => char + char).slice(1)
          : hex.slice(1);
      const [r, g, b] = [0, 2, 4].map((i) =>
        parseInt(full.slice(i, i + 2), 16),
      );
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    };

    for (const [, name, block] of css.matchAll(
      /\[data-slide-theme=([\w"-]+)\]\{([^}]*)\}/g,
    )) {
      const value = (token) =>
        block.match(new RegExp(`${token}:([^;}]*)`))?.[1].trim();

      const ink = value("--st-ink");
      expect(["#fff", "#000"], `the "${name}" theme`).toContain(ink);

      const surface = value("--st-surface");
      expect(
        luminance(ink) > 0.5,
        `the "${name}" theme paints ${ink} ink on a ${surface} surface`,
      ).toBe(luminance(surface) < 0.5);
    }
  });

  it("gives every theme a background and a text colour that differ", () => {
    // Text the same colour as its own background is invisible to every other
    // check here — the token is defined, the name matches, the theme is
    // emitted — and unreadable on a display.
    for (const [, name, block] of css.matchAll(
      /\[data-slide-theme=([\w"-]+)\]\{([^}]*)\}/g,
    )) {
      const value = (token) =>
        block.match(new RegExp(`${token}:([^;}]*)`))?.[1].trim();

      expect(value("--st-bg"), `the "${name}" theme`).not.toBe(
        value("--st-text"),
      );
    }
  });
});

describe("applyTheme", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("data-slide-theme");
    document.documentElement.style.removeProperty("--st-scale");
  });

  it("sets the attribute the stylesheet keys off, and the scale", () => {
    applyTheme({ theme: "light", textSize: "xl" });

    expect(document.documentElement.getAttribute("data-slide-theme")).toBe(
      "light",
    );
    expect(document.documentElement.style.getPropertyValue("--st-scale")).toBe(
      "1.5",
    );
  });

  it("applies a theme that was one slide type's hardcoded look", () => {
    applyTheme({ theme: "paper" });

    expect(document.documentElement.getAttribute("data-slide-theme")).toBe(
      "paper",
    );
  });

  it("falls back rather than leaving a slide unpainted", () => {
    // A config saved against a theme that has since been removed.
    applyTheme({ theme: "sepia", textSize: "enormous" });

    expect(document.documentElement.getAttribute("data-slide-theme")).toBe(
      DEFAULT_THEME,
    );
    expect(document.documentElement.style.getPropertyValue("--st-scale")).toBe(
      "1",
    );
  });

  it("applies the defaults for a config with no appearance at all", () => {
    applyTheme();

    expect(isKnownTheme(document.documentElement.dataset.slideTheme)).toBe(
      true,
    );
  });
});

describe("textSizeScale", () => {
  // ddf-events draws its QR code onto a canvas, which has to be created at its
  // final pixel size. It reads the step through this rather than --st-scale, so
  // the two have to give the same answer or the bottom band and the code inside
  // it would size to different steps.

  it("gives the same number applyTheme writes into --st-scale", () => {
    for (const { id, scale } of TEXT_SIZES) {
      applyTheme({ theme: DEFAULT_THEME, textSize: id });

      expect(String(textSizeScale(id))).toBe(
        document.documentElement.style.getPropertyValue("--st-scale"),
      );
      expect(textSizeScale(id)).toBe(scale);
    }
  });

  it("falls back to the default step for an unknown one", () => {
    expect(textSizeScale("enormous")).toBe(textSizeScale("md"));
    expect(textSizeScale(undefined)).toBe(textSizeScale("md"));
  });
});

describe("the theme a new slide opens on", () => {
  // The form is not just a preview of the config — extractAppearanceConfig
  // reads it straight back out on save, so whatever the select shows for a new
  // slide is what gets stored. A fallback read from a module-level constant
  // rather than the slide's own spec therefore does not merely look wrong: it
  // silently overwrites the spec's default the first time anyone saves.
  const themed = Object.entries(specs).filter(
    ([name, spec]) => name !== "appearanceSpec" && spec.theme,
  );

  beforeEach(() => {
    document.body.innerHTML = `<select id="slide-theme"></select>
      <select id="slide-text-size"></select>`;
  });

  it.each(themed)("opens %s on the theme its spec declares", (name, spec) => {
    populateAppearanceControls({}, { spec });

    expect(document.getElementById("slide-theme").value).toBe(
      spec.theme.default,
    );
    expect(document.getElementById("slide-text-size").value).toBe(
      spec.textSize.default,
    );
  });

  it("keeps a saved theme over the spec default", () => {
    populateAppearanceControls(
      { theme: "midnight" },
      { spec: specs.calendarEventsSpec },
    );

    expect(document.getElementById("slide-theme").value).toBe("midnight");
  });

  it("has every slide type hand over its own spec", () => {
    // The check above proves the mechanism; this one proves it is used. A
    // caller that omits the spec gets the shared block's `dark` silently, and
    // only a slide type whose spec overrides the theme would ever notice —
    // which is how ddf-opening-hours went out declaring `light` and opening on
    // `dark`.
    const missing = [];
    for (const file of globSync(
      "src/assets/pages/content-engine/modules/slideTypes/**/*.js",
    )) {
      // The function's own definition, and the wrapper that forwards a spec
      // it was handed, are where the parameter is declared rather than passed.
      if (file.endsWith("appearanceControls.js")) continue;

      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/populateAppearanceControls\(/g)) {
        const call = source.slice(match.index, match.index + 200);
        if (!call.includes("spec")) missing.push(`${file}:${match.index}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it("falls back to the shared block for a caller that passes no spec", () => {
    populateAppearanceControls({});

    expect(document.getElementById("slide-theme").value).toBe(
      specs.appearanceSpec.theme.default,
    );
  });
});

// A native <option> cannot render a colour, so the visible theme control is a
// dropdown that lists every theme beside its own swatch. The <select> stays the
// value — these check that the two halves agree, in both directions.
describe("the theme dropdown shows each theme's colours", () => {
  const menuItems = () => [
    ...document.querySelectorAll("#slide-theme-menu .dropdown-item"),
  ];

  beforeEach(() => {
    document.body.innerHTML = `<select id="slide-theme"></select>
      <button id="slide-theme-toggle"></button>
      <ul id="slide-theme-menu"></ul>
      <select id="slide-text-size"></select>`;

    populateAppearanceControls({ theme: "midnight" });
  });

  // THEMES keeps meaning "the themes this build ships": an organisation's own
  // are merged in by the picker, not pushed into that list, because the
  // built-ins are matched against the compiled stylesheet above and a database
  // row has no business in that comparison. With no organisation themes loaded
  // — which is this fixture — the two are the same list.
  it("offers exactly the built-in themes when the organisation has none", () => {
    expect(menuItems().map((item) => item.dataset.themeId)).toEqual(
      THEMES.map((theme) => theme.id),
    );
  });

  // The swatch reads its colours from CSS through `data-slide-theme`, so this
  // attribute is the whole mechanism: without it every row would paint the
  // fallback theme and all thirteen would look identical.
  it("tags each swatch with its own theme, and never a colour value", () => {
    for (const item of menuItems()) {
      const swatch = item.querySelector(".theme-swatch");

      expect(swatch.dataset.slideTheme).toBe(item.dataset.themeId);
      expect(swatch.children).toHaveLength(6);
      for (const chip of swatch.children) {
        expect(chip.style.backgroundImage).toMatch(
          /^linear-gradient\(var\(--st-[\w-]+\), var\(--st-[\w-]+\)\)$/,
        );
      }
    }
  });

  it("opens showing the theme the select holds", () => {
    const toggle = document.getElementById("slide-theme-toggle");

    expect(toggle.querySelector(".theme-swatch").dataset.slideTheme).toBe(
      "midnight",
    );
    expect(
      menuItems().filter((item) => item.classList.contains("active")),
    ).toHaveLength(1);
  });

  // The dropdown is only a skin: picking a theme has to land in the select,
  // because that is the field extractAppearanceConfig saves.
  it("writes a picked theme back to the select", () => {
    menuItems()
      .find((item) => item.dataset.themeId === "sunset")
      .click();

    expect(document.getElementById("slide-theme").value).toBe("sunset");
    expect(extractAppearanceConfig().theme).toBe("sunset");
    expect(
      document
        .getElementById("slide-theme-toggle")
        .querySelector(".theme-swatch").dataset.slideTheme,
    ).toBe("sunset");
  });
});

// A theme from the database is the one case the compiled stylesheet cannot
// answer, so it costs a request. These pin the two things that keeps from
// showing: a slide on a built-in theme must not wait for anything, and a slide
// on a custom one must not paint the fallback colours first and then jump.
describe("applyTheme with an organisation theme", () => {
  const THEME = {
    id: 7,
    name: "Brand",
    colors: { bg: "#101010", text: "#ffffff" },
    fonts: {},
  };

  beforeEach(() => {
    document.documentElement.removeAttribute("data-slide-theme");
    document.documentElement.removeAttribute(THEME_PENDING_ATTRIBUTE);
    document.documentElement.removeAttribute("style");
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock("../../src/assets/slide-types/shared/orgThemeSource.js");
    vi.resetModules();
  });

  async function withFetchedTheme(record) {
    vi.doMock("../../src/assets/slide-types/shared/orgThemeSource.js", () => ({
      fetchOrgTheme: async () => record,
      fetchOrgThemes: async () => ({
        mode: "additive",
        defaultThemeId: null,
        themes: record ? [record] : [],
      }),
      resetOrgThemes: () => {},
    }));

    return import("../../src/assets/slide-types/shared/slideTheme.js");
  }

  it("returns nothing at all for a built-in theme", async () => {
    // Not a resolved promise — nothing to await, so nothing that could delay a
    // slide that has all its colours compiled in already.
    const { applyTheme: apply } = await withFetchedTheme(THEME);

    expect(apply({ theme: "dark" })).toBeUndefined();
    expect(document.documentElement.hasAttribute(THEME_PENDING_ATTRIBUTE)).toBe(
      false,
    );
  });

  it("marks the document while the theme is in flight, and clears it after", async () => {
    const { applyTheme: apply } = await withFetchedTheme(THEME);

    const pending = apply({ theme: "org-7" });

    expect(document.documentElement.getAttribute("data-slide-theme")).toBe(
      "org-7",
    );
    expect(document.documentElement.hasAttribute(THEME_PENDING_ATTRIBUTE)).toBe(
      true,
    );

    await pending;

    expect(document.documentElement.hasAttribute(THEME_PENDING_ATTRIBUTE)).toBe(
      false,
    );
    expect(document.documentElement.style.getPropertyValue("--st-bg")).toBe(
      "#101010",
    );
  });

  it("stops waiting even when the theme cannot be fetched", async () => {
    // The slide then paints on the :root fallback, which is a working slide.
    // Leaving the document hidden would not be.
    const { applyTheme: apply } = await withFetchedTheme(null);

    await apply({ theme: "org-7" });

    expect(document.documentElement.hasAttribute(THEME_PENDING_ATTRIBUTE)).toBe(
      false,
    );
  });

  it("still applies the text size for a custom theme", async () => {
    const { applyTheme: apply } = await withFetchedTheme(THEME);

    await apply({ theme: "org-7", textSize: "xl" });

    expect(document.documentElement.style.getPropertyValue("--st-scale")).toBe(
      "1.5",
    );
  });
});

// An organisation's own themes reach the picker through the same dropdown as
// the built-ins, and the built-ins can be turned off entirely. What must not
// change is how a row is drawn: the swatch resolves its colours through
// `data-slide-theme` and a var(), so a custom theme needs no second code path
// and no colour value enters the picker's JavaScript.
describe("the theme picker with organisation themes", () => {
  const ORG_THEMES = [
    { id: 3, name: "Brand Light", position: 1, colors: {}, fonts: {} },
    { id: 5, name: "Brand Dark", position: 2, colors: {}, fonts: {} },
  ];

  const menuItems = () => [
    ...document.querySelectorAll("#slide-theme-menu .dropdown-item"),
  ];

  /** Load the form controls against a stubbed organisation-themes cache. */
  async function withOrgThemes({ themes, mode }) {
    vi.resetModules();
    vi.doMock(
      "../../src/assets/pages/content-engine/modules/utils/orgThemes.js",
      () => ({
        getOrgThemes: () => themes,
        isOrgThemesOnly: () => mode === "only" && themes.length > 0,
        resolveTheme: (value) => value,
        initializeOrgThemes: async () => {},
      }),
    );

    document.body.innerHTML = `<select id="slide-theme"></select>
      <button id="slide-theme-toggle"></button>
      <ul id="slide-theme-menu"></ul>
      <select id="slide-text-size"></select>`;

    return import(
      "../../src/assets/pages/content-engine/modules/slideTypes/types/appearanceControls.js"
    );
  }

  afterEach(() => {
    vi.doUnmock(
      "../../src/assets/pages/content-engine/modules/utils/orgThemes.js",
    );
    vi.resetModules();
  });

  it("lists the built-ins and then the organisation's, in additive mode", async () => {
    const controls = await withOrgThemes({
      themes: ORG_THEMES,
      mode: "additive",
    });
    controls.populateAppearanceControls({ theme: "dark" });

    expect(menuItems().map((item) => item.dataset.themeId)).toEqual([
      ...THEMES.map((theme) => theme.id),
      "org-3",
      "org-5",
    ]);
  });

  it("lists only the organisation's when it has turned the built-ins off", async () => {
    const controls = await withOrgThemes({ themes: ORG_THEMES, mode: "only" });
    controls.populateAppearanceControls({ theme: "dark" });

    expect(menuItems().map((item) => item.dataset.themeId)).toEqual([
      "org-3",
      "org-5",
    ]);
  });

  it("keeps the built-ins when only-mode is set but no themes exist", async () => {
    // Otherwise the picker would be empty, which is worse than showing themes
    // the organisation has said it does not want.
    const controls = await withOrgThemes({ themes: [], mode: "only" });
    controls.populateAppearanceControls({ theme: "dark" });

    expect(menuItems()).toHaveLength(THEMES.length);
  });

  it("shows the organisation's own name for its themes", async () => {
    // The organisation named it, so there is nothing to translate.
    const controls = await withOrgThemes({ themes: ORG_THEMES, mode: "only" });
    controls.populateAppearanceControls({});

    expect(menuItems()[0].textContent).toContain("Brand Light");
  });

  it("draws a custom theme's swatch the same way, with no colour value in it", async () => {
    const controls = await withOrgThemes({ themes: ORG_THEMES, mode: "only" });
    controls.populateAppearanceControls({});

    for (const item of menuItems()) {
      const swatch = item.querySelector(".theme-swatch");

      expect(swatch.dataset.slideTheme).toBe(item.dataset.themeId);
      expect(swatch.children).toHaveLength(6);
      for (const chip of swatch.children) {
        expect(chip.style.backgroundImage).toMatch(
          /^linear-gradient\(var\(--st-[\w-]+\), var\(--st-[\w-]+\)\)$/,
        );
      }
    }
  });

  it("saves a picked organisation theme as its prefixed id", async () => {
    const controls = await withOrgThemes({
      themes: ORG_THEMES,
      mode: "additive",
    });
    controls.populateAppearanceControls({});

    menuItems()
      .find((item) => item.dataset.themeId === "org-5")
      .click();

    expect(controls.extractAppearanceConfig().theme).toBe("org-5");
  });

  it("opens on a theme it can actually offer when the spec default is hidden", async () => {
    // Every spec declares a built-in name. Under only-mode that name is not on
    // the list, and a form showing a value it cannot save would save it anyway
    // — extractAppearanceConfig reads the select back on save.
    const controls = await withOrgThemes({ themes: ORG_THEMES, mode: "only" });
    controls.populateAppearanceControls(
      {},
      { spec: { theme: { default: "dark" } } },
    );

    expect(document.getElementById("slide-theme").value).toBe("org-3");
  });

  it("moves a slide off a theme that no longer exists", async () => {
    // A theme since deleted is not on the list, and the form is what
    // extractAppearanceConfig reads back on save — so leaving it showing a dead
    // id would save the dead id again. It opens on the first theme it can
    // actually offer instead.
    const controls = await withOrgThemes({ themes: ORG_THEMES, mode: "only" });
    controls.populateAppearanceControls({ theme: "org-99" });

    expect(document.getElementById("slide-theme").value).toBe("org-3");
    expect(document.getElementById("slide-theme-toggle").textContent).toContain(
      "Brand Light",
    );
  });
});

describe("the widgets that take a colour instead of a theme", () => {
  // The clock and the date are a line of text over the slideshow's own
  // background. They paint no surface, so of a theme's thirteen roles they
  // would use one — which makes a ten-theme select a poor way to set a colour,
  // and the organisation's own palette a better one.

  beforeEach(() => {
    document.documentElement.removeAttribute("data-slide-theme");
    document.documentElement.style.removeProperty("--st-text");
    document.documentElement.style.removeProperty("--st-scale");
  });

  it("paints the token the widget stylesheets read", () => {
    applyTextColor("#A1B2C3");

    expect(document.documentElement.style.getPropertyValue("--st-text")).toBe(
      "#A1B2C3",
    );
  });

  it("leaves the fallback in place for a config with no colour", () => {
    // The colour is a per-slide override of a token the theme layer already
    // defines, so a widget saved before this existed still renders.
    applyTextColor(undefined);

    expect(document.documentElement.style.getPropertyValue("--st-text")).toBe(
      "",
    );
  });

  it("takes a text size without taking a theme", () => {
    applyTextSize({ textSize: "xl" });

    expect(document.documentElement.style.getPropertyValue("--st-scale")).toBe(
      "1.5",
    );
    expect(document.documentElement.hasAttribute("data-slide-theme")).toBe(
      false,
    );
  });

  it("carries a colour but no theme on either spec", () => {
    for (const spec of [specs.clockSpec, specs.dateSpec]) {
      expect(spec.color?.default).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect("theme" in spec).toBe(false);
    }

    // The clock scales its own text to fit, so it takes no size step either.
    expect("textSize" in specs.clockSpec).toBe(false);
    expect("textSize" in specs.dateSpec).toBe(true);
  });
});

describe("themeInk", () => {
  it("falls back when the stylesheet has not resolved", () => {
    // jsdom applies no stylesheet, so --st-ink is empty here — which is also
    // what an iframe sees if its CSS has not arrived yet.
    expect(themeInk()).toBe("#000000");
    expect(themeInk("#ffffff")).toBe("#ffffff");
  });
});

describe("newsticker's lightMode migration", () => {
  // The ticker was themed by a checkbox before the shared theme select. Without
  // this mapping every light ticker already out on a display would come back
  // dark the moment its slide type was loaded.

  it("reads a saved light-mode ticker as the light theme", () => {
    expect(
      NewstickerSlideType.getDefaultConfig({ lightMode: true }).theme,
    ).toBe("light");
  });

  it("accepts the string form older configs may carry", () => {
    expect(
      NewstickerSlideType.getDefaultConfig({ lightMode: "true" }).theme,
    ).toBe("light");
  });

  it("reads a saved dark-mode ticker as the dark theme", () => {
    expect(
      NewstickerSlideType.getDefaultConfig({ lightMode: false }).theme,
    ).toBe("dark");
  });

  it("leaves a config that already has a theme alone", () => {
    expect(
      NewstickerSlideType.getDefaultConfig({ lightMode: true, theme: "dark" })
        .theme,
    ).toBe("dark");
  });
});
