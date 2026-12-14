/**
 * Site pages: route meta data (src/components/seo/routeMeta.ts) shared by the
 * pages and the per-route HTML files (scripts/prerender-routes.mjs), the
 * hosting rules that serve those files (public/.htaccess), the conditions guide
 * sources and limits, the print-only running footer, and the children limit
 * and privacy wording.
 *
 * The built files themselves are checked by tests/static-routes.mjs (after a
 * build).
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error: plain JavaScript build script without type declarations.
import { appRoutes, renderPage, routeFile } from '../scripts/prerender-routes.mjs'
import { canonicalFor, canonicalUrl, HOME_TITLE, NOT_FOUND_META, pageTitle, ROUTE_META } from '../src/components/seo/routeMeta.ts'
import { ALL_CONDITIONS, CONDITIONS_CONTENT_UPDATED } from '../src/content/conditions.ts'
import { CHILDREN_LIMIT_SHORT } from '../src/content/site.ts'
import { cacheControlFor, readHtaccess, siteHeadersOf } from '../scripts/htaccess.ts'

/** En and em dash, built from char codes so this file has none. */
const LONG_DASH = new RegExp(String.fromCharCode(0x5b, 0x2013, 0x2014, 0x5d))

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

/** Page component of each route. */
const PAGE_FILE: Record<string, string> = {
  '/': 'src/pages/Home.tsx',
  '/analyze': 'src/pages/Analyze.tsx',
  '/how-it-works': 'src/pages/HowItWorks.tsx',
  '/models': 'src/pages/Models.tsx',
  '/conditions': 'src/pages/Conditions.tsx',
  '/privacy': 'src/pages/Privacy.tsx',
  '/disclaimer': 'src/pages/Disclaimer.tsx',
  '/about': 'src/pages/About.tsx',
}

describe('route meta data', () => {
  const routes: string[] = appRoutes(read('src/App.tsx'))

  it('has an entry for exactly the routes of src/App.tsx', () => {
    expect(routes.length).toBeGreaterThanOrEqual(8)
    expect([...routes].sort()).toEqual(Object.keys(ROUTE_META).sort())
    expect(Object.keys(PAGE_FILE).sort()).toEqual([...routes].sort())
  })

  it('lists in ROUTES exactly the pages the router renders, so each gets its HTML file', () => {
    // Without the old catch-all rewrite, a <Route> missing from ROUTES would get no HTML file and be served as
    // 404.html (HTTP 404, noindex) while React still renders the page.
    const app = read('src/App.tsx')
    const rendered = [...app.matchAll(/<Route\s+(index\b|path="([^"]*)")/g)]
      .map((m) => (m[1] === 'index' ? '/' : `/${m[2]}`))
      .filter((p) => p !== '/*' && p !== '/index.html')
    expect(rendered.length).toBeGreaterThanOrEqual(8)
    expect([...rendered].sort()).toEqual([...routes].sort())
    // Every route element is in that list (a <Route> with only an element is a layout, not a page).
    expect(app.match(/<Route\s+(index|path=)/g)?.length).toBe(rendered.length + 2)
  })

  it('matches paths case sensitively, like the host, so /Analyze is the 404 page', async () => {
    const app = read('src/App.tsx')
    // Every route with a path except the catch-all is case sensitive.
    const withPath = [...app.matchAll(/<Route\s+path="([^"]*)"([^>]*)>/g)].filter((m) => m[1] !== '*')
    expect(withPath.length).toBeGreaterThanOrEqual(8)
    for (const m of withPath) expect(m[2], m[1]).toMatch(/\bcaseSensitive\b/)
    // React Router itself: a case sensitive route does not match another letter case.
    const { matchRoutes } = await import('react-router-dom')
    const table = [{ path: '/', children: [{ path: 'analyze', caseSensitive: true }, { path: '*' }] }]
    expect(matchRoutes(table, '/analyze')?.at(-1)?.route.path).toBe('analyze')
    expect(matchRoutes(table, '/Analyze')?.at(-1)?.route.path).toBe('*')
  })

  it('gives a page its canonical URL and an unknown address none', () => {
    expect(canonicalFor('/')).toBe('https://opthaai.com/')
    expect(canonicalFor('/analyze')).toBe('https://opthaai.com/analyze')
    expect(canonicalFor('/analyze/')).toBe('https://opthaai.com/analyze')
    // Routes are case sensitive like the host (the server answers /Analyze with 404.html): no canonical URL there.
    expect(canonicalFor('/Analyze')).toBeNull()
    expect(canonicalFor('/HOW-IT-WORKS')).toBeNull()
    expect(canonicalFor('/constructor')).toBeNull()
    expect(canonicalFor('/this-does-not-exist')).toBeNull()
    expect(canonicalFor('/analyze/extra')).toBeNull()
    expect(read('src/components/seo/RouteMeta.tsx')).toMatch(/canonicalFor\(pathname\)[\s\S]*\.remove\(\)/)
  })

  it('gives every page its own title and a description of a sensible length, without dashes', () => {
    const entries = Object.entries(ROUTE_META) as Array<[string, { title?: string; description: string }]>
    const titles = entries.map(([, m]) => pageTitle(m.title))
    expect(new Set(titles).size).toBe(titles.length)
    for (const [path, m] of entries) {
      expect(m.description.length, path).toBeGreaterThan(50)
      expect(m.description.length, path).toBeLessThan(260)
      expect(JSON.stringify(m), path).not.toMatch(LONG_DASH)
    }
  })

  it('is what each page sets in the browser', () => {
    for (const [path, file] of Object.entries(PAGE_FILE)) {
      const src = read(file).replace(/\s+/g, ' ')
      if (src.includes(`ROUTE_META['${path}']`)) continue
      // Pages that keep their own strings must use the same ones.
      const m = ROUTE_META[path as keyof typeof ROUTE_META] as { title?: string; description: string }
      if (path === '/') {
        expect(src, file).toMatch(/usePageMeta\(\{\}\)/)
        continue
      }
      expect(src, `${file}: title`).toContain(`title: '${m.title}'`)
      expect(src, `${file}: description`).toContain(`'${m.description}'`)
    }
    expect(read('src/pages/NotFound.tsx')).toContain('usePageMeta(NOT_FOUND_META)')
  })

  it('builds titles and canonical URLs', () => {
    expect(pageTitle()).toBe(HOME_TITLE)
    expect(pageTitle('Privacy')).toBe('Privacy | OpthaAI')
    expect(canonicalUrl('/')).toBe('https://opthaai.com/')
    expect(canonicalUrl('/analyze/')).toBe('https://opthaai.com/analyze')
    expect(routeFile('/')).toBe('index.html')
    expect(routeFile('/how-it-works')).toBe('how-it-works.html')
  })
})

describe('per-route HTML (scripts/prerender-routes.mjs)', () => {
  const index = read('index.html')

  it('rewrites the title, description, canonical, Open Graph and Twitter tags', () => {
    const html: string = renderPage(index, {
      url: 'https://opthaai.com/analyze',
      title: 'Say "hi" & <go> | OpthaAI',
      description: 'A "quoted" & <escaped> description',
    })
    expect(html).toContain('<title>Say "hi" &amp; &lt;go&gt; | OpthaAI</title>')
    expect(html).toContain('<meta name="description" content="A &quot;quoted&quot; &amp; &lt;escaped&gt; description" />')
    expect(html).toContain('<link rel="canonical" href="https://opthaai.com/analyze" />')
    expect(html).toContain('<meta property="og:url" content="https://opthaai.com/analyze" />')
    expect(html).toContain('<meta property="og:title" content="Say &quot;hi&quot; &amp; &lt;go&gt; | OpthaAI" />')
    expect(html).toContain('<meta name="twitter:description" content="A &quot;quoted&quot; &amp; &lt;escaped&gt; description" />')
    expect(html.match(/<link rel="canonical"/g)).toHaveLength(1)
    // Everything else is the app shell, unchanged.
    expect(html).toContain('<div id="root"></div>')
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>')
  })

  it('marks the 404 page noindex, without canonical URL or og:url', () => {
    const html: string = renderPage(index, {
      title: pageTitle(NOT_FOUND_META.title),
      description: NOT_FOUND_META.description,
      notFound: true,
    })
    expect(html).toContain('<meta name="robots" content="noindex" />')
    expect(html).not.toMatch(/rel="canonical"|og:url/)
    expect(html).toContain('<title>Page not found | OpthaAI</title>')
  })

  it('fails loudly when index.html lacks a tag it rewrites', () => {
    expect(() => renderPage(index.replace(/<link rel="canonical"[^>]*>/, ''), { url: 'x', title: 't', description: 'd' })).toThrow(
      /canonical/,
    )
  })
})

describe('.htaccess static routing', () => {
  const { text, rules } = readHtaccess()
  const lines = text.split('\n').filter((l) => !l.trim().startsWith('#'))
  const has = (re: RegExp) => lines.some((l) => re.test(l.trim()))

  it('serves /route from route.html, without a catch-all rewrite, so unknown paths get 404.html', () => {
    expect(has(/^ErrorDocument 404 \/404\.html$/)).toBe(true)
    expect(has(/^RewriteCond %\{REQUEST_FILENAME\}\.html -f$/)).toBe(true)
    expect(has(/^RewriteRule \^\(\[\^\/\.\]\+\)\$ \$1\.html \[L\]$/)).toBe(true)
    // No single-page-app fallback: an unknown address must not be served index.html with status 200.
    expect(has(/^RewriteRule\s.*\bindex\.html\b/)).toBe(false)
    expect(has(/^FallbackResource\b/)).toBe(false)
    expect(has(/^Options -Indexes -MultiViews$/)).toBe(true)
  })

  it('keeps every security header and sends no-cache for pages only', () => {
    const site = siteHeadersOf(rules)
    expect(site['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(site['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    // Pages are served from their .html file, at a clean URL or as the 404 page.
    for (const [path, file] of [['/', 'index.html'], ['/analyze', 'analyze.html'], ['/how-it-works', 'how-it-works.html'], ['/this-does-not-exist', '404.html']]) {
      expect(cacheControlFor(rules, path, file), path).toBe('no-cache')
    }
    for (const [path, file] of [['/assets/index-abc.js', 'index-abc.js'], ['/ort/x.wasm', 'x.wasm'], ['/samples/a.jpg', 'a.jpg'], ['/robots.txt', 'robots.txt']]) {
      expect(cacheControlFor(rules, path, file), path).not.toBe('no-cache')
    }
    expect(cacheControlFor(rules, '/models/manifest.json', 'manifest.json')).toBe('no-cache')
  })

  it('revalidates sample images often, since they keep their names when replaced', () => {
    const cache = cacheControlFor(rules, '/samples/a.jpg', 'a.jpg') ?? ''
    expect(cache).toMatch(/must-revalidate/)
    expect(Number(/max-age=(\d+)/.exec(cache)?.[1])).toBeLessThanOrEqual(300)
    expect(cache).not.toMatch(/immutable/)
  })

  it('names the Node version the build needs (the prerender step loads TypeScript directly)', () => {
    const pkg = JSON.parse(read('package.json')) as { engines?: { node?: string } }
    expect(pkg.engines?.node).toBe('>=22.18')
  })
})

describe('conditions guide sources and limits', () => {
  const ALLOWED = /^https:\/\/(www\.)?(nei\.nih\.gov|aao\.org|nhs\.uk|rnib\.org\.uk|medlineplus\.gov|msdmanuals\.com|who\.int)\//

  it('lists 1 to 3 public sources per condition from recognised organizations', () => {
    for (const c of ALL_CONDITIONS) {
      const s = c.sources ?? []
      expect(s.length, c.key).toBeGreaterThanOrEqual(1)
      expect(s.length, c.key).toBeLessThanOrEqual(3)
      expect(new Set(s.map((x) => x.url)).size, c.key).toBe(s.length)
      for (const x of s) {
        expect(x.url, c.key).toMatch(ALLOWED)
        expect(x.publisher && x.title, c.key).toBeTruthy()
        expect(JSON.stringify(x), c.key).not.toMatch(LONG_DASH)
      }
    }
  })

  it('says for every condition what one image cannot show and what a Low result does not rule out', () => {
    for (const c of ALL_CONDITIONS) {
      expect(c.imageLimit, c.key).toBeTruthy()
      expect(c.imageLimit!.length, c.key).toBeGreaterThan(60)
    }
    const newer = ['amd', 'myopia', 'rvo', 'retinitis_pigmentosa', 'macular_scar', 'cnv', 'drusen', 'dme']
    for (const c of ALL_CONDITIONS.filter((x) => newer.includes(x.key) && !(x.modality === 'oct' && x.key === 'rvo'))) {
      expect(c.imageLimit, c.key).toMatch(/Low result does not rule out/)
    }
  })

  it('shows the last update and claims no medical review', () => {
    expect(CONDITIONS_CONTENT_UPDATED).toBe('December 2026')
    const page = read('src/pages/Conditions.tsx').replace(/\s+/g, ' ')
    expect(page).toContain('Content last updated: {CONDITIONS_CONTENT_UPDATED}')
    expect(page).toContain('<ExternalLink href={s.url}>')
    expect(page).toContain('have not reviewed this guide')
    expect(page).not.toMatch(/medically reviewed|reviewed by (an? )?(doctor|ophthalmologist|clinician)/i)
  })
})

describe('print, children and privacy wording', () => {
  it('repeats the byline at the bottom of every printed page without covering content', () => {
    const css = read('src/index.css')
    const print = css.slice(css.indexOf('@media print'))
    expect(print).toMatch(/\.print-running-footer \{[^}]*position: fixed;[^}]*bottom: 0;/)
    expect(print).toMatch(/\.print-page \{[^}]*padding-bottom: \d+mm;[^}]*box-decoration-break: clone;/)
    const layout = read('src/components/layout/Layout.tsx')
    expect(layout).toContain('className="print-page')
    expect(layout).toMatch(/print-running-footer[\s\S]*By Dr\. Saad Islam[\s\S]*opthaai\.com[\s\S]*Educational screening aid, not a diagnosis/)
  })

  it('states the children limit on the analyzer, in the FAQ wording', () => {
    expect(CHILDREN_LIMIT_SHORT).toMatch(/not validated for children/)
    expect(CHILDREN_LIMIT_SHORT).toMatch(/babies born prematurely/)
    expect(CHILDREN_LIMIT_SHORT).not.toMatch(/trained (only )?on (images of )?adults/i)
    expect(read('src/pages/Analyze.tsx')).toContain('{CHILDREN_LIMIT_SHORT}')
  })

  it('names the host and its request logs, and has plain contact wording without an address', () => {
    const page = read('src/pages/Privacy.tsx').replace(/\s+/g, ' ')
    expect(page).toContain('hosted by ChemiCloud')
    expect(page).not.toMatch(/vercel/i)
    expect(page).toMatch(/IP address, the browser type, the time and the page or file requested/)
    expect(page).toContain('images are never uploaded')
    expect(page).toContain('A contact address is not yet available')
    expect(page).toMatch(/ask an eye care professional/)
    expect(read('src/content/site.ts')).toMatch(/CONTACT_EMAIL: string \| null = null/)
  })

  it('reminds the owner at build time while no contact address is set, without failing the build', async () => {
    const { launchWarnings, checkLaunch } = (await import(/* @vite-ignore */ '../scripts/launch-check.mjs' as string)) as {
      launchWarnings: (site: Record<string, unknown>) => string[]
      checkLaunch: () => Promise<string[]>
    }
    const [warning, ...rest] = launchWarnings({ CONTACT_EMAIL: null })
    expect(rest).toEqual([])
    expect(warning).toMatch(/CONTACT_EMAIL is not set in src\/content\/site\.ts/)
    expect(warning).toMatch(/Privacy page and the Disclaimer contact section/)
    expect(launchWarnings({ CONTACT_EMAIL: '  ' })).toHaveLength(1)
    expect(launchWarnings({ CONTACT_EMAIL: 'hello@example.org' })).toEqual([])
    // The real site.ts (null today) gives the warning.
    expect(await checkLaunch()).toEqual(launchWarnings({ CONTACT_EMAIL: null }))
    // Run by `npm run build` after the route files, as a warning only.
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts.build).toMatch(/&& node scripts\/launch-check\.mjs$/)
    const script = read('scripts/launch-check.mjs')
    expect(script).toContain('console.warn')
    expect(script).not.toMatch(/process\.exit|exitCode/)
    // The owner checklist is in both READMEs.
    for (const f of ['../README.md', 'README.md']) {
      const readme = read(f)
      expect(readme, f).toMatch(/Before launch \(owner\)/)
      for (const item of ['CONTACT_EMAIL', 'APTOS 2019', 'EyePACS', 'INFINITY', 'Messidor-2', 'Safari', 'Firefox', 'without deleting the old', 'EU MDR', 'MHRA', 'FDA']) {
        expect(readme, `${f}: ${item}`).toContain(item)
      }
    }
  })
})
