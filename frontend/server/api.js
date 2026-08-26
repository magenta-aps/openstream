// Server-to-server reads from the Express render path to Django.
//
// The page handler needs this data *before* it renders — waiting for a client
// fetch is exactly the flicker server-side rendering exists to remove — so it is
// read here, over the internal network, and handed to the template. Nothing is
// injected for the client and nothing client-side reads these endpoints.
//
// Two authorities, because the two kinds of data are not the same kind of
// secret; frontend/README.md ("Server-side data") is the single place that
// explains why, and what it costs.
//
// NB: only Node built-ins may be imported here. Like render.js, this module
// runs in the production image, where every build-time package is absent.

import { createHash } from 'node:crypto'

// Where the API answers *from inside the container*. BASE_URL is the URL the
// browser uses, which in development is a localhost port published on the host —
// not something this process can reach — so the internal name is separate and
// only falls back to BASE_URL for single-host setups where the two coincide.
const INTERNAL_URL = (
    process.env.INTERNAL_BASE_URL || process.env.BASE_URL || ''
).replace(/\/$/, '')

const API_KEY = process.env.FRONTEND_SERVER_API_KEY || ''

// A misspelt value would otherwise be NaN, and both of these fail quietly that
// way: NaN makes AbortSignal.timeout throw on every read, and an NaN expiry
// never compares greater than now, so nothing is ever cached. Fall back rather
// than serve every page a little worse for the life of the process.
const readMs = (name, fallback) => {
    const value = Number(process.env[name])

    if (process.env[name] && !Number.isFinite(value)) {
        console.warn(`[api] ${name} is not a number; using ${fallback}`)
    }

    return Number.isFinite(value) && value > 0 ? value : fallback
}

// A document request waits on these, so the ceiling has to be low enough that a
// hung API degrades the page rather than hanging it.
const TIMEOUT_MS = readMs('INTERNAL_API_TIMEOUT_MS', 2000)

// Long enough that a page load costs no API call in practice, short enough that
// toggling a setting shows up on the next reload without a restart. Failures are
// cached far more briefly: an API that is down should be retried soon, but not
// once per request while it is.
const TTL_MS = readMs('INTERNAL_API_TTL_MS', 30_000)
const FAILURE_TTL_MS = 5_000

export const isConfigured = () => Boolean(INTERNAL_URL && API_KEY)

// True when the API address is only a guess. INTERNAL_BASE_URL falling back to
// BASE_URL is correct for a single-host setup and quietly wrong everywhere else:
// it works, but every read goes back out through the public name — TLS, proxy
// and all — inside the timeout above. Distinguished from unset so start() can
// say which of the two it is.
export const usesFallbackUrl = () =>
    Boolean(!process.env.INTERNAL_BASE_URL && process.env.BASE_URL)

/**
 * A bounded, promise-coalescing cache.
 *
 * Two of these rather than one shared Map, because the two key spaces are not
 * comparable. There are as many organisations as there are customers, and their
 * entry is the one thing every viewer of an org shares; user entries key on a
 * token and arrive at whatever rate requests do. Evicting them from one Map
 * would let the second push out the first — the most valuable entry in the
 * process, dropped to make room for a single viewer's username.
 */
const createCache = (maxEntries) => {
    const entries = new Map()
    const inFlight = new Map()

    return async (key, load) => {
        const hit = entries.get(key)
        const now = performance.now()

        if (hit && hit.expires > now) {
            return hit.value
        }

        const pending = inFlight.get(key)

        if (pending) {
            return pending
        }

        const request = (async () => {
            try {
                const value = await load()
                const ttl = value === null ? FAILURE_TTL_MS : TTL_MS

                // Refreshing a key that is already here must not cost an
                // eviction, and re-setting it in place would leave it where it
                // first entered — so drop it and let it re-enter at the back,
                // which is what the eviction below means by "oldest".
                if (!entries.delete(key) && entries.size >= maxEntries) {
                    // A Map iterates in insertion order, so this drops the oldest.
                    entries.delete(entries.keys().next().value)
                }

                entries.set(key, { value, expires: performance.now() + ttl })

                return value
            } finally {
                inFlight.delete(key)
            }
        })()

        inFlight.set(key, request)

        return request
    }
}

// One entry per organisation, so this only has to outlast the customer list.
const cachedOrg = createCache(100)

// One entry per (caller, thing asked about). Bounded because the key space is
// whatever arrives; see tokenKey for what is allowed to take a slot.
const cachedForUser = createCache(1000)

/**
 * A cache key for `token`, or null if it could not be one of ours.
 *
 * Two jobs. It rejects a cookie that cannot possibly authenticate — expired, or
 * not a JWT at all — before it costs an upstream request, which is worth doing
 * on its own: a stale cookie would otherwise send three doomed reads per page.
 * And it keys on a digest rather than the token, so raw bearer tokens are not
 * sitting in a long-lived Map in the render process.
 *
 * The payload is read without verifying the signature — that would need Django's
 * signing key over here, which is a far worse trade than the request this saves.
 * So this bounds accidental garbage, not a determined flood; see the README on
 * why rate limiting for that belongs at the edge.
 */
const tokenKey = (token) => {
    try {
        const [, payload] = token.split('.')
        const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))

        if (typeof exp !== 'number' || exp <= Date.now() / 1000) {
            return null
        }
    } catch {
        return null
    }

    return createHash('sha256').update(token).digest('base64url').slice(0, 32)
}

// GET a JSON endpoint. Returns null — never throws — on anything that goes
// wrong: no page is worth 500ing because a label or a presentation setting could
// not be read, and every caller has a documented fallback.
//
// `isExpected` says which failure statuses are ordinary answers rather than
// faults, so only the faults are logged.
const get = async (path, label, headers, isExpected) => {
    try {
        const response = await fetch(`${INTERNAL_URL}${path}`, {
            headers: { ...headers, Accept: 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_MS)
        })

        if (!response.ok) {
            if (!isExpected(response.status)) {
                console.error(`[api] ${label} failed: ${response.status}`)
            }

            return null
        }

        return await response.json()
    } catch (error) {
        console.error(`[api] ${label} request failed:`, error.message)

        return null
    }
}

/**
 * Read something that belongs to the organisation in the URL, as the renderer
 * itself. 404 is a normal answer (an org in the URL that does not exist), so it
 * is not worth a stack trace like the rest.
 */
const asService = (key, path, label) =>
    isConfigured()
        ? cachedOrg(key, () =>
            get(path, label, { 'X-FRONTEND-KEY': API_KEY }, (status) => status === 404))
        : Promise.resolve(null)

/**
 * Read something that is the caller's to see or not, as them.
 *
 * The render path has no identity of its own, so the parts of a page that depend
 * on who asked are read with the token the browser copied into a cookie at
 * sign-in and authorised by the API as that user. 401 and 403 are ordinary
 * answers here (an expired cookie, a branch this user may not see), so only a
 * server fault is worth logging.
 *
 * What a caller may see is part of the answer, not just the id being asked
 * about, so the caller is part of the cache key alongside it.
 */
const asUser = (token, key, path, label) => {
    const caller = INTERNAL_URL ? tokenKey(token) : null

    if (!caller) {
        return Promise.resolve(null)
    }

    return cachedForUser(`${key}:${caller}`, () =>
        get(path, label, { Authorization: `Bearer ${token}` }, (status) => status < 500))
}

/**
 * The display name of one org/suborg/branch, if this caller may see it.
 *
 * All three expose the same `/name/` shape and differ only in the collection
 * they hang off, so they share one reader rather than three copies of it.
 *
 * @param {string} token the caller's access token, from the request cookie
 * @param {'organisations'|'suborganisations'|'branches'} kind the collection
 * @param {string} id the identifier from the request path
 * @returns {Promise<string|null>} null when it is gone, out of reach, or the
 *     request carried no usable token — callers render the label empty, and
 *     nothing on the client fills it in afterwards.
 */
const fetchName = async (token, kind, id) => {
    const label = `${kind} name for '${id}'`
    const data = await asUser(
        token,
        `${kind}:${id}`,
        `/api/${kind}/${encodeURIComponent(id)}/name/`,
        label
    )

    return data?.name ?? null
}

/**
 * The signed-in user's username, for the navbar.
 *
 * @param {string} token the caller's access token, from the request cookie
 * @returns {Promise<string|null>} null when the request carried no usable
 *     token, in which case the navbar renders without a name.
 */
export const fetchUsername = async (token) => {
    const data = await asUser(token, 'user', '/api/user/info/', 'user info')

    return data?.username ?? null
}

/**
 * An organisation's display name, if this caller is a member.
 *
 * Read as the user, and deliberately not from the settings endpoint below —
 * see frontend/README.md ("Server-side data") for why the service key is the
 * wrong authority for a name.
 */
export const fetchOrgName = (token, identifier) =>
    fetchName(token, 'organisations', identifier)

/** A branch's name, if this caller may see it. */
export const fetchBranchName = (token, id) => fetchName(token, 'branches', id)

/** A suborganisation's name, if this caller may see it. */
export const fetchSubOrgName = (token, id) =>
    fetchName(token, 'suborganisations', id)

/**
 * An organisation's presentation settings, by the uri_name in the URL.
 *
 * @param {string} identifier the org segment of the request path
 * @returns {Promise<{showUserSettings: boolean}|null>} null when the org is
 *     unknown, the API is unreachable, or no key is configured — callers must
 *     have a default for every field they read.
 */
export const fetchOrganisation = async (identifier) => {
    if (!identifier) {
        return null
    }

    const data = await asService(
        `org:${identifier}`,
        `/api/organisations/${encodeURIComponent(identifier)}/config/`,
        `organisation config for '${identifier}'`
    )

    if (!data) {
        return null
    }

    // camelCase at the boundary, so neither the templates nor the injected
    // client context carry the API's snake_case.
    return {
        showUserSettings: data.show_user_settings
    }
}
