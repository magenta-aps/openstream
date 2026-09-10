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
  materializeSignature,
  materializeSlides,
  parseRoom,
  seed,
} from "./slidesDoc.js";
import { loadDoc, persistDoc } from "./django.js";

const IDLE_MS = Number(process.env.WRITEBACK_IDLE_MS || 2000);
const MAX_MS = Number(process.env.WRITEBACK_MAX_MS || 10000);
const SEED_RETRY_MS = Number(process.env.SEED_RETRY_MS || 10000);
const LEVELDB_PATH = process.env.LEVELDB_PATH || "";
const LEVELDB_ORIGIN = "leveldb";

// docName -> { idleTimer, maxTimer, flushing, dirty, ydoc, promise, lastSig }
// `promise` is the in-flight persist; writeState/flushAll await it so two
// PATCHes for the same room never overlap (they could land out of order).
// `lastSig` is the signature of the last successfully persisted payload, used
// to skip a redundant PATCH when the doc serializes to unchanged content.
const writers = new Map();

// Rooms whose seed load from Django hasn't completed yet. Write-back is gated
// until the seed resolves: flushing a doc that contains only client edits
// (no DB content yet) would overwrite the real content in Django.
const seedPending = new Set();

// Rooms whose cold-start seed load from Django FAILED (as opposed to loading
// an empty document). Persisting such a room would overwrite the real content
// in Django with an empty/partial doc, so write-back is blocked until a retry
// succeeds (below) or the room is unloaded and a fresh join retries the seed.
const seedFailed = new Set();
const seedRetryTimers = new Map();

// Rooms whose backing Django row can no longer be written: a persist returned a
// terminal 4xx (e.g. the template/slideshow was deleted mid-session -> 404).
// Retrying just loops the same 4xx every IDLE_MS forever, so write-back is
// stopped for the room. Cleared on unload so a fresh join starts clean.
const persistBlocked = new Set();

// 4xx means the request itself won't succeed on retry, EXCEPT 408 (timeout) and
// 429 (rate limit), which are transient. Everything else (network, 5xx) retries.
function isTerminalPersistStatus(status) {
  return (
    typeof status === "number" &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    status !== 429
  );
}

// docName -> promise of an in-progress unload (final flush). y-websocket
// deletes the doc from its registry BEFORE the final flush settles, so a
// quick re-join creates a fresh doc whose seed could race the old room's
// flush; bindState awaits this promise first.
const unloading = new Map();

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

function cancelSeedRetry(docName) {
  const t = seedRetryTimers.get(docName);
  if (t) {
    clearTimeout(t);
    seedRetryTimers.delete(docName);
  }
}

// While clients stay connected, keep retrying a failed seed so a transient
// Django outage at room creation doesn't leave the session silently
// non-persisting until everyone leaves.
function scheduleSeedRetry(docName, ydoc) {
  if (seedRetryTimers.has(docName)) return;
  const t = setTimeout(async () => {
    seedRetryTimers.delete(docName);
    if (!seedFailed.has(docName)) return;
    const room = parseRoom(docName);
    if (!room) return;
    const json = await loadDoc(room);
    if (!json) {
      scheduleSeedRetry(docName, ydoc);
      return;
    }
    if (isEmpty(ydoc)) {
      seed(ydoc, json);
      seedFailed.delete(docName);
      console.info(`[collab] seed retry succeeded for ${docName}`);
    } else {
      // Someone edited the unseeded doc; keep write-back blocked rather
      // than risk overwriting Django with content built on an empty seed.
      console.error(
        `[collab] seed retry for ${docName}: doc was edited before the ` +
          `seed arrived; write-back stays BLOCKED for this room`,
      );
    }
  }, SEED_RETRY_MS);
  seedRetryTimers.set(docName, t);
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

function scheduleFlush(docName, ydoc) {
  let w = writers.get(docName);
  if (!w) {
    w = {
      idleTimer: null,
      maxTimer: null,
      flushing: false,
      dirty: false,
      ydoc,
      promise: null,
      lastSig: null,
    };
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
  if (seedFailed.has(docName) || persistBlocked.has(docName)) return;
  if (seedPending.has(docName)) {
    // The doc doesn't contain the DB content yet; retry shortly.
    if (w.idleTimer) clearTimeout(w.idleTimer);
    w.idleTimer = setTimeout(() => flush(docName, ydoc), IDLE_MS);
    return;
  }
  await persistNow(docName, w, ydoc);
}

// Materialize one room and PATCH it to Django, with the bookkeeping both
// callers need: timer teardown, the redundant-payload signature check,
// terminal-4xx blocking and retry rescheduling. Callers own the pre-flight
// guards — the timer-driven flush() reschedules while a seed is pending,
// flushRoom() reports the reason back to the publishing client instead.
// Returns a status object and never throws.
async function persistNow(docName, w, ydoc) {
  const room = parseRoom(docName);
  if (!room) return { flushed: false, reason: "unknown-room" };
  clearTimers(w);
  w.flushing = true;
  w.dirty = false;
  const materialized = materializeSlides(ydoc);
  const sig = materializeSignature(materialized);
  if (sig === w.lastSig) {
    // Doc emitted updates but serializes to what Django already holds (e.g.
    // idempotent reconciliation writes). Skip the PATCH and DB write entirely.
    w.flushing = false;
    return { flushed: false, reason: "unchanged" };
  }
  const p = persistDoc(room, materialized);
  w.promise = p;
  let result;
  try {
    await p;
    w.lastSig = sig;
    result = { flushed: true };
  } catch (err) {
    if (isTerminalPersistStatus(err.status)) {
      // The row is gone/forbidden — looping the same 4xx wastes Django calls
      // and never saves. Stop write-back for this room and leave it un-dirty.
      persistBlocked.add(docName);
      w.dirty = false;
      console.error(
        `[collab] persist of ${docName} hit terminal ${err.status}; ` +
          `write-back STOPPED for this room (backing row deleted or ` +
          `forbidden). Edits in this session will not be saved.`,
      );
      result = { flushed: false, reason: "blocked", error: err.message };
    } else {
      console.error("[collab]", err.message);
      w.dirty = true; // keep dirty so we retry
      result = { flushed: false, reason: "error", error: err.message };
    }
  } finally {
    w.flushing = false;
    w.promise = null;
    // Reschedule only if this entry is still live (writeState may have
    // deleted it while the persist was in flight).
    if (w.dirty && writers.get(docName) === w) scheduleFlush(docName, ydoc);
  }
  return result;
}

// Force an immediate write-back of one room and await the Django PATCH.
// Publishing snapshots Django's row (SlideshowPublishAPIView), so without this
// a publish can ship content up to MAX_MS stale — including edits made by other
// editors that are still sitting in this room's debounce. Called from the
// POST /flush/<room> endpoint in main.js.
export async function flushRoom(docName) {
  // Everything that settles the answer without a PATCH of our own. Evaluated
  // before AND after waiting out an in-flight flush: that flush can hit a
  // terminal 4xx, and the room's last client can leave, while we wait — both
  // leave the room in a state that is otherwise indistinguishable from
  // "Django already holds this content".
  const settled = () => {
    // writeState is running this room's final flush (its last client left).
    // Checked BEFORE the writer because the unload deletes that entry as it
    // goes, so a missing writer during teardown would read as "never dirty".
    // The final flush's outcome isn't observable from here, and racing it
    // would put a second PATCH for the same room in flight.
    if (unloading.has(docName)) return { flushed: false, reason: "unloading" };
    if (persistBlocked.has(docName)) {
      return { flushed: false, reason: "blocked" };
    }
    // No writer means the room has never gone dirty: Django already holds the
    // document's content, so there is nothing to wait for.
    if (!writers.get(docName)) return { flushed: false, reason: "clean" };
    if (seedPending.has(docName)) return { flushed: false, reason: "seeding" };
    if (seedFailed.has(docName)) {
      return { flushed: false, reason: "seed-failed" };
    }
    return null;
  };
  const before = settled();
  if (before) return before;
  const w = writers.get(docName);
  // Never overlap with an in-flight idle/max flush — two PATCHes for one room
  // can land out of order. Its result may already cover us; re-check after.
  if (w.flushing && w.promise) {
    await w.promise.catch(() => {});
    const after = settled();
    if (after) return after;
  }
  if (!w.dirty || !w.ydoc) return { flushed: false, reason: "clean" };
  if (writers.get(docName) !== w) return { flushed: false, reason: "clean" };
  return persistNow(docName, w, w.ydoc);
}

// Final shutdown flush for one writer: wait out any in-flight idle/max flush
// (so two PATCHes for a room never overlap), THEN persist if the doc is still
// or again dirty. Re-checking dirty after the await is essential — edits that
// land while that in-flight PATCH ran only arm a 2s retry timer, which
// process.exit() kills, so without this they'd be silently dropped.
async function flushOnShutdown(docName, w) {
  if (w.flushing && w.promise) await w.promise.catch(() => {});
  if (!w.dirty || !w.ydoc) return;
  if (seedFailed.has(docName) || seedPending.has(docName)) return;
  if (persistBlocked.has(docName)) return;
  const room = parseRoom(docName);
  if (!room) return;
  w.dirty = false;
  const materialized = materializeSlides(w.ydoc);
  const sig = materializeSignature(materialized);
  if (sig === w.lastSig) return;
  try {
    await persistDoc(room, materialized);
    w.lastSig = sig;
  } catch (err) {
    console.error(`[collab] shutdown flush of ${docName} failed:`, err.message);
  }
}

// Best-effort flush of every dirty doc; used on SIGTERM/SIGINT so a redeploy
// can't drop up to MAX_MS of edits from still-connected sessions.
export async function flushAll() {
  const tasks = [];
  for (const [docName, w] of writers) {
    clearTimers(w);
    tasks.push(flushOnShutdown(docName, w));
  }
  await Promise.all(tasks);
}

export async function setupPersistence() {
  const ldb = await tryLoadLeveldb();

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

      // Gate write-back until the seed below resolves (see seedPending).
      seedPending.add(docName);

      // bindState runs once per room cold start and is on the critical path of
      // the first joiner's connect. Time each phase so a slow room creation can
      // be pinned on the unload wait, the leveldb restore, or the Django load.
      const t0 = Date.now();

      // bindState is not awaited by y-websocket; an unhandled throw here would
      // crash the process, so contain all failures.
      try {
        // 0. If the previous incarnation of this room is still finishing its
        // final flush, wait for it — otherwise the seed below could read
        // Django before that flush lands and the stale write would win.
        const pending = unloading.get(docName);
        if (pending) await pending.catch(() => {});
        const unloadEnd = Date.now();

        // 1. Restore from crash-cache if present.
        if (ldb) {
          try {
            const persisted = await ldb.getYDoc(docName);
            Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(persisted), LEVELDB_ORIGIN);
          } catch (err) {
            console.warn("[collab] leveldb restore failed:", err.message);
          }
        }
        const ldbEnd = Date.now();

        // 2. Cold start: seed from Django if the doc is still empty.
        if (isEmpty(ydoc)) {
          const room = parseRoom(docName);
          if (room) {
            // loadDoc returns null only on failure — a genuinely empty
            // slideshow/template still yields a JSON payload.
            const loadStart = Date.now();
            const json = await loadDoc(room);
            const loadEnd = Date.now();
            if (json) {
              seed(ydoc, json);
              const slideCount = Array.isArray(json.slides) ? json.slides.length : 0;
              console.info(
                `[collab] seeded ${docName} from Django ` +
                  `(unload-wait ${unloadEnd - t0}ms, leveldb ${ldbEnd - unloadEnd}ms, ` +
                  `django-load ${loadEnd - loadStart}ms, seed ${Date.now() - loadEnd}ms, ` +
                  `${slideCount} slides)`,
              );
            } else {
              seedFailed.add(docName);
              scheduleSeedRetry(docName, ydoc);
              console.error(
                `[collab] seed load failed for ${docName}; write-back is ` +
                  `BLOCKED for this room to avoid overwriting Django with an ` +
                  `empty doc (retrying every ${SEED_RETRY_MS}ms)`,
              );
            }
          }
        }
      } catch (err) {
        console.error(`[collab] bindState failed for ${docName}:`, err.message);
      } finally {
        seedPending.delete(docName);
      }
    },

    writeState: (docName, ydoc) => {
      const p = (async () => {
        const w = writers.get(docName);
        if (w) {
          clearTimers(w);
          // Never overlap the final flush with an in-flight idle/max flush.
          if (w.flushing && w.promise) await w.promise.catch(() => {});
        }
        cancelSeedRetry(docName);
        if (
          seedFailed.has(docName) ||
          seedPending.has(docName) ||
          persistBlocked.has(docName)
        ) {
          // Room unloads now; a future join recreates the doc and retries
          // the seed (or persist) with a clean slate.
          seedFailed.delete(docName);
          seedPending.delete(docName);
          persistBlocked.delete(docName);
          writers.delete(docName);
          return;
        }
        const room = parseRoom(docName);
        if (room && w?.dirty) {
          const materialized = materializeSlides(ydoc);
          if (materializeSignature(materialized) !== w.lastSig) {
            try {
              await persistDoc(room, materialized);
              console.info(`[collab] final flush of ${docName} on last disconnect`);
            } catch (err) {
              console.error("[collab] final flush failed:", err.message);
            }
          }
        }
        writers.delete(docName);
      })().finally(() => {
        if (unloading.get(docName) === p) unloading.delete(docName);
      });
      unloading.set(docName, p);
      return p;
    },
  });

  console.log(
    `[collab] persistence configured (write-back idle ${IDLE_MS}ms, max ${MAX_MS}ms)`,
  );
}
