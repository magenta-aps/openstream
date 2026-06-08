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
//
// Not yet implemented here (later phases): the frontend Y.Doc binding, locking
// and presence.

import http from "http";
import express from "express";
import { WebSocketServer } from "ws";
import { setupWSConnection } from "y-websocket/bin/utils";

import { authorizeConnection, hasServiceKey } from "./lib/django.js";
import { setupPersistence } from "./lib/persistence.js";

const PORT = Number(process.env.PORT || 3001);

if (!hasServiceKey()) {
  console.warn(
    "[collab] COLLAB_SERVER_API_KEY is not set; sidecar->Django seed/write-back will fail.",
  );
}

// "slideshow:<id>" -> { room, slideshowId }. Tolerates an optional reverse-proxy
// prefix (e.g. "/collab/slideshow:42") by scanning for the "slideshow:" segment.
function parseRoom(rawUrl) {
  const path = decodeURIComponent((rawUrl || "").split("?")[0]).replace(
    /^\/+/,
    "",
  );
  const segment = path.split("/").find((s) => s.startsWith("slideshow:"));
  if (!segment) return null;
  const id = segment.slice("slideshow:".length);
  if (!/^\d+$/.test(id)) return null;
  return { room: `slideshow:${id}`, slideshowId: id };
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
  const parsed = parseRoom(request.url);
  if (!parsed) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }

  const params = new URLSearchParams((request.url || "").split("?")[1] || "");
  const token = params.get("token");
  const branchId = params.get("branch_id");

  const user = await authorizeConnection({
    token,
    slideshowId: parsed.slideshowId,
    branchId,
  });
  if (!user) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (conn) => {
    // Stash identity for later phases (presence/awareness, write-back attribution).
    conn.collabUser = user;
    conn.collabBranchId = branchId;
    setupWSConnection(conn, request, { docName: parsed.room });
    console.info(
      `[collab] ${user.username || "user"} joined ${parsed.room} (branch ${branchId})`,
    );
  });
});

server.listen(PORT, () => {
  console.log(`[collab] collab-server listening on :${PORT}`);
});
