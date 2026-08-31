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

## Server-side data

Some of what a page shows is not the request's to decide — it belongs to the organisation in the URL. `server/api.js` reads those settings from the API *before* the page renders, so they are in the first response rather than applied to the DOM afterwards.

There are two kinds of read, told apart by whose authority they need.

**Organisation settings** belong to the org in the URL and not to whoever is looking at it, so the Express server authenticates as itself, sending the shared `FRONTEND_SERVER_API_KEY` as `X-FRONTEND-KEY` (see `app.permissions.HasFrontendServerKey`); the endpoint accepts nothing else — it exists for the renderer. That separate authority is what lets one cached copy serve every viewer of an org rather than one per user, and it is what would keep working for a setting needed before a user exists (branding on `/<org>/sign-in`, say). No page renders one today: every consumer of `showUserSettings` sits behind sign-in, so in practice every caller could have presented a token. If that stays true, this endpoint and its key can collapse into a user-scoped read.

**The username, the organisation's display name, and the branch/suborg names** are the caller's to see or not, so the service key would be the wrong authority: reading a branch name with it would put the name of any branch id into the HTML of an anonymous request, and the ids are sequential. Instead `sign-in-callback` copies the access token into an `access_token` cookie — the only part of the request the server can read — and the render path forwards it as a `Bearer` header to the same endpoints the client uses. The API authorises the user as it always did (`CanAccessBranch`, the membership check on `/name/`), so a branch or an organisation this caller may not see renders blank, exactly as the client's own fetch would have failed. Note that the org's display name is read this way rather than taken from the settings endpoint: a name served on the service key's authority would be one guessed slug away from anyone holding the key. `OrganisationConfigSerializer` returns the setting and nothing else for that reason — there is no second copy of the name to reach for by mistake. The cookie carries the token's own expiry, is `SameSite=Lax` so it survives the redirect back from Keycloak, and authenticates nothing by itself — the API reads the header, never a cookie. `signOut()` clears it.

Two things to know about that cookie.

It is `path=/` and readable by JS (it has to be — `utils.js` writes it), so the access token now rides along on *every* request to the frontend origin, static assets included. That is no weaker than the `localStorage` copy it is taken from, but it is a new place tokens appear: any proxy in front of Express that logs request headers or cookies will capture bearer tokens. `Cache-Control` does nothing about that — check the Traefik log configuration, not this file.

There are two levers on that and only one of them is here. Suppressing the logging is the first. The second is `SIMPLE_JWT.ACCESS_TOKEN_LIFETIME`, currently `timedelta(minutes=99999)` — about 69 days — which is what decides how long a captured token stays useful, and equally how long the cookie lives, since `max-age` is derived from the token's own `exp`. A lifetime that long predates this cookie and is worth shortening on its own; it is a backend change, and until it happens the blast radius of a leaked header is measured in weeks. `forgetAccessToken()` in `utils.js` is the counterpart on this side: it drops both copies together, so the 401 path and `signOut()` cannot leave one behind.

And its value arrives from the client, which makes it an input rather than a fact. Every distinct value is a distinct cache key and a fresh set of upstream reads, so `api.js` will not spend a request on one until it at least decodes as a JWT with a future `exp`; a stale or junk cookie costs nothing and is not cached. That is a bound on accident, not on intent — the payload is read without verifying the signature, which would need Django's signing key over here, so forged-but-well-formed tokens still get one round of reads each. What stops that from hurting anyone else is that user entries and org entries live in separate bounded caches: a flood evicts other user entries, never the per-organisation one that every viewer of that org shares. Actual rate limiting belongs at the edge, with the rest of it.

Because the render now varies per user, documents go out with `Cache-Control: private, no-store`.

| Variable | Purpose |
| --- | --- |
| `INTERNAL_BASE_URL` | Where this process reaches the API. Separate from `BASE_URL`, which is the URL handed to the browser — in development that is a host port this container cannot reach. Falls back to `BASE_URL`, and warns at startup when it does, because that fallback works everywhere and is right almost nowhere (see below). |
| `FRONTEND_SERVER_API_KEY` | The shared secret, matching the same variable on the Django side. Both sides must be given the *same* value or every org-settings read 403s and silently falls back (see below). |
| `INTERNAL_API_TTL_MS` | How long a read is cached (default 30s). Concurrent misses for one key share a single request. User-scoped reads key on a digest of the caller's token as well as the id — what a caller may see is part of the answer — in a separate bounded cache from the per-organisation one. |
| `INTERNAL_API_TIMEOUT_MS` | Per-request ceiling (default 2s). A document request waits on these. |

Both `_MS` variables warn and fall back if given something that is not a number, rather than becoming `NaN` — which would disable caching outright, or make every read throw on its own timeout, and do it silently either way.

Deploying these needs care on both counts. `FRONTEND_SERVER_API_KEY` has to reach *both* containers: the dev `compose.yaml` gives the frontend an `environment:` entry for it, because Compose does not interpolate inside an `env_file` and the root `.env` could not otherwise override it; the salt deployment renders one shared `openstream.env` for every container, so adding the key to the pillar covers both. And `INTERNAL_BASE_URL` should be set to the internal service name there — left unset it falls back to `BASE_URL`, which is the public `api.<env>.openstream.dk`, sending each render's reads back out through Traefik and TLS inside a 2s budget. That is the quieter of the two misconfigurations, because it *works*: it presents as "the app got slow", which is a long way from "one variable is missing". Hence the startup warning specifically for the fallback, separate from the one for a missing key.

Nothing here is allowed to fail a page: an unreachable API, an unknown org, or a missing key all read as `null`, and every caller has a default. Which means each default has to be chosen so that *not knowing* is safe — `showUserSettings` falls back to off, matching the model's default. The account console is opt-in, so most organisations have it off, and a settings read that failed must not offer it to all of them. Getting that wrong would only ever be cosmetic — `AccountConsoleAPIView` checks `show_user_settings` itself, so a row shown by mistake leads to a 404 rather than reopening the console — but a menu item that 404s is worse than one that is absent.

Everything reaches templates as render context and stops there — nothing is injected into `window.OPENSTREAM_CONTEXT`. Org settings gate markup that is then simply included or omitted, so there is nothing left for the page to apply; a change takes effect on the next request once the cached read expires.

The labels (`{{username}}`, `{{orgDisplayName}}`, `{{branchName}}`, `{{subOrgName}}`) are rendered here and nowhere else. The JS that used to fetch and fill them — `updateNavbarUsername()`, `updateNavbarBranchName()`, `labelSuborgNameDisplay()` — is gone, so a request the server could not resolve a label for shows it empty rather than filling in later.

Each label but the username is fetched only on the pages that render it, because a URL carries more ids than any one page has a use for and a read nothing renders still costs an upstream request per cache miss. Two of the three gates are the *scope*, since that is what decides which navbar ships: `branchName` goes with `base/navbar/branch-switcher` (the branch, global-settings and global-templates navbars — not suborg-settings, whose URLs carry a `/branch/<id>` pair regardless), and `subOrgName` with `base/navbar/suborg-name-display` (suborg-settings only). `orgDisplayName` is the exception: its only consumer is `select-sub-org`'s heading, so that gate names the page. Adding a consumer means widening the matching gate in `server/main.js`, or the label renders empty there.

`{{subOrgName}}` does double duty. It is the navbar switcher's label, and — because it is set only on the suborg-settings variant of a page, and only once the name has actually resolved — it is also what the pages presenting themselves as one suborganisation's rather than the whole organisation's key their heading and their intro line on. A page renders a *complete* title or none at all: `Media Management – ` is worse than `Media Management`. This is what replaced the client-side retitling and intro-swapping those pages used to do, so nothing on them is rewritten after the first paint any more.

The one consequence: a session that signed in before the cookie existed has nothing for the server to read on its *first* request after deploy, so that one page renders unlabelled. `utils.js` writes the cookie from `localStorage` on load, so every request after it is fine.

Two ways to hide a menu row now coexist, and they are not interchangeable. `{{hiddenClass}}` adds `d-none` and is for links whose *target page* may be hidden, where the row keeps its place in a list the client can still reason about. An org setting that gates a row omits the markup outright, divider and all, so there is nothing to take away afterwards — prefer that for anything decided at render time.

Adding a field: put it on `OrganisationConfigSerializer` (not `OrganisationSerializer` — that one is nested read-only in the content serializers, where org settings have no business riding along on every slideshow payload), map it to camelCase in `fetchOrganisation` (or add a `fetchX` beside it, plus a gate, for a user-scoped read), and put it in the render context in `server/main.js` with its safe default. Keep that serializer to settings: anything identifying is already known to the caller, and anything a member is meant to be gated on does not belong behind a shared key. If it gates translated markup, add it to `GATES` in `checktranslations.js`, which renders every page once with all gates on and once with them all off. One pass is not enough for a gate with an `{{else}}` branch: the strings down the road not taken would read as unused and be dropped from the catalogue.

## Build and serve

`vite build` emits only assets plus `dist/.vite/manifest.json`. Its inputs are the JS entrypoints — every `src/assets/{pages,slide-types}/*/main.js` — and `src/assets/scss/main.scss`; pages are **not** build inputs, so adding one needs no config change, but a page's `script-src` must be one of those entrypoints or `{{assets}}` throws at render time.

`server/main.js` serves the result: `express.static(dist)` for assets and a per-request Handlebars render for pages. In development it runs Vite in middleware mode and passes the rendered page through `transformIndexHtml`, which resolves the source paths and injects the HMR client.

This replaced Vituum (`vituum` + `@vituum/vite-plugin-handlebars`), which compiled the pages to `dist/*.html` at build time. A build-time render cannot see the request, so translation and org-URL prefixing both had to be patched into the DOM after load — the former by a full-document walk, the latter by a `MutationObserver` whose links were wrong until it ran.
