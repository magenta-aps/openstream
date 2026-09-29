// Owns the WebSocket connection to the collab-server sidecar: creates the
// Y.Doc + provider for a slideshow room and exposes a "ready" promise that
// resolves once the server has synced (and seeded) the document.

import { WebsocketProvider } from "y-websocket";
import { Y, isDocEmpty } from "./collabYjs.js";
import { createTimeline } from "./collabTiming.js";
import { initConnectionStatus } from "./collabStatus.js";
import {
  PROTOCOL_MISMATCH_CLOSE_CODE,
  collabHttpRoot,
  collabWsBase,
} from "./collabProtocol.js";
import { token, selectedBranchID } from "../../../../../utils/utils.js";
import { gettext } from "../../../../../utils/locales.js";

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
 * Connect to an arbitrary collab room.
 * @returns {Promise<{ydoc, provider, awareness}>} resolved once synced+seeded.
 * @throws if the connection is rejected (auth) or never syncs in time.
 */
// Generous on purpose: in development (notably Firefox) the WebSocket can be
// slow to authenticate, so a tight timeout would spuriously fail the connect.
function connectRoom(roomName, params, { connectTimeoutMs = 100000 } = {}) {
  const ydoc = new Y.Doc();
  const wsBase = collabWsBase();
  const timeline = createTimeline(roomName);
  const provider = new WebsocketProvider(wsBase, roomName, ydoc, { params });
  // Wire the banner/indicator up immediately (not just once connected) so a
  // slow or failing *initial* connect is visible too — otherwise the editor
  // silently retries for up to connectTimeoutMs with no user message.
  initConnectionStatus(provider);

  // y-websocket creates the underlying WebSocket synchronously on the first
  // attempt, so provider.ws should be non-null (readyState 0 = CONNECTING) here
  // at t~=0. If "ws-connected" is then slow, the socket existed the whole time
  // but the BROWSER held it in CONNECTING — i.e. connection-pool/queue
  // throttling, not the app and not the library. readyState 1 = OPEN.
  timeline.mark(
    "ws-created",
    `(exists=${Boolean(provider.ws)} readyState=${provider.ws?.readyState ?? "null"})`,
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    let wsMarked = false;

    // Plain-HTTP probe to the same collab host, run in parallel with the WS
    // connect. Splits a slow "ws-connected" into:
    //   probe also slow -> reaching the host is slow (DNS / TLS / proxy) — a
    //                      transport problem that hits every request.
    //   probe fast       -> the WS *upgrade* path specifically is slow (proxy
    //                      mishandling Upgrade, connection queue), not plain
    //                      HTTP to the host.
    const healthUrl = collabHttpRoot() + "/healthz";
    const probeStart = performance.now();
    fetch(healthUrl, { mode: "no-cors", cache: "no-store" })
      .then(() =>
        timeline.mark(
          "health-probe",
          `(${(performance.now() - probeStart).toFixed(0)}ms ok)`,
        ),
      )
      .catch(() =>
        timeline.mark(
          "health-probe",
          `(${(performance.now() - probeStart).toFixed(0)}ms failed)`,
        ),
      );

    // Event-loop lag probe: a timer that should fire every LAG_MS; how late it
    // actually fires measures main-thread blocking during the connect window.
    // This disambiguates a slow "ws-connected":
    //   high maxLag  -> the main thread is starved (page-load work is blocking
    //                   the WS onopen callback) — a frontend problem.
    //   low  maxLag  -> the thread is idle but the socket still won't open —
    //                   transport/queueing (browser per-host connection cap,
    //                   proxy) — not the main thread.
    const LAG_MS = 100;
    let maxLag = 0;
    let lagExpected = performance.now() + LAG_MS;
    const lagTimer = setInterval(() => {
      const now = performance.now();
      const lag = now - lagExpected;
      if (lag > maxLag) maxLag = lag;
      lagExpected = now + LAG_MS;
    }, LAG_MS);

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      timeline.mark(
        "TIMEOUT",
        `(${provider.wsUnsuccessfulReconnects} failed attempts, maxLag ${maxLag.toFixed(0)}ms)`,
      );
      provider.destroy();
      reject(new Error("collab: timed out connecting to editing server"));
    }, connectTimeoutMs);

    // First successful WS upgrade — isolates the connect+authorize round trip
    // (the collab-server hits Django to authorize) from the later sync/seed.
    const onStatus = (e) => {
      if (e.status === "connected" && !wsMarked) {
        wsMarked = true;
        timeline.mark(
          "ws-connected",
          `(${provider.wsUnsuccessfulReconnects} prior failed attempts, maxLag ${maxLag.toFixed(0)}ms)`,
        );
      } else if (e.status !== "connected") {
        // Every backoff/reconnect cycle shows up here; if "ws-connected" is
        // slow, these reveal whether the socket is opening-then-closing.
        timeline.mark(
          `status:${e.status}`,
          `(attempt #${provider.wsUnsuccessfulReconnects})`,
        );
      }
    };

    // The close code/reason is the actual cause of a slow connect: 1006 =
    // abnormal/network (never reached server, proxy idle-timeout), other codes
    // = server closed it (our upgrade handler 400/403 closes the socket).
    const onClose = (event) => {
      timeline.mark(
        "connection-close",
        `(code=${event?.code ?? "?"} reason="${event?.reason || ""}" attempt #${provider.wsUnsuccessfulReconnects})`,
      );
      // The sidecar speaks another protocol version and will refuse every
      // retry (initConnectionStatus has already stopped them), so fail now
      // rather than after connectTimeoutMs. destroy() is deferred: y-websocket
      // emits this event while provider.ws is still the closing socket, so
      // destroying now would run its close handling a second time.
      if (event?.code === PROTOCOL_MISMATCH_CLOSE_CODE && !settled) {
        settled = true;
        cleanup();
        setTimeout(() => provider.destroy());
        reject(
          new Error(
            gettext(
              "A new version of OpenStream is available. Reload the page to keep editing.",
            ),
          ),
        );
      }
    };
    const onError = () => {
      timeline.mark(
        "connection-error",
        `(attempt #${provider.wsUnsuccessfulReconnects})`,
      );
    };

    const onSync = async (isSynced) => {
      if (!isSynced || settled) return;
      timeline.mark("synced");
      await waitForSeedOrTimeout(ydoc);
      if (settled) return;
      settled = true;
      cleanup();
      timeline.mark("seeded", isDocEmpty(ydoc) ? "(empty/grace-timeout)" : "");
      resolve({ ydoc, provider, awareness: provider.awareness, timeline });
    };

    // The server closes the socket on auth failure; y-websocket auto-retries,
    // so we don't reject on a single disconnect — the connectTimeout guards
    // the "never authorizes" case.
    function cleanup() {
      clearTimeout(timer);
      clearInterval(lagTimer);
      provider.off("sync", onSync);
      provider.off("status", onStatus);
      provider.off("connection-close", onClose);
      provider.off("connection-error", onError);
    }

    provider.on("status", onStatus);
    provider.on("connection-close", onClose);
    provider.on("connection-error", onError);
    provider.on("sync", onSync);
  });
}

// Slideshow room: authorized by branch access.
export function connectCollab(slideshowId, opts) {
  return connectRoom(
    `slideshow:${slideshowId}`,
    { token: token || "", branch_id: String(selectedBranchID || "") },
    opts,
  );
}

// Template room: authorized by scope (org/global/suborg) on the Django side
// from the room name; only the user token is needed as a param.
export function connectCollabTemplate(scope, templateId, opts) {
  return connectRoom(
    `template:${scope}:${templateId}`,
    { token: token || "" },
    opts,
  );
}
