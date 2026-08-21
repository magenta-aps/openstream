// vite.config.js
import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// Pages are no longer build inputs: src/pages/*.hbs is compiled per request by
// server/render.js, so Vite only builds assets and writes the manifest the
// {{assets}} helper reads. The inputs are therefore the JS entrypoints plus the
// shared stylesheet.
//
// Every page directory ships exactly one entrypoint named main.js — the same
// convention knip.json already encodes — and the other content-engine mains
// (editorMain/playerMain/renderMain) stay out of this list on purpose: they are
// reached through dynamic imports, so Rollup keeps them as lazily-loaded chunks
// and the lean render/preview iframes never pull in the editor.
const entrypoints = (group) =>
  readdirSync(`./src/assets/${group}`, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    // slide-types/shared holds helpers imported by the real entries, not an
    // entry of its own, so it has no main.js and drops out here.
    .filter((entry) => readdirSync(`./src/assets/${group}/${entry.name}`).includes('main.js'))
    .map((entry) => [`${group}/${entry.name}`, `./src/assets/${group}/${entry.name}/main.js`]);

const input = Object.fromEntries([
  ['styles/main', './src/assets/scss/main.scss'],
  ...entrypoints('pages'),
  ...entrypoints('slide-types'),
]);

export default defineConfig({
  css: {
    preprocessorOptions: {
      scss: {
        // Vendored SCSS (Bootstrap, fontsource, etc.) has its own legacy-syntax
        // deprecation warnings that aren't ours to fix; quietDeps keeps the
        // build log limited to warnings from our own stylesheets.
        quietDeps: true,
      },
    },
  },
  build: {
    // server/render.js resolves an entry to its hashed script, modulepreloads
    // and stylesheets through dist/.vite/manifest.json. Vite used to inject
    // those tags itself, back when the pages were HTML inputs.
    manifest: true,
    rollupOptions: { input },
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    // With no HTML inputs left, the dev-time dependency scanner has nothing to
    // crawl unless it is pointed at the entrypoints.
    entries: Object.values(input).filter((file) => file.endsWith('.js')),
    include: [
      'react',
      'react-dom',
      'react-filerobot-image-editor',
      'filerobot-image-editor',
      // The HTML-element code editor is loaded via a dynamic import
      // (htmlElement.js -> codeEditor.js); pre-bundle it so the dev server does
      // not do a "New dependencies found" reload the first time it opens.
      'codemirror',
      '@codemirror/lang-html'
    ]
  },
  server: {
    host: true,
    port: 4174,
    warmup: {
      // Only touch actual JS entrypoints plus the shared main stylesheet to avoid
      // compiling standalone Handlebars/SCSS partials (those caused the earlier errors).
      clientFiles: [
        './src/assets/**/*.js',
        './src/assets/**/*.ts',
        './src/assets/scss/main.scss'
      ]
    }
  }
});
