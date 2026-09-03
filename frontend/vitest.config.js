// Unit-test config, deliberately separate from vite.config.js.
//
// Vitest reads vite.config.js when no config of its own exists, which would
// drag the build's `rollupOptions.input` (a readdirSync over every page
// directory) and the `optimizeDeps` prebundle list into every test run. Neither
// affects correctness, but both make the runner do work no test asked for — so
// the two configs stay apart and this one declares only what tests need.
//
// Tests live in tests/ rather than beside the code they cover. That is not a
// style preference: checktranslations.js globs `src/assets/**/*.js` and fails
// CI on any gettext key it finds there that is missing from translations.json,
// so a co-located test containing a gettext() call — even inside a mock or an
// assertion — would break the translation check. Keeping tests outside
// src/assets/ removes that trap entirely. The directory mirrors the source
// tree, so tests/utils/utils.test.js covers src/assets/utils/utils.js.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // jsdom, not node: almost nothing in src/assets/ is importable without a
    // DOM. utils.js alone reads window.location and localStorage at module
    // scope and imports bootstrap, so a node environment fails at import time
    // rather than at the assertion. happy-dom is faster but thinner; this
    // codebase manipulates real DOM (createElement, classList, <details>
    // toggling), which is where jsdom's completeness earns its cost.
    environment: "jsdom",

    // Only tests/**. Without an explicit include, Vitest's default glob also
    // picks up anything named *.test.js under src/ or node_modules-adjacent
    // paths.
    include: ["tests/**/*.test.js"],

    // Makes the jsdom window look like a page the Express server rendered.
    // Non-optional: constants.js throws at import time without it, which takes
    // most of src/assets/ down with it.
    setupFiles: ["./tests/setup.js"],

    // No injected describe/it/expect. Every test file imports what it uses,
    // which keeps eslint.config.js untouched: the base config exposes browser
    // globals only, so injected test globals would need a new `files` block
    // and would fail `no-undef` the moment someone typo'd one.
    globals: false,

    // Mocks and spies are undone between tests, so a module mocked in one file
    // cannot leak into the next. Cheap insurance in a suite that mostly tests
    // modules with import-time side effects.
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
