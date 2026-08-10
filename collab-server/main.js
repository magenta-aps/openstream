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
import { setupWSConnection } from "y-websocket/bin/utils";

import { authorizeRoom, hasServiceKey } from "./lib/django.js";
import { parseRoom } from "./lib/slidesDoc.js";
import { setupPersistence, flushAll } from "./lib/persistence.js";

const PORT = Number(process.env.PORT || 3001);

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
// reverse-proxy prefix (e.g. "/collab/slideshow:42") is tolerated but can
// never be mistaken for the room itself. Returns null on any malformed URL
// (including bad percent-encoding, which would otherwise throw).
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
  return info ? { name: segment, info } : null;
}

// Configure persistence before accepting connections (must precede any getYDoc).
await setupPersistence();

const app = express();

app.get("/healthz", (_req, res) => {
  res.json({ status: "ok", service: "collab-server" });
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
