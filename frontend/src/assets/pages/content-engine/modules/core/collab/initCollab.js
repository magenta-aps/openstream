// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Orchestrates collaborative editing for one slideshow:
//   connect -> (server seeds from Django) -> apply the synced doc into the
//   store and render it -> start the two-way binding.
//
// The sidecar is REQUIRED for editing in collab mode; there is no fallback to
// the legacy HTTP autosave. If connect fails, this throws and the caller shows
// the editor load error.

import { connectCollab } from "./collabClient.js";
import { startBinding } from "./collabBinding.js";
import { initLocks } from "./collabLocks.js";
import { initCollabUndo } from "./collabUndo.js";
import { initConnectionStatus } from "./collabStatus.js";
import { materializeYDoc } from "./collabYjs.js";
import {
  applySlideshowData,
  setActiveSlideshowId,
} from "../slideshowDataManager.js";

export async function initCollabEditing(slideshowId) {
  const { ydoc, provider, awareness } = await connectCollab(slideshowId);

  const m = materializeYDoc(ydoc);
  await applySlideshowData({
    mode: m.mode,
    name: m.name,
    preview_width: m.preview_width,
    preview_height: m.preview_height,
    slideshow_data: { slides: m.slides },
  });

  // Keep title-rename (HTTP PATCH of `name`) working without the autosave loop.
  setActiveSlideshowId(slideshowId);

  // Element locking + presence via awareness.
  initLocks(awareness);

  // Collab-aware undo/redo (Y.UndoManager, this user's own edits only).
  initCollabUndo(ydoc);

  // Banner while the sidecar connection is lost.
  initConnectionStatus(provider);

  // The provider keeps the connection alive via its own socket/timers; the
  // binding's observers retain the doc for the lifetime of the editor page.
  startBinding(ydoc);
}
