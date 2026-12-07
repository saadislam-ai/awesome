/**
 * Post-build step (run by `npm run build` after `vite build`): writes one
 * static HTML file per route, so each address has its own title, meta
 * description, canonical URL and Open Graph / Twitter tags for search engines
 * and link previews that do not run JavaScript, plus dist/404.html for
 * unknown addresses.
 *
 *   dist/index.html         /            (left as built: the home page values)
 *   dist/analyze.html       /analyze
 *   dist/how-it-works.html  /how-it-works
 *   ...
 *   dist/404.html           any unknown address (noindex, no canonical)
 *
 * Every file is a copy of the built index.html (same scripts and styles), so
 * the app starts the same way on each and React Router renders the page of
 * the address, or the NotFound page on 404.html. The host maps addresses to
 * files: vercel.json "cleanUrls" serves /analyze from analyze.html and
 * redirects /analyze.html and /analyze/ to /analyze; 404.html is served with
 * status 404 for paths that match no file.
 *
 * The titles and descriptions come from src/components/seo/routeMeta.ts, the
 * module the pages use in the browser (loaded here with Node's TypeScript type
 * stripping). The script fails if a tag it rewrites is missing from
 * index.html or if a route of src/App.tsx has no meta entry.
 *
 *   node scripts/prerender-routes.mjs [distDir]
 *
 * By Dr. Saad Islam
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

/** Loads the shared route meta module (TypeScript, plain data). */
export async function loadRouteMeta() {
  return import(pathToFileURL(join(root, 'src', 'components', 'seo', 'routeMeta.ts')).href)
}

/** Paths of `export const ROUTES = [...]` in src/App.tsx (the router's route table). */
export function appRoutes(appSource = readFileSync(join(root, 'src', 'App.tsx'), 'utf8')) {
  const start = appSource.indexOf('export const ROUTES')
  const end = appSource.indexOf('] as const', start)
  if (start < 0 || end < 0) throw new Error('src/App.tsx: ROUTES table not found')
  return [...appSource.slice(start, end).matchAll(/'([^']+)'/g)].map((m) => m[1])
}

/** File in dist/ for a route path: "/" is index.html, "/how-it-works" is how-it-works.html. */
export function routeFile(path) {
  if (path === '/') return 'index.html'
  if (!/^\/[a-z0-9-]+$/.test(path)) throw new Error(`Unsupported route path for a static file: ${path}`)
  return `${path.slice(1)}.html`
}

function escapeText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttr(s) {
  return escapeText(s).replace(/"/g, '&quot;')
}

/** Replaces the single match of `re` in `html` (throws when it is missing or repeated). */
function replaceOnce(html, re, replacement, what) {
  const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
  const n = [...html.matchAll(global)].length
  if (n !== 1) throw new Error(`index.html: expected exactly one ${what}, found ${n}`)
  return html.replace(re, replacement)
}

const metaTag = (attr, key) => new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"\\s+content="[^"]*"\\s*/?>`)
const CANONICAL = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/
const TITLE = /<title>[^<]*<\/title>/

/**
 * HTML of one page: index.html with the title, description, canonical URL,
 * og:url, og:title, og:description, twitter:title and twitter:description of
 * `meta`. With `notFound`, the canonical link and og:url are removed and the
 * robots tag says noindex.
 */
export function renderPage(indexHtml, { url, title, description, notFound = false }) {
  let html = indexHtml
  html = replaceOnce(html, TITLE, `<title>${escapeText(title)}</title>`, '<title>')
  const d = escapeAttr(description)
  const t = escapeAttr(title)
  html = replaceOnce(html, metaTag('name', 'description'), `<meta name="description" content="${d}" />`, 'meta description')
  html = replaceOnce(html, metaTag('property', 'og:title'), `<meta property="og:title" content="${t}" />`, 'og:title')
  html = replaceOnce(html, metaTag('property', 'og:description'), `<meta property="og:description" content="${d}" />`, 'og:description')
  html = replaceOnce(html, metaTag('name', 'twitter:title'), `<meta name="twitter:title" content="${t}" />`, 'twitter:title')
  html = replaceOnce(html, metaTag('name', 'twitter:description'), `<meta name="twitter:description" content="${d}" />`, 'twitter:description')
  if (notFound) {
    // Removed with the indentation and line break before them.
    html = replaceOnce(html, new RegExp(`\\n[ \\t]*${CANONICAL.source}`), '', 'canonical link')
    html = replaceOnce(html, new RegExp(`\\n[ \\t]*${metaTag('property', 'og:url').source}`), '', 'og:url')
    html = replaceOnce(html, metaTag('name', 'robots'), '<meta name="robots" content="noindex" />', 'robots meta')
  } else {
    const u = escapeAttr(url)
    html = replaceOnce(html, CANONICAL, `<link rel="canonical" href="${u}" />`, 'canonical link')
    html = replaceOnce(html, metaTag('property', 'og:url'), `<meta property="og:url" content="${u}" />`, 'og:url')
  }
  return html
}

/** Throws when index.html does not carry the home page title, description and canonical URL. */
function checkHome(indexHtml, { url, title, description }) {
  const wanted = [
    [TITLE, `<title>${escapeText(title)}</title>`],
    [metaTag('name', 'description'), `<meta name="description" content="${escapeAttr(description)}" />`],
    [CANONICAL, `<link rel="canonical" href="${escapeAttr(url)}" />`],
    [metaTag('property', 'og:url'), `<meta property="og:url" content="${escapeAttr(url)}" />`],
  ]
  for (const [re, tag] of wanted) {
    const found = indexHtml.match(re)?.[0]?.replace(/\s+/g, ' ').replace(/" \/>$/, '" />')
    if (found !== tag) throw new Error(`index.html: expected ${tag} (from routeMeta.ts), found ${found ?? 'nothing'}`)
  }
}

/** Writes every route file and 404.html into `dist`. Returns the files written. */
export async function prerender(dist = join(root, 'dist')) {
  const meta = await loadRouteMeta()
  const routes = appRoutes()
  const missing = routes.filter((r) => !Object.hasOwn(meta.ROUTE_META, r))
  const extra = Object.keys(meta.ROUTE_META).filter((r) => !routes.includes(r))
  if (missing.length || extra.length) {
    throw new Error(
      `routeMeta.ts and src/App.tsx ROUTES differ (missing: ${missing.join(', ') || 'none'}; not routes: ${extra.join(', ') || 'none'})`,
    )
  }
  const indexHtml = readFileSync(join(dist, 'index.html'), 'utf8')
  const written = []
  for (const path of routes) {
    const m = meta.ROUTE_META[path]
    const page = { url: meta.canonicalUrl(path), title: meta.pageTitle(m.title), description: m.description }
    if (path === '/') {
      // index.html is the home page already (its Open Graph and Twitter
      // descriptions are shorter variants written for link previews); check
      // that it agrees with routeMeta.ts.
      checkHome(indexHtml, page)
      continue
    }
    const file = routeFile(path)
    writeFileSync(join(dist, file), renderPage(indexHtml, page))
    written.push(file)
  }
  const nf = meta.NOT_FOUND_META
  writeFileSync(
    join(dist, '404.html'),
    renderPage(indexHtml, { title: meta.pageTitle(nf.title), description: nf.description, notFound: true }),
  )
  written.push('404.html')
  return written
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] || join(root, 'dist'))
  prerender(dist).then(
    (files) => console.log(`prerender-routes: wrote ${files.length} files to ${dist}: ${files.join(', ')}`),
    (e) => {
      console.error(`prerender-routes: ${e instanceof Error ? e.message : e}`)
      process.exit(1)
    },
  )
}
