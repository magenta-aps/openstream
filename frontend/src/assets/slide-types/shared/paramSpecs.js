// One declaration per slide type of the parameters it sends to its iframe.
//
// This is the single source of truth for a slide type's wire format: the slide
// type encodes its config with it, the iframe decodes with it, and the form
// fills its blanks from it. Before this, every default existed three times —
// in getDefaultConfig, in generateSlide and again in the iframe — and several
// had drifted (the DR Streams form promised a muted stream while the slide
// played it unmuted, because two of the three copies disagreed).
//
// Parameter names match the config keys they come from. They are deliberately
// not tidied into one casing: the names are also the keys of configs already
// saved on customers' slides, so renaming one is a data migration, not a
// rename. See paramSpec.js for the ParamDef fields.

/**
 * The appearance parameters every themed slide type carries. Spread into a
 * slide's spec the way ddfEventsCommonSpec is, and override `theme` where a
 * slide's existing default differs:
 *
 *   { ...appearanceSpec, theme: { default: "light" }, ... }
 *
 * These replaced nine bespoke controls — two theme selects, a light-mode
 * checkbox, two colour pickers, two preset-colour selects and seven separate
 * font-size inputs in three different units. See slideTheme.js for the values
 * each accepts, and _slideTheme.scss for what they paint.
 */
export const appearanceSpec = {
  theme: { default: "dark" },
  textSize: { default: "md" },
};

/**
 * Digital clock widget.
 *
 * No theme: it is a transparent overlay on whatever the slideshow put behind
 * it, so the only thing a theme could set is the text colour — see
 * applyTextColor in slideTheme.js. The colour comes from the organisation's
 * palette, and white is what the widget shipped with. It also scales its own
 * text to fill the element (fitClock in clock/main.js), so there is no
 * text-size step for it to act on either.
 */
export const clockSpec = {
  color: { default: "#FFFFFF" },
};

/**
 * Date widget. Absent parts are simply not rendered, so they have no default.
 *
 * A transparent overlay like the clock, and coloured the same way. Unlike the
 * clock it does take a text-size step, since it does not scale itself.
 */
export const dateSpec = {
  textSize: appearanceSpec.textSize,
  color: { default: "#000000" },
  weekday: {},
  day: {},
  month: {},
  // Stored in config when the slide is set up; older slides fall back to the
  // document's language at generate time.
  lang: {},
};

/** Countdown widget. */
export const countdownSpec = {
  // A bare wall clock ("YYYY-MM-DDTHH:mm") in the stored config. generateSlide
  // turns it into an absolute instant first when `timezone` is set, so the
  // iframe receives either shape and parses both with `new Date()`.
  target: { default: "" },
  // Empty means "each screen's own local time"; an IANA zone pins every screen
  // to the same instant. Only the form reads it back — the iframe gets a target
  // that is already resolved — but it is kept so the form can be repopulated.
  timezone: { default: "" },
  message: { default: "" },
  color: { default: "white" },
  // Captured when the slide is configured, so the unit labels follow the
  // language of the person who set it up rather than the screen showing it.
  lang: {},
};

/** Scrolling news/clock/weather ticker. */
export const newstickerSpec = {
  ...appearanceSpec,
  // `onyx` is this slide's own dark look, reproduced as a theme, and what it
  // opened on before there were themes. Slides saved since then carry `dark`
  // or `light` explicitly and keep it.
  theme: { default: "onyx" },
  showNews: { type: "bool", default: true },
  showClock: { type: "bool", default: true },
  showWeather: { type: "bool", default: true },
  selectedLocation: { default: "" },
  // px/sec, consumed by vanilla-marquee.
  tickerSpeed: { type: "int", default: 80, min: 1 },
};

/** Full-bleed news carousel with images. */
export const newsfeedWithImageSpec = {
  ...appearanceSpec,
  theme: { default: "midnight" },
  includeClock: { type: "bool", default: true },
  includeWeather: { type: "bool", default: true },
  storyDuration: { type: "int", default: 10, min: 1 },
};

/**
 * DR live HLS streams. Full-bleed video: there is no text or surface to theme,
 * so this spec deliberately carries no appearance parameters — the same goes
 * for dreambrokerSpec below.
 */
export const drStreamsSpec = {
  channel_url: {
    default:
      "https://drlivedr1hls.akamaized.net/hls/live/2113625/drlivedr1/6.m3u8",
  },
  mute: { type: "bool", default: true },
};

/** Dreambroker video. `video_url` is derived from the pasted page URL. */
export const dreambrokerSpec = {
  video_url: { default: "" },
  muted: { type: "bool", default: true },
  // Kept so the form can be repopulated with what the user actually pasted.
  userInputUrl: { default: "" },
};

/** Calendar feed (ICS). */
export const calendarEventsSpec = {
  ...appearanceSpec,
  // `frost` is this slide's own light scheme, reproduced as a theme, and what
  // it shipped as before there were themes.
  theme: { default: "frost" },
  icsUrl: { default: "" },
  maxDays: { type: "int", default: 7, min: 1, max: 365 },
  scrollSpeed: { type: "int", default: 4, min: 1, max: 10 },
  layout: { default: "scroll" },
};

/** WinKAS booking overview. */
export const winkasSpec = {
  ...appearanceSpec,
  location: { default: "" },
  sub_locations: { type: "list" },
  scroll_speed: { type: "int", default: 5, min: 1 },
  skipped_events_title: { type: "list" },
  skipped_events_booked_by: { type: "list" },
};

/** KMD Foreningsportalen booking overview. */
export const kmdForeningsportalenSpec = {
  ...appearanceSpec,
  location: { default: "" },
  sub_locations: { type: "list" },
  scroll_speed: { type: "int", default: 5, min: 1 },
  skipped_events: { type: "list" },
  skipped_events_booked_by: { type: "list" },
};

/** DDF opening hours. `baseURL` is the municipality's own API root. */
export const ddfOpeningHoursSpec = {
  ...appearanceSpec,
  // Shipped as a near-white page (#f6f5f0) with black text.
  theme: { default: "paper" },
  textSize: { default: "lg" },
  baseURL: { default: "" },
  branchID: { default: "" },
  days: { default: "1" },
  skipped_category_title: { type: "list" },
};

/**
 * Shared by both DDF events slides. `days` is overridden to "0" in manual
 * mode and `eventIds` only travels in manual mode, so both are applied by the
 * slide type after encoding rather than declared here.
 */
const ddfEventsCommonSpec = {
  kommune: { default: "" },
  days: { default: "7" },
  selectionMode: { default: "automatic" },
  showPrice: { type: "bool", default: false },
  showFreeEvents: { type: "bool", default: true },
  showPaidEvents: { type: "bool", default: true },
  // Branch and venue names are free text containing commas, so these cross as
  // repeated parameters. `branches` is the name an earlier API version used.
  libraries: { type: "list", aliases: ["branches"] },
  locations: { type: "list" },
  categories: { type: "list" },
  eventIds: { type: "list", aliases: ["event_ids"] },
};

/** DDF events, one event per slide. */
export const ddfEventsApiSpec = {
  ...appearanceSpec,
  ...ddfEventsCommonSpec,
  // Shipped as a white info panel with black text.
  theme: { default: "light" },
  layout: { default: "vertical" },
  slideDuration: { type: "int", default: 10, min: 1 },
  showTitle: { type: "bool", default: true },
  showDescription: { type: "bool", default: false },
  showQr: { type: "bool", default: true },
  showDateTime: { type: "bool", default: true },
  showLocation: { type: "bool", default: true },
  // How many lines the title may wrap to before it is cut off with an
  // ellipsis. Only the vertical layout's bottom band reads it; the horizontal
  // panel has the room to let a title wrap freely.
  titleMaxLines: { type: "int", default: 2, min: 1 },
  // The same for the description, in the vertical layout's bottom band. The
  // horizontal panel keeps its own, roomier limit.
  descriptionMaxLines: { type: "int", default: 2, min: 1 },
  // Legacy single-value mirrors of libraries/categories, still read by the
  // backend and by slides saved before the lists existed.
  library: { default: "" },
  category: { default: "" },
};

/** DDF events, one scrolling marquee. */
export const ddfEventsMarqueeSpec = {
  ...appearanceSpec,
  ...ddfEventsCommonSpec,
  scrollSpeed: { type: "int", default: 4, min: 1 },
  showLocation: { type: "bool", default: true },
};
