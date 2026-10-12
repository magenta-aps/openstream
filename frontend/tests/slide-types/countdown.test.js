import { afterEach, describe, expect, it, vi } from "vitest";

// The Countdown widget — the page a screen shows. It runs on import, reading
// its config from the query string, so each test sets the URL and the page
// first and then imports it fresh.
//
// Instants in these tests are UTC unless a test is specifically about a bare
// wall clock, in which case it builds both sides with the local Date
// constructor; either way the suite passes in any timezone.

const listeners = [];

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  // Each load adds a resize listener for its own element; drop them so a
  // later test's resize does not reach an earlier test's page.
  listeners
    .splice(0)
    .forEach((listener) => window.removeEventListener("resize", listener));
  document.body.innerHTML = "";
  document.documentElement.lang = "";
  // applyTextColor writes to the root, which outlives each test's page.
  document.documentElement.removeAttribute("style");
});

/**
 * Open the widget at `now` with the given query parameters.
 * @param {Record<string, string>} params
 * @param {{now: Date, page?: string}} options
 */
async function load(params, { now, page = '<div id="countdown"></div>' }) {
  vi.useFakeTimers({
    toFake: ["Date", "setInterval", "clearInterval"],
  });
  vi.setSystemTime(now);

  window.history.replaceState(
    {},
    "",
    `/slide-types/countdown?${new URLSearchParams(params)}`,
  );
  document.body.innerHTML = page;
  document.documentElement.lang = "en";

  const addEventListener = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(
    (type, listener, options) => {
      if (type === "resize") listeners.push(listener);
      return addEventListener(type, listener, options);
    },
  );

  vi.resetModules();
  await import("../../src/assets/slide-types/countdown/main.js");

  return document.getElementById("countdown");
}

/** The countdown as "value label" strings, or its message. */
function read(countdownEl) {
  const segments = countdownEl.querySelectorAll(".countdown-segment");
  if (segments.length === 0) return countdownEl.textContent;
  return [...segments].map(
    (segment) =>
      `${segment.querySelector(".countdown-value").textContent} ${
        segment.querySelector(".countdown-label").textContent
      }`,
  );
}

const NOW = new Date("2026-12-31T22:00:00Z");
const IN_TWO_HOURS = "2027-01-01T00:00:00.000Z";

describe("counting down", () => {
  it("shows the time left until the target", async () => {
    const el = await load(
      { target: IN_TWO_HOURS, message: "Happy New Year!" },
      { now: NOW },
    );

    expect(read(el)).toEqual(["02 hours", "00 minutes", "00 seconds"]);
  });

  it("ticks every second", async () => {
    const el = await load({ target: IN_TWO_HOURS }, { now: NOW });

    vi.advanceTimersByTime(1000);
    expect(read(el)).toEqual(["01 hour", "59 minutes", "59 seconds"]);

    vi.advanceTimersByTime(60 * 1000);
    expect(read(el)).toEqual(["01 hour", "58 minutes", "59 seconds"]);
  });

  it("shows days for a target more than a day away", async () => {
    const el = await load({ target: "2027-01-03T23:00:00.000Z" }, { now: NOW });

    expect(read(el)).toEqual(["3 days", "01 hour", "00 minutes", "00 seconds"]);
  });

  // Through the theme's text token, like the clock, so the stylesheet is
  // what paints it.
  const textColor = () =>
    document.documentElement.style.getPropertyValue("--st-text");

  it("takes the configured colour", async () => {
    await load({ target: IN_TWO_HOURS, color: "#ff8800" }, { now: NOW });
    expect(textColor()).toBe("#ff8800");
  });

  it("is white when no colour is configured", async () => {
    await load({ target: IN_TWO_HOURS }, { now: NOW });
    expect(textColor()).toBe("#FFFFFF");
  });
});

describe("the two kinds of target", () => {
  it("reads a bare wall clock on this screen's own clock", async () => {
    // One hour before local midnight, wherever this runs.
    const el = await load(
      { target: "2027-01-01T00:00" },
      { now: new Date(2026, 11, 31, 23, 0, 0) },
    );

    expect(read(el)).toEqual(["01 hour", "00 minutes", "00 seconds"]);
  });

  it("reads an instant with an offset as the same moment everywhere", async () => {
    // What generateSlide sends for a countdown pinned to New York.
    const el = await load(
      { target: "2027-01-01T05:00:00.000Z" },
      { now: new Date("2027-01-01T04:30:00Z") },
    );

    expect(read(el)).toEqual(["00 hours", "30 minutes", "00 seconds"]);
  });
});

describe("finishing", () => {
  it("replaces the countdown with the message at zero", async () => {
    const el = await load(
      { target: "2027-01-01T00:00:03.000Z", message: "Happy New Year!" },
      { now: new Date("2027-01-01T00:00:00Z") },
    );

    vi.advanceTimersByTime(2000);
    expect(read(el)).toEqual(["00 hours", "00 minutes", "01 second"]);

    vi.advanceTimersByTime(1000);
    expect(read(el)).toBe("Happy New Year!");
    expect(el.classList.contains("countdown--finished")).toBe(true);
  });

  it("stops ticking once finished", async () => {
    await load(
      { target: "2027-01-01T00:00:01.000Z", message: "Done" },
      { now: new Date("2027-01-01T00:00:00Z") },
    );

    vi.advanceTimersByTime(1000);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the message straight away for a target already passed", async () => {
    const el = await load(
      { target: "2020-01-01T00:00:00.000Z", message: "Done" },
      { now: NOW },
    );

    expect(read(el)).toBe("Done");
    // Nothing will change, so nothing is scheduled.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the message as text, not markup", async () => {
    const el = await load(
      { target: "2020-01-01T00:00:00.000Z", message: "<b>Done</b>" },
      { now: NOW },
    );

    expect(el.querySelector("b")).toBeNull();
    expect(el.textContent).toBe("<b>Done</b>");
  });
});

describe("language", () => {
  it("labels the units in the configured language", async () => {
    const el = await load({ target: IN_TWO_HOURS, lang: "da" }, { now: NOW });

    expect(document.documentElement.lang).toBe("da");
    expect(read(el)).toEqual(["02 timer", "00 minutter", "00 sekunder"]);
  });

  it("keeps the page's language when none is configured", async () => {
    const el = await load({ target: IN_TWO_HOURS }, { now: NOW });

    expect(document.documentElement.lang).toBe("en");
    expect(read(el)).toEqual(["02 hours", "00 minutes", "00 seconds"]);
  });
});

describe("a broken configuration", () => {
  it.each([
    ["no target", {}],
    ["an empty target", { target: "" }],
    ["an unreadable target", { target: "next Friday" }],
  ])("stays blank, without ticking, for %s", async (_, params) => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const el = await load({ message: "Done", ...params }, { now: NOW });

    expect(el.textContent).toBe("");
    expect(vi.getTimerCount()).toBe(0);
    expect(console.error).toHaveBeenCalledWith(
      "Countdown has no valid target date:",
      params.target ?? "",
    );
  });

  it("reports a page without the countdown element", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    await load({ target: IN_TWO_HOURS }, { now: NOW, page: "" });

    expect(console.error).toHaveBeenCalledWith("Countdown element not found");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("fitting the element", () => {
  /** Give the page a real size; jsdom reports 0 × 0 otherwise. */
  function sizePage(width, height) {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      width,
    );
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
      height,
    );
  }

  it("keeps a margin inside the element", async () => {
    sizePage(800, 250);
    const el = await load({ target: IN_TWO_HOURS }, { now: NOW });

    expect(el.style.maxWidth).toBe("768px");
    expect(el.style.maxHeight).toBe("218px");
    expect(el.style.getPropertyValue("--countdown-size")).toMatch(/^[\d.]+px$/);
  });

  it("refits when the element is resized", async () => {
    sizePage(800, 250);
    const el = await load({ target: IN_TWO_HOURS }, { now: NOW });

    sizePage(400, 100);
    window.dispatchEvent(new Event("resize"));

    expect(el.style.maxWidth).toBe("368px");
  });

  it("refits only when the layout changes, not on every tick", async () => {
    sizePage(800, 250);
    const el = await load(
      { target: "2027-01-01T00:00:03.000Z" },
      { now: new Date("2027-01-01T00:00:00Z") },
    );

    // Mark the fit, then tick from 3 to 2 seconds: same layout, no refit.
    el.style.maxWidth = "";
    vi.advanceTimersByTime(1000);
    expect(el.style.maxWidth).toBe("");

    // 2 to 1 second: "seconds" becomes "second", which can change the width.
    vi.advanceTimersByTime(1000);
    expect(el.style.maxWidth).toBe("768px");
  });

  it("leaves an element with no size alone", async () => {
    sizePage(0, 0);
    const el = await load({ target: IN_TWO_HOURS }, { now: NOW });

    expect(el.style.maxWidth).toBe("");
  });
});
