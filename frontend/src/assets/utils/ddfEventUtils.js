// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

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
      const libraryList = normalizedLibraries.join(",");
      params.set("libraries", libraryList);
      // Retain backward compatibility with earlier API versions.
      params.set("branches", libraryList);
      params.set("library", normalizedLibraries[0]);
    } else if (library) {
      const normalizedLibrary = library.toLowerCase().trim();
      params.set("library", normalizedLibrary);
      params.set("branches", normalizedLibrary);
    }

    // In automatic mode, apply category filtering
    // In manual mode, don't filter by categories - show all selected events
    if (selectionMode !== "manual") {
      const normalizedCategories = categories
        .map((cat) => cat.toLowerCase().trim())
        .filter((cat) => cat.length > 0);
      if (normalizedCategories.length > 0) {
        const categoryList = normalizedCategories.join(",");
        params.set("categories", categoryList);
        params.set("category", normalizedCategories[0]);
      } else if (category) {
        params.set("category", category.toLowerCase().trim());
      }
    }

    if (selectionMode === "manual") {
      params.set("selectionMode", "manual");
      if (selectedEventIds.length > 0) {
        params.set("eventIds", selectedEventIds.join(","));
      }
    }

    const response = await fetch(
      `${baseUrl}/api/ddf/events?${params.toString()}`,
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
