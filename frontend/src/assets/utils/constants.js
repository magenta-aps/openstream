// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
// Decide BASE_URL in this priority:
// 1. If a build-time VITE_BASE_URL is provided use it (import.meta.env)
// 2. Otherwise derive from current page hostname (runtime):
//    - localhost -> http://localhost:8000
//    - test.openstream.dk -> https://api.test.openstream.dk
//    - staging.openstream.dk -> https://api.staging.openstream.dk
//    - openstream.dk -> https://api.openstream.dk
// 3. Fallback to http://localhost:8000

function deriveBaseFromHostname() {
  if (typeof window === "undefined" || !window.location) return null;
  const host = window.location.hostname;

  if (host === "localhost" || host === "127.0.0.1") {
    return "http://localhost:8000";
  }

  if (host === "192.168.1.178") {
    return "http://192.168.1.178:8000";
  }

  // handle subdomains like app.test.openstream.dk by matching suffix
  if (host.endsWith(".test.openstream.dk") || host === "test.openstream.dk") {
    return "https://api.test.openstream.dk";
  }

  if (
    host.endsWith(".staging.openstream.dk") ||
    host === "staging.openstream.dk"
  ) {
    return "https://api.staging.openstream.dk";
  }

  if (host === "openstream.dk" || host.endsWith(".openstream.dk")) {
    // For production and other subdomains, point to api.openstream.dk
    return "https://api.openstream.dk";
  }

  return null;
}

export function derivePollingServiceFromHostname() {
  const host = window.location.hostname;

  if (host === "test.openstream.dk") {
    return "https://polling.test.openstream.dk/events";
  }

  if (host === "staging.openstream.dk") {
    return "https://polling.staging.openstream.dk/events";
  }

  if (host === "openstream.dk") {
    return "https://polling.openstream.dk/events";
  } else return `http://${window.location.hostname}:3000/events`;
}

/**
 * Create an EventSource against the polling service with connection logging
 * wired up. Callers attach their own "custom-event" listeners.
 */
export function createLiveReloadEventSource() {
  console.log("Initializing live reload via SSE");
  const eventSource = new EventSource(derivePollingServiceFromHostname());

  // Check connection status
  eventSource.onopen = () => {
    console.log("[sse] connection established at", new Date().toISOString());
  };

  // Handle errors (like server going down)
  eventSource.onerror = (err) => {
    console.error("[sse] error", err);
  };

  return eventSource;
}

export const BASE_URL =
  //import.meta.env.VITE_BASE_URL ||
  deriveBaseFromHostname() || "http://localhost:8000";

/**
 * Base WebSocket URL of the collab-server sidecar (no trailing slash, no room).
 * Mirrors derivePollingServiceFromHostname(): per-env hosts, with a localhost
 * dev fallback on :3001.
 */
export function deriveCollabServiceFromHostname() {
  const host = window.location.hostname;

  if (host === "test.openstream.dk") {
    return "wss://collab.test.openstream.dk";
  }
  if (host === "staging.openstream.dk") {
    return "wss://collab.staging.openstream.dk";
  }
  if (host === "openstream.dk") {
    return "wss://collab.openstream.dk";
  }
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${host}:3001`;
}

/**
 * Special-save sessions (?special_save=true|1) resolve asset ids to direct
 * URLs at save time (resolveSlidesForSpecialSave); the collab write-back
 * persists the canonical doc without that transform, so those sessions must
 * stay on the legacy HTTP autosave path. Inlined here (instead of importing
 * specialSaveUtils' SPECIAL_SAVE_ENABLED) because utils.js imports this
 * module.
 */
function isSpecialSaveSession() {
  const value = new URLSearchParams(window.location.search).get("special_save");
  return value === "true" || value === "1";
}

/**
 * Multiplayer editing feature flag. Off unless the page context explicitly
 * enables it (injected as window.COLLAB_ENABLED by the frontend server), so
 * production keeps the existing single-user HTTP autosave path until opt-in.
 */
export const COLLAB_ENABLED =
  typeof window !== "undefined" &&
  window.COLLAB_ENABLED === true &&
  !isSpecialSaveSession();
