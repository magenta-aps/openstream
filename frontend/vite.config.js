// vite.config.js
import { defineConfig } from 'vite';
import vituum from 'vituum';
import handlebars from '@vituum/vite-plugin-handlebars';


export default defineConfig({
  plugins: [
    vituum(),
    handlebars({
      partials: {
        directory: './src/components',
        extname: false
      },
    }),
  ],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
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
  // The HTML-element code editor (CodeMirror) is imported only via a dynamic
  // import (see htmlElement.js -> codeEditor.js), so Rollup already splits it
  // into its own lazily-loaded chunk and it never loads on the lean
  // render/preview iframes.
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
