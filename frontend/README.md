# OpenStream Frontend

This frontend is built with [Vituum](https://vituum.dev/) - a fast prototyping tool that enhances Vite with multi-page support and template engines.

## Project Structure

```
src/
├── pages/           # Handlebars pages (.hbs files - entry points)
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
- **Handlebars Templates** with partials system
- **Hot Module Replacement** for fast development
- **SCSS Support** with automatic compilation
- **Bootstrap Integration** for responsive design
- **Custom Client-side Localization** with Django-style syntax

## Development

Frontend automatically starts with docker compose.

```bash
# Auto format Handlebars and Javascript
npm run format:all
```

## Template System

### Pages
Pages are stored in `src/pages/` as `.hbs` files and are automatically discovered by Vituum. A page at the top level is served at its own slug, under the org/suborg/branch path prefix: `select-sub-org.hbs` → `/<org>/select-sub-org`.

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

### Localization
The project uses Django-style template syntax processed client-side:
```handlebars
<h1>{% trans "Sign in to OpenStream" %}</h1>
```
This is handled by `src/assets/utils/locales.js` for runtime translation.

### Page-specific Assets
Each page can have its own JavaScript and CSS in `src/assets/pages/[page-name]/`:
- `src/assets/pages/dashboard/main.js`
- `src/assets/pages/dashboard/style.scss`

## Translation Tooling

### `checktranslations.js`
Validates `src/assets/utils/translations.json` against the compiled frontend output. Scans `dist/` HTML for `{% trans %}` / `{% pgettext %}` / `data-i18n` tags and `src/assets/` JS for `gettext()` / `pgettext()` calls, then reports missing, unused, incomplete, and untranslated keys.

```bash
npm run checktranslations                    # report only
npm run checktranslations -- --fix           # auto-add missing / remove unused (empty strings)
npm run checktranslations -- --fix-interactive  # prompt for each missing/incomplete translation
npm run checktranslations -- --skip-build    # skip the Vite build step (uses existing dist/)
```

### `fix-handlebars-indentation.cjs`
Formats all `src/**/*.hbs` files using `js-beautify` (HTML mode) plus a custom two-pass Handlebars indentation fix that correctly re-indents partial block closing tags (`{{/…}}`).

```bash
npm run format:templates   # rewrite files in-place
npm run check:templates    # CI-safe check; exits non-zero if any file is unformatted
```

### `.jsbeautifyrc`
Shared configuration for `js-beautify` consumed by `fix-handlebars-indentation.cjs`. Controls indent size, line wrapping, and Handlebars/Django template handling.

## Migration from vite-plugin-handlebars

This project was migrated from `vite-plugin-handlebars` to Vituum for:
- Better file organization and conventions
- Enhanced Handlebars features
- Automatic multi-page setup
- Better development experience
- Cleaner configuration
