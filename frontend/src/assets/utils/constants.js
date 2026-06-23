// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Runtime configuration is injected by the Express server into
// window.OPENSTREAM_CONTEXT (see frontend/server/main.js) from environment
// variables. Nothing here is derived from the page hostname anymore, so the
// app works unchanged on-prem and behind a TLS-terminating proxy.

const ctx = window.OPENSTREAM_CONTEXT;

if (!ctx?.baseUrl) throw new Error("OPENSTREAM_CONTEXT.baseUrl is not set");
if (!ctx?.pollingUrl)
  throw new Error("OPENSTREAM_CONTEXT.pollingUrl is not set");
if (!ctx?.collabUrl) throw new Error("OPENSTREAM_CONTEXT.collabUrl is not set");

export const BASE_URL = ctx.baseUrl;
export const POLLING_URL = ctx.pollingUrl;

/**
 * Base WebSocket URL of the collab-server sidecar (no trailing slash, no room).
 * Injected from the COLLAB_URL env var so the collab editor works on-prem and
 * behind a TLS-terminating proxy (e.g. wss://collab.<host>).
 */
export const COLLAB_URL = ctx.collabUrl;

/**
 * Create an EventSource against the polling service with connection logging
 * wired up. Callers attach their own "custom-event" listeners.
 */
export function createLiveReloadEventSource() {
  console.log("Initializing live reload via SSE");
  const eventSource = new EventSource(POLLING_URL);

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
