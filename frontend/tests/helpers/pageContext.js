// Reproduces the page contract the Express server injects, so tests can import
// application modules at all.
//
// server/main.js `injectContext` writes a window.OPENSTREAM_CONTEXT object into
// every rendered page and derives window.ORG_NAME / SUB_ORG / BRANCH from it.
// src/assets/utils/constants.js *throws at import time* when baseUrl,
// pollingUrl or collabUrl are missing, and that module is a transitive
// dependency of most of src/assets/ — so without this, importing almost
// anything fails before the first assertion runs.
//
// The keys below mirror injectContext exactly. When a key is added there, add
// it here too, or tests will pass against a page shape production never serves.

export const PAGE_CONTEXT_DEFAULTS = Object.freeze({
  orgName: "magenta",
  subOrg: null,
  branch: null,
  // null on pages with no settings-scope variants; "suborg" inside Suborg
  // Settings. utils.js reads this once at import time (isSuborgSettingsScope).
  scope: null,
  baseUrl: "http://backend.test",
  pollingUrl: "http://polling.test",
  collabUrl: "ws://collab.test",
  hidePages: [],
});

/**
 * Install a page context on the jsdom window, replacing any previous one.
 *
 * IMPORTANT: application modules read this at import time and keep what they
 * read — BASE_URL, isSuborgSettingsScope and queryParams are all module-level
 * constants. Calling this after the module under test has been imported
 * changes nothing. To test a different context, call this first and then import
 * the module dynamically:
 *
 *     applyPageContext({ scope: "suborg" });
 *     vi.resetModules();
 *     const { isSuborgSettingsScope } = await import("…/utils.js");
 *
 * @param {Partial<typeof PAGE_CONTEXT_DEFAULTS>} [overrides]
 */
export function applyPageContext(overrides = {}) {
  const context = { ...PAGE_CONTEXT_DEFAULTS, ...overrides };
  window.OPENSTREAM_CONTEXT = context;

  // injectContext only defines these when the corresponding value is truthy,
  // and the app reads them as `window.ORG_NAME || ""`. Deleting rather than
  // assigning undefined keeps that distinction intact.
  const derive = (key, value) => {
    if (value) {
      window[key] = value;
    } else {
      delete window[key];
    }
  };
  derive("ORG_NAME", context.orgName);
  derive("SUB_ORG", context.subOrg);
  derive("BRANCH", context.branch);

  return context;
}
