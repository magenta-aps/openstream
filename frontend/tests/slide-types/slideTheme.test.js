import { readFileSync } from "node:fs";

import { globSync } from "glob";
import { compile } from "sass-embedded";

import { beforeEach, describe, expect, it } from "vitest";

import {
  THEMES,
  TEXT_SIZES,
  DEFAULT_THEME,
  applyTheme,
  applyTextColor,
  applyTextSize,
  isKnownTheme,
  textSizeScale,
  themeInk,
} from "../../src/assets/slide-types/shared/slideTheme.js";
import { NewstickerSlideType } from "../../src/assets/pages/content-engine/modules/slideTypes/types/newstickerSlideType.js";
import * as specs from "../../src/assets/slide-types/shared/paramSpecs.js";

// The theme system has one list of themes and one list of size steps, but they
// have to exist in two languages: the SCSS that paints them and the JS that
// offers them in the form and applies them to the iframe. These tests are what
// stops the two halves drifting — the failure mode otherwise is a theme that a
// user can pick and that renders as nothing at all.
//
// The checks below read the *compiled* stylesheet rather than its source. Half
// the themes are built by accent-theme() rather than written out as literal
// map blocks, so the roles a theme declares only exist after Sass has run —
// and the compiled output is what the browser sees anyway.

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
