// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Lazy entry point for the media modal. The modal is editor-only (replace/add
// media, set slide background, type conversion), but several modules that open
// it are also reachable from the read-only render path through their element
// renderers. Importing it through this dynamic boundary keeps the media-modal
// chunk off the render/preview iframes; it loads on first use, which the
// fire-and-forget callers tolerate. Import `displayMediaModal` from here
// instead of from mediaModal.js directly on any render-reachable module.
export function displayMediaModal(...args) {
  return import("./mediaModal.js").then((m) => m.displayMediaModal(...args));
}
