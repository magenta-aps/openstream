/**
 * Wayfinding on a physical screen (WAYFINDING_SPEC.md §7.1, §7.8, §8.1).
 *
 * The player data comes from /api/wayfinding-systems/<id>/player/?display=
 * <displayWebsiteId>: the backend resolves which screen marker the display
 * stands at. The last payload and the map images are kept in the browser, so
 * the screen keeps working with the last known data when the network or the
 * backend is down.
 */
import { BASE_URL } from "../constants.js";
import { setBusy } from "./busy.js";
import { WayfindingView } from "./view/index.js";

const IMAGE_CACHE = "openstream-wayfinding-images";
const objectUrls = new Map();

const storageKey = (kind, id) => `wayfinding:${kind}:${id}`;

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the screen just won't work offline.
  }
}

/** The active-content item that is a wayfinding system, if any. */
export function wayfindingItem(activeContent) {
  return activeContent?.items?.find((item) => item.wayfinding_system) || null;
}

/** Remember active content that shows wayfinding, for offline starts. */
export function rememberActiveContent(displayId, activeContent) {
  if (wayfindingItem(activeContent)) {
    writeStorage(storageKey("active", displayId), activeContent);
  }
}

export function rememberedActiveContent(displayId) {
  return readStorage(storageKey("active", displayId));
}

function headers(apiKey, token) {
  if (apiKey) return { "X-API-KEY": apiKey };
  if (token) return { Authorization: `Bearer ${token}` };
  return {};
}

/** The player payload for a system, falling back to the cached one. */
export async function loadPlayerData({
  systemId,
  displayId,
  screenId,
  apiKey,
  token,
}) {
  const query = displayId
    ? `display=${displayId}`
    : screenId
      ? `screen=${screenId}`
      : "";
  const key = storageKey(
    "payload",
    `${systemId}:${displayId || screenId || ""}`,
  );
  try {
    const response = await fetch(
      `${BASE_URL}/api/wayfinding-systems/${systemId}/player/?${query}`,
      { headers: headers(apiKey, token) },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    writeStorage(key, payload);
    return payload;
  } catch (error) {
    const cached = readStorage(key);
    if (cached) return cached;
    throw error;
  }
}

/**
 * A URL for a map image that also works offline: the image is stored in the
 * Cache API under the map id and the system version, and served from there.
 */
export async function cachedImageUrl(url, map, version = "") {
  if (!("caches" in window) || !url) return url;
  const key = `${BASE_URL}/wayfinding-map/${map.id}?v=${encodeURIComponent(version)}`;
  if (objectUrls.has(key)) return objectUrls.get(key);
  try {
    const cache = await caches.open(IMAGE_CACHE);
    let response = await cache.match(key);
    if (!response) {
      const fetched = await fetch(url);
      if (!fetched.ok) return url;
      // Drop this map's images from older versions.
      const prefix = `${BASE_URL}/wayfinding-map/${map.id}?`;
      for (const request of await cache.keys()) {
        if (request.url.startsWith(prefix)) await cache.delete(request);
      }
      await cache.put(key, fetched.clone());
      response = fetched;
    }
    const objectUrl = URL.createObjectURL(await response.blob());
    objectUrls.set(key, objectUrl);
    return objectUrl;
  } catch {
    return url;
  }
}

/**
 * Show a wayfinding system in `container` for the display. Returns the view.
 * `source` names the busy source for deferred reloads.
 */
export async function mountWayfinding(
  container,
  {
    systemId,
    displayId = null,
    screenId = null,
    apiKey = null,
    token = null,
    source = "wayfinding",
    interactive = true,
  },
) {
  let version = "";
  const view = new WayfindingView(container, {
    interactive,
    onBusyChange: (busy) => setBusy(source, busy),
    imageUrl: (url, map) => cachedImageUrl(url, map, version),
  });
  const payload = await loadPlayerData({
    systemId,
    displayId,
    screenId,
    apiKey,
    token,
  });
  version = payload.system.updated_at || "";
  view.setData(payload);
  return view;
}
