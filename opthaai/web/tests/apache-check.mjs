/**
 * The built site on a real Apache web server with the production .htaccess
 * (npm run test:apache, after npm run build). ChemiCloud runs LiteSpeed,
 * which reads the same Apache .htaccess files; Apache is the reference
 * implementation that can run here.
 *
 *   npm run test:apache              HTTP checks (a few seconds)
 *   npm run test:apache -- --e2e     also runs tests/e2e.mjs in Chromium against
 *                                    this server over https (several minutes)
 *
 * Skips with a message (exit code 0) when Apache (apache2 or httpd), one of
 * its modules or openssl is not installed. On Debian or Ubuntu:
 * apt-get install apache2. APACHE_BIN and APACHE_MODULES_DIR override the
 * search.
 *
 * What it does: copies dist/ into a temporary document root, makes a
 * self-signed certificate for opthaai.com, and starts Apache on two free local
 * ports (http and https) with a configuration like a cPanel server's
 * (AllowOverride All with the Options cPanel allows, directory listings on
 * unless .htaccess turns them off). Then it checks, with Host: opthaai.com:
 * - every route: 200, its own title and canonical URL;
 * - redirects: /route.html, /index.html, /route/ (also /models/), http to
 *   https and www to the apex, each in one 301 that keeps the query string;
 *   /.well-known/ (AutoSSL checks) is not redirected; no open redirect;
 * - 404 status and the site's 404 page for unknown and wrong-case addresses;
 * - every production header on html, js, mjs, wasm, onnx, json and others,
 *   with the exact values of .htaccess, the content types, the cache classes,
 *   and gzip and Brotli compression (the .onnx models are not compressed);
 * - no error 500 and no configuration error when modules are missing: the
 *   site is served again with mod_rewrite, mod_headers, mod_setenvif,
 *   mod_filter, mod_brotli, mod_deflate, mod_expires, mod_mime or mod_dir
 *   left out (each block of .htaccess is inside <IfModule>).
 *
 * By Dr. Saad Islam
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { appRoutes, loadRouteMeta, routeFile } from '../scripts/prerender-routes.mjs'
import { cacheControlFor, readHtaccess, siteHeadersOf } from '../scripts/htaccess.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const DIST = join(root, 'dist')
const RUN_E2E = process.argv.includes('--e2e')
const HOST = 'opthaai.com'

function skip(why) {
  console.log(`SKIPPED test:apache: ${why}`)
  process.exit(0)
}

// ---------------------------------------------------------------------------
// Find Apache, its modules and openssl
// ---------------------------------------------------------------------------

function findApache() {
  const names = process.env.APACHE_BIN ? [process.env.APACHE_BIN] : ['apache2', 'httpd', '/usr/sbin/apache2', '/usr/sbin/httpd', '/usr/local/sbin/httpd', '/opt/homebrew/bin/httpd']
  for (const n of names) {
    const r = spawnSync(n, ['-v'], { encoding: 'utf8' })
    if (!r.error && r.status === 0 && /Apache\/2\.4/.test(r.stdout)) return { bin: n, version: r.stdout.match(/Apache\/[\d.]+/)[0] }
  }
  return null
}

const apache = findApache()
if (!apache) skip('Apache 2.4 is not installed (apache2 or httpd). On Debian or Ubuntu: apt-get install apache2')
if (spawnSync('openssl', ['version']).status !== 0) skip('openssl is not installed (needed for the test certificate)')
if (!existsSync(join(DIST, 'index.html'))) {
  console.error(`FAIL ${DIST}/index.html does not exist: run npm run build first`)
  process.exit(1)
}

/** Modules compiled into the binary (httpd -l), such as mod_unixd.c. */
const builtIn = new Set(execFileSync(apache.bin, ['-l'], { encoding: 'utf8' }).split('\n').map((l) => l.trim()).filter(Boolean))

const MODULE_DIRS = [
  process.env.APACHE_MODULES_DIR,
  '/usr/lib/apache2/modules',
  '/usr/lib64/httpd/modules',
  '/usr/lib/httpd/modules',
  '/etc/httpd/modules',
  '/usr/local/apache2/modules',
  '/opt/homebrew/lib/httpd/modules',
  '/usr/local/lib/httpd/modules',
].filter(Boolean)
const moduleDir = MODULE_DIRS.find((d) => existsSync(join(d, 'mod_rewrite.so')))
if (!moduleDir) skip(`Apache modules not found (looked in ${MODULE_DIRS.join(', ')}; set APACHE_MODULES_DIR)`)

/** LoadModule line for `name` ("rewrite" for mod_rewrite), '' when compiled in, null when missing. */
function loadLine(name) {
  if (builtIn.has(`mod_${name}.c`)) return ''
  const file = join(moduleDir, `mod_${name}.so`)
  return existsSync(file) ? `LoadModule ${name}_module ${file}` : null
}

const SITE_MODULES = ['rewrite', 'headers', 'setenvif', 'mime', 'dir', 'filter', 'deflate', 'brotli', 'expires']
const BASE_MODULES = ['authz_core', 'unixd', 'ssl', 'socache_shmcb', 'autoindex', 'negotiation', 'log_config']
const OPTIONAL = new Set(['brotli', 'negotiation', 'log_config', 'unixd'])
const mpm = ['event', 'worker', 'prefork'].find((m) => builtIn.has(`${m}.c`) || existsSync(join(moduleDir, `mod_mpm_${m}.so`)))
if (!mpm) skip('no Apache MPM module found')
for (const m of [...SITE_MODULES, ...BASE_MODULES]) {
  if (loadLine(m) === null && !OPTIONAL.has(m)) skip(`the Apache module mod_${m} is not installed (${moduleDir})`)
}
const HAS_BROTLI = loadLine('brotli') !== null

// ---------------------------------------------------------------------------
// Temporary server root: a copy of dist/, a certificate, the configuration
// ---------------------------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), 'opthaai-apache-'))
chmodSync(work, 0o755) // the server's worker user must be able to read the copy
const docroot = join(work, 'docroot')
cpSync(DIST, docroot, { recursive: true })
// A file like the ones AutoSSL and Let's Encrypt fetch over plain http.
mkdirSync(join(docroot, '.well-known', 'acme-challenge'), { recursive: true })
writeFileSync(join(docroot, '.well-known', 'acme-challenge', 'opthaai-test-token'), 'ok')
spawnSync('chmod', ['-R', 'a+rX', work])
mkdirSync(join(work, 'logs'))
const certFile = join(work, 'cert.pem')
const keyFile = join(work, 'key.pem')
execFileSync(
  'openssl',
  ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', `/CN=${HOST}`, '-addext', `subjectAltName=DNS:${HOST},DNS:www.${HOST},IP:127.0.0.1`, '-addext', 'basicConstraints=critical,CA:FALSE'],
  { stdio: 'ignore' },
)
const cert = readFileSync(certFile)

const MIME_TYPES = ['/etc/mime.types', '/etc/apache2/mime.types', '/etc/httpd/conf/mime.types', '/opt/homebrew/etc/httpd/mime.types', '/usr/local/etc/httpd/mime.types'].find((f) => existsSync(f))
const runAsRoot = process.getuid?.() === 0
const group = existsSync('/etc/group') && /^nogroup:/m.test(readFileSync('/etc/group', 'utf8')) ? 'nogroup' : 'nobody'

function freePort() {
  return new Promise((ok, ko) => {
    const s = createServer()
    s.on('error', ko)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })
}

/** Apache configuration with the site modules `modules` (others left out). */
function config(name, modules, httpPort, httpsPort) {
  const loads = [
    loadLine(`mpm_${mpm}`) ?? '',
    ...BASE_MODULES.map((m) => (modules.includes('mime') || m !== 'negotiation' ? loadLine(m) ?? '' : '')),
    ...modules.map((m) => loadLine(m) ?? ''),
  ].filter(Boolean)
  const types = modules.includes('mime') && MIME_TYPES ? `TypesConfig "${MIME_TYPES}"` : ''
  return `# Test server for OpthaAI (tests/apache-check.mjs), variant ${name}. By Dr. Saad Islam.
ServerRoot "${work}"
PidFile "${work}/logs/${name}.pid"
ErrorLog "${work}/logs/${name}-error.log"
LogLevel warn
Listen 127.0.0.1:${httpPort}
Listen 127.0.0.1:${httpsPort}
${loads.join('\n')}
${types}
ServerName localhost
${runAsRoot ? `User nobody\nGroup ${group}` : ''}
SSLSessionCache "shmcb:${work}/logs/${name}-ssl(512000)"
DocumentRoot "${docroot}"
<Directory />
  AllowOverride None
  Require all denied
</Directory>
# Like cPanel: listings and MultiViews on by default; .htaccess may change
# only these Options.
<Directory "${docroot}">
  Options Indexes MultiViews SymLinksIfOwnerMatch
  AllowOverride All Options=ExecCGI,Includes,IncludesNOEXEC,Indexes,MultiViews,SymLinksIfOwnerMatch
  Require all granted
</Directory>
<VirtualHost 127.0.0.1:${httpPort}>
  ServerName ${HOST}
  ServerAlias www.${HOST}
  DocumentRoot "${docroot}"
</VirtualHost>
<VirtualHost 127.0.0.1:${httpsPort}>
  ServerName ${HOST}
  ServerAlias www.${HOST}
  DocumentRoot "${docroot}"
  SSLEngine on
  SSLCertificateFile "${certFile}"
  SSLCertificateKeyFile "${keyFile}"
</VirtualHost>
`
}

/** Starts Apache with a configuration; resolves when it answers. */
async function startApache(name, modules) {
  const httpPort = await freePort()
  let httpsPort = await freePort()
  while (httpsPort === httpPort) httpsPort = await freePort()
  const conf = join(work, `${name}.conf`)
  writeFileSync(conf, config(name, modules, httpPort, httpsPort))
  const syntax = spawnSync(apache.bin, ['-t', '-f', conf], { encoding: 'utf8' })
  if (syntax.status !== 0) throw new Error(`Apache configuration ${name} is invalid:\n${syntax.stderr}`)
  const proc = spawn(apache.bin, ['-f', conf, '-DFOREGROUND'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  proc.stdout.on('data', (d) => (log += d))
  proc.stderr.on('data', (d) => (log += d))
  const end = Date.now() + 15_000
  for (;;) {
    try {
      await get(httpPort, '/robots.txt', { scheme: 'http' })
      break
    } catch (e) {
      if (Date.now() > end || proc.exitCode !== null) throw new Error(`Apache (${name}) did not start: ${e.message}\n${log}`)
      await new Promise((r) => setTimeout(r, 150))
    }
  }
  const stop = () =>
    new Promise((ok) => {
      if (proc.exitCode !== null) return ok()
      proc.once('exit', () => ok())
      proc.kill('SIGTERM')
      setTimeout(() => proc.kill('SIGKILL'), 5000).unref()
    })
  return { httpPort, httpsPort, stop, errorLog: () => readFileSync(join(work, 'logs', `${name}-error.log`), 'utf8') }
}

/** One request; the body is returned as sent (not decompressed). */
function get(port, path, { scheme = 'https', host = HOST, headers = {}, method = 'GET' } = {}) {
  const request = scheme === 'https' ? httpsRequest : httpRequest
  return new Promise((ok, ko) => {
    const req = request(
      { hostname: '127.0.0.1', port, path, method, headers: { Host: host, ...headers }, ca: cert, servername: host, agent: false },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
        res.on('error', ko)
      },
    )
    req.on('error', ko)
    req.setTimeout(30_000, () => req.destroy(new Error(`timeout: ${path}`)))
    req.end()
  })
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

let passes = 0
let failures = 0
function check(ok, what) {
  if (ok) passes++
  else {
    failures++
    console.error(`FAIL ${what}`)
  }
}

const { rules } = readHtaccess()
const SITE_HEADERS = siteHeadersOf(rules)
const meta = await loadRouteMeta()
const routes = appRoutes()

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const titleOf = (html) => decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '')
const canonicalOf = (html) => decode(/<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? '')
const noindex = (html) => /<meta name="robots" content="noindex"/.test(html)

function headersOk(res, what) {
  for (const [k, v] of Object.entries(SITE_HEADERS)) {
    const got = res.headers[k.toLowerCase()]
    check(got === v, `${what}: ${k} "${v}" (got ${JSON.stringify(got ?? null)})`)
  }
}

const YEAR = 'public, max-age=31536000, immutable'
const SHORT = 'public, max-age=300, must-revalidate'
const CHECK = 'public, max-age=0, must-revalidate'

async function mainChecks(s) {
  const https = (path, opts) => get(s.httpsPort, path, opts)
  const http = (path, opts) => get(s.httpPort, path, { scheme: 'http', ...opts })

  // Routes
  for (const path of routes) {
    const m = meta.ROUTE_META[path]
    const title = meta.pageTitle(m.title)
    const url = meta.canonicalUrl(path)
    const r = await https(path)
    const html = r.body.toString('utf8')
    check(r.status === 200, `GET ${path}: 200 (got ${r.status})`)
    check(titleOf(html) === title, `GET ${path}: title "${title}" (got "${titleOf(html)}")`)
    check(canonicalOf(html) === url, `GET ${path}: canonical ${url} (got "${canonicalOf(html)}")`)
    check(html === readFileSync(join(DIST, routeFile(path)), 'utf8'), `GET ${path}: serves ${routeFile(path)}`)
    check(r.headers['content-type'] === 'text/html; charset=utf-8', `GET ${path}: Content-Type text/html; charset=utf-8 (got ${r.headers['content-type']})`)
    check(r.headers['cache-control'] === 'no-cache', `GET ${path}: Cache-Control no-cache (got ${r.headers['cache-control']})`)
    headersOk(r, `GET ${path}`)
    const q = await https(`${path}?utm_source=test`)
    check(q.status === 200 && canonicalOf(q.body.toString('utf8')) === url, `GET ${path}?utm_source=test: 200, same page`)
  }
  const titles = new Set()
  for (const path of routes) titles.add(titleOf((await https(path)).body.toString('utf8')))
  check(titles.size === routes.length, 'every route has its own title')

  // Redirects (one 301 each, query string kept)
  const redirects = [
    ['/index.html', '/'],
    ['/index.html?x=1', '/?x=1'],
    ['/index', '/'],
    ['/about.html', '/about'],
    ['/about.html?x=1&y=2', '/about?x=1&y=2'],
    ['/analyze/extra/', '/analyze/extra'],
    ['//evil.example/x.html', '/evil.example/x'],
    ['/404.html', '/404'],
  ]
  for (const path of routes.filter((p) => p !== '/')) {
    redirects.push([`${path}/`, path], [`${path}/?a=1`, `${path}?a=1`], [`${path}.html`, path])
  }
  for (const [from, to] of redirects) {
    const r = await https(from)
    check(r.status === 301 && r.headers.location === `https://${HOST}${to}`, `GET ${from}: 301 to https://${HOST}${to} (got ${r.status} ${r.headers.location ?? ''})`)
    headersOk(r, `GET ${from} (301)`)
  }
  const hops = [
    ['http', HOST, '/about?x=1', `https://${HOST}/about?x=1`],
    ['http', HOST, '/', `https://${HOST}/`],
    ['http', `www.${HOST}`, '/about?x=1', `https://${HOST}/about?x=1`],
    ['https', `www.${HOST}`, '/conditions?x=1', `https://${HOST}/conditions?x=1`],
    ['https', `www.${HOST}`, '/', `https://${HOST}/`],
    ['http', `WWW.${HOST.toUpperCase()}`, '/privacy', `https://${HOST.toUpperCase()}/privacy`],
  ]
  for (const [scheme, host, path, to] of hops) {
    const r = await get(scheme === 'https' ? s.httpsPort : s.httpPort, path, { scheme, host })
    check(r.status === 301 && r.headers.location === to, `${scheme}://${host}${path}: 301 to ${to} (got ${r.status} ${r.headers.location ?? ''})`)
  }
  for (const host of [HOST, `www.${HOST}`]) {
    const r = await http('/.well-known/acme-challenge/opthaai-test-token', { host })
    check(r.status === 200 && r.body.toString() === 'ok', `http://${host}/.well-known/acme-challenge/...: 200, not redirected (AutoSSL) (got ${r.status})`)
  }

  // 404 page
  const notFoundTitle = meta.pageTitle(meta.NOT_FOUND_META.title)
  for (const path of ['/this-does-not-exist', '/Analyze', '/ANALYZE', '/About', '/404', '/conditions/glaucoma', '/analyze/extra', '/missing.png', '/assets/missing.js', '/models/missing-0123abcd.onnx', '/%5Cevil.example']) {
    const r = await https(path)
    const html = r.body.toString('utf8')
    check(r.status === 404, `GET ${path}: 404 (got ${r.status})`)
    check(titleOf(html) === notFoundTitle && noindex(html), `GET ${path}: the site's 404 page, noindex (title "${titleOf(html)}")`)
    check(r.headers['cache-control'] === 'no-cache', `GET ${path}: 404 page Cache-Control no-cache (got ${r.headers['cache-control']})`)
    headersOk(r, `GET ${path} (404)`)
  }
  for (const path of ['/assets/', '/ort/', '/samples/', '/assets', '/ort']) {
    const r = await https(path)
    check([403, 404].includes(r.status) && !/Index of/.test(r.body.toString()), `GET ${path}: no folder listing (got ${r.status})`)
  }

  // Files: types, headers, cache classes
  const indexHtml = readFileSync(join(DIST, 'index.html'), 'utf8')
  const assets = [...indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  const js = assets.find((a) => a.endsWith('.js'))
  const css = assets.find((a) => a.endsWith('.css'))
  const worker = readdirSync(join(DIST, 'assets')).find((f) => /^inference\.worker-.*\.js$/.test(f))
  const font = readdirSync(join(DIST, 'assets')).find((f) => f.endsWith('.woff2'))
  check(Boolean(font), 'dist/assets has the self-hosted .woff2 fonts')
  const manifest = JSON.parse(readFileSync(join(DIST, 'models', 'manifest.json'), 'utf8'))
  const models = [manifest.gate.file, manifest.models.fundus.file, manifest.models.oct.file]
  const sample = readdirSync(join(DIST, 'samples'))[0]
  const files = [
    ['/analyze', 'analyze.html', 'text/html; charset=utf-8', 'no-cache'],
    ['/', 'index.html', 'text/html; charset=utf-8', 'no-cache'],
    [js, null, 'text/javascript; charset=utf-8', YEAR],
    [`/assets/${worker}`, null, 'text/javascript; charset=utf-8', YEAR],
    [css, null, 'text/css; charset=utf-8', YEAR],
    [font && `/assets/${font}`, null, 'font/woff2', YEAR],
    ['/ort/ort-wasm-simd-threaded.mjs', null, 'text/javascript; charset=utf-8', YEAR],
    ['/ort/ort-wasm-simd-threaded.wasm', null, 'application/wasm', YEAR],
    ...models.map((f) => [`/models/${f}`, null, 'application/octet-stream', /-[0-9a-f]{8}\.onnx$/.test(f) ? YEAR : SHORT]),
    ['/models/manifest.json', null, 'application/json; charset=utf-8', 'no-cache'],
    [`/samples/${sample}`, null, 'image/jpeg', SHORT],
    ['/site.webmanifest', null, 'application/manifest+json; charset=utf-8', CHECK],
    ['/favicon.svg', null, 'image/svg+xml; charset=utf-8', CHECK],
    ['/robots.txt', null, 'text/plain; charset=utf-8', CHECK],
    ['/sitemap.xml', null, 'application/xml; charset=utf-8', CHECK],
    ['/icon-192.png', null, 'image/png', CHECK],
  ]
  for (const [path, file, type, cache] of files) {
    if (!path) continue
    const r = await https(path)
    const local = readFileSync(join(DIST, file ?? path.slice(1)))
    check(r.status === 200, `GET ${path}: 200 (got ${r.status})`)
    check(r.body.equals(local), `GET ${path}: the file itself, uncompressed without Accept-Encoding`)
    check(r.headers['content-type'] === type, `GET ${path}: Content-Type ${type} (got ${r.headers['content-type']})`)
    check(r.headers['cache-control'] === cache, `GET ${path}: Cache-Control ${cache} (got ${r.headers['cache-control']})`)
    check(cacheControlFor(rules, path, file ?? path) === cache, `${path}: tests/static-routes.mjs expects the same cache class`)
    check(r.headers['x-content-type-options'] === 'nosniff', `GET ${path}: nosniff`)
    headersOk(r, `GET ${path}`)
  }

  // Compression
  const compressible = ['/analyze', js, css, '/ort/ort-wasm-simd-threaded.mjs', '/ort/ort-wasm-simd-threaded.wasm', '/models/manifest.json', '/favicon.svg', '/site.webmanifest'].filter(Boolean)
  const encodings = [['gzip', gunzipSync], ...(HAS_BROTLI ? [['br', brotliDecompressSync]] : [])]
  for (const path of compressible) {
    const local = readFileSync(join(DIST, path === '/analyze' ? 'analyze.html' : path.slice(1)))
    for (const [enc, unpack] of encodings) {
      const r = await https(path, { headers: { 'Accept-Encoding': enc } })
      check(r.headers['content-encoding'] === enc, `GET ${path} (Accept-Encoding: ${enc}): Content-Encoding ${enc} (got ${r.headers['content-encoding'] ?? 'none'})`)
      check(/accept-encoding/i.test(r.headers.vary ?? ''), `GET ${path} (${enc}): Vary: Accept-Encoding`)
      if (r.headers['content-encoding'] === enc) {
        check(unpack(r.body).equals(local), `GET ${path} (${enc}): unpacks to the file`)
        check(r.body.length < local.length, `GET ${path} (${enc}): smaller (${r.body.length} of ${local.length} bytes)`)
      }
    }
    const both = await https(path, { headers: { 'Accept-Encoding': 'gzip, deflate, br' } })
    check(both.headers['content-encoding'] === (HAS_BROTLI ? 'br' : 'gzip'), `GET ${path} (gzip, deflate, br): ${HAS_BROTLI ? 'Brotli' : 'gzip'} (got ${both.headers['content-encoding']})`)
  }
  for (const path of [...models.map((f) => `/models/${f}`), `/samples/${sample}`]) {
    const r = await https(path, { headers: { 'Accept-Encoding': 'gzip, deflate, br' } })
    check(!r.headers['content-encoding'], `GET ${path}: not compressed on the fly (got ${r.headers['content-encoding']})`)
    check(Number(r.headers['content-length']) === readFileSync(join(DIST, path.slice(1))).length, `GET ${path}: Content-Length is the file size`)
  }
  if (!HAS_BROTLI) console.log('note: mod_brotli is not installed here, so only gzip was checked')

  const log = s.errorLog()
  check(!/Invalid command|not allowed here|AH00124|AH00526|AH01630/.test(log), `error log: no configuration or redirect loop errors${/\S/.test(log) ? `\n${log.split('\n').filter((l) => /error|alert|crit/.test(l)).slice(-5).join('\n')}` : ''}`)
}

/** With modules left out: never a 500, the pages still load. */
async function variantChecks(name, modules) {
  const s = await startApache(name, modules)
  try {
    for (const path of ['/', '/analyze', '/about.html', '/about/', '/this-does-not-exist', '/Analyze', '/ort/ort-wasm-simd-threaded.wasm', '/models/manifest.json', '/assets/']) {
      for (const scheme of ['https', 'http']) {
        const r = await get(scheme === 'https' ? s.httpsPort : s.httpPort, path, { scheme, headers: { 'Accept-Encoding': 'gzip, br' } })
        check(r.status < 500, `[${name}] ${scheme} ${path}: no server error (got ${r.status})`)
      }
    }
    const r = await get(s.httpsPort, modules.includes('rewrite') ? '/analyze' : '/analyze.html')
    check(r.status === 200 && /<div id="root">/.test(r.body.toString()), `[${name}] the Analyze page still loads (got ${r.status})`)
    const log = s.errorLog()
    check(!/Invalid command|not allowed here|AH00526/.test(log), `[${name}] error log: no configuration errors${/Invalid command|not allowed/.test(log) ? `\n${log}` : ''}`)
  } finally {
    await s.stop()
  }
}

/** Runs tests/e2e.mjs against the server over https (Chromium trusts the test certificate). */
function runE2e(s) {
  const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
  const bundle = join(work, 'ca-bundle.pem')
  const existing = [process.env.NODE_EXTRA_CA_CERTS, process.env.SSL_CERT_FILE].filter((f) => f && existsSync(f)).map((f) => readFileSync(f, 'utf8'))
  writeFileSync(bundle, [...new Set(existing), cert.toString()].join('\n'))
  const env = {
    ...process.env,
    E2E_BASE_URL: `https://127.0.0.1:${s.httpsPort}`,
    E2E_CHROMIUM_ARGS: `--ignore-certificate-errors-spki-list=${spki}`,
    NODE_EXTRA_CA_CERTS: bundle,
    SSL_CERT_FILE: bundle,
    SHOTS_DIR: process.env.SHOTS_DIR || join(root, 'shots', 'apache'),
  }
  console.log(`\ntest:apache: running tests/e2e.mjs against Apache at ${env.E2E_BASE_URL}`)
  const r = spawnSync(process.execPath, [join(here, 'e2e.mjs')], { env, stdio: 'inherit' })
  check(r.status === 0, `tests/e2e.mjs against Apache (exit code ${r.status})`)
}

const ALL = [...SITE_MODULES].filter((m) => loadLine(m) !== null)
let main
try {
  console.log(`test:apache: ${apache.version} (${apache.bin}), modules from ${moduleDir}, MPM ${mpm}${HAS_BROTLI ? '' : ', no mod_brotli'}`)
  main = await startApache('full', ALL)
  await mainChecks(main)
  for (const left of ['rewrite', 'headers', 'setenvif', 'filter', 'brotli', 'deflate', 'expires', 'mime', 'dir']) {
    if (!ALL.includes(left)) continue
    await variantChecks(`without-${left}`, ALL.filter((m) => m !== left))
  }
  await variantChecks('core-only', [])
  if (RUN_E2E) runE2e(main)
} catch (e) {
  failures++
  console.error(`FAIL test:apache crashed: ${e instanceof Error ? e.stack : e}`)
} finally {
  await main?.stop()
  rmSync(work, { recursive: true, force: true })
}

console.log(`test:apache: ${passes} checks passed, ${failures} failed (${apache.version}${RUN_E2E ? ', with e2e' : ''})`)
if (failures > 0) process.exit(1)
