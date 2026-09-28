// Collaborative-editing sidecar for the content-engine.
//
// Responsibilities (see ./DESIGN.md):
//   - Run a y-websocket server alongside Django/gunicorn.
//   - One Y.Doc per slideshow, room name = "slideshow:<id>".
//   - Authorize every WebSocket connection against Django before joining a room,
//     reusing the exact branch/slideshow access rules the REST API enforces.
//   - Seed each room's Y.Doc from Django on cold start and debounce-write changes
//     back to Django (lib/persistence.js).

import http from "http";
import express from "express";
import { WebSocketServer } from "ws";
import { docs, setupWSConnection } from "y-websocket/bin/utils";

// Use the same (CommonJS) Yjs instance as y-websocket — see lib/slidesDoc.js.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Y = require("yjs");

import { authorizeRoom, hasServiceKey } from "./lib/django.js";
import { parseRoom } from "./lib/slidesDoc.js";
import { setupPersistence, flushAll, flushRoom } from "./lib/persistence.js";

const PORT = Number(process.env.PORT || 3001);

// Clients address rooms as ".../v<N>/<room>" and flush as "/v<N>/flush/<room>".
// Bump this (and COLLAB_PROTOCOL_VERSION in the frontend's collabProtocol.js)
// only when editor tabs still running the previous bundle must stop writing,
// e.g. because a migration rewrote content they would write back in the old
// shape. Every other release keeps it, so open tabs reconnect across deploys.
// The frontend and sidecar images ship together, so both move in one deploy.
// frontend/tests/.../collab/collabProtocol.test.js reads the line below by
// regex and fails CI if the two versions differ, so keep its shape.
const COLLAB_PROTOCOL_VERSION = 2;

// WebSocket close code for a client on another protocol version. Such clients
// know to stop reconnecting and ask for a reload (see collabStatus.js).
const PROTOCOL_MISMATCH_CLOSE_CODE = 4426;

// How long POST /flush waits for the caller's own edits to arrive over its
// WebSocket before giving up. The edits are sent before the HTTP call, but the
// two travel on different connections, so ordering isn't guaranteed; this
// bounds the wait rather than publishing content that misses them.
const FLUSH_SYNC_TIMEOUT_MS = Number(process.env.FLUSH_SYNC_TIMEOUT_MS || 2000);

// Origins allowed to call POST /flush from a browser (comma-separated). The
// frontend is served from a different host than the sidecar, so CORS applies.
// Unset (the default) reflects the request origin: the endpoint authenticates
// with an explicit Bearer token and never cookies, so it carries no ambient
// authority a reflected origin could borrow.
const ALLOWED_ORIGINS = (process.env.COLLAB_ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// Cap inbound WS frame size (ws default is 100 MiB). Yjs updates are compact;
// even an initial full-doc sync for a large slideshow stays well under this, so
// a lower ceiling bounds memory against an oversized/malicious frame.
const WS_MAX_PAYLOAD = Number(process.env.WS_MAX_PAYLOAD || 16 * 1024 * 1024);

// Short-lived cache of Django authorization decisions, keyed by room+token+
// branch. Without it, every reconnect (network blip, redeploy, proxy hiccup)
// blocks the WS upgrade on a fresh Django round-trip — and a reconnect storm
// after a restart hits Django with one call per editor. See DESIGN.md §8.1.
const AUTH_CACHE_TTL_MS = Number(process.env.AUTH_CACHE_TTL_MS || 60000);
const authCache = new Map(); // key -> { user, expires }

function authCacheKey(roomName, token, branchId) {
  return `${roomName}|${token || ""}|${branchId || ""}`;
}

// Only successful decisions are cached, so a just-granted user is never blocked
// for the TTL; revocation lags by at most the TTL, the tradeoff DESIGN.md sets.
async function authorizeCached(parsed, token, branchId) {
  const key = authCacheKey(parsed.name, token, branchId);
  const now = Date.now();
  const hit = authCache.get(key);
  if (hit && hit.expires > now) return hit.user;
  const user = await authorizeRoom(parsed.info, { token, branchId });
  if (user) authCache.set(key, { user, expires: now + AUTH_CACHE_TTL_MS });
  return user;
}

// Drop expired entries so distinct (rotating) JWTs can't grow the map forever.
// unref() keeps this timer from holding the process open at shutdown.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of authCache) if (v.expires <= now) authCache.delete(k);
}, AUTH_CACHE_TTL_MS).unref();

if (!hasServiceKey()) {
  if (process.env.NODE_ENV === "production") {
    console.error(
      "[collab] COLLAB_SERVER_API_KEY is required in production; exiting.",
    );
    process.exit(1);
  }
  console.warn(
    "[collab] COLLAB_SERVER_API_KEY is not set; sidecar->Django seed/write-back will fail.",
  );
}

// Extract the room from the WS URL. Rooms are "slideshow:<id>" or
// "template:<scope>:<id>". The room is the LAST path segment, so an optional
// reverse-proxy prefix (e.g. "/collab/v2/slideshow:42") is tolerated but can
// never be mistaken for the room itself. The segment before it is the protocol
// version ("v2"); `version` is null when there is none, as with bundles from
// before versioning. Returns null on any malformed URL (including bad
// percent-encoding, which would otherwise throw).
function extractRoom(rawUrl) {
  let path;
  try {
    path = decodeURIComponent((rawUrl || "").split("?")[0]);
  } catch {
    return null;
  }
  const segments = path.replace(/^\/+|\/+$/g, "").split("/");
  const segment = segments[segments.length - 1];
  const info = parseRoom(segment);
  if (!info) return null;
  return {
    name: segment,
    info,
    version: parseProtocolVersion(segments[segments.length - 2]),
  };
}

// "v2" -> 2; anything else -> null.
function parseProtocolVersion(segment) {
  const m = /^v(\d+)$/.exec(segment || "");
  return m ? Number(m[1]) : null;
}

// Configure persistence before accepting connections (must precede any getYDoc).
await setupPersistence();

const app = express();

app.get("/healthz", (_req, res) => {
  res.json({ status: "ok", service: "collab-server" });
});

function allowCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Max-Age", "600");
  return true;
}

// As middleware, so the CORS headers are already on the response when a later
// stage fails: a body-parser rejection (malformed/oversized JSON) answers from
// inside express, and without them the browser hides the status from fetch.
function cors(req, res, next) {
  if (!allowCors(req, res)) return res.sendStatus(403);
  next();
}

// The only body is a state vector (a few bytes per client that has edited the
// room), so this is generous; it just bounds an oversized/malicious payload.
const flushBody = express.json({ limit: "64kb" });

app.options(["/flush/:room", "/:version/flush/:room"], cors, (_req, res) => {
  res.sendStatus(204);
});

// Unversioned flushes come from bundles that predate protocol versioning. They
// get the same answer as any other version mismatch: the caller must reload.
app.post("/flush/:room", cors, (_req, res) => {
  res.status(426).json({ reason: "protocol-mismatch" });
});

// Does this room's doc already contain every update the caller had locally?
// `want` is the caller's state vector (clientID -> clock); the doc has caught
// up once its own clock for each of those clients is at least as high.
function docHasState(ydoc, want) {
  const have = Y.decodeStateVector(Y.encodeStateVector(ydoc));
  for (const [client, clock] of want) {
    if ((have.get(client) || 0) < clock) return false;
  }
  return true;
}

// Resolve once the doc has caught up to `stateVectorB64`, or false on timeout.
// An unparseable/absent vector resolves immediately: the endpoint still flushes
// what the server has, which is never worse than not calling it at all.
function waitForClientState(ydoc, stateVectorB64, timeoutMs) {
  let want;
  try {
    const bytes = new Uint8Array(Buffer.from(stateVectorB64, "base64"));
    want = Y.decodeStateVector(bytes);
  } catch {
    return Promise.resolve(true);
  }
  if (docHasState(ydoc, want)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (value) => {
      clearTimeout(timer);
      ydoc.off("update", onUpdate);
      resolve(value);
    };
    const onUpdate = () => {
      if (docHasState(ydoc, want)) finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    ydoc.on("update", onUpdate);
  });
}

// Force this room's pending write-back to Django and wait for it to land.
// Called by the editor immediately before publishing: publishing snapshots
// Django's row, so without this it can ship content up to WRITEBACK_MAX_MS
// stale — including other editors' edits still sitting in the debounce.
// Authorized exactly like a WebSocket join (end-user JWT + branch), since the
// caller is the browser, not Django.
// A caller on another protocol version gets 426 before anything else.
// Failures answer with a stable `reason` code, never a sentence: the caller
// shows this to the user, and only the client knows their language.
app.post("/:version/flush/:room", cors, flushBody, async (req, res) => {
  if (parseProtocolVersion(req.params.version) !== COLLAB_PROTOCOL_VERSION) {
    return res.status(426).json({ reason: "protocol-mismatch" });
  }
  const info = parseRoom(req.params.room);
  if (!info) return res.status(400).json({ reason: "bad-room" });
  const parsed = { name: req.params.room, info };

  // Bearer only. The WS upgrade accepts ?token= because browsers cannot set
  // headers on a WebSocket; an HTTP caller always can, and a token in the
  // query string would end up in proxy and access logs.
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) {
    return res.status(403).json({ reason: "forbidden" });
  }
  const branchId = req.query.branch_id;
  const user = await authorizeCached(parsed, auth.slice(7), branchId);
  if (!user) return res.status(403).json({ reason: "forbidden" });

  const stateVector = req.body?.stateVector;
  const ydoc = docs.get(parsed.name);
  if (!ydoc) {
    // y-websocket drops a room from `docs` the moment its last client
    // disconnects, so an unloaded room means nobody is connected — the caller
    // included. A caller that sent a state vector therefore has a doc whose
    // updates may still be queued in its provider, and those are exactly the
    // edits a publish would miss: tell it to retry once it is back. Without a
    // state vector there is nothing to wait for and Django holds the content.
    if (stateVector) return res.status(503).json({ reason: "not-connected" });
    return res.json({ flushed: false, reason: "room-not-loaded" });
  }

  if (stateVector) {
    const caughtUp = await waitForClientState(
      ydoc,
      stateVector,
      FLUSH_SYNC_TIMEOUT_MS,
    );
    if (!caughtUp) {
      console.warn(
        `[collab] flush of ${parsed.name} timed out waiting for the caller's ` +
          `updates after ${FLUSH_SYNC_TIMEOUT_MS}ms`,
      );
      return res.status(504).json({ reason: "sync-timeout" });
    }
  }

  const result = await flushRoom(parsed.name);
  if (result.reason === "error" || result.reason === "blocked") {
    return res.status(502).json({ reason: result.reason, error: result.error });
  }
  if (
    result.reason === "seeding" ||
    result.reason === "seed-failed" ||
    result.reason === "unloading"
  ) {
    return res.status(503).json({ reason: result.reason });
  }
  console.info(
    `[collab] flush ${parsed.name} by ${user.username || "user"} ` +
      `(${result.flushed ? "persisted" : result.reason})`,
  );
  res.json(result);
});

const server = http.createServer(app);

// We own the upgrade handshake so we can authorize before joining a room.
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", async (request, socket, head) => {
  // A client may reset the connection while we await authorization below;
  // without a listener that 'error' event would crash the process.
  socket.on("error", () => socket.destroy());
  const upgradeStart = Date.now();
  try {
    const parsed = extractRoom(request.url);
    if (!parsed) {
      console.info(`[collab] rejected upgrade 400 (bad room) url=${request.url}`);
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    // A bundle from before versioning only knows y-websocket's own reconnect
    // loop, so refuse it before the handshake: a failed handshake keeps that
    // loop on its exponential backoff and the tab on its "disconnected"
    // banner. Accepting and then closing would reset the backoff on every
    // attempt (a reconnect each 100ms) and flash the tab back to "connected".
    if (parsed.version === null) {
      console.info(
        `[collab] rejected upgrade 426 (unversioned client) room=${parsed.name}`,
      );
      socket.write("HTTP/1.1 426 Upgrade Required\r\n\r\n");
      socket.destroy();
      return;
    }

    // A versioned client can read a close code, which a refused handshake does
    // not give it (the browser reports only 1006), so accept and close with
    // one. The client then stops reconnecting and asks for a reload. Nothing
    // is authorized or joined, so the connection never touches a room.
    if (parsed.version !== COLLAB_PROTOCOL_VERSION) {
      console.info(
        `[collab] closed upgrade ${PROTOCOL_MISMATCH_CLOSE_CODE} (client ` +
          `protocol v${parsed.version}, server v${COLLAB_PROTOCOL_VERSION}) ` +
          `room=${parsed.name}`,
      );
      wss.handleUpgrade(request, socket, head, (conn) => {
        conn.close(PROTOCOL_MISMATCH_CLOSE_CODE, "protocol-mismatch");
      });
      return;
    }

    const params = new URLSearchParams((request.url || "").split("?")[1] || "");
    const token = params.get("token");
    const branchId = params.get("branch_id");

    // Authorize is a synchronous-on-the-critical-path Django round trip done on
    // EVERY connect/reconnect; time it separately so a slow join can be pinned
    // on Django auth vs the later seed/sync. Goes through the short-lived cache
    // so a reconnect storm after a restart doesn't hit Django once per editor.
    const authStart = Date.now();
    const user = await authorizeCached(parsed, token, branchId);
    const authMs = Date.now() - authStart;
    if (!user) {
      console.info(
        `[collab] rejected upgrade 403 (not authorized) room=${parsed.name} ` +
          `branch=${branchId || ""} hasToken=${Boolean(token)} (authorize ${authMs}ms)`,
      );
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (conn) => {
      setupWSConnection(conn, request, { docName: parsed.name });
      console.info(
        `[collab] ${user.username || "user"} joined ${parsed.name} ` +
          `(authorize ${authMs}ms, upgrade ${Date.now() - upgradeStart}ms)`,
      );
    });
  } catch (err) {
    console.error("[collab] upgrade failed:", err);
    try {
      socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
    } catch {
      // socket already gone
    }
    socket.destroy();
  }
});

// On redeploy/scale-down, flush dirty docs before exiting — the final
// last-disconnect flush never fires for sessions that are still connected.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[collab] ${signal} received; flushing dirty documents`);
  server.close();
  try {
    await flushAll();
  } catch (err) {
    console.error("[collab] shutdown flush failed:", err.message);
  }
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

server.listen(PORT, () => {
  console.log(`[collab] collab-server listening on :${PORT}`);
});
