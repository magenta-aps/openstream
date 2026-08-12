import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import { renderPage, pageExists, normalizeLang } from './render.js'
// NB: vite is imported dynamically in the dev-only branch below (see the
// `else` in start()). It's a devDependency and is absent from the production
// image, so it must never be imported at module load time.

const app = express()
const PORT = process.env.PORT || 4174

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const FRONTEND_ROOT = path.join(__dirname, '..')
const DIST_PATH = path.join(FRONTEND_ROOT, 'dist')
const isProd = process.env.NODE_ENV === 'production'

const HIDE_PAGES = process.env.HIDE_PAGES
    ? process.env.HIDE_PAGES.split(',').map(page => page.trim()).filter(Boolean)
    : []

const serializeForInlineScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

// The language the page is rendered in. Set by the language menu in the user
// dropdown, which reloads afterwards, so the next document request picks the
// new value up.
const readCookie = (header, name) => {
    for (const part of (header ?? '').split(';')) {
        const separator = part.indexOf('=')

        if (separator < 0) {
            continue
        }

        if (part.slice(0, separator).trim() === name) {
            try {
                return decodeURIComponent(part.slice(separator + 1).trim())
            } catch {
                return undefined
            }
        }
    }

    return undefined
}

const injectContext = (html, context) => {
    const payload = {
        orgName: context.orgName ?? null,
        subOrg: context.subOrg ?? null,
        branch: context.branch ?? null,
        // Which settings scope the page was requested in, taken from the URL's
        // settings-area segment (see SETTINGS_AREAS). null on pages that have no
        // scope variants.
        scope: context.scope ?? null,
        baseUrl: process.env.BASE_URL,
        pollingUrl: process.env.POLLING_URL,
        collabUrl: process.env.COLLAB_URL,
        hidePages: HIDE_PAGES,
    }

    const scriptContent = [
        `window.OPENSTREAM_CONTEXT = ${serializeForInlineScript(payload)};`,
        'if (window.OPENSTREAM_CONTEXT.orgName) window.ORG_NAME = window.OPENSTREAM_CONTEXT.orgName;',
        'if (window.OPENSTREAM_CONTEXT.subOrg) window.SUB_ORG = window.OPENSTREAM_CONTEXT.subOrg;',
        'if (window.OPENSTREAM_CONTEXT.branch) window.BRANCH = window.OPENSTREAM_CONTEXT.branch;'
    ].join('')

    const script = `<script>${scriptContent}</script>`

    if (html.includes('</head>')) {
        return html.replace('</head>', `${script}</head>`)
    }

    return `${script}${html}`
}

const isAssetRequest = (pathname) => {
    const ext = path.extname(pathname)

    if (!ext) {
        return false
    }

    return ext !== '.html'
}

const INVALID_SEGMENT_ERROR = 'INVALID_SEGMENT'

const decodeSegment = (segment) => {
    try {
        return decodeURIComponent(segment)
    } catch {
        const error = new Error('Invalid path segment encoding')
        error.code = INVALID_SEGMENT_ERROR
        throw error
    }
}

// Settings pages live in scope-named folders under src/pages/: the
// organisation-level global-settings/ and the per-suborganisation
// suborg-settings/. Most ship a variant in each (they differ in their navbar);
// pages with nothing suborg-specific to show, like fonts & colour scheme, exist
// only under global-settings/. Which variant a request wants is carried by a path
// segment named after the folder, right before the page slug:
//
//   /<org>/suborg/<id>/branch/<id>/suborg-settings/manage-media-files
//
// so the URL alone identifies the scope — no ?scope= query param needed. The
// scope is injected into OPENSTREAM_CONTEXT for the page's JS (see
// injectContext), which is the only thing the query param was ever read for.
// Pages outside these folders are unaffected and stay at their bare slug.
const SETTINGS_AREAS = new Map([
    ['global-settings', 'global'],
    ['suborg-settings', 'suborg'],
])

const parsePageContext = (pathname) => {
    const segments = pathname.split('/').filter(Boolean)

    if (segments.length < 2) {
        return null
    }

    const decoded = segments.map(decodeSegment)
    const [orgName, ...rest] = decoded

    if (!orgName) {
        return null
    }

    const page = rest.pop()

    if (!page || page.includes('.')) {
        return null
    }

    // Optional settings-area segment, consumed before the suborg/branch pairs so
    // it doesn't throw off their parity check below.
    const area = SETTINGS_AREAS.has(rest.at(-1)) ? rest.pop() : null

    if (rest.length % 2 !== 0) {
        return null
    }

    const context = { orgName, page, area, scope: area ? SETTINGS_AREAS.get(area) : null }

    for (let index = 0; index < rest.length; index += 2) {
        const key = rest[index].toLowerCase()
        const value = rest[index + 1]

        if (!value || value.includes('.')) {
            return null
        }

        if (key === 'suborg') {
            context.subOrg = value
        } else if (key === 'branch') {
            context.branch = value
        } else {
            return null
        }
    }

    return context
}

const createPageLoader = (viteServer) => {
    return async (pageFile, context) => {
        const html = await renderPage(pageFile, context)

        if (!viteServer) {
            return html
        }

        // In development the {{assets}} helper emits the source paths, so hand
        // the rendered page to Vite to resolve them and inject its HMR client.
        return viteServer.transformIndexHtml(`/src/pages/${pageFile}.html`, html)
    }
}

// The branch-level pages (dashboard, content, playlists, displays, emergency
// slideshows and the slideshow editor) are grouped in src/pages/branch/. Unlike the
// settings areas this folder is organisation only — it is NOT a URL segment, because
// the branch is already named by the /branch/<id> pair and the pages have no
// per-scope variants to disambiguate. So branch URLs stay flat: /<org>/…/dashboard.
// (It also could not be a segment: initOrgUrlRouting treats a "branch" path segment
// as the branch pair and would stop prefixing the real branch id.)
const BRANCH_PAGES_DIR = 'branch'

// Templates to try for a page, in order; the first that exists is served.
//
// An area segment resolves only inside its own folder: the variants differ in the
// navbar they ship, so serving the global-settings page under a /suborg-settings/
// URL (or the reverse) would show chrome that contradicts the scope injected
// alongside it. A page with no variant for an area is simply not reachable there —
// there is no per-suborganisation template store, so /suborg-settings/template-store
// is a 404 and not the organisation's store wearing the wrong navbar. Without an
// area segment the flat page wins and the branch folder is the fallback: settings
// pages live in their area folders and are reached at their area URLs, and no page
// name exists in both the root and branch/, so that order is only a tie-break that
// never triggers.
const resolvePageFiles = (page, area) =>
    area ? [`${area}/${page}`] : [page, `${BRANCH_PAGES_DIR}/${page}`]

// Render the first of `pageFiles` that exists, or undefined if none do.
const loadFirstPage = async (loadPage, pageFiles, context) => {
    for (const pageFile of pageFiles) {
        try {
            return await loadPage(pageFile, context)
        } catch (error) {
            if (error.code !== 'ENOENT') {
                throw error
            }
        }
    }

    return undefined
}

// Where a settings page that used to sit at this flat slug lives now, query string
// included, or null if nothing moved there. The legacy suborg variants were the same
// slug tagged ?scope=suborg / ?mode=suborg_templates, and global templates were
// edited on /edit-template. Only bookmarks and history still produce these URLs. An
// area URL that resolves to nothing is a real 404, not a stale link.
const resolveLegacyRedirect = async ({ area, orgName, page, subOrg, branch }, req) => {
    if (area || !orgName) {
        return null
    }

    // Global templates are not settings, so they moved to a flat page, not an area.
    const suborgScope = req.query.scope === 'suborg' || req.query.mode === 'suborg_templates'
    const pageFile = page === 'edit-template' && req.query.template_scope === 'global'
        ? 'edit-global-template'
        : `${suborgScope ? 'suborg' : 'global'}-settings/${page}`

    if (!(await pageExists(pageFile))) {
        return null
    }

    const prefix = [orgName, ...(subOrg ? ['suborg', subOrg] : []), ...(branch ? ['branch', branch] : [])]
    const queryIndex = req.originalUrl.indexOf('?')
    const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : ''

    return `/${[...prefix, ...pageFile.split('/')].map(encodeURIComponent).join('/')}${query}`
}

const start = async () => {
    const missing = ['BASE_URL', 'POLLING_URL', 'COLLAB_URL'].filter(key => !process.env[key])
    if (missing.length > 0) {
        throw new Error(`Missing required environment variables: ${missing.join(', ')}`)
    }

    let viteServer

    app.use((req, res, next) => {
        if (req.method !== 'GET') {
            return next()
        }

        const pathname = req.path
        const allowedPrefixes = ['/assets', '/@vite', '/@id', '/@fs', '/node_modules', '/favicon', '/openstream_logo', '/public']

        if (allowedPrefixes.some(prefix => pathname.startsWith(prefix))) {
            return next()
        }

        if (isAssetRequest(pathname)) {
            return next()
        }

        const segments = pathname.split('/').filter(Boolean)

        // Allow /select-organisation, /connect-screen, and /open-screen without org name
        if (segments.length === 1 && !segments[0].includes('.')) {
            const page = segments[0]

            if (page === 'select-organisation' || page === 'connect-screen' || page === 'open-screen') {
                req.pageContext = { orgName: null, page }
                return next()
            }

            const rawOrgName = page

            try {
                const orgName = decodeSegment(rawOrgName)

                // Redirect to organisation sign-in page
                if (orgName) {
                    const queryIndex = req.originalUrl.indexOf('?')
                    const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : ''
                    return res.redirect(302, `/${encodeURIComponent(orgName)}/sign-in${queryString}`)
                }
            } catch (error) {
                if (error.code === INVALID_SEGMENT_ERROR) {
                    return res.status(400).send('Invalid path encoding')
                }

                return next(error)
            }
        }

        if (segments.length === 2 && segments[0] === 'slide-types' && !segments[1].includes('.')) {
            try {
                const slug = decodeSegment(segments[1])
                req.pageContext = { orgName: null, page: `slide-types/${slug}` }
                return next()
            } catch (error) {
                if (error.code === INVALID_SEGMENT_ERROR) {
                    return res.status(400).send('Invalid path encoding')
                }

                return next(error)
            }
        }

        let pageContext

        try {
            pageContext = parsePageContext(pathname)
        } catch (error) {
            if (error.code === INVALID_SEGMENT_ERROR) {
                return res.status(400).send('Invalid path encoding')
            }

            return next(error)
        }

        if (pageContext) {
            req.pageContext = pageContext
            return next()
        }

        res.status(404).send('Not Found')
    })

    if (isProd) {
        app.use(express.static(DIST_PATH))
    } else {
        const { createServer: createViteServer } = await import('vite')
        viteServer = await createViteServer({
            root: FRONTEND_ROOT,
            configFile: path.join(FRONTEND_ROOT, 'vite.config.js'),
            server: {
                middlewareMode: true
            },
            appType: 'custom'
        })
    }

    const loadPage = createPageLoader(viteServer)

    app.get(/.*/, async (req, res, next) => {
        if (!req.route) {
            return next()
        }

        const pageContext = req.pageContext

        if (!pageContext) {
            return next()
        }

        try {
            const pageFiles = resolvePageFiles(pageContext.page, pageContext.area)

            // Everything the template needs to resolve per request: the
            // language for {{t}}, the org/suborg/branch for {{url}}, and the
            // hidden-page list for {{hiddenClass}}.
            const renderContext = {
                lang: normalizeLang(readCookie(req.headers.cookie, 'django_language')),
                orgName: pageContext.orgName,
                subOrg: pageContext.subOrg,
                branch: pageContext.branch,
                scope: pageContext.scope,
                hidePages: HIDE_PAGES
            }

            const template = await loadFirstPage(loadPage, pageFiles, renderContext)

            if (template === undefined) {
                // Maybe a link to where a settings page used to live. 302, not 301,
                // so the move stays reversible — as with the sign-in redirect above.
                const legacyUrl = await resolveLegacyRedirect(pageContext, req)

                return legacyUrl ? res.redirect(302, legacyUrl) : next()
            }

            res.setHeader('Content-Type', 'text/html')
            res.send(injectContext(template, pageContext))
        } catch (error) {
            if (viteServer) {
                viteServer.ssrFixStacktrace(error)
            }

            console.error(`Error serving page '${pageContext.page}' for org '${pageContext.orgName}':`, error)
            res.status(500).send('Error loading page')
        }
    })

    if (!isProd && viteServer) {
        app.use(viteServer.middlewares)
    }

    app.listen(PORT, () => {
        console.log(`Server listening at http://localhost:${PORT}`)
        console.log(`Try accessing: http://localhost:${PORT}/acme-corp/sign-in (serves modified Handlebars template)`)
    })
}

start().catch((error) => {
    console.error('Failed to start server:', error)
    process.exit(1)
})