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
import { collabHttpBase } from "./collabProtocol.js";
import { gettext } from "../../../../../utils/locales.js";
import { selectedBranchID, token } from "../../../../../utils/utils.js";

// The sidecar answers a failed flush with a stable `reason` code rather than a
// sentence, so the message the user sees is built — and translated — here.
// Reasons that mean "the server tried and could not save" (blocked, error,
// seed-failed), and anything unrecognised, fall back to the generic line with
// the status appended so a support report still pins down which failure it was.
function flushErrorMessage(reason, status) {
  switch (reason) {
    case "not-connected":
    case "unloading":
      return gettext(
        "You appear to be disconnected from the editing server. Reconnect and try again.",
      );
    case "sync-timeout":
      return gettext(
        "Your latest changes have not reached the editing server yet. Try again in a moment.",
      );
    case "seeding":
      return gettext(
        "The slideshow is still loading on the editing server. Try again in a moment.",
      );
    case "protocol-mismatch":
      return gettext(
        "A new version of OpenStream is available. Reload the page to keep editing.",
      );
    case "forbidden":
      return gettext("You do not have permission to edit this slideshow.");
    default:
      return (
        gettext("Your latest changes could not be saved.") + ` (${status})`
      );
  }
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Flush this slideshow's collaborative document to Django and resolve once the
 * write has landed.
 *
 * @param {number|string} slideshowId
 * @returns {Promise<boolean>} true once Django is up to date; false when
 *   there is no active collab binding (nothing to flush).
 * @throws with a translated, user-facing message if the sidecar is
 *   unreachable, rejects us, or cannot persist — the caller must not publish,
 *   because Django may still hold stale content.
 */
export async function flushCollabToDjango(slideshowId) {
  const ydoc = flushPendingLocalEdits();
  if (!ydoc) return false;

  const room = `slideshow:${slideshowId}`;
  const url =
    `${collabHttpBase()}/flush/${encodeURIComponent(room)}` +
    `?branch_id=${encodeURIComponent(selectedBranchID || "")}`;

  let resp;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        stateVector: toBase64(Y.encodeStateVector(ydoc)),
      }),
    });
  } catch (err) {
    // Network/CORS failure: fetch rejects with an untranslated browser string,
    // so report it in the user's language and keep the detail in the console.
    console.error("[collab] flush request failed:", err);
    throw new Error(
      gettext(
        "You appear to be disconnected from the editing server. Reconnect and try again.",
      ),
      { cause: err },
    );
  }
  if (!resp.ok) {
    let reason = "";
    try {
      const body = await resp.json();
      reason = body?.reason || "";
      // The technical detail (a Django error) is for the console, not a toast.
      if (body?.error) console.error("[collab] flush failed:", body.error);
    } catch {
      // non-JSON error body; the status alone is the diagnostic
    }
    throw new Error(flushErrorMessage(reason, resp.status));
  }
  return true;
}
