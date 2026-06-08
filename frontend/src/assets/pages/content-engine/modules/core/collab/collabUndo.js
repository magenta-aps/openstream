// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Collaborative undo/redo backed by Y.UndoManager.
//
// The manager tracks only LOCAL_ORIGIN transactions (the ones this client's
// binding writes), so undo/redo affects only THIS user's own edits — never
// another collaborator's. Undo applies inverse changes to the doc with a
// non-LOCAL origin, so the binding's observer picks them up and re-renders.

import { Y, LOCAL_ORIGIN } from "./collabYjs.js";
import { registerCollabUndo } from "./collabUndoBridge.js";

export function initCollabUndo(ydoc) {
  const manager = new Y.UndoManager(
    [ydoc.getArray("slides"), ydoc.getMap("meta")],
    {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 400,
    },
  );

  registerCollabUndo(
    () => manager.undo(),
    () => manager.redo(),
  );
}
