// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { store } from "./slideStore.js";
import { updateSlideElement } from "./renderSlide.js";
import { getElementEditorDisposer } from "../elements/elementRendererRegistry.js";
import {
  collabUndoBridge,
  isCollabUndoActive,
} from "./collab/collabUndoBridge.js";

// Helper to check deep equality (simple version for POJOs)
function isDeepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function pushCurrentSlideState() {
  // In collab mode, undo history is owned by Y.UndoManager; the per-slide
  // snapshot stacks are unused, so skip the (synced, wasteful) snapshots.
  if (isCollabUndoActive()) return;
  if (store.currentSlideIndex < 0) return;
  const slide = store.slides[store.currentSlideIndex];
  if (!slide.undoStack) slide.undoStack = [];
  if (!slide.redoStack) slide.redoStack = [];
  const snapshot = JSON.parse(JSON.stringify(slide.elements));
  slide.undoStack.push(snapshot);
  if (slide.undoStack.length > 50) {
    slide.undoStack.shift();
  }
  slide.redoStack = [];
}

// Apply a target snapshot to the slide's DOM and return the next elements array
function restoreSnapshot(slide, targetSnapshot) {
  const nextElements = [];
  const currentMap = new Map(slide.elements.map((el) => [el.id, el]));
  const targetMap = new Map(targetSnapshot.map((el) => [el.id, el]));

  // 1. Handle Removed Elements (Present in current, missing in target)
  // We must remove these from DOM and clean up their editors if applicable
  slide.elements.forEach((el) => {
    if (!targetMap.has(el.id)) {
      document.getElementById("el-" + el.id)?.remove();
      getElementEditorDisposer(el.type)?.(el.id);
    }
  });

  // 2. Handle Added, Modified, and Unchanged Elements
  targetSnapshot.forEach((targetEl) => {
    const currentEl = currentMap.get(targetEl.id);

    if (currentEl) {
      // Element exists in both. Check if content changed.
      if (isDeepEqual(currentEl, targetEl)) {
        // UNCHANGED: Optimization - reuse the *current* object reference.
        // This keeps the live editor instance bound to the correct object.
        nextElements.push(currentEl);
      } else {
        // MODIFIED: Use the *target* object (snapshot data).
        // Update DOM. renderSlide will handle cleaning up the old editor and creating a new one.
        updateSlideElement(targetEl);
        nextElements.push(targetEl);
      }
    } else {
      // ADDED: Use the target object.
      // Render new element to DOM.
      updateSlideElement(targetEl);
      nextElements.push(targetEl);
    }
  });

  return nextElements;
}

// Pop a snapshot from one history stack, apply it, and push the replaced
// state onto the other stack (undo and redo are mirror images of this)
function applyHistoryStep(popStackKey, pushStackKey) {
  if (store.currentSlideIndex < 0) return;
  const slide = store.slides[store.currentSlideIndex];
  if (!slide[popStackKey] || slide[popStackKey].length === 0) return;
  if (!slide[pushStackKey]) slide[pushStackKey] = [];

  // Capture current state for the opposite stack before applying changes
  const currentSnapshot = JSON.parse(JSON.stringify(slide.elements));

  // Get the state we want to restore
  const targetSnapshot = slide[popStackKey].pop();

  const nextElements = restoreSnapshot(slide, targetSnapshot);

  slide[pushStackKey].push(currentSnapshot);
  slide.elements = nextElements;
}

function doUndo() {
  if (isCollabUndoActive()) {
    collabUndoBridge.undo();
    return;
  }
  applyHistoryStep("undoStack", "redoStack");
}

function doRedo() {
  if (isCollabUndoActive()) {
    collabUndoBridge.redo();
    return;
  }
  applyHistoryStep("redoStack", "undoStack");
}

export function initUndoRedo() {
  const undoBtn = document.getElementById("undoBtn");
  const redoBtn = document.getElementById("redoBtn");

  if (!undoBtn || !redoBtn) return;

  undoBtn.addEventListener("click", doUndo);
  redoBtn.addEventListener("click", doRedo);

  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, [contenteditable]")) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      if (e.shiftKey) {
        doRedo();
      } else {
        doUndo();
      }
      e.preventDefault();
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      doRedo();
      e.preventDefault();
    }
  });
}
