// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Owns the WebSocket connection to the collab-server sidecar: creates the
// Y.Doc + provider for a slideshow room and exposes a "ready" promise that
// resolves once the server has synced (and seeded) the document.

import { WebsocketProvider } from "y-websocket";
import { Y, isDocEmpty } from "./collabYjs.js";
import { deriveCollabServiceFromHostname } from "../../../../../utils/constants.js";
import { token, selectedBranchID } from "../../../../../utils/utils.js";

// How long to wait after initial sync for the server-side seed (a Django round
// trip in bindState) to arrive, before treating the doc as a legitimately
// empty slideshow.
const SEED_GRACE_MS = 3000;

function waitForSeedOrTimeout(ydoc) {
  return new Promise((resolve) => {
    if (!isDocEmpty(ydoc)) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ydoc.off("update", onUpdate);
      resolve();
    };
    const onUpdate = () => {
      if (!isDocEmpty(ydoc)) finish();
    };
    const timer = setTimeout(finish, SEED_GRACE_MS);
    ydoc.on("update", onUpdate);
  });
}

/**
 * Connect to the collab room for `slideshowId`.
 * @returns {Promise<{ydoc, provider, awareness}>} resolved once synced+seeded.
 * @throws if the connection is rejected (auth) or never syncs in time.
 */
export function connectCollab(slideshowId, { connectTimeoutMs = 10000 } = {}) {
  const ydoc = new Y.Doc();
  const wsBase = deriveCollabServiceFromHostname();
  const provider = new WebsocketProvider(
    wsBase,
    `slideshow:${slideshowId}`,
    ydoc,
    {
      params: { token: token || "", branch_id: String(selectedBranchID || "") },
    },
  );

  return new Promise((resolve, reject) => {
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      provider.destroy();
      reject(new Error("collab: timed out connecting to editing server"));
    }, connectTimeoutMs);

    const onSync = async (isSynced) => {
      if (!isSynced || settled) return;
      await waitForSeedOrTimeout(ydoc);
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ ydoc, provider, awareness: provider.awareness });
    };

    // The server closes the socket on auth failure; y-websocket auto-retries,
    // so we don't reject on a single disconnect — the connectTimeout guards
    // the "never authorizes" case.
    function cleanup() {
      clearTimeout(timer);
      provider.off("sync", onSync);
    }

    provider.on("sync", onSync);
  });
}
