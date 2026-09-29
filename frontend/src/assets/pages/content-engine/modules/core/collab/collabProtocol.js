// The collab-server protocol version this bundle speaks. It goes into every
// room URL (".../v<N>/<room>") and flush URL ("/v<N>/flush/<room>"), and the
// sidecar refuses any other version, so a tab still running an older bundle
// cannot write to the shared documents after a deploy that bumps it.
//
// Keep in sync with COLLAB_PROTOCOL_VERSION in collab-server/main.js
// (collabProtocol.test.js fails if they differ). Bump it
// only when old tabs must stop writing (e.g. a migration rewrote content they
// would write back in the old shape); other releases keep it, so open tabs
// reconnect across the deploy without losing their edits.
//
// The version being in the path, not a query param, also matters: y-websocket
// names its cross-tab BroadcastChannel after the URL path, so an old and a new
// tab in one browser land on different channels and can't relay edits either.

import { COLLAB_URL } from "../../../../../utils/constants.js";

const COLLAB_PROTOCOL_VERSION = 2;

// Close code the sidecar uses for a client on another protocol version.
export const PROTOCOL_MISMATCH_CLOSE_CODE = 4426;

/** WebSocket base URL for rooms, version segment included. */
export function collabWsBase() {
  return `${COLLAB_URL}/v${COLLAB_PROTOCOL_VERSION}`;
}

/** HTTP base URL for the sidecar's unversioned endpoints (e.g. /healthz). */
export function collabHttpRoot() {
  return String(COLLAB_URL || "").replace(/^ws/, "http");
}

/** HTTP base URL for the sidecar's versioned endpoints (e.g. /flush). */
export function collabHttpBase() {
  return `${collabHttpRoot()}/v${COLLAB_PROTOCOL_VERSION}`;
}
