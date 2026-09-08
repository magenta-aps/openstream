// Fetching an organisation's themes, for whichever document needs them.
//
// Kept apart from orgTheme.js so that module stays pure — it turns a theme
// record into tokens and nothing else, which is what lets it be unit-tested and
// imported by the editor without dragging a network call along. This is the one
// place that knows the endpoint and how a caller proves it may read it.
//
// Shaped like utils/textFormattingSettings.js: a module-level cache, one
// in-flight request shared by every caller, and a silent fall back to "no
// organisation themes" on failure. That last part is the important one — a
// screen whose network hiccups must keep rendering on the built-in theme, not
// stop rendering.

const NO_THEMES = { mode: "additive", defaultThemeId: null, themes: [] };

let cached = null;
let inFlight = null;

/**
 * How the caller may read the themes.
 *
 * A signed-in user sends a bearer token. A display has no user at all: it sends
 * the branch-scoped API key its player was set up with, and identifies itself
 * by screen rather than by organisation, because a screen knows its own id and
 * not necessarily which organisation it belongs to. The backend accepts both —
 * see resolve_org_for_display_read in app/views/assets.py.
 *
 * @param {Object} options
 * @param {string} [options.baseUrl]
 * @param {string} [options.organisationId]
 * @param {string} [options.displayWebsiteId]
 * @param {string} [options.token]
 * @param {string} [options.apiKey]
 * @returns {{url: string, headers: Object}|null} null when there is nothing to
 *   identify the organisation with, in which case there is no request to make.
 */
function buildRequest({
  baseUrl,
  organisationId,
  displayWebsiteId,
  token,
  apiKey,
}) {
  const headers = {};

  if (apiKey) headers["X-API-KEY"] = apiKey;
  else if (token) headers["Authorization"] = `Bearer ${token}`;

  // displayWebsiteId first: on a player both may be present, and the screen id
  // is the one the API key is checked against.
  if (displayWebsiteId) {
    return {
      url: `${baseUrl}/api/slide-themes/?displayWebsiteId=${encodeURIComponent(displayWebsiteId)}`,
      headers,
    };
  }

  if (organisationId) {
    return {
      url: `${baseUrl}/api/slide-themes/?organisation_id=${encodeURIComponent(organisationId)}`,
      headers,
    };
  }

  return null;
}

/**
 * The organisation's themes and theme policy, fetched at most once per document.
 *
 * @param {Object} options See buildRequest.
 * @returns {Promise<{mode: string, defaultThemeId: number|null, themes: Array}>}
 */
export function fetchOrgThemes(options = {}) {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;

  const request = buildRequest(options);

  if (!request) {
    cached = NO_THEMES;
    return Promise.resolve(cached);
  }

  inFlight = fetch(request.url, { headers: request.headers })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      cached = data
        ? {
            mode: data.mode ?? "additive",
            defaultThemeId: data.default_theme_id ?? null,
            themes: Array.isArray(data.themes) ? data.themes : [],
          }
        : NO_THEMES;

      return cached;
    })
    .catch((error) => {
      // Deliberately not surfaced: the caller's fallback is the built-in theme,
      // which is a working slide. A screen that stopped rendering because a
      // settings request failed would be a far worse outcome than one rendering
      // in the colours it shipped with.
      console.warn("Could not load organisation themes:", error);
      cached = NO_THEMES;

      return cached;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

/** One theme by id, or null. */
export async function fetchOrgTheme(pk, options = {}) {
  const { themes } = await fetchOrgThemes(options);

  return themes.find((theme) => theme.id === pk) ?? null;
}

/** Drop the cache, so the next call refetches. For tests and for the editor. */
export function resetOrgThemes() {
  cached = null;
  inFlight = null;
}
