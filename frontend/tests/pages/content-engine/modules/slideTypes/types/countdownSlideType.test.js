import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { renderPage } from "../../../../../../server/render.js";
import { CountdownSlideType } from "../../../../../../src/assets/pages/content-engine/modules/slideTypes/types/countdownSlideType.js";
import { showColorPalette } from "../../../../../../src/assets/pages/content-engine/modules/utils/colorUtils.js";

// The organisation palette fetches the organisation's colours and draws a
// popover; the form only cares about the colour it hands back.
vi.mock(
  "../../../../../../src/assets/pages/content-engine/modules/utils/colorUtils.js",
  async (importOriginal) => ({
    ...(await importOriginal()),
    showColorPalette: vi.fn(),
  }),
);

// The Countdown form, run against the real countdown-form.hbs rendered by the
// server's own engine — so an id renamed in the template but not in the slide
// type fails here rather than as a silently dead control in the editor.
//
// The clock is pinned. Targets are either far from it (2020 and 2030, so they
// are past or future in every timezone) or pinned to a named zone, so the
// suite passes whatever timezone the machine running it is in.

const NOW = new Date("2026-06-01T12:00:00Z");
const FUTURE = "2030-01-01T00:00";
const PAST = "2020-01-01T00:00";

let formHtml;

beforeAll(async () => {
  formHtml = await renderPage("slide-types/countdown-form", {
    dev: true,
    hidePages: [],
  });
});

beforeEach(() => {
  // Not the default set: that also swaps in a fake Intl, which would take the
  // timezone handling under test out of the test.
  vi.useFakeTimers({
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  vi.setSystemTime(NOW);
  document.documentElement.lang = "en";
  document.body.innerHTML = formHtml;
});

afterEach(() => {
  CountdownSlideType.cleanupFormEventListeners();
  vi.useRealTimers();
  document.body.innerHTML = "";
  document.documentElement.lang = "";
});

const $ = (id) => document.getElementById(id);

/** Fill the form from a config the way generateForm's callback does. */
function openForm(config = {}) {
  CountdownSlideType.populateFormData(
    CountdownSlideType.getDefaultConfig(config),
  );
  CountdownSlideType.setupFormEventListeners();
}

/** What the user does: change a control and let it announce the change. */
function set(id, value, event = "input") {
  $(id).value = value;
  $(id).dispatchEvent(new Event(event, { bubbles: true }));
}

/** Open the organisation palette from the colour button and pick `color`. */
function pickColor(color) {
  showColorPalette.mockImplementationOnce((_button, onPick) => onPick(color));
  $("slide-text-color").click();
}

function chooseMode(mode) {
  const radio = $(`countdown-timezone-mode-${mode}`);
  radio.checked = true;
  radio.dispatchEvent(new Event("change", { bubbles: true }));
}

/** The preview as "value label" strings, or its message. */
function readPreview() {
  const preview = $("countdown-preview");
  const segments = [...preview.children].filter(
    (child) => child.children.length === 2,
  );
  if (segments.length === 0) return preview.textContent;
  return segments.map(
    (segment) =>
      `${segment.children[0].textContent} ${segment.children[1].textContent}`,
  );
}

/** Make the configuring user's own timezone `zone`. */
function placeUserIn(zone) {
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
    timeZone: zone,
  });
}

describe("getDefaultConfig", () => {
  it("fills a new countdown from the spec's defaults", () => {
    expect(CountdownSlideType.getDefaultConfig()).toEqual({
      target: "",
      timezone: "",
      message: "",
      color: "#FFFFFF",
    });
  });

  it("keeps everything a saved countdown carries", () => {
    const saved = {
      target: FUTURE,
      timezone: "Europe/Copenhagen",
      message: "Godt nytår!",
      color: "#ff8800",
      lang: "da",
    };
    expect(CountdownSlideType.getDefaultConfig(saved)).toEqual(saved);
  });
});

describe("generateForm", () => {
  it("loads the template and fills it once it is on the page", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(formHtml, { status: 200 }),
    );
    document.body.innerHTML = "";

    const html = await CountdownSlideType.generateForm({
      target: FUTURE,
      message: "Done",
      color: "red",
      lang: "sv",
    });
    // The modal inserts the returned markup; the slide type fills it after.
    document.body.innerHTML = html;
    vi.advanceTimersByTime(100);

    expect(fetch).toHaveBeenCalledWith("/slide-types/countdown-form");
    expect($("countdown-target").value).toBe(FUTURE);
    expect($("countdown-message").value).toBe("Done");
    expect($("slide-text-color").dataset.color).toBe("red");
    expect($("countdown-language-select").value).toBe("sv");
  });

  it("returns an error page instead of throwing when the template fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status: 500, statusText: "Server Error" }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    const html = await CountdownSlideType.generateForm();

    expect(html).toContain("Server Error");
  });
});

describe("populating the form", () => {
  it("fills the target and message", () => {
    openForm({ target: FUTURE, message: "Happy New Year!" });

    expect($("countdown-target").value).toBe(FUTURE);
    expect($("countdown-message").value).toBe("Happy New Year!");
  });

  it("shows the saved colour on the colour button", () => {
    openForm({ color: "#ff8800" });

    expect($("slide-text-color").dataset.color).toBe("#ff8800");
    expect($("slide-text-color-name").textContent).toBe("#ff8800");
  });

  it("starts a new countdown in white", () => {
    openForm();

    expect($("slide-text-color").dataset.color).toBe("#FFFFFF");
  });

  it("starts in each screen's own time, without building the zone list", () => {
    openForm();

    expect($("countdown-timezone-mode-local").checked).toBe(true);
    expect($("countdown-timezone-wrapper").classList.contains("d-none")).toBe(
      true,
    );
    // Hundreds of zones, only built if the user asks for one.
    expect($("countdown-timezone").options).toHaveLength(0);
  });

  it("restores a pinned zone", () => {
    openForm({ target: FUTURE, timezone: "Asia/Tokyo" });

    expect($("countdown-timezone-mode-fixed").checked).toBe(true);
    expect($("countdown-timezone-wrapper").classList.contains("d-none")).toBe(
      false,
    );
    expect($("countdown-timezone").value).toBe("Asia/Tokyo");
  });
});

describe("the language setting", () => {
  it("offers the five languages the widget has labels for", () => {
    expect(
      [...$("countdown-language-select").options].map((o) => o.value),
    ).toEqual(["da", "sv", "en", "de", "no"]);
  });

  it("restores the saved language over the editor's", () => {
    document.documentElement.lang = "de";
    openForm({ lang: "no" });

    expect($("countdown-language-select").value).toBe("no");
  });

  it("starts a new countdown in the editor's language", () => {
    document.documentElement.lang = "da";
    openForm();

    expect($("countdown-language-select").value).toBe("da");
  });

  it("falls back to the editor's language for one it cannot show", () => {
    document.documentElement.lang = "sv";
    openForm({ lang: "fr" });

    expect($("countdown-language-select").value).toBe("sv");
  });

  it("falls back to English when neither language is available", () => {
    document.documentElement.lang = "fr";
    openForm();

    expect($("countdown-language-select").value).toBe("en");
  });

  it("is saved with the slide, whatever the editor's language", () => {
    document.documentElement.lang = "en";
    openForm();
    set("countdown-language-select", "de", "change");

    expect(CountdownSlideType.extractFormData().lang).toBe("de");
  });
});

describe("extractFormData", () => {
  it("reads every field", () => {
    openForm({
      target: FUTURE,
      message: "Done",
      color: "green",
      lang: "da",
    });

    expect(CountdownSlideType.extractFormData()).toEqual({
      target: FUTURE,
      timezone: "",
      message: "Done",
      color: "green",
      lang: "da",
    });
  });

  it("trims the message", () => {
    openForm();
    set("countdown-message", "   Done  ");

    expect(CountdownSlideType.extractFormData().message).toBe("Done");
  });

  it("reads the colour chosen from the organisation's palette", () => {
    openForm();
    pickColor("#123456");

    expect(CountdownSlideType.extractFormData().color).toBe("#123456");
  });

  it("keeps the colour when the palette's remove entry is picked", () => {
    openForm({ color: "#123456" });
    pickColor(null);

    expect(CountdownSlideType.extractFormData().color).toBe("#123456");
  });

  it("drops the zone when switched back to each screen's own time", () => {
    // The picker keeps its value; only the mode decides whether it counts.
    openForm({ target: FUTURE, timezone: "Asia/Tokyo" });
    chooseMode("local");

    expect($("countdown-timezone").value).toBe("Asia/Tokyo");
    expect(CountdownSlideType.extractFormData().timezone).toBe("");
  });
});

describe("switching timezone mode", () => {
  it("builds the zone list on first use, defaulting to the user's zone", () => {
    placeUserIn("Europe/Copenhagen");
    openForm({ target: FUTURE });

    chooseMode("fixed");

    expect($("countdown-timezone-wrapper").classList.contains("d-none")).toBe(
      false,
    );
    expect($("countdown-timezone").options.length).toBeGreaterThan(100);
    expect(CountdownSlideType.extractFormData().timezone).toBe(
      "Europe/Copenhagen",
    );
  });

  it("keeps the chosen zone across switching back and forth", () => {
    openForm({ target: FUTURE });
    chooseMode("fixed");
    set("countdown-timezone", "Asia/Tokyo", "change");

    chooseMode("local");
    expect($("countdown-timezone-wrapper").classList.contains("d-none")).toBe(
      true,
    );

    chooseMode("fixed");
    expect(CountdownSlideType.extractFormData().timezone).toBe("Asia/Tokyo");
  });
});

describe("the summary under the target", () => {
  const summary = () => $("countdown-target-summary");

  it("is empty until a date and time is chosen", () => {
    openForm();
    expect(summary().textContent).toBe("");
  });

  it("explains each screen's own time", () => {
    openForm({ target: FUTURE });

    expect(summary().textContent).toMatch(
      /^Every screen reaches zero at .+ on its own clock\.$/,
    );
    expect(summary().classList.contains("text-danger")).toBe(false);
  });

  it("names the pinned zone", () => {
    placeUserIn("America/New_York");
    openForm({ target: FUTURE, timezone: "America/New_York" });

    expect(summary().textContent).toMatch(
      /^Every screen reaches zero at .+ in America\/New York\.$/,
    );
  });

  it("adds the user's own time when the pinned zone is another", () => {
    placeUserIn("Europe/Copenhagen");
    openForm({ target: FUTURE, timezone: "America/New_York" });

    expect(summary().textContent).toMatch(
      /in America\/New York\. That is .+ where you are\.$/,
    );
  });

  it("warns when the time has already passed", () => {
    openForm({ target: PAST });

    expect(summary().textContent).toBe(
      "This time has already passed, so the message will show right away.",
    );
    expect(summary().classList.contains("text-danger")).toBe(true);
  });

  it("drops the warning once the time is moved forward", () => {
    openForm({ target: PAST });
    set("countdown-target", FUTURE);

    expect(summary().classList.contains("text-danger")).toBe(false);
  });
});

describe("the preview", () => {
  // 15:00 in Copenhagen in June is 13:00 UTC: one hour after NOW, everywhere.
  const ONE_HOUR_AHEAD = {
    target: "2026-06-01T15:00",
    timezone: "Europe/Copenhagen",
  };

  it("asks for a date and time until one is chosen", () => {
    openForm();
    expect(readPreview()).toBe("Choose a date and time");
  });

  it("counts down to the target", () => {
    openForm({ ...ONE_HOUR_AHEAD, lang: "en" });

    expect(readPreview()).toEqual(["01 hour", "00 minutes", "00 seconds"]);
  });

  it("ticks every second", () => {
    openForm({ ...ONE_HOUR_AHEAD, lang: "en" });
    vi.advanceTimersByTime(1000);

    expect(readPreview()).toEqual(["00 hours", "59 minutes", "59 seconds"]);
  });

  it("labels the units in the chosen language, not the editor's", () => {
    document.documentElement.lang = "en";
    openForm({ ...ONE_HOUR_AHEAD, lang: "en" });

    set("countdown-language-select", "da", "change");

    expect(readPreview()).toEqual(["01 time", "00 minutter", "00 sekunder"]);
  });

  it("follows the target as it is edited", () => {
    openForm({ ...ONE_HOUR_AHEAD, lang: "en" });
    set("countdown-target", "2026-06-01T16:30");

    expect(readPreview()).toEqual(["02 hours", "30 minutes", "00 seconds"]);
  });

  it("shows the message once the time has passed", () => {
    openForm({ target: PAST, message: "Happy New Year!" });
    expect(readPreview()).toBe("Happy New Year!");
  });

  it("switches to the message when the countdown reaches zero", () => {
    openForm({ ...ONE_HOUR_AHEAD, message: "Live now", lang: "en" });
    vi.setSystemTime(NOW.getTime() + 60 * 60 * 1000);
    vi.advanceTimersByTime(1000);

    expect(readPreview()).toBe("Live now");
  });

  it("says the countdown finished when no message is written yet", () => {
    openForm({ target: PAST });
    expect(readPreview()).toBe("Countdown finished");
  });

  it("takes the chosen colour", () => {
    openForm({ target: FUTURE });
    pickColor("#ff0000");

    expect($("countdown-preview").style.color).toBe("rgb(255, 0, 0)");
  });
});

describe("a saved zone this browser does not know", () => {
  it("still opens, with the zone kept in the list", () => {
    openForm({ target: FUTURE, timezone: "Not/A_Zone" });

    expect($("countdown-timezone").value).toBe("Not/A_Zone");
  });

  it("keeps the preview running instead of throwing every second", () => {
    openForm({ target: FUTURE, timezone: "Not/A_Zone" });

    expect(() => vi.advanceTimersByTime(3000)).not.toThrow();
    expect(readPreview()).toBe("Choose a date and time");
  });
});

describe("validateSlide", () => {
  beforeEach(() => {
    vi.spyOn(window, "alert").mockImplementation(() => {});
  });

  it("accepts a target and a message", () => {
    openForm({ target: FUTURE, message: "Done" });

    expect(CountdownSlideType.validateSlide()).toBe(true);
    expect(window.alert).not.toHaveBeenCalled();
  });

  it("accepts a target already passed, which the summary warns about", () => {
    openForm({ target: PAST, message: "Done" });
    expect(CountdownSlideType.validateSlide()).toBe(true);
  });

  it("refuses a countdown with no target", () => {
    openForm({ message: "Done" });

    expect(CountdownSlideType.validateSlide()).toBe(false);
    expect(window.alert).toHaveBeenCalledWith(
      "Please choose when the countdown should be finished.",
    );
  });

  it("blames the zone, not the date, when only the zone is unusable", () => {
    // A countdown saved with a zone this browser has since dropped.
    openForm({ target: FUTURE, timezone: "Not/A_Zone", message: "Done" });

    expect(CountdownSlideType.validateSlide()).toBe(false);
    expect(window.alert).toHaveBeenCalledWith(
      "This browser does not support the chosen timezone. Please choose another.",
    );
  });

  it("asks for a date, not a zone, when the date is missing too", () => {
    openForm({ timezone: "Not/A_Zone", message: "Done" });

    expect(CountdownSlideType.validateSlide()).toBe(false);
    expect(window.alert).toHaveBeenCalledWith(
      "Please choose when the countdown should be finished.",
    );
  });

  it("refuses a countdown with no message", () => {
    openForm({ target: FUTURE });
    set("countdown-message", "   ");

    expect(CountdownSlideType.validateSlide()).toBe(false);
    expect(window.alert).toHaveBeenCalledWith(
      "Please provide a message to show when the countdown is finished.",
    );
  });
});

describe("cleaning up", () => {
  it("stops the preview ticking", () => {
    openForm({ target: FUTURE });
    expect(vi.getTimerCount()).toBe(1);

    CountdownSlideType.cleanupFormEventListeners();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops listening to the form", () => {
    openForm({ target: FUTURE });
    CountdownSlideType.cleanupFormEventListeners();

    set("countdown-target", PAST);

    expect(
      $("countdown-target-summary").classList.contains("text-danger"),
    ).toBe(false);
  });

  it("does not stack a second ticker when the form is set up again", () => {
    openForm({ target: FUTURE });
    CountdownSlideType.setupFormEventListeners();

    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("waiting for the template", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("retries until the form is on the page", () => {
    CountdownSlideType.setupFormEventListeners();
    expect(vi.getTimerCount()).toBe(1);

    document.body.innerHTML = formHtml;
    vi.advanceTimersByTime(100);

    // Retry done, preview ticker running.
    expect(vi.getTimerCount()).toBe(1);
    expect(readPreview()).toBe("Choose a date and time");
  });

  it("can be cancelled by closing the modal before the form appears", () => {
    CountdownSlideType.setupFormEventListeners();
    CountdownSlideType.cleanupFormEventListeners();

    document.body.innerHTML = formHtml;
    vi.advanceTimersByTime(5000);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after two seconds rather than retrying forever", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    CountdownSlideType.setupFormEventListeners();

    vi.advanceTimersByTime(5000);

    expect(vi.getTimerCount()).toBe(0);
    expect(console.warn).toHaveBeenCalledWith(
      "Countdown form did not appear; skipping form listeners",
    );
  });
});

describe("generateSlide", () => {
  const paramsOf = (url) => new URL(url, "http://test").searchParams;

  it("sends a target that cannot be resolved as typed", () => {
    // The form refuses it, but a stored config could still hold one.
    const url = CountdownSlideType.generateSlide({
      target: "2026-13-45T99:99",
      timezone: "Europe/Copenhagen",
      message: "Done",
    });

    expect(paramsOf(url).get("target")).toBe("2026-13-45T99:99");
  });

  it("falls back to each screen's own clock for a zone it does not know", () => {
    // The screen counts to 00:00 on its own clock rather than not rendering.
    const url = CountdownSlideType.generateSlide({
      target: FUTURE,
      timezone: "Not/A_Zone",
      message: "Done",
    });

    expect(paramsOf(url).get("target")).toBe(FUTURE);
  });

  it("sends an empty target for a countdown never given one", () => {
    const url = CountdownSlideType.generateSlide({ message: "Done" });
    expect(paramsOf(url).get("target")).toBe("");
  });
});

describe("generateSlideData", () => {
  it("places a wide, transparent element", () => {
    expect(CountdownSlideType.generateSlideData()).toMatchObject({
      gridWidth: 800,
      gridHeight: 250,
      backgroundColor: "transparent",
    });
  });
});
