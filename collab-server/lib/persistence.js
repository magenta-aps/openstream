// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Persistence for the collab-server, wired into y-websocket via setPersistence:
//   - bindState  : runs when a room's Y.Doc is created -> restore + seed + watch.
//   - writeState : runs when the last client leaves    -> final flush + cleanup.
//
// Durability is Django (the JSONField). An OPTIONAL leveldb crash-cache can be
// layered in front by setting LEVELDB_PATH *and* installing y-leveldb on a
// glibc base image (the native `leveldown` has no musl/alpine prebuild). If the
// module can't load, we log and continue Django-only — the container still runs.

// Use the same (CommonJS) Yjs instance as y-websocket — see lib/slidesDoc.js.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Y = require("yjs");
import { setPersistence } from "y-websocket/bin/utils";
import {
  SEED_ORIGIN,
  isEmpty,
  materialize,
  seed,
  slideshowIdFromDoc,
} from "./slidesDoc.js";
import { loadFromDjango, persistToDjango } from "./django.js";

const IDLE_MS = Number(process.env.WRITEBACK_IDLE_MS || 2000);
const MAX_MS = Number(process.env.WRITEBACK_MAX_MS || 10000);
const LEVELDB_PATH = process.env.LEVELDB_PATH || "";
const LEVELDB_ORIGIN = "leveldb";

// docName -> { idleTimer, maxTimer, flushing, dirty }
const writers = new Map();

function clearTimers(w) {
  if (w.idleTimer) {
    clearTimeout(w.idleTimer);
    w.idleTimer = null;
  }
  if (w.maxTimer) {
    clearTimeout(w.maxTimer);
    w.maxTimer = null;
  }
}

async function tryLoadLeveldb() {
  if (!LEVELDB_PATH) return null;
  try {
    const { LeveldbPersistence } = await import("y-leveldb");
    const ldb = new LeveldbPersistence(LEVELDB_PATH);
    console.log("[collab] leveldb crash-cache enabled at", LEVELDB_PATH);
    return ldb;
  } catch (err) {
    console.warn(
      "[collab] leveldb unavailable; using Django-only persistence:",
      err.message,
    );
    return null;
  }
}

export async function setupPersistence() {
  const ldb = await tryLoadLeveldb();

  function scheduleFlush(docName, ydoc) {
    let w = writers.get(docName);
    if (!w) {
      w = { idleTimer: null, maxTimer: null, flushing: false, dirty: false };
      writers.set(docName, w);
    }
    w.dirty = true;
    if (w.idleTimer) clearTimeout(w.idleTimer);
    w.idleTimer = setTimeout(() => flush(docName, ydoc), IDLE_MS);
    // Cap latency: guarantee a flush within MAX_MS even under continuous edits.
    if (!w.maxTimer) w.maxTimer = setTimeout(() => flush(docName, ydoc), MAX_MS);
  }

  async function flush(docName, ydoc) {
    const w = writers.get(docName);
    if (!w || w.flushing || !w.dirty) return;
    const slideshowId = slideshowIdFromDoc(docName);
    if (!slideshowId) return;
    clearTimers(w);
    w.flushing = true;
    w.dirty = false;
    try {
      await persistToDjango(slideshowId, materialize(ydoc));
    } catch (err) {
      console.error("[collab]", err.message);
      w.dirty = true; // keep dirty so we retry
    } finally {
      w.flushing = false;
      if (w.dirty) scheduleFlush(docName, ydoc);
    }
  }

  setPersistence({
    provider: ldb,

    bindState: async (docName, ydoc) => {
      // Register the update watcher FIRST so no client edit is missed while we
      // restore/seed below. Skip seed and leveldb-restore origins.
      ydoc.on("update", (update, origin) => {
        if (ldb && origin !== LEVELDB_ORIGIN) {
          ldb.storeUpdate(docName, update).catch(() => {});
        }
        if (origin === SEED_ORIGIN || origin === LEVELDB_ORIGIN) return;
        scheduleFlush(docName, ydoc);
      });

      // bindState is not awaited by y-websocket; an unhandled throw here would
      // crash the process, so contain all failures.
      try {
        // 1. Restore from crash-cache if present.
        if (ldb) {
          try {
            const persisted = await ldb.getYDoc(docName);
            Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(persisted), LEVELDB_ORIGIN);
          } catch (err) {
            console.warn("[collab] leveldb restore failed:", err.message);
          }
        }

        // 2. Cold start: seed from Django if the doc is still empty.
        if (isEmpty(ydoc)) {
          const slideshowId = slideshowIdFromDoc(docName);
          if (slideshowId) {
            const json = await loadFromDjango(slideshowId);
            if (json) {
              seed(ydoc, json);
              console.info(`[collab] seeded ${docName} from Django`);
            }
          }
        }
      } catch (err) {
        console.error(`[collab] bindState failed for ${docName}:`, err.message);
      }
    },

    writeState: async (docName, ydoc) => {
      const w = writers.get(docName);
      if (w) clearTimers(w);
      const slideshowId = slideshowIdFromDoc(docName);
      if (slideshowId && w?.dirty) {
        try {
          await persistToDjango(slideshowId, materialize(ydoc));
          console.info(`[collab] final flush of ${docName} on last disconnect`);
        } catch (err) {
          console.error("[collab] final flush failed:", err.message);
        }
      }
      writers.delete(docName);
    },
  });

  console.log(
    `[collab] persistence configured (write-back idle ${IDLE_MS}ms, max ${MAX_MS}ms)`,
  );
}
