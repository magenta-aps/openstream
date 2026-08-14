// Server-side Handlebars rendering.
//
// Pages under src/pages are compiled and rendered per request rather than built
// into dist/*.html. That is what lets the request reach the template: the
// language (from the django_language cookie) and the org/suborg/branch prefix
// are resolved here, in the helpers below, instead of being patched into the
// DOM by client-side JS after first paint.
//
// NB: only `handlebars` may be imported here. This module runs in the
// production image, where every build-time package is absent.
import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'
import Handlebars from 'handlebars'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const FRONTEND_ROOT = path.join(__dirname, '..')
const PAGES_DIR = path.join(FRONTEND_ROOT, 'src', 'pages')
const COMPONENTS_DIR = path.join(FRONTEND_ROOT, 'src', 'components')
const TRANSLATIONS_FILE = path.join(FRONTEND_ROOT, 'src', 'assets', 'utils', 'translations.json')
const MANIFEST_FILE = path.join(FRONTEND_ROOT, 'dist', '.vite', 'manifest.json')

// The stylesheet every page pulls in, on top of whatever CSS its own entry
// imports. Also a rollup input, so the manifest can resolve it.
const GLOBAL_STYLESHEET = 'src/assets/scss/main.scss'

// Languages translations.json carries entries for. Anything else — including a
// missing cookie — renders the source strings, which are the English ones.
export const SUPPORTED_LANGS = ['da', 'sv', 'de', 'no']
const DEFAULT_LANG = 'en'

// Path segments that mean a link is already absolute in a sense the org prefix
// must not disturb: the org itself, Vite's dev namespaces, and static roots.
const UNPREFIXED_ROOTS = new Set(['@', 'assets', 'static'])

// ---------------------------------------------------------------------------
// Template loading
// ---------------------------------------------------------------------------

// Compiled templates, keyed by absolute path. In production a template is read
// and compiled once; in development the mtime is checked on every render so
// editing a .hbs shows up on reload without restarting the server (nodemon only
// watches server/**/*.js, and Vite's HMR cannot reach a server-side render).
const templateCache = new Map()
let partialsLoaded = false

const isDev = () => process.env.NODE_ENV !== 'production'

const readTemplate = async (absolutePath) => {
    const cached = templateCache.get(absolutePath)

    if (cached && !isDev()) {
        return cached.template
    }

    const { mtimeMs } = await fs.stat(absolutePath)

    if (cached && cached.mtimeMs === mtimeMs) {
        return cached.template
    }

    const source = await fs.readFile(absolutePath, 'utf8')
    const template = Handlebars.compile(source)

    templateCache.set(absolutePath, { mtimeMs, template })

    return template
}

// Every .hbs under src/components is a partial, named by its path relative to
// that directory without the extension — `base/navbar/nav_link` and so on. This
// is the naming @vituum/vite-plugin-handlebars used, so no template changes.
//
// fs.readdir(…, {recursive: true}) rather than the `glob` package: glob is a
// devDependency and this module has to run in the production image.
const loadPartials = async () => {
    if (partialsLoaded && !isDev()) {
        return
    }

    const entries = await fs.readdir(COMPONENTS_DIR, { recursive: true })
    const partials = entries.filter(entry => entry.endsWith('.hbs'))

    await Promise.all(partials.map(async (entry) => {
        const absolutePath = path.join(COMPONENTS_DIR, entry)
        const name = entry.split(path.sep).join('/').replace(/\.hbs$/, '')
        const { mtimeMs } = await fs.stat(absolutePath)
        const cached = templateCache.get(absolutePath)

        if (cached && cached.mtimeMs === mtimeMs) {
            return
        }

        const source = await fs.readFile(absolutePath, 'utf8')

        Handlebars.registerPartial(name, source)
        templateCache.set(absolutePath, { mtimeMs, template: null })
    }))

    partialsLoaded = true
}

// ---------------------------------------------------------------------------
// Translation
// ---------------------------------------------------------------------------

let translations = null

const loadTranslations = async () => {
    if (!translations || isDev()) {
        translations = JSON.parse(await fs.readFile(TRANSLATIONS_FILE, 'utf8'))
    }

    return translations
}

export const normalizeLang = (lang) => (SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG)

// Mirrors gettext()/pgettext() in src/assets/utils/locales.js, which still
// serve the ~800 keys used from JS. A key with per-context variants is stored
// as an object; `context` picks a variant and falls back to `default`.
const translate = (key, lang, context) => {
    if (typeof key !== 'string' || key === '' || lang === DEFAULT_LANG) {
        return typeof key === 'string' ? key : ''
    }

    const entry = translations?.[key]

    if (entry === undefined) {
        return key
    }

    const translated = entry[lang]

    if (!translated) {
        return key
    }

    if (typeof translated === 'object') {
        return (context ? translated[context] : undefined) ?? translated.default ?? key
    }

    return translated
}

// ---------------------------------------------------------------------------
// URL prefixing
// ---------------------------------------------------------------------------

// The org (and where relevant suborg/branch) prefix every internal link needs.
//
// This is the server-side twin of createUrl() in src/assets/utils/utils.js,
// which JS still uses for the URLs it builds at runtime. The rule matches what
// initOrgUrlRouting used to apply to the DOM: prefix a same-origin path unless
// its first segment is already the org (or a static root), and include the
// suborg/branch pair only when the request has one and the path does not name
// it already.
const buildUrl = (target, { orgName, subOrg, branch }) => {
    if (typeof target !== 'string' || target === '') {
        return target ?? ''
    }

    // External, protocol-relative, mailto:/tel:, and pure fragments are links
    // the prefix has no business touching.
    if (!target.startsWith('/') || target.startsWith('//')) {
        return target
    }

    if (!orgName) {
        return target
    }

    const hashIndex = target.indexOf('#')
    const hash = hashIndex >= 0 ? target.slice(hashIndex) : ''
    const withoutHash = hashIndex >= 0 ? target.slice(0, hashIndex) : target

    const queryIndex = withoutHash.indexOf('?')
    const query = queryIndex >= 0 ? withoutHash.slice(queryIndex) : ''
    const rawPath = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash

    const segments = rawPath.split('/').filter(Boolean)

    if (segments.length === 0) {
        return target
    }

    const first = segments[0].toLowerCase()

    if (first === orgName.toLowerCase() || UNPREFIXED_ROOTS.has(first)) {
        return target
    }

    const lowered = segments.map(segment => segment.toLowerCase())
    const includeSubOrg = Boolean(subOrg) && !lowered.includes('suborg')
    const includeBranch = Boolean(branch) && !lowered.includes('branch')

    const prefix = [encodeURIComponent(orgName)]

    if (includeSubOrg) {
        prefix.push('suborg', encodeURIComponent(subOrg))
    }

    if (includeBranch) {
        prefix.push('branch', encodeURIComponent(branch))
    }

    const trailingSlash = rawPath.endsWith('/') ? '/' : ''
    const encoded = segments.map(encodeURIComponent).join('/')

    return `/${prefix.join('/')}/${encoded}${trailingSlash}${query}${hash}`
}

// HIDE_PAGES soft-hides nav entries without making the page unreachable. This
// used to be a class the same DOM pass added, so hidden items flashed into view
// until it ran.
const isHiddenPage = (target, hidePages) =>
    typeof target === 'string' && hidePages.some(page => target.includes(page))

// ---------------------------------------------------------------------------
// Asset resolution
// ---------------------------------------------------------------------------

let manifest = null

const loadManifest = async () => {
    if (!manifest) {
        manifest = JSON.parse(await fs.readFile(MANIFEST_FILE, 'utf8'))
    }

    return manifest
}

// Manifest keys are source paths relative to the Vite root, so the
// `script-src="/src/assets/pages/dashboard/main.js"` a template authors becomes
// `src/assets/pages/dashboard/main.js`.
const manifestKey = (entry) => String(entry ?? '').replace(/^\/+/, '')

// Walk an entry's static imports, collecting the chunks to preload and the CSS
// they pull in. Vite injected these automatically while pages were HTML build
// inputs; with the pages rendered here instead, the manifest is what is left.
const collectChunks = (key, seen, scripts, styles) => {
    if (seen.has(key)) {
        return
    }

    seen.add(key)

    const chunk = manifest[key]

    if (!chunk) {
        return
    }

    if (chunk.file?.endsWith('.css')) {
        styles.add(chunk.file)
    }

    for (const css of chunk.css ?? []) {
        styles.add(css)
    }

    for (const imported of chunk.imports ?? []) {
        collectChunks(imported, seen, scripts, styles)

        const importedChunk = manifest[imported]

        if (importedChunk && !importedChunk.file.endsWith('.css')) {
            scripts.add(importedChunk.file)
        }
    }
}

const stylesheet = (file) => `<link rel="stylesheet" href="/${file}">`

// The shared stylesheet, emitted where the template used to link main.scss
// directly. It stays separate from {{assets}} because the inline <style> block
// that follows it overrides some of its rules, while several page stylesheets
// in turn override that block — so global CSS, inline block and page CSS have
// to keep landing in the head in that order.
const globalStyleTags = (dev) => {
    if (dev) {
        return stylesheet(GLOBAL_STYLESHEET)
    }

    const styles = new Set()

    collectChunks(GLOBAL_STYLESHEET, new Set(), new Set(), styles)

    return [...styles].map(stylesheet).join('\n    ')
}

const devAssetTags = (entry) => `<script type="module" src="/${manifestKey(entry)}"></script>`

const productionAssetTags = (entry) => {
    const key = manifestKey(entry)
    const chunk = manifest[key]

    if (!chunk) {
        // Deliberately fatal: a page whose entry is not a rollup input would
        // otherwise render as a blank shell with no JS and no clue why.
        throw new Error(`No manifest entry for "${key}". Add it to build.rollupOptions.input in vite.config.js.`)
    }

    const preloads = new Set()
    const styles = new Set()
    // Seeded with the global stylesheet so its chunk is not collected twice —
    // {{styles}} has already emitted it further up the head.
    const seen = new Set([GLOBAL_STYLESHEET])

    collectChunks(key, seen, preloads, styles)

    return [
        ...[...styles].map(stylesheet),
        ...[...preloads].map(file => `<link rel="modulepreload" href="/${file}">`),
        `<script type="module" src="/${chunk.file}"></script>`
    ].join('\n    ')
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const rootData = (options) => options?.data?.root ?? {}

// {{t "Save"}} and {{t title}} — the latter is how the shared components
// translate a label passed in as a partial parameter.
Handlebars.registerHelper('t', function (key, options) {
    const data = rootData(options)

    data.onTranslate?.(key)

    return translate(key, data.lang, undefined)
})

// {{pt "context" "Save"}}. No template uses contexts today; JS pgettext() does,
// and templates should not have to switch mechanisms if one ever needs it.
Handlebars.registerHelper('pt', function (context, key, options) {
    const data = rootData(options)

    data.onTranslate?.(key, context)

    return translate(key, data.lang, context)
})

// {{url "/dashboard"}} — the org-prefixed href.
Handlebars.registerHelper('url', function (target, options) {
    return buildUrl(target, rootData(options))
})

// {{hiddenClass "/template-store"}} — "d-none" when HIDE_PAGES lists the page.
Handlebars.registerHelper('hiddenClass', function (target, options) {
    return isHiddenPage(target, rootData(options).hidePages ?? []) ? 'd-none' : ''
})

// {{{styles}}} — the shared stylesheet. Triple-stash: this is markup, not text.
Handlebars.registerHelper('styles', function (options) {
    return new Handlebars.SafeString(globalStyleTags(rootData(options).dev))
})

// {{{assets script-src}}} — the page's own CSS, modulepreloads and entry script.
Handlebars.registerHelper('assets', function (entry, options) {
    const tags = rootData(options).dev ? devAssetTags(entry) : productionAssetTags(entry)

    return new Handlebars.SafeString(tags)
})

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const pagePath = (pageFile) => path.join(PAGES_DIR, `${pageFile.replace(/\.html$/, '')}.hbs`)

export const pageExists = (pageFile) =>
    fs.access(pagePath(pageFile)).then(() => true, () => false)

/**
 * Render a page under src/pages.
 *
 * @param {string} pageFile page path relative to src/pages, without extension
 * @param {object} context request context merged into the template's root scope
 * @returns {Promise<string>} the rendered HTML
 */
export const renderPage = async (pageFile, context = {}) => {
    const dev = context.dev ?? isDev()

    await Promise.all([
        loadPartials(),
        loadTranslations(),
        dev ? Promise.resolve() : loadManifest()
    ])

    const template = await readTemplate(pagePath(pageFile))

    return template({ ...context, dev })
}

/** Every renderable page, as paths relative to src/pages without extension. */
export const listPages = async () => {
    const entries = await fs.readdir(PAGES_DIR, { recursive: true })

    return entries
        .filter(entry => entry.endsWith('.hbs'))
        .map(entry => entry.split(path.sep).join('/').replace(/\.hbs$/, ''))
        .sort()
}
