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

/** Digital clock widget. */
export const clockSpec = {
  color: { default: "white" },
};

/** Date widget. Absent parts are simply not rendered, so they have no default. */
export const dateSpec = {
  weekday: {},
  day: {},
  month: {},
  color: {},
  fontSize: {},
  // Resolved from the document at generate time rather than stored in config.
  lang: {},
};

/** Scrolling news/clock/weather ticker. */
export const newstickerSpec = {
  showNews: { type: "bool", default: true },
  showClock: { type: "bool", default: true },
  showWeather: { type: "bool", default: true },
  selectedLocation: { default: "" },
  // px/sec, consumed by vanilla-marquee.
  tickerSpeed: { type: "int", default: 80, min: 1 },
  fontSize: { type: "float", default: 2, min: 0.1 },
  lightMode: { type: "bool", default: false },
};

/** Full-bleed news carousel with images. */
export const newsfeedWithImageSpec = {
  textColor: { default: "#ffffff" },
  backgroundColor: { default: "#000000" },
  includeClock: { type: "bool", default: true },
  includeWeather: { type: "bool", default: true },
  titleFontSize: { type: "float", default: 2.5, min: 0.1 },
  descriptionFontSize: { type: "float", default: 1.25, min: 0.1 },
  categoryFontSize: { type: "float", default: 0.875, min: 0.1 },
  clockFontSize: { type: "float", default: 1.75, min: 0.1 },
  weatherFontSize: { type: "float", default: 1.25, min: 0.1 },
  storyDuration: { type: "int", default: 10, min: 1 },
};

/** DR live HLS streams. */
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
  icsUrl: { default: "" },
  maxDays: { type: "int", default: 7, min: 1, max: 365 },
  dayHeaderFontSize: { default: "20" },
  eventHeaderFontSize: { default: "18" },
  theme: { default: "light" },
  scrollSpeed: { type: "int", default: 4, min: 1, max: 10 },
  layout: { default: "scroll" },
};

/** WinKAS booking overview. */
export const winkasSpec = {
  location: { default: "" },
  sub_locations: { type: "list" },
  scroll_speed: { type: "int", default: 5, min: 1 },
  skipped_events_title: { type: "list" },
  skipped_events_booked_by: { type: "list" },
};

/** KMD Foreningsportalen booking overview. */
export const kmdForeningsportalenSpec = {
  location: { default: "" },
  sub_locations: { type: "list" },
  scroll_speed: { type: "int", default: 5, min: 1 },
  skipped_events: { type: "list" },
  skipped_events_booked_by: { type: "list" },
};

/** DDF opening hours. `baseURL` is the municipality's own API root. */
export const ddfOpeningHoursSpec = {
  baseURL: { default: "" },
  branchID: { default: "" },
  days: { default: "1" },
  dateHeaderFontSize: { default: "" },
  listElementFontSize: { default: "" },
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
  ...ddfEventsCommonSpec,
  layout: { default: "vertical" },
  slideDuration: { type: "int", default: 10, min: 1 },
  showTitle: { type: "bool", default: true },
  showSubtitle: { type: "bool", default: false },
  showDescription: { type: "bool", default: false },
  showQr: { type: "bool", default: true },
  showDateTime: { type: "bool", default: true },
  showLocation: { type: "bool", default: true },
  // Legacy single-value mirrors of libraries/categories, still read by the
  // backend and by slides saved before the lists existed.
  library: { default: "" },
  category: { default: "" },
};

/** DDF events, one scrolling marquee. */
export const ddfEventsMarqueeSpec = {
  ...ddfEventsCommonSpec,
  theme: { default: "dark" },
  scrollSpeed: { type: "int", default: 4, min: 1 },
  showLocation: { type: "bool", default: true },
};
