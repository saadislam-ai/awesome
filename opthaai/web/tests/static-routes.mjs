/**
 * Static routes check (npm run test:static, also run by npm run e2e). Builds
 * nothing: run it after `npm run build`.
 *
 * 1. dist/ has one HTML file per route of src/App.tsx (written by
 *    scripts/prerender-routes.mjs), each with its own title, meta description,
 *    canonical URL, og:url, og:title, og:description, twitter:title and
 *    twitter:description from src/components/seo/routeMeta.ts, and the same
 *    scripts and styles as index.html. dist/404.html is marked noindex and has
 *    no canonical URL.
 * 2. A tiny local server that behaves like Vercel with this vercel.json
 *    ("cleanUrls": true, "trailingSlash": false, no SPA rewrite, 404.html for
 *    unknown paths, the "headers" rules) answers 200 for every route, redirects
 *    /route/ and /route.html to /route, answers 404 for /this-does-not-exist,
 *    and sends the cross-origin isolation headers (COOP and COEP, needed for
 *    multithreaded WebAssembly), the CSP and no-cache for HTML.
 * 3. In Chromium (Playwright) through that server: every route renders its own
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
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appRoutes, loadRouteMeta, routeFile } from '../scripts/prerender-routes.mjs'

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
// 2. A local server with Vercel's static routing for this vercel.json
// ---------------------------------------------------------------------------

const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
check(vercel.cleanUrls === true, 'vercel.json: cleanUrls is true')
check(vercel.trailingSlash === false, 'vercel.json: trailingSlash is false')
check(!vercel.rewrites && !vercel.routes, 'vercel.json: no catch-all rewrite (unknown paths get 404.html)')

/**
 * Converts a vercel.json `source` (path-to-regexp syntax) to a RegExp:
 * parenthesised groups are regular expressions, `:name(...)` names a group,
 * a backslash escapes the next character and everything else is literal.
 */
function sourceToRegExp(source) {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    if (c === '\\') {
      out += source.slice(i, i + 2)
      i += 2
      continue
    }
    if (c === ':') {
      const name = /^:[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i))
      if (name) {
        i += name[0].length
        if (source[i] !== '(') {
          out += '([^/]+)'
          continue
        }
      }
    }
    if (source[i] === '(') {
      let depth = 0
      let j = i
      for (; j < source.length; j++) {
        if (source[j] === '\\') {
          j++
          continue
        }
        if (source[j] === '(') depth++
        else if (source[j] === ')' && --depth === 0) break
      }
      out += source.slice(i, j + 1)
      i = j + 1
      continue
    }
    out += /[.*+?^${}|[\]/]/.test(source[i]) ? `\\${source[i]}` : source[i]
    i++
  }
  return new RegExp(`^${out}$`)
}

const headerRules = (vercel.headers ?? []).map((r) => ({ re: sourceToRegExp(r.source), headers: r.headers }))

/** Headers Vercel would add for a request path (later rules override earlier ones). */
function headersFor(pathname) {
  const out = {}
  for (const r of headerRules) if (r.re.test(pathname)) for (const h of r.headers) out[h.key] = h.value
  return out
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

function fileIn(dist, pathname) {
  const p = normalize(join(dist, decodeURIComponent(pathname)))
  if (p !== dist && !p.startsWith(dist + sep)) return null
  return existsSync(p) && statSync(p).isFile() ? p : null
}

/**
 * Vercel static routing: trailing slash and .html redirects (308), then the
 * file itself, then <path>.html (cleanUrls), then 404.html with status 404.
 */
function resolveRequest(dist, pathname) {
  if (pathname.length > 1 && pathname.endsWith('/')) return { redirect: pathname.replace(/\/+$/, '') || '/' }
  if (pathname.endsWith('.html')) {
    const clean = pathname.slice(0, -'.html'.length)
    return { redirect: clean === '/index' ? '/' : clean }
  }
  if (pathname === '/') return { status: 200, file: join(dist, 'index.html') }
  const direct = fileIn(dist, pathname)
  if (direct) return { status: 200, file: direct }
  const html = fileIn(dist, `${pathname}.html`)
  if (html) return { status: 200, file: html }
  return { status: 404, file: join(dist, '404.html') }
}

function serve(dist) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const hdrs = headersFor(url.pathname)
    const r = resolveRequest(dist, url.pathname)
    if (r.redirect) {
      res.writeHead(308, { ...hdrs, Location: r.redirect + url.search })
      res.end()
      return
    }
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
    check(/wasm-unsafe-eval/.test(r.headers.get('content-security-policy') ?? ''), `GET ${path}: Content-Security-Policy`)
    check(r.headers.get('cache-control') === 'no-cache', `GET ${path}: Cache-Control no-cache (got ${r.headers.get('cache-control')})`)
    const q = await get(`${path}?utm_source=test`)
    check(q.status === 200 && canonicals(q.body)[0] === e.url, `GET ${path}?query: 200, same page`)
    if (path === '/') continue
    const slash = await get(`${path}/`)
    check(slash.status === 308 && slash.location === path, `GET ${path}/: 308 to ${path} (got ${slash.status} ${slash.location})`)
    const slashQ = await get(`${path}/?a=1`)
    check(slashQ.status === 308 && slashQ.location === `${path}?a=1`, `GET ${path}/?a=1: 308 keeps the query`)
    const dotHtml = await get(`${path}.html`)
    check(dotHtml.status === 308 && dotHtml.location === path, `GET ${path}.html: 308 to ${path}`)
  }
  const idx = await get('/index.html')
  check(idx.status === 308 && idx.location === '/', 'GET /index.html: 308 to /')

  for (const path of ['/this-does-not-exist', '/conditions/glaucoma', '/analyze/extra/', '/Analyze-typo', '/Analyze', '/missing.png']) {
    const r = await get(path)
    if (path.endsWith('/')) {
      check(r.status === 308, `GET ${path}: 308 (trailing slash) first`)
      continue
    }
    check(r.status === 404, `GET ${path}: 404 (got ${r.status})`)
    check(JSON.stringify(metaValues(r.body, 'robots')) === JSON.stringify(['noindex']), `GET ${path}: serves 404.html (noindex)`)
    check(isolationOk(r.headers), `GET ${path}: COOP and COEP on the 404 page too`)
  }

  const manifest = await get('/models/manifest.json')
  check(manifest.status === 200 && manifest.headers.get('cache-control') === 'no-cache', 'GET /models/manifest.json: 200, no-cache')
  const asset = appTags(indexHtml).map((t) => attr(t, 'src') ?? attr(t, 'href')).find((u) => u?.startsWith('/assets/'))
  if (asset) {
    const a = await get(asset)
    check(a.status === 200 && /immutable/.test(a.headers.get('cache-control') ?? ''), `GET ${asset}: 200, immutable`)
  }

  // -------------------------------------------------------------------------
  // 3. The app in Chromium through the same server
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
    await page.getByRole('link', { name: 'Go to the home page' }).click()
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
