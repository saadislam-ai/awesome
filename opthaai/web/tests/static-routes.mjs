/**
 * Static routes check (npm run test:static, also run by npm run e2e). Builds
 * nothing: run it after `npm run build`. Fast, and needs no web server.
 *
 * 1. dist/ has one HTML file per route of src/App.tsx (written by
 *    scripts/prerender-routes.mjs), each with its own title, meta description,
 *    canonical URL, og:url, og:title, og:description, twitter:title and
 *    twitter:description from src/components/seo/routeMeta.ts, and the same
 *    scripts and styles as index.html. dist/404.html is marked noindex and has
 *    no canonical URL.
 * 2. The web server rules, public/.htaccess (ChemiCloud runs LiteSpeed, which
 *    reads Apache .htaccess files): dist/.htaccess is a copy of it; it passes
 *    lintHtaccess (scripts/htaccess.ts: nothing that can cause a 500 on Apache
 *    or LiteSpeed, every module directive inside its <IfModule>, ASCII only);
 *    it has the redirects, clean URLs, 404 page, file types, compression and
 *    every production header with its exact value; and every path is in the
 *    right cache class.
 * 3. A tiny local server that answers like those rules (301 for /route/,
 *    /route.html and /index.html, /route served from route.html, 404.html
 *    with status 404 for unknown and wrong-case paths, the headers and cache
 *    classes read from .htaccess) answers 200 for every route and 404 for
 *    /this-does-not-exist. `npm run test:apache` checks the same rules on a
 *    real Apache server.
 * 4. In Chromium (Playwright) through that server: every route renders its own
 *    page with the right document title, with and without a trailing slash and
 *    with a query string or #fragment; /analyze is cross-origin isolated; an
 *    unknown address renders the "Page not found" page, marked noindex.
 *    STATIC_NO_BROWSER=1 skips this part.
 *
 *   node tests/static-routes.mjs [distDir]
 *
 * By Dr. Saad Islam
 */
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appRoutes, loadRouteMeta, routeFile } from '../scripts/prerender-routes.mjs'
import { cacheClassesFor, cacheControlFor, lintHtaccess, readHtaccess, siteHeadersOf } from '../scripts/htaccess.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const DIST = resolve(process.argv[2] || join(root, 'dist'))
const NO_BROWSER = process.env.STATIC_NO_BROWSER === '1'

let failures = 0
let passes = 0
function check(ok, what) {
  if (ok) {
    passes++
  } else {
    failures++
    console.error(`FAIL ${what}`)
  }
}

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function tags(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map((m) => m[0])
}

function attr(tagText, name) {
  const m = tagText.match(new RegExp(`\\s${name}="([^"]*)"`))
  return m ? decode(m[1]) : null
}

/** Values of <meta name|property="key"> (all of them, to catch duplicates). */
function metaValues(html, key) {
  return tags(html, 'meta')
    .filter((t) => attr(t, 'name') === key || attr(t, 'property') === key)
    .map((t) => attr(t, 'content'))
}

function canonicals(html) {
  return tags(html, 'link')
    .filter((t) => attr(t, 'rel') === 'canonical')
    .map((t) => attr(t, 'href'))
}

function titleOf(html) {
  const all = [...html.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => decode(m[1]))
  return all.length === 1 ? all[0] : `(${all.length} title tags)`
}

/** Script and stylesheet tags: every page must load the same app. */
function appTags(html) {
  return [...tags(html, 'script').filter((t) => attr(t, 'src')), ...tags(html, 'link').filter((t) => /stylesheet|modulepreload/.test(attr(t, 'rel') ?? ''))]
}

// ---------------------------------------------------------------------------
// 1. Files in dist/
// ---------------------------------------------------------------------------

const meta = await loadRouteMeta()
const routes = appRoutes()
check(routes.length >= 8, `src/App.tsx lists the routes (${routes.length})`)
check(
  JSON.stringify([...routes].sort()) === JSON.stringify(Object.keys(meta.ROUTE_META).sort()),
  'routeMeta.ts has an entry for exactly the routes of src/App.tsx',
)

const indexPath = join(DIST, 'index.html')
if (!existsSync(indexPath)) {
  console.error(`FAIL ${indexPath} does not exist: run npm run build first`)
  process.exit(1)
}
const indexHtml = readFileSync(indexPath, 'utf8')
const indexApp = JSON.stringify(appTags(indexHtml))
check(appTags(indexHtml).length > 0, 'index.html loads the app script')

/** Expected head values of each route. */
const expected = new Map(
  routes.map((path) => {
    const m = meta.ROUTE_META[path]
    return [path, { title: meta.pageTitle(m.title), description: m.description, url: meta.canonicalUrl(path) }]
  }),
)

for (const [path, e] of expected) {
  const file = join(DIST, routeFile(path))
  check(existsSync(file), `${path}: ${routeFile(path)} exists`)
  if (!existsSync(file)) continue
  const html = readFileSync(file, 'utf8')
  check(titleOf(html) === e.title, `${path}: <title> is "${e.title}" (found "${titleOf(html)}")`)
  check(JSON.stringify(canonicals(html)) === JSON.stringify([e.url]), `${path}: one canonical link ${e.url} (found ${canonicals(html)})`)
  check(JSON.stringify(metaValues(html, 'og:url')) === JSON.stringify([e.url]), `${path}: og:url ${e.url}`)
  check(JSON.stringify(metaValues(html, 'description')) === JSON.stringify([e.description]), `${path}: meta description`)
  check(JSON.stringify(metaValues(html, 'og:title')) === JSON.stringify([e.title]), `${path}: og:title`)
  check(JSON.stringify(metaValues(html, 'twitter:title')) === JSON.stringify([e.title]), `${path}: twitter:title`)
  check(metaValues(html, 'og:description').length === 1, `${path}: one og:description`)
  check(metaValues(html, 'twitter:description').length === 1, `${path}: one twitter:description`)
  if (path !== '/') {
    check(metaValues(html, 'og:description')[0] === e.description, `${path}: og:description is the page description`)
    check(metaValues(html, 'twitter:description')[0] === e.description, `${path}: twitter:description is the page description`)
  }
  check(!metaValues(html, 'robots').some((v) => /noindex/.test(v ?? '')), `${path}: indexable`)
  check(JSON.stringify(appTags(html)) === indexApp, `${path}: loads the same scripts and styles as index.html`)
  check(html.includes('Dr. Saad Islam'), `${path}: names Dr. Saad Islam`)
}

const titles = [...expected.values()].map((e) => e.title)
check(new Set(titles).size === titles.length, 'every route has its own title')

const notFoundFile = join(DIST, '404.html')
check(existsSync(notFoundFile), '404.html exists')
const notFoundHtml = existsSync(notFoundFile) ? readFileSync(notFoundFile, 'utf8') : ''
const notFoundTitle = meta.pageTitle(meta.NOT_FOUND_META.title)
check(titleOf(notFoundHtml) === notFoundTitle, `404.html: <title> is "${notFoundTitle}"`)
check(JSON.stringify(metaValues(notFoundHtml, 'robots')) === JSON.stringify(['noindex']), '404.html: robots noindex')
check(canonicals(notFoundHtml).length === 0, '404.html: no canonical link')
check(metaValues(notFoundHtml, 'og:url').length === 0, '404.html: no og:url')
check(JSON.stringify(appTags(notFoundHtml)) === indexApp, '404.html: loads the app (renders the Page not found page)')

// ---------------------------------------------------------------------------
// 2. The web server rules: public/.htaccess, copied into dist/
// ---------------------------------------------------------------------------

/** The production headers, with their exact values (the app needs every one). */
const EXPECTED_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob: mediastream:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; upgrade-insecure-requests",
}

const { text: htaccess, rules } = readHtaccess()
const distHtaccess = join(DIST, '.htaccess')
check(existsSync(distHtaccess), 'dist/.htaccess exists (Vite copies public/.htaccess into dist/)')
check(existsSync(distHtaccess) && readFileSync(distHtaccess, 'utf8') === htaccess, 'dist/.htaccess is the same as public/.htaccess')
for (const problem of lintHtaccess(htaccess)) check(false, `.htaccess: ${problem}`)

let siteHeaders = {}
try {
  siteHeaders = siteHeadersOf(rules)
} catch (e) {
  check(false, e.message)
}
for (const [k, v] of Object.entries(EXPECTED_HEADERS)) {
  check(siteHeaders[k] === v, `.htaccess: Header always set ${k} "${v}" (found ${JSON.stringify(siteHeaders[k] ?? null)})`)
}
check(
  Object.keys(siteHeaders).every((k) => k in EXPECTED_HEADERS || k === 'Strict-Transport-Security'),
  `.htaccess: no unexpected site-wide header (${Object.keys(siteHeaders).join(', ')})`,
)

/** Directive lines (comments removed), for the checks below. */
const directives = htaccess.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
const hasLine = (re) => directives.some((l) => re.test(l))
const RULES = [
  [/^Options -Indexes -MultiViews$/, 'no folder listings, no MultiViews'],
  [/^ErrorDocument 404 \/404\.html$/, 'unknown addresses get 404.html with status 404'],
  [/^DirectoryIndex index\.html$/, 'index.html serves /'],
  [/^DirectorySlash Off$/, '/models is served as the page, not redirected to the folder'],
  [/^RewriteEngine On$/, 'rewriting on'],
  [/^RewriteRule \^\\\.well-known\/ - \[L\]$/, '/.well-known/ (AutoSSL checks) is left alone'],
  [/^RewriteCond %\{HTTP_HOST\} \^www\\\.\(\.\+\)\$ \[NC\]$/, 'www host detected'],
  [/^RewriteRule \^ https:\/\/%1%\{REQUEST_URI\} \[R=301,L\]$/, 'www redirects to the https apex in one 301'],
  [/^RewriteCond %\{HTTPS\} !=on$/, 'plain http detected'],
  [/^RewriteRule \^ https:\/\/%\{HTTP_HOST\}%\{REQUEST_URI\} \[R=301,L\]$/, 'http redirects to https with a 301'],
  [/^RewriteRule \^ \/ \[R=301,L\]$/, '/index.html redirects to /'],
  [/^RewriteRule \^ \/%1 \[R=301,L,NE\]$/, '/route.html redirects to /route'],
  [/^RewriteCond %\{REQUEST_FILENAME\} !-d$/, 'the trailing slash rule skips folders'],
  [/^RewriteRule \^\(\[A-Za-z0-9\]\[A-Za-z0-9\._~\/-\]\*\?\)\/\+\$ \/\$1 \[R=301,L\]$/, '/route/ redirects to /route'],
  [/^RewriteCond %\{REQUEST_FILENAME\}\.html -f$/, 'clean URLs only for existing .html files'],
  [/^RewriteRule \^\(\[\^\/\.\]\+\)\$ \$1\.html \[L\]$/, '/route serves route.html'],
  [/^AddType text\/javascript \.js \.mjs$/, '.js and .mjs are JavaScript'],
  [/^AddType application\/wasm \.wasm$/, '.wasm is application/wasm'],
  [/^AddType application\/octet-stream \.onnx$/, '.onnx is application/octet-stream'],
  [/^AddType application\/manifest\+json \.webmanifest$/, '.webmanifest is application/manifest+json'],
  [/^AddType font\/woff2 \.woff2$/, '.woff2 (the self-hosted fonts) is font/woff2'],
  [/^ExpiresActive Off$/, 'server-wide Expires rules do not add to the cache headers'],
  [/^AddOutputFilterByType BROTLI_COMPRESS .*\bapplication\/wasm\b/, 'Brotli for the WebAssembly engine and text'],
  [/^AddOutputFilterByType DEFLATE .*\bapplication\/wasm\b/, 'gzip for the WebAssembly engine and text'],
]
for (const [re, what] of RULES) check(hasLine(re), `.htaccess: ${what} (${re})`)
/** Content types of an `AddOutputFilterByType FILTER type ...` line. */
const compressed = (filter) =>
  directives.filter((l) => l.startsWith(`AddOutputFilterByType ${filter} `)).flatMap((l) => l.split(/\s+/).slice(2))
for (const type of ['text/html', 'text/css', 'text/javascript', 'application/json', 'application/manifest+json', 'image/svg+xml', 'application/wasm']) {
  check(compressed('DEFLATE').includes(type), `.htaccess: gzip for ${type}`)
  check(compressed('BROTLI_COMPRESS').includes(type), `.htaccess: Brotli for ${type}`)
}
check(!hasLine(/^AddOutputFilterByType .*application\/octet-stream/), '.htaccess: the .onnx models are not compressed on the fly')
check(htaccess.startsWith('# OpthaAI, by Dr. Saad Islam\n'), '.htaccess: starts with "# OpthaAI, by Dr. Saad Islam"')

// Cache classes: [request path, file served, expected Cache-Control].
const YEAR = 'public, max-age=31536000, immutable'
const SHORT = 'public, max-age=300, must-revalidate'
const CHECK = 'public, max-age=0, must-revalidate'
const assetFile = appTags(indexHtml).map((t) => attr(t, 'src') ?? attr(t, 'href')).find((u) => u?.startsWith('/assets/'))
const CACHE_CASES = [
  ['/', 'index.html', 'no-cache'],
  ['/analyze', 'analyze.html', 'no-cache'],
  ['/models', 'models.html', 'no-cache'],
  ['/this-does-not-exist', '404.html', 'no-cache'],
  ['/assets/missing.js', '404.html', 'no-cache'],
  [assetFile ?? '/assets/index-abc.js', 'index.js', YEAR],
  ['/assets/inference.worker-abc.js', 'inference.worker-abc.js', YEAR],
  ['/ort/ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.wasm', YEAR],
  ['/ort/ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.mjs', YEAR],
  ['/models/fundus-0f8567bb.onnx', 'fundus-0f8567bb.onnx', YEAR],
  ['/models/manifest.json', 'manifest.json', 'no-cache'],
  ['/models/gate.onnx', 'gate.onnx', SHORT],
  ['/models/fundus-0F8567BB.onnx', 'fundus-0F8567BB.onnx', SHORT],
  ['/samples/fundus_idrid_test39_grade2.jpg', 'fundus_idrid_test39_grade2.jpg', SHORT],
  ['/robots.txt', 'robots.txt', CHECK],
  ['/sitemap.xml', 'sitemap.xml', CHECK],
  ['/site.webmanifest', 'site.webmanifest', CHECK],
  ['/favicon.svg', 'favicon.svg', CHECK],
  ['/og-image.jpg', 'og-image.jpg', CHECK],
]
for (const [path, file, want] of CACHE_CASES) {
  check(cacheClassesFor(rules, path).length <= 1, `.htaccess: ${path} is in at most one cache class`)
  const got = cacheControlFor(rules, path, file)
  check(got === want, `.htaccess: ${path} (${file}) Cache-Control "${want}" (got ${JSON.stringify(got)})`)
}
// Every file in dist/ outside the pages gets a cache rule.
for (const f of listFiles(DIST)) {
  const rel = `/${f.split(sep).join('/')}`
  if (rel === '/.htaccess' || rel.endsWith('.html')) continue
  check(cacheControlFor(rules, rel, rel) !== null, `.htaccess: ${rel} has a cache rule`)
}

function listFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(join(dir, e.name), join(prefix, e.name)) : [join(prefix, e.name)],
  )
}

// ---------------------------------------------------------------------------
// 3. A local server that answers like the .htaccess rules
// ---------------------------------------------------------------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
  '.woff2': 'font/woff2',
  ...rules.types,
}

function fileIn(dist, pathname) {
  const p = normalize(join(dist, decodeURIComponent(pathname)))
  if (p !== dist && !p.startsWith(dist + sep)) return null
  return existsSync(p) && statSync(p).isFile() ? p : null
}

function isDir(dist, pathname) {
  const p = normalize(join(dist, decodeURIComponent(pathname)))
  return (p === dist || p.startsWith(dist + sep)) && existsSync(p) && statSync(p).isDirectory()
}

/**
 * The .htaccess rules in order (the local server is the https apex, so the
 * https and www redirects do not apply): /index.html and /route.html
 * redirect (301), /route/ redirects unless it is a folder that is not a page,
 * then route.html for a one-word path (also /models, which is a folder too),
 * then the file itself, then 404.html with status 404 (403 for a folder).
 */
function resolveRequest(dist, pathname) {
  if (/^\/+index(\.html)?$/.test(pathname)) return { redirect: '/' }
  const html = /^\/+([A-Za-z0-9][A-Za-z0-9._~/-]*?)\.html$/.exec(pathname)
  if (html) return { redirect: `/${html[1]}` }
  const slash = /^\/([A-Za-z0-9][A-Za-z0-9._~/-]*?)\/+$/.exec(pathname)
  if (slash && (!isDir(dist, pathname) || fileIn(dist, `/${slash[1]}.html`))) return { redirect: `/${slash[1]}` }
  if (pathname === '/') return { status: 200, file: join(dist, 'index.html') }
  const page = /^\/([^/.]+)$/.exec(pathname)
  const pageFile = page && page[1] !== '404' ? fileIn(dist, `/${page[1]}.html`) : null
  if (pageFile) return { status: 200, file: pageFile }
  const direct = fileIn(dist, pathname)
  if (direct) return { status: 200, file: direct }
  if (isDir(dist, pathname)) return { status: 403 }
  return { status: 404, file: join(dist, '404.html') }
}

function serve(dist) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const r = resolveRequest(dist, url.pathname)
    const hdrs = { ...siteHeaders }
    if (r.redirect) {
      res.writeHead(301, { ...hdrs, Location: r.redirect + url.search })
      res.end()
      return
    }
    if (!r.file) {
      res.writeHead(r.status, hdrs)
      res.end()
      return
    }
    const cache = cacheControlFor(rules, url.pathname, r.file)
    if (cache) hdrs['Cache-Control'] = cache
    const body = readFileSync(r.file)
    res.writeHead(r.status, { ...hdrs, 'Content-Type': TYPES[extname(r.file)] ?? 'application/octet-stream', 'Content-Length': body.length })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)))
}

const server = await serve(DIST)
const base = `http://127.0.0.1:${server.address().port}`

async function get(path) {
  const res = await fetch(base + path, { redirect: 'manual' })
  const body = res.status === 200 || res.status === 404 ? await res.text() : ''
  return { status: res.status, headers: res.headers, body, location: res.headers.get('location') }
}

function isolationOk(h) {
  return h.get('cross-origin-opener-policy') === 'same-origin' && h.get('cross-origin-embedder-policy') === 'require-corp'
}

try {
  for (const [path, e] of expected) {
    const r = await get(path)
    check(r.status === 200, `GET ${path}: 200 (got ${r.status})`)
    check(canonicals(r.body)[0] === e.url, `GET ${path}: serves the page with canonical ${e.url}`)
    check(titleOf(r.body) === e.title, `GET ${path}: serves the page titled "${e.title}"`)
    check(isolationOk(r.headers), `GET ${path}: COOP same-origin and COEP require-corp`)
    for (const [k, v] of Object.entries(EXPECTED_HEADERS)) check(r.headers.get(k) === v, `GET ${path}: ${k}`)
    check(r.headers.get('cache-control') === 'no-cache', `GET ${path}: Cache-Control no-cache (got ${r.headers.get('cache-control')})`)
    const q = await get(`${path}?utm_source=test`)
    check(q.status === 200 && canonicals(q.body)[0] === e.url, `GET ${path}?query: 200, same page`)
    if (path === '/') continue
    const slash = await get(`${path}/`)
    check(slash.status === 301 && slash.location === path, `GET ${path}/: 301 to ${path} (got ${slash.status} ${slash.location})`)
    const slashQ = await get(`${path}/?a=1`)
    check(slashQ.status === 301 && slashQ.location === `${path}?a=1`, `GET ${path}/?a=1: 301 keeps the query`)
    const dotHtml = await get(`${path}.html`)
    check(dotHtml.status === 301 && dotHtml.location === path, `GET ${path}.html: 301 to ${path}`)
  }
  const idx = await get('/index.html')
  check(idx.status === 301 && idx.location === '/', 'GET /index.html: 301 to /')

  for (const path of ['/this-does-not-exist', '/conditions/glaucoma', '/analyze/extra/', '/Analyze-typo', '/Analyze', '/missing.png', '/404', '/assets/missing.js']) {
    const r = await get(path)
    if (path.endsWith('/')) {
      check(r.status === 301, `GET ${path}: 301 (trailing slash) first`)
      continue
    }
    check(r.status === 404, `GET ${path}: 404 (got ${r.status})`)
    check(JSON.stringify(metaValues(r.body, 'robots')) === JSON.stringify(['noindex']), `GET ${path}: serves 404.html (noindex)`)
    check(isolationOk(r.headers), `GET ${path}: COOP and COEP on the 404 page too`)
    check(r.headers.get('cache-control') === 'no-cache', `GET ${path}: the 404 page is not cached`)
  }

  const manifest = await get('/models/manifest.json')
  check(manifest.status === 200 && manifest.headers.get('cache-control') === 'no-cache', 'GET /models/manifest.json: 200, no-cache')
  const asset = appTags(indexHtml).map((t) => attr(t, 'src') ?? attr(t, 'href')).find((u) => u?.startsWith('/assets/'))
  if (asset) {
    const a = await get(asset)
    check(a.status === 200 && /immutable/.test(a.headers.get('cache-control') ?? ''), `GET ${asset}: 200, immutable`)
  }

  // -------------------------------------------------------------------------
  // 4. The app in Chromium through the same server
  // -------------------------------------------------------------------------
  if (NO_BROWSER) {
    console.log('SKIPPED browser checks (STATIC_NO_BROWSER=1)')
  } else {
    await browserChecks()
  }
} finally {
  server.close()
}

function loadPlaywright() {
  const candidates = [createRequire(import.meta.url)]
  const dirs = [process.env.NODE_PATH, '/opt/node-tools/node_modules']
  try {
    dirs.push(execSync('npm root -g', { encoding: 'utf8' }).trim())
  } catch {
    // ignore
  }
  for (const d of dirs.flatMap((x) => (x ? x.split(':') : []))) candidates.push(createRequire(join(d, 'noop.js')))
  for (const req of candidates) {
    try {
      return req('playwright')
    } catch {
      // try the next location
    }
  }
  throw new Error('playwright is not installed (it is expected as a global module); set STATIC_NO_BROWSER=1 to skip the browser checks')
}

async function browserChecks() {
  const { chromium } = loadPlaywright()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
    page.on('console', (m) => {
      // The browser logs the 404 status of the document itself; that one is expected.
      if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`console: ${m.text()}`)
    })
    const visit = async (path) => {
      const res = await page.goto(base + path, { waitUntil: 'networkidle' })
      await page.locator('main h1').first().waitFor({ timeout: 20_000 })
      return { status: res?.status(), url: new URL(page.url()), title: await page.title(), h1: (await page.locator('main h1').first().innerText()).trim() }
    }
    const h1s = new Map()
    for (const [path, e] of expected) {
      const r = await visit(path)
      check(r.status === 200, `browser ${path}: status 200`)
      check(r.title === e.title, `browser ${path}: document title "${e.title}" (got "${r.title}")`)
      check(r.h1 !== 'Page not found', `browser ${path}: renders its page, not Page not found`)
      h1s.set(path, r.h1)
      if (path === '/') continue
      const s = await visit(`${path}/`)
      check(s.url.pathname === path && s.h1 === r.h1, `browser ${path}/: ends on ${path} with the same page (at ${s.url.pathname})`)
    }
    check(new Set(h1s.values()).size === h1s.size, 'browser: every route renders a different page')

    const q = await visit('/analyze?utm_source=test')
    check(q.h1 === h1s.get('/analyze') && q.url.search === '?utm_source=test', 'browser /analyze?query: Analyze page, query kept')
    check(await page.evaluate(() => crossOriginIsolated), 'browser /analyze: crossOriginIsolated (multithreaded WebAssembly)')

    const frag = await visit('/conditions#glaucoma')
    check(frag.h1 === h1s.get('/conditions') && frag.url.hash === '#glaucoma', 'browser /conditions#glaucoma: Conditions page with the fragment')
    check(await page.locator('#glaucoma').count() === 1, 'browser /conditions#glaucoma: target section exists')

    const nf = await visit('/this-does-not-exist')
    check(nf.status === 404, `browser /this-does-not-exist: status 404 (got ${nf.status})`)
    check(nf.h1 === 'Page not found', `browser /this-does-not-exist: renders Page not found (got "${nf.h1}")`)
    check(nf.title === notFoundTitle, 'browser /this-does-not-exist: document title Page not found')
    check(
      (await page.locator('meta[name="robots"]').getAttribute('content')) === 'noindex',
      'browser /this-does-not-exist: robots noindex',
    )
    check(await page.getByText('By Dr. Saad Islam').first().isVisible(), 'browser /this-does-not-exist: By Dr. Saad Islam visible')

    // Routes are case sensitive like the host: /Analyze is served 404.html and the app shows Page not found there too.
    const upper = await visit('/Analyze')
    check(upper.status === 404 && upper.h1 === 'Page not found', `browser /Analyze: status 404 and Page not found (got ${upper.status}, "${upper.h1}")`)
    check((await page.locator('link[rel="canonical"]').count()) === 0, 'browser /Analyze: no canonical URL')

    // In-app navigation from the 404 page still works (client-side routing).
    await page.locator('main').getByRole('link', { name: 'Home', exact: true }).click()
    await page.waitForURL(`${base}/`)
    const homeH1 = await page
      .waitForFunction((want) => document.querySelector('main h1')?.textContent?.trim() === want, h1s.get('/'), { timeout: 10_000 })
      .then(() => true, () => false)
    check(homeH1, `browser: link from the 404 page opens Home (h1 "${(await page.locator('main h1').first().innerText()).trim()}")`)

    check(errors.length === 0, `browser: no page or console errors${errors.length ? `:\n  ${errors.join('\n  ')}` : ''}`)
  } finally {
    await browser.close()
  }
}

console.log(`static routes: ${passes} checks passed, ${failures} failed (dist: ${DIST})`)
if (failures > 0) process.exit(1)
