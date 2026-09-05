// Shared helpers for DDF (Det Digitale Folkebibliotek) event slide types.
// Used both by the runtime slides (slide-types/ddf-events*) and the editor
// configuration modules (content-engine slideTypes/types/ddfEvents*).

export function normalizeEventId(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  return text ? text.toLowerCase() : "";
}

const FREE_KEYWORDS = [
  "gratis",
  "free",
  "fri entre",
  "fri entré",
  "fri adgang",
];

function isFreeText(lower) {
  return FREE_KEYWORDS.some((keyword) => lower.includes(keyword));
}

function stripNonNumeric(lower) {
  return lower.replace(/[\u00a0\s]+/g, "").replace(/[^0-9.,-]/g, "");
}

function resolveDecimalSeparator(str, commaCount, dotCount) {
  if (commaCount > 0 && dotCount > 0) {
    return str.lastIndexOf(",") > str.lastIndexOf(".")
      ? str.replace(/\./g, "")
      : str.replace(/,/g, "");
  }
  if (commaCount === 1 && dotCount === 0) return str.replace(/,/g, ".");
  if (commaCount > 1 && dotCount === 0) return str.replace(/,/g, "");
  if (dotCount > 1 && commaCount === 0) return str.replace(/\./g, "");
  return str;
}

export function normalizePriceValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  const str = String(value).trim();
  if (!str) return null;

  const lower = str.toLowerCase();
  if (isFreeText(lower)) return 0;

  const numeric = stripNonNumeric(lower);
  if (!numeric) return null;

  const commaCount = (numeric.match(/,/g) || []).length;
  const dotCount = (numeric.match(/\./g) || []).length;
  const resolved = resolveDecimalSeparator(numeric, commaCount, dotCount);

  const parsed = Number(resolved);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isEventFree(event) {
  if (!event || !Array.isArray(event.ticket_categories)) return true;

  // Check if all ticket categories have price value of 0
  return event.ticket_categories.every((category) => {
    const price = normalizePriceValue(category?.price?.value);
    return price === null || price === 0;
  });
}

/**
 * Human-readable minimum price for an event ("Gratis" / "150 DKK").
 * `freeLabel` and `lowercaseCurrency` allow the editor preview to use a
 * translated label and lowercase currency.
 */
export function getEventPrice(
  event,
  { freeLabel = "Gratis", lowercaseCurrency = false } = {},
) {
  if (
    !event ||
    !Array.isArray(event.ticket_categories) ||
    event.ticket_categories.length === 0
  ) {
    return freeLabel;
  }

  // Get the minimum price from all ticket categories
  const prices = event.ticket_categories
    .map((category) => normalizePriceValue(category?.price?.value))
    .filter((price) => price !== null);

  if (prices.length === 0 || prices.every((price) => price === 0)) {
    return freeLabel;
  }

  const minPrice = Math.min(...prices);
  let currency = event.ticket_categories[0]?.price?.currency || "DKK";
  if (lowercaseCurrency) currency = String(currency).toLowerCase();
  const formattedPrice = Number.isFinite(minPrice)
    ? minPrice.toLocaleString("da-DK", {
        minimumFractionDigits: minPrice % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })
    : "0";

  return `${formattedPrice} ${currency}`;
}

function trimmedText(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

/**
 * The off-site venue of an event (`address.locationAdditional`), or "" when it
 * has none. Mirrors the backend's `get_event_location_additional`.
 *
 * Distinct from getEventVenue, which falls back to the branch name so it always
 * has something to display: this tells "held at a named venue" apart from "held
 * at its own branch", which callers need when a venue and a branch share a name
 * ("Fredericia Bibliotek" and "Brønshøj Bibliotek" are both).
 */
export function getEventOffsiteVenue(event) {
  return trimmedText(event?.address?.locationAdditional);
}

/**
 * The place an event is held, and the only location text the slides show.
 *
 * This mirrors the libraries' own event overviews exactly: they print
 * `address.locationAdditional` when it is set and the branch name otherwise,
 * on a single line. `address.location` is deliberately not part of it — on
 * their pages it appears only in an unlabelled row on the event detail page,
 * and the values are a grab bag of rooms ("Foredragssalen"), street addresses
 * ("Wagnersvej 19, 2450 København SV.") and verbatim repeats of the venue
 * ("Glashjørnet, Hovedbiblioteket"), so appending it produced stuttered lines
 * like "Caféhaven, Caféhaven".
 *
 * Branches are narrowed to `selectedLibraries` when a selection is active.
 */
export function getEventVenue(event, selectedLibraries) {
  const additional = getEventOffsiteVenue(event);
  if (additional) return additional;

  const branches = Array.isArray(event?.branches) ? event.branches : [];
  // Branch names occasionally carry stray whitespace in the API data, so trim
  // before comparing them against the selected libraries.
  const names = branches.map(trimmedText).filter(Boolean);
  const selected =
    selectedLibraries && selectedLibraries.size > 0
      ? names.filter((name) => selectedLibraries.has(name.toLowerCase()))
      : names;

  // The API has already filtered the events down to the selected libraries, so
  // narrowing to nothing means the two sides disagree on how a name was split
  // — show the real branch rather than an empty location line.
  return (selected.length > 0 ? selected : names).join(", ");
}

/**
 * Set used to narrow an event's branches to the libraries a slide selected.
 *
 * Entries are matched case-insensitively, and each value contributes both
 * itself and its comma-separated pieces: a branch name may contain a comma
 * ("Biblioteksvogne, servicepunkter og bogbilen"), so callers that kept such a
 * value intact and older callers that split it both match.
 */
export function buildLibraryMatchSet(libraries) {
  const set = new Set();

  for (const library of Array.isArray(libraries) ? libraries : []) {
    const whole = trimmedText(library).toLowerCase();
    if (!whole) continue;

    set.add(whole);
    for (const piece of whole.split(",")) {
      const trimmed = piece.trim();
      if (trimmed) set.add(trimmed);
    }
  }

  return set;
}

/**
 * Append a list to a URLSearchParams as repeated parameters — `?key=a&key=b`,
 * never one joined value.
 *
 * The events API accepts both forms, but it falls back to splitting a value on
 * commas, and every list it takes carries text that can contain one: branch and
 * venue names do, and an event identifier falls back to `title|start` when the
 * feed supplies no id (see getEventIdCandidates below). One parameter per entry
 * lets the backend match the whole value against the names it knows before it
 * reaches that fallback, rather than guessing where an entry ends.
 *
 * Entries are trimmed and empty ones dropped, so an empty list appends
 * nothing instead of reaching the backend as a literal "undefined".
 *
 * @param {URLSearchParams} params Mutated in place.
 * @param {string} key
 * @param {Array<string|number>} values
 */
export function appendListParam(params, key, values) {
  if (!Array.isArray(values)) return;

  values.forEach((value) => {
    const text = String(value ?? "").trim();
    if (text) params.append(key, text);
  });
}

export function getEventIdCandidates(event) {
  const candidates = [];
  if (!event || typeof event !== "object") return candidates;

  const keys = [
    "id",
    "event_id",
    "eventId",
    "record_id",
    "recordId",
    "uuid",
    "slug",
  ];

  keys.forEach((key) => {
    const value = event[key];
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (text) candidates.push(text);
  });

  if (typeof event?.url === "string") {
    const text = event.url.trim();
    if (text) candidates.push(text);
  }

  if (event?.title && event?.date_time?.start) {
    const text = `${event.title}|${event.date_time.start}`.trim();
    if (text) candidates.push(text);
  }

  return candidates;
}

function getPrimaryEventId(event) {
  const candidates = getEventIdCandidates(event);
  return candidates.length > 0 ? candidates[0] : "";
}

/**
 * Filter events by free/paid visibility (automatic mode only).
 */
function filterEventsByPrice(events, { showFreeEvents, showPaidEvents }) {
  if (showFreeEvents && showPaidEvents) return events;

  return events.filter((event) => {
    const isFree = isEventFree(event);
    return (showFreeEvents && isFree) || (showPaidEvents && !isFree);
  });
}

/**
 * Keep only manually selected events, preserving the selection order.
 */
function orderEventsBySelection(events, selectedEventIds) {
  const orderLookup = new Map();
  selectedEventIds.forEach((id, index) => {
    const normalized = normalizeEventId(id);
    if (normalized) orderLookup.set(normalized, index);
  });

  return events
    .filter((event) => {
      const normalizedId = normalizeEventId(getPrimaryEventId(event));
      return orderLookup.has(normalizedId);
    })
    .sort((a, b) => {
      const aId = normalizeEventId(getPrimaryEventId(a));
      const bId = normalizeEventId(getPrimaryEventId(b));
      const aOrder = orderLookup.has(aId)
        ? orderLookup.get(aId)
        : Number.MAX_SAFE_INTEGER;
      const bOrder = orderLookup.has(bId)
        ? orderLookup.get(bId)
        : Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder;
    });
}

/**
 * Fetch DDF events with the standard query parameters, free/paid filtering
 * and manual-selection ordering applied. Returns the events array, or null
 * when the request failed.
 */
export async function fetchDdfEvents({
  baseUrl,
  headers,
  kommune = "",
  days,
  libraries = [],
  library = "",
  locations = [],
  categories = [],
  category = "",
  selectionMode = "automatic",
  selectedEventIds = [],
  showFreeEvents = true,
  showPaidEvents = true,
}) {
  try {
    const params = new URLSearchParams();
    if (kommune) params.set("kommune", kommune);
    if (days !== undefined && days !== null) {
      params.set("days", String(days));
    }

    const normalizedLibraries = libraries
      .map((lib) => lib.toLowerCase().trim())
      .filter((lib) => lib.length > 0);
    if (normalizedLibraries.length > 0) {
      appendListParam(params, "libraries", normalizedLibraries);
      // Retain backward compatibility with earlier API versions.
      appendListParam(params, "branches", normalizedLibraries);
      params.set("library", normalizedLibraries[0]);
    } else if (library) {
      const normalizedLibrary = library.toLowerCase().trim();
      params.set("library", normalizedLibrary);
      params.set("branches", normalizedLibrary);
    }

    // Selected off-site venues are additive: they widen the result set beyond
    // the selected libraries rather than narrowing it.
    appendListParam(
      params,
      "locations",
      locations.map((location) => String(location).toLowerCase()),
    );

    // In automatic mode, apply category filtering
    // In manual mode, don't filter by categories - show all selected events
    if (selectionMode !== "manual") {
      const normalizedCategories = categories
        .map((cat) => cat.toLowerCase().trim())
        .filter((cat) => cat.length > 0);
      if (normalizedCategories.length > 0) {
        appendListParam(params, "categories", normalizedCategories);
        params.set("category", normalizedCategories[0]);
      } else if (category) {
        params.set("category", category.toLowerCase().trim());
      }
    }

    if (selectionMode === "manual") {
      params.set("selectionMode", "manual");
      appendListParam(params, "eventIds", selectedEventIds);
    }

    const response = await fetch(
      `${baseUrl}/api/ddf/events/?${params.toString()}`,
      { method: "GET", headers },
    );

    if (!response.ok) {
      console.error(
        "Failed to fetch events:",
        response.status,
        response.statusText,
      );
      return null;
    }

    const data = await response.json();
    let events = Array.isArray(data) ? [...data] : [];

    // In automatic mode, filter events by price if needed
    // In manual mode, show all selected events regardless of price filters
    if (selectionMode !== "manual") {
      events = filterEventsByPrice(events, { showFreeEvents, showPaidEvents });
    }

    if (selectionMode === "manual" && selectedEventIds.length > 0) {
      events = orderEventsBySelection(events, selectedEventIds);
    }

    return events;
  } catch (error) {
    console.error("Error fetching events:", error);
    return null;
  }
}
