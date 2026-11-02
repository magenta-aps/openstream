import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SKIP_SEPARATOR,
  comparePositionThenName,
  escapeHTML,
  getCountdownSegments,
  greatestCommonDivisor,
  showToast,
  splitSkipValues,
  splitSkipValuesStrict,
} from "../../src/assets/utils/utils.js";

// The pure helpers out of src/assets/utils/utils.js.
//
// This file doubles as the proof that the unit-test environment works end to
// end: utils.js reads window.location and localStorage at module scope and
// imports bootstrap, minisearch and country-flag-icons, so merely importing it
// exercises jsdom, Vite's module resolution and the npm dependency tree. If
// this file passes, a test can import anything under src/assets/.
//
// The functions here were picked because they are pure and because each one is
// load-bearing somewhere a bug would be quiet rather than loud: escaping feeds
// innerHTML, the skip-value splitters parse persisted slide-type config, and
// the comparator decides playlist order.
//
// autoHyphenate() used to be covered here. It inserted a soft hyphen between
// every character of a name so long names would wrap; wrapping is now the
// .wrap-anywhere CSS rule instead, because the hyphens travelled with any name
// copied out of the UI and broke search when pasted back into a name field.

describe("escapeHTML", () => {
  it("escapes the five characters that break out of markup", () => {
    expect(escapeHTML(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("returns an empty string for null and undefined rather than 'null'", () => {
    // These land in innerHTML, so the nullish case has to be empty text and
    // not the string "null" or "undefined".
    expect(escapeHTML(null)).toBe("");
    expect(escapeHTML(undefined)).toBe("");
  });

  it("coerces non-strings", () => {
    expect(escapeHTML(0)).toBe("0");
    expect(escapeHTML(false)).toBe("false");
  });

  it("neutralises a script tag", () => {
    expect(escapeHTML('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });
});

describe("splitSkipValues", () => {
  it("splits on the explicit separator", () => {
    expect(splitSkipValues(`Hall A${SKIP_SEPARATOR}Hall B`)).toEqual([
      "Hall A",
      "Hall B",
    ]);
  });

  it("still splits legacy double-underscore data", () => {
    // Config saved before SKIP_SEPARATOR existed is still in the database, so
    // dropping this fallback would silently turn one stored value into a list
    // of one wrong value.
    expect(splitSkipValues("Hall A__Hall B")).toEqual(["Hall A", "Hall B"]);
  });

  it("trims and drops empties", () => {
    expect(
      splitSkipValues(`  Hall A  ${SKIP_SEPARATOR}${SKIP_SEPARATOR}`),
    ).toEqual(["Hall A"]);
  });

  it("returns an empty list for no value", () => {
    expect(splitSkipValues("")).toEqual([]);
    expect(splitSkipValues(null)).toEqual([]);
    expect(splitSkipValues(undefined)).toEqual([]);
  });
});

describe("splitSkipValuesStrict", () => {
  it("splits only on the explicit separator", () => {
    expect(splitSkipValuesStrict(`Ali${SKIP_SEPARATOR}Bo`)).toEqual([
      "Ali",
      "Bo",
    ]);
  });

  it("keeps a double underscore inside a single value", () => {
    // This is the whole reason the strict variant exists: an organiser name
    // may legitimately contain "__", and the loose splitter would tear it in
    // two.
    expect(splitSkipValuesStrict("Ali__Bo")).toEqual(["Ali__Bo"]);
  });

  it("returns an empty list for no value", () => {
    expect(splitSkipValuesStrict("")).toEqual([]);
    expect(splitSkipValuesStrict(null)).toEqual([]);
  });
});

describe("greatestCommonDivisor", () => {
  it("reduces the aspect ratios the app uses", () => {
    expect(greatestCommonDivisor(1920, 1080)).toBe(120);
    expect(greatestCommonDivisor(1080, 1920)).toBe(120);
    expect(greatestCommonDivisor(1080, 1440)).toBe(360);
  });

  it("treats zero as the identity rather than dividing by it", () => {
    expect(greatestCommonDivisor(0, 9)).toBe(9);
    expect(greatestCommonDivisor(16, 0)).toBe(16);
    expect(greatestCommonDivisor(0, 0)).toBe(0);
  });

  it("ignores sign", () => {
    expect(greatestCommonDivisor(-1920, 1080)).toBe(120);
    expect(greatestCommonDivisor(-16, -9)).toBe(1);
  });

  it("is 1 for coprime sides", () => {
    expect(greatestCommonDivisor(16, 9)).toBe(1);
  });
});

describe("comparePositionThenName", () => {
  const sorted = (items) =>
    [...items].sort(comparePositionThenName).map((i) => i.name);

  it("orders by position first", () => {
    expect(
      sorted([
        { position: 2, name: "second" },
        { position: 1, name: "first" },
      ]),
    ).toEqual(["first", "second"]);
  });

  it("breaks a tie on name", () => {
    expect(
      sorted([
        { position: 1, name: "Beta" },
        { position: 1, name: "Alpha" },
      ]),
    ).toEqual(["Alpha", "Beta"]);
  });

  it("sorts a missing or non-numeric position last, not first", () => {
    // A row with no position must not jump to the front of a playlist. null
    // and undefined both fail the typeof check and fall back to
    // MAX_SAFE_INTEGER; position 0 is a real position and must not.
    expect(
      sorted([
        { name: "no position" },
        { position: null, name: "null position" },
        { position: 0, name: "zeroth" },
      ]),
    ).toEqual(["zeroth", "no position", "null position"]);
  });

  it("compares names with locale rules, not code points", () => {
    // localeCompare, so accented letters sort with their base letter rather
    // than after "z". By code point "É" (U+00C9) comes after every ASCII
    // letter, so a plain comparison would put "Esbjerg" first.
    //
    // The pair is chosen to sort the same in every locale: localeCompare uses
    // the runner's default locale, and Danish-only letters do not ("Aa" is "Å"
    // in da-DK and sorts last, so an "Aarhus"/"Ærø" pair fails on a machine
    // with LANG=da_DK.UTF-8).
    expect(
      sorted([
        { position: 1, name: "Esbjerg" },
        { position: 1, name: "Émilie" },
      ]),
    ).toEqual(["Émilie", "Esbjerg"]);
  });
});

describe("getCountdownSegments", () => {
  // 1 day, 1 hour, 1 minute and 1 second.
  const remaining = ((24 + 1) * 60 + 1) * 60 * 1000 + 1000;

  afterEach(() => {
    document.documentElement.lang = "";
  });

  it("labels the units in the language it is given, not the page's", () => {
    document.documentElement.lang = "en";

    expect(
      getCountdownSegments(remaining, "da").map((segment) => segment.label),
    ).toEqual(["dag", "time", "minut", "sekund"]);
  });

  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  /** Segments as "value label" strings, read in English. */
  function read(remainingMs) {
    return getCountdownSegments(remainingMs, "en").map(
      (segment) => `${segment.value} ${segment.label}`,
    );
  }

  it("leaves out days once less than a day remains", () => {
    expect(read(DAY - SECOND)).toEqual([
      "23 hours",
      "59 minutes",
      "59 seconds",
    ]);
  });

  it("shows days, unpadded, from a full day up", () => {
    expect(read(DAY)).toEqual([
      "1 day",
      "00 hours",
      "00 minutes",
      "00 seconds",
    ]);
    expect(read(12 * DAY + 3 * HOUR)).toEqual([
      "12 days",
      "03 hours",
      "00 minutes",
      "00 seconds",
    ]);
    expect(read(400 * DAY)[0]).toBe("400 days");
  });

  it("pads hours, minutes and seconds to two digits", () => {
    expect(read(5 * HOUR + 7 * MINUTE + 9 * SECOND)).toEqual([
      "05 hours",
      "07 minutes",
      "09 seconds",
    ]);
  });

  it("uses the singular for exactly one of a unit, the plural otherwise", () => {
    expect(read(HOUR + MINUTE + SECOND)).toEqual([
      "01 hour",
      "01 minute",
      "01 second",
    ]);
    // Zero takes the plural in every language the widget ships.
    expect(read(0)).toEqual(["00 hours", "00 minutes", "00 seconds"]);
  });

  it("rounds a partial second down", () => {
    // Counting down, the display must never claim more time than is left.
    expect(read(2 * SECOND - 1)).toEqual([
      "00 hours",
      "00 minutes",
      "01 second",
    ]);
  });

  it("clamps a time already passed to zero", () => {
    expect(read(-5 * MINUTE)).toEqual(["00 hours", "00 minutes", "00 seconds"]);
  });

  it("falls back to the page's language", () => {
    document.documentElement.lang = "de";

    expect(getCountdownSegments(2 * 3600 * 1000)).toEqual([
      { value: "02", label: "Stunden" },
      { value: "00", label: "Minuten" },
      { value: "00", label: "Sekunden" },
    ]);
  });
});

describe("showToast", () => {
  afterEach(() => {
    document.getElementById("toast-container-main")?.remove();
    vi.restoreAllMocks();
  });

  const header = () => document.querySelector(".toast-header");

  it("styles each of the four types as itself", () => {
    for (const [type, expected] of [
      ["Success", "bg-success"],
      ["Info", "bg-info"],
      ["Error", "bg-danger"],
      ["Warning", "bg-warning"],
    ]) {
      showToast("message", type);

      expect(header().className).toContain(expected);
      expect(header().querySelector("strong").textContent).toBe(type);

      document.getElementById("toast-container-main").remove();
    }
  });

  // The lookup was exact against capitalised names, so every one of these came
  // out blue and titled "Info" — including the one raised when changing
  // language fails, which is where it was noticed.
  it.each([
    ["error", "bg-danger", "Error"],
    ["success", "bg-success", "Success"],
    ["danger", "bg-danger", "Error"],
    ["ERROR", "bg-danger", "Error"],
  ])("reads %s as %s", (requested, background, title) => {
    showToast("message", requested);

    expect(header().className).toContain(background);
    expect(header().querySelector("strong").textContent).toBe(title);
  });

  it("falls back to Info for a name it does not know, and says so", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    showToast("message", "chartreuse");

    // Still a toast: these are raised from catch blocks, where throwing would
    // lose the message the user needs.
    expect(header().className).toContain("bg-info");
    expect(error).toHaveBeenCalledWith(
      'showToast: unknown type "chartreuse", showing it as Info',
    );
  });

  it("defaults to Info when no type is given", () => {
    showToast("message");

    expect(header().className).toContain("bg-info");
  });

  it("puts the message in as text, not markup", () => {
    showToast("<img src=x onerror=alert(1)>", "Info");

    const body = document.querySelector(".toast-body");
    expect(body.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(body.querySelector("img")).toBeNull();
  });
});
