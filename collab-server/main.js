// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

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
  try {
    const parsed = extractRoom(request.url);
    if (!parsed) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const params = new URLSearchParams((request.url || "").split("?")[1] || "");
    const token = params.get("token");
    const branchId = params.get("branch_id");

    const user = await authorizeRoom(parsed.info, { token, branchId });
    if (!user) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (conn) => {
      setupWSConnection(conn, request, { docName: parsed.name });
      console.info(`[collab] ${user.username || "user"} joined ${parsed.name}`);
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
