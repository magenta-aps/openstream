// Force the sidecar to write the shared document back to Django *now*.
//
// Publishing snapshots Django's `slideshow_data` row, but an edit reaches that
// row only after two debounces: this client's store -> Y.Doc push (150ms,
// collabBinding.js) and the sidecar's Y.Doc -> Django write-back (2s idle, up
// to 10s under continuous edits, collab-server/lib/persistence.js). Without
// this the publish button can ship content up to ~10s stale — including edits
// made by OTHER editors that are still sitting in the sidecar's debounce.
//
// So, before publishing: commit our pending local edit, then ask the sidecar to
// flush the room and wait for the PATCH to land. We send our Y.Doc state vector
// with the request; the sidecar waits until its copy of the room contains every
// update we hold before materializing. The Y update travels over the WebSocket
// while this request travels over HTTP, so their arrival order isn't otherwise
// guaranteed.

import { Y } from "./collabYjs.js";
import { flushPendingLocalEdits } from "./collabBinding.js";
import { COLLAB_URL } from "../../../../../utils/constants.js";
import { selectedBranchID, token } from "../../../../../utils/utils.js";

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function collabHttpBase() {
  return String(COLLAB_URL || "").replace(/^ws/, "http");
}

/**
 * Flush this slideshow's collaborative document to Django and resolve once the
 * write has landed.
 *
 * @param {number|string} slideshowId
 * @returns {Promise<boolean>} true once Django is up to date; false when
 *   there is no active collab binding (nothing to flush).
 * @throws if the sidecar is unreachable, rejects us, or cannot persist — the
 *   caller must not publish, because Django may still hold stale content.
 */
export async function flushCollabToDjango(slideshowId) {
  const ydoc = flushPendingLocalEdits();
  if (!ydoc) return false;

  const room = `slideshow:${slideshowId}`;
  const url =
    `${collabHttpBase()}/flush/${encodeURIComponent(room)}` +
    `?branch_id=${encodeURIComponent(selectedBranchID || "")}`;

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ stateVector: toBase64(Y.encodeStateVector(ydoc)) }),
  });
  if (!resp.ok) {
    let detail = "";
    try {
      detail = (await resp.json())?.error || "";
    } catch {
      // non-JSON error body; the status alone is the diagnostic
    }
    throw new Error(detail || `collab flush failed (${resp.status})`);
  }
  return true;
}
