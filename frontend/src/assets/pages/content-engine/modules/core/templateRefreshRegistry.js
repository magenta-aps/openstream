// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Registry of template-list refresh handlers per template scope
// ("global" / "suborg"). The scope-specific data managers register their
// fetch-and-populate functions here at module load, so that
// templateDataManager.js can refresh the correct list after duplicating
// or deleting a template without importing those managers back
// (which would create circular dependencies).
const handlers = new Map();

export function registerTemplateRefreshHandler(scope, handlerFn) {
  handlers.set(scope, handlerFn);
}

export function getTemplateRefreshHandler(scope) {
  return handlers.get(scope) || null;
}
