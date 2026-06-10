// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Dependency-inversion seam for collaborative undo/redo.
//
// undoRedo.js is always loaded and must not statically import Yjs (that would
// pull Yjs into the main bundle, which the slideshow-player path also uses).
// Instead it checks this bridge: when the collab editor initializes, it
// registers a Y.UndoManager-backed undo/redo here, and undoRedo.js delegates
// to it. Imports no Yjs.

export const collabUndoBridge = {
  undo: null,
  redo: null,
};

export function registerCollabUndo(undo, redo) {
  collabUndoBridge.undo = undo;
  collabUndoBridge.redo = redo;
}

export function isCollabUndoActive() {
  return typeof collabUndoBridge.undo === "function";
}
