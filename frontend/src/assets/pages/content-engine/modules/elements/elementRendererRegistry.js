// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Registry mapping element type → render function. Element renderers are
// registered in registerElementRenderers.js (imported by main.js) so that
// renderSlide.js does not need to import the element modules directly,
// which would create circular dependencies (element modules import
// loadSlide from renderSlide.js).
const renderers = new Map();

export function registerElementRenderer(type, renderFn) {
  renderers.set(type, renderFn);
}

export function getElementRenderer(type) {
  return renderers.get(type) || null;
}

// Per-type toolbar setup hooks, invoked by elementSelector.js when an
// element of the given type is selected. Each hook receives the selected
// element's data object.
const toolbarSetups = new Map();

export function registerElementToolbarSetup(type, setupFn) {
  toolbarSetups.set(type, setupFn);
}

export function getElementToolbarSetup(type) {
  return toolbarSetups.get(type) || null;
}

// Per-type editor finalizers, invoked with the element id when the element
// loses selection (e.g. tiptap commits its editor state back to the store).
const editorFinalizers = new Map();

export function registerElementEditorFinalizer(type, finalizeFn) {
  editorFinalizers.set(type, finalizeFn);
}

export function getElementEditorFinalizer(type) {
  return editorFinalizers.get(type) || null;
}

// Per-type editor disposers, invoked with the element id when the element
// is removed from the DOM (e.g. tiptap destroys its editor instance).
const editorDisposers = new Map();

export function registerElementEditorDisposer(type, disposeFn) {
  editorDisposers.set(type, disposeFn);
}

export function getElementEditorDisposer(type) {
  return editorDisposers.get(type) || null;
}
