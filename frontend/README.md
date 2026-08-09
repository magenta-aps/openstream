# OpenStream Frontend

This frontend is a multi-page app whose Handlebars pages are compiled and rendered **per request** by an Express server (`server/render.js`), with Vite building the assets alongside. Nothing in `dist/` is HTML.

## Project Structure

```
src/
├── pages/           # Handlebars pages (.hbs files - rendered per request)
├── components/      # Handlebars components/partials, grouped in folders
│   ├── buttons/     # Button components
│   ├── containers/  # Layout containers
│   ├── navbar/      # Navigation components
│   ├── sidebar/     # Sidebar components
│   └── and so on.../     
└── assets/          # JavaScript, CSS, and other assets
    ├── pages/       # Page-specific JS/CSS
    ├── scss/        # Global SCSS files
    └── utils/       # Utility functions
public/              # Static assets (favicon, images, etc.)
```

## Features

- **Multi-page Application (MPA)** with automatic page discovery
- **Handlebars Templates** with partials system, rendered server-side
- **Hot Module Replacement** for fast development
- **SCSS Support** with automatic compilation
- **Bootstrap Integration** for responsive design
- **Server-side Localization and URL prefixing** via template helpers

## Development

Frontend automatically starts with docker compose.

```bash
# Auto format Handlebars and Javascript
npm run format:all
```

## Template System

### Pages
Pages are stored in `src/pages/` as `.hbs` files and are discovered by the server, not the build. A page at the top level is served at its own slug, under the org/suborg/branch path prefix: `select-sub-org.hbs` → `/<org>/select-sub-org`.

Subfolders are not always plain nesting. Three of them are part of the org page-routing contract in `server/main.js` — the settings areas are parsed out of the URL by `parsePageContext()`, and `branch/` is a lookup fallback in `resolvePageFiles()`:

| Folder | URL | Purpose |
| --- | --- | --- |
| `branch/` | `/<org>/…/<slug>` — folder **not** in the URL | Groups the branch-level pages (dashboard, content, displays, …). Purely organisational; the branch is already named by the `/branch/<id>` pair. |
| `global-settings/` | `/<org>/…/global-settings/<slug>` | Organisation-level settings. |
| `suborg-settings/` | `/<org>/…/suborg-settings/<slug>` | Per-suborganisation settings. |

The two settings folders carry meaning: the folder name is a URL segment *and* the scope. The server injects it as `window.OPENSTREAM_CONTEXT.scope`, which page JS reads via `isSuborgSettingsScope` (`src/assets/utils/utils.js`) — that is what makes the same page manage a suborg's media/tags/templates instead of the organisation's. Pages that exist in both scopes ship one `.hbs` per folder differing only in the navbar, sharing a body partial from `src/components/pages/<page>/body.hbs`; a page with no variant in a folder is simply a 404 there (there is no per-suborganisation template store).

Adding a page means adding the `.hbs` in the right folder — there is no route table to update. See the comments around `SETTINGS_AREAS` in `server/main.js` for the resolution order and the redirects from the pre-move flat URLs. (`slide-types/` is not part of this: it has its own org-less route, `/slide-types/<slug>`.)

### Components  
Reusable Handlebars components are in `src/components/`. Use them with:
```handlebars
{{> component-name }}
{{> navbar/navbar_branch }}
{{#> containers/html-container title="Page Title"}}...{{/containers/html-container}}
```

### Helpers
The request reaches the template through helpers registered in `server/render.js`. They are the reason pages are rendered per request rather than built:

| Helper | Use | What it resolves |
| --- | --- | --- |
| `{{t "Save"}}` / `{{t label}}` | Translation | Looks the key up in `translations.json` for the request's language (the `django_language` cookie). Also sets `<html lang>`. |
| `{{pt "context" "Save"}}` | Contextual translation | The `pgettext` equivalent. |
| `{{url "/dashboard"}}` | Internal links | Adds the `/<org>/suborg/<id>/branch/<id>` prefix. Inside a partial parameter use the subexpression form: `href=(url "/dashboard")`. |
| `{{hiddenClass "/template-store"}}` | Nav soft-hiding | Emits `d-none` when `HIDE_PAGES` names the page. |
| `{{{styles}}}` / `{{{assets script-src}}}` | Asset tags | Resolves entries through `dist/.vite/manifest.json` in production, or source paths in development. |

Because a mustache is not interpolated inside a Handlebars string literal, a helper used as a partial parameter must be a subexpression — `tooltip=(t "Save")`, never `tooltip="{{t "Save"}}"`.

JS that builds strings or URLs at runtime keeps using `gettext()`/`pgettext()` from `src/assets/utils/locales.js` and `createUrl()` from `src/assets/utils/utils.js`.

### Page-specific Assets
Each page can have its own JavaScript and CSS in `src/assets/pages/[page-name]/`:
- `src/assets/pages/dashboard/main.js`
- `src/assets/pages/dashboard/style.scss`

## Translation Tooling

### `checktranslations.js`
Validates `src/assets/utils/translations.json` against what the app actually asks for. It renders every page through `server/render.js` and records the keys `{{t}}`/`{{pt}}` are called with — so a shared component contributes the labels its callers pass — and scans `src/assets/` JS for `gettext()` / `pgettext()` calls, then reports missing, unused, incomplete, and untranslated keys. It needs no build.

```bash
npm run checktranslations                    # report only
npm run checktranslations -- --fix           # auto-add missing / remove unused (empty strings)
npm run checktranslations -- --fix-interactive  # prompt for each missing/incomplete translation
```

### `fix-handlebars-indentation.cjs`
Formats all `src/**/*.hbs` files using `js-beautify` (HTML mode) plus a custom two-pass Handlebars indentation fix that correctly re-indents partial block closing tags (`{{/…}}`).

```bash
npm run format:templates   # rewrite files in-place
npm run check:templates    # CI-safe check; exits non-zero if any file is unformatted
```

### `.jsbeautifyrc`
Shared configuration for `js-beautify` consumed by `fix-handlebars-indentation.cjs`. Controls indent size, line wrapping, and Handlebars/Django template handling.

## Build and serve

`vite build` emits only assets plus `dist/.vite/manifest.json`. Its inputs are the JS entrypoints — every `src/assets/{pages,slide-types}/*/main.js` — and `src/assets/scss/main.scss`; pages are **not** build inputs, so adding one needs no config change, but a page's `script-src` must be one of those entrypoints or `{{assets}}` throws at render time.

`server/main.js` serves the result: `express.static(dist)` for assets and a per-request Handlebars render for pages. In development it runs Vite in middleware mode and passes the rendered page through `transformIndexHtml`, which resolves the source paths and injects the HMR client.

This replaced Vituum (`vituum` + `@vituum/vite-plugin-handlebars`), which compiled the pages to `dist/*.html` at build time. A build-time render cannot see the request, so translation and org-URL prefixing both had to be patched into the DOM after load — the former by a full-document walk, the latter by a `MutationObserver` whose links were wrong until it ran.
