/**
 * End-to-end test of the analyzer in a real browser (Playwright + Chromium).
 *
 *   npm run e2e            (builds, then runs this script)
 *   node tests/e2e.mjs     (uses the existing dist/)
 *
 * Starts `vite preview` on a free port (or uses the server at E2E_BASE_URL),
 * then:
 *  - checks crossOriginIsolated on /analyze;
 *  - uploads an OCT and a fundus sample with setInputFiles, waits for the
 *    image type check, forces the modality through the UI when the gate is
 *    unsure (the stub gate is random), and waits for both results;
 *  - checks result cards: summary, condition lists, DR severity block,
 *    heatmap canvas (with pixels), heatmap selector and opacity slider;
 *  - checks the Auto / Fundus / OCT override, paste, remove, a rejected TIFF,
 *    the JSON download, the print layout (also printed from a scrolled page:
 *    the "By Dr. Saad Islam" running footer must be on every PDF page, read
 *    with pdftotext, for the report and the conditions guide) and the Home
 *    to /analyze sample flow on a phone-sized viewport (keyboard operated
 *    file chooser too);
 *  - image quality hints (a darkened copy of a fundus fixture, made in the
 *    test): one callout, above the result summary and not inside the heatmap
 *    viewer; on a laptop window (1366x657, the viewer stays in view) the
 *    "About" toggle under the viewer starts closed and names the image
 *    quality only when there are no hints;
 *  - a small phone (360x640): after "Analyze as fundus photo" in the image
 *    type prompt (tests/fixtures/tall_gradient.png, not a retinal image, so
 *    the check is unsure) the result stays in view instead of the page
 *    jumping to the drop zone under it;
 *  - a laptop window (1366x657): the same prompt answered with the right
 *    arrow in the card's "Image type" radio group keeps keyboard focus on
 *    that radio; a reader who scrolls (a 300px wheel) while the analysis
 *    model is held back keeps their place when the result appears, instead
 *    of the page jumping to the drop zone under the results;
 *  - a phone (390x844) that taps a gallery sample on the first visit (the
 *    model download panel comes and goes above the card): the card ends
 *    near the top of the screen; the same for a sample clicked on a laptop
 *    (1366x657, CPU 4x slower) and a desktop window (1920x1000, CPU 4x
 *    slower and at full speed) with every model file held back 2 s, so the
 *    panel comes and goes after the card was first placed;
 *  - a laptop window (1366x657): a reader who wheels while a clicked sample
 *    is still downloading (answered 1.5 s late, so no card exists yet) is
 *    not scrolled back to the card: the app makes no scroll call after the
 *    wheel; a reader who starts a sample under the results with Enter and
 *    clicks the first result's view switch while it downloads keeps focus on
 *    it, and one who tabs on (to an element the new card pushes far down)
 *    gets focus on the new card rather than off screen; a double click on
 *    a sample adds it once; focus on the download panel's "Cancel
 *    download" moves to the image card when the panel goes away;
 *  - simulates a new deployment while /analyze is open (the engine chunk
 *    answers 404 and the start page loads another entry script): the card
 *    must say that the site was updated and offer a reload, not blame the
 *    connection;
 *  - fails on any console error, page error or failed request;
 *  - saves screenshots (desktop and mobile);
 *  - with trained models (served manifest not a stub) and a matching
 *    tests/fixtures/sample-expectations.json (written by
 *    training/make_sample_expectations.py for the same manifest version):
 *    loads every manifest sample with the /analyze sample buttons and checks
 *    the detected image type, the band of every condition, the overall band
 *    (abnormal band raised to Likely by a Likely condition; Possible
 *    conditions are borderline findings, named on a Low card), the
 *    borderline findings (named on every card; on a Low card with their own
 *    per-condition test numbers, never the pooled share) and the "Any
 *    abnormality" band against the Python results, the Likely condition that
 *    raised the overall band (summary-disagreement), the "not for children"
 *    line, and the probabilities of the JSON report (within the file's
 *    band_margin, 0.01). The test-only photos of
 *    tests/fixtures/extra-samples.json (Low with a borderline finding, and
 *    Possible and Likely with a finding that needs care sooner than the band
 *    advice, which no gallery sample has) are uploaded and checked the same
 *    way, plus the urgency of their next step (a flagged condition, borderline
 *    ones included, keeps its own), the top of the card (checkCardTop: with a
 *    next step more urgent than the band advice it says that one finding
 *    needs attention and gives the next step and its time frame, a Low card is
 *    then not green, and the borderline note gives the same time frame; also
 *    for the screen reader and in print) and the next step of the JSON report.
 *    A probability within that margin of a threshold may take either
 *    neighbouring band. With trained models a missing file, or one made for
 *    another manifest version or other model files, FAILS (the "forgot to
 *    regenerate after make_manifest.py" case); E2E_ALLOW_STALE=1 turns that
 *    into SKIPPED. With the stub manifest this part prints SKIPPED.
 *
 * The manifest checked is the one served (dist/models/manifest.json), so the
 * suite also runs against trained models copied into dist/models.
 *
 * Environment:
 *   SHOTS_DIR           screenshots (default web/shots, ignored by git)
 *   E2E_BASE_URL        test the site served there (for example a local Apache
 *                       server with the production .htaccess, see
 *                       tests/apache-check.mjs) instead of starting `vite preview`
 *   E2E_CHROMIUM_ARGS   extra Chromium flags, separated by spaces (for example to
 *                       trust the test certificate of that server)
 *   E2E_MODELS_DIR      folder with a manifest.json and its model files to serve
 *                       instead of the built ones (copied into the private dist copy)
 *   E2E_EXPECTATIONS    sample expectations file (default tests/fixtures/sample-expectations.json)
 *   E2E_ONLY=samples    run only the sample prediction comparison
 *   E2E_ALLOW_STALE=1   skip (instead of failing) the sample comparison when the
 *                       expectations are missing or for other models
 *
 * By Dr. Saad Islam
 */
import { spawn, execSync, execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const SHOTS = resolve(process.env.SHOTS_DIR || join(root, 'shots'))
const SAMPLES = join(root, 'public', 'samples')
const OCT_FILE = join(SAMPLES, 'oct_kermany_test250_DME.jpg')
const FUNDUS_FILE = join(SAMPLES, 'fundus_idrid_test39_grade2.jpg')
// PNG copy of the fundus sample; a darkened copy of it gets image quality hints (very dark, low contrast).
const FUNDUS_PNG = join(root, 'tests', 'fixtures', 'fundus_idrid_test39_grade2.png')
// A plain gradient, not a retinal image: the image type check is unsure, so the card asks for the type.
const PROMPT_FILE = join(root, 'tests', 'fixtures', 'tall_gradient.png')
const RESULT_TIMEOUT = 240_000
const EXPECTATIONS = resolve(process.env.E2E_EXPECTATIONS || join(root, 'tests', 'fixtures', 'sample-expectations.json'))
const MODELS_OVERRIDE = process.env.E2E_MODELS_DIR ? resolve(process.env.E2E_MODELS_DIR) : null
// E2E_ONLY=samples: run only the sample prediction comparison (quick check after installing models).
const SAMPLES_ONLY = process.env.E2E_ONLY === 'samples'
// E2E_ALLOW_STALE=1: missing or outdated sample expectations skip the comparison instead of failing.
const ALLOW_STALE = process.env.E2E_ALLOW_STALE === '1'
// E2E_BASE_URL: test an already running server (no `vite preview`, no dist/ copy).
const BASE_URL = process.env.E2E_BASE_URL ? process.env.E2E_BASE_URL.replace(/\/+$/, '') : null
const CHROMIUM_ARGS = (process.env.E2E_CHROMIUM_ARGS ?? '').split(/\s+/).filter(Boolean)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function loadPlaywright() {
  const candidates = [createRequire(import.meta.url)]
  const dirs = [process.env.NODE_PATH, '/opt/node-tools/node_modules']
  try {
    dirs.push(execSync('npm root -g', { encoding: 'utf8' }).trim())
  } catch {
    // ignore
  }
  for (const d of dirs.flatMap((x) => (x ? x.split(':') : []))) {
    candidates.push(createRequire(join(d, 'noop.js')))
  }
  for (const req of candidates) {
    try {
      return req('playwright')
    } catch {
      // try the next location
    }
  }
  throw new Error('playwright is not installed (it is expected as a global module)')
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

/**
 * Copies dist/ to a private temporary folder so a concurrent `npm run build`
 * (which empties dist/) cannot break the run. Retries until the copy is
 * complete: index.html and every asset it references exist.
 */
async function snapshotDist() {
  const dist = join(root, 'dist')
  for (let attempt = 1; attempt <= 10; attempt++) {
    const out = mkdtempSync(join(tmpdir(), 'opthaai-e2e-'))
    try {
      cpSync(dist, out, { recursive: true })
      const html = readFileSync(join(out, 'index.html'), 'utf8')
      const refs = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1])
      const ok =
        refs.length > 0 &&
        refs.every((r) => existsSync(join(out, r))) &&
        existsSync(join(out, 'models', 'manifest.json')) &&
        existsSync(join(out, 'ort'))
      if (ok) return out
    } catch {
      // dist/ is being rebuilt: try again
    }
    rmSync(out, { recursive: true, force: true })
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error('Could not take a consistent snapshot of dist/ (is a build running?)')
}

/**
 * Serves the manifest of `from` and the model files it names instead of the
 * built ones (E2E_MODELS_DIR), inside the private dist copy.
 */
function installModels(from, snapshot) {
  const manifest = JSON.parse(readFileSync(join(from, 'manifest.json'), 'utf8'))
  const files = [manifest.gate?.file, manifest.models?.fundus?.file, manifest.models?.oct?.file]
  for (const f of files) {
    if (!f || basename(f) !== f) throw new Error(`E2E_MODELS_DIR: invalid model file name in the manifest: ${f}`)
    copyFileSync(join(from, f), join(snapshot, 'models', f))
  }
  copyFileSync(join(from, 'manifest.json'), join(snapshot, 'models', 'manifest.json'))
  console.log(`serving the models of ${from} (manifest version ${manifest.version})`)
}

async function waitForHttp(url, ms = 30_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Server did not start: ${url}`)
}

let failures = 0
function check(cond, message) {
  if (cond) {
    console.log(`  ok   ${message}`)
  } else {
    failures++
    console.log(`  FAIL ${message}`)
  }
}

function step(title) {
  console.log(`\n# ${title}`)
}

/** Watches a page for console errors, page errors and failed requests. */
function watchErrors(page, label, sink) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') sink.push(`[${label}] console.error: ${msg.text()}`)
  })
  page.on('pageerror', (err) => sink.push(`[${label}] pageerror: ${err.message}`))
  page.on('requestfailed', (req) => {
    const f = req.failure()?.errorText ?? ''
    // Downloads of blob: URLs and aborted image loads on navigation are not errors.
    if (/ERR_ABORTED/.test(f) && (req.url().startsWith('blob:') || req.resourceType() === 'image')) return
    sink.push(`[${label}] requestfailed: ${req.url()} ${f}`)
  })
  page.on('response', (res) => {
    if (res.status() >= 400) sink.push(`[${label}] HTTP ${res.status()}: ${res.url()}`)
  })
}

const card = (page, name) => page.locator(`[data-testid="image-card"][data-filename="${name}"]`)

/**
 * Waits for an image to be analyzed as `kind`. When the gate is unsure the
 * card asks for the image type; when the gate picked the other modality the
 * override control is used. Returns how the modality was decided.
 */
async function ensureAnalyzedAs(page, name, kind) {
  const c = card(page, name)
  await c.waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForFunction(
    (n) => {
      const el = document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)
      return el && ['done', 'needs-modality', 'error'].includes(el.getAttribute('data-status') ?? '')
    },
    name,
    { timeout: RESULT_TIMEOUT },
  )
  let status = await c.getAttribute('data-status')
  if (status === 'error') throw new Error(`${name}: ${await c.locator('[data-testid="item-error"]').innerText()}`)
  let how = 'gate'
  if (status === 'needs-modality') {
    how = 'prompt'
    await c.locator('[data-testid="needs-modality"]').waitFor()
    await c.locator(`[data-testid="choose-${kind}"]`).click()
  } else if ((await c.getAttribute('data-modality')) !== kind) {
    how = 'override'
    await c.getByRole('radio', { name: kind === 'oct' ? 'OCT scan' : 'Fundus photo' }).click()
  }
  await page.waitForFunction(
    ([n, k]) => {
      const el = document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)
      return el && el.getAttribute('data-status') === 'done' && el.getAttribute('data-modality') === k
    },
    [name, kind],
    { timeout: RESULT_TIMEOUT },
  )
  return how
}

/** A PNG file with every colour channel scaled by `factor` (below 1: a darker copy). */
function darkenedPng(path, factor) {
  const png = PNG.sync.read(readFileSync(path))
  for (let i = 0; i < png.data.length; i += 4) {
    for (let c = 0; c < 3; c++) png.data[i + c] = Math.round(png.data[i + c] * factor)
  }
  return PNG.sync.write(png)
}

/** The text of each page of a PDF (pdftotext), or null when pdftotext is not installed. */
function pdfPageTexts(path) {
  try {
    const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' })
    return text.split('\f').filter((t, i, all) => i < all.length - 1 || t.trim() !== '')
  } catch (e) {
    if (e && e.code === 'ENOENT') return null
    throw e
  }
}

/**
 * Prints the page from scroll position `y` and checks that every printed page
 * carries the running footer byline ("By Dr. Saad Islam"), and that the scroll
 * position comes back afterwards. Chromium places the fixed footer at the
 * scroll offset of the page when printing starts, so the layout scrolls to
 * the top before printing (Layout.tsx).
 */
async function checkScrolledPrint(page, label, y, file) {
  // No media emulation: page.pdf would otherwise render the emulated screen media, not print.
  await page.emulateMedia({ media: null })
  await page.evaluate((top) => window.scrollTo({ top, left: 0, behavior: 'instant' }), y)
  const from = await page.evaluate(() => window.scrollY)
  const path = join(SHOTS, file)
  await page.pdf({ path, format: 'A4', printBackground: true })
  const pages = pdfPageTexts(path)
  if (!pages) {
    console.log(`  info ${label}: pdftotext is not installed, the printed pages were not read`)
    return
  }
  const missing = pages.flatMap((t, i) => (/By Dr\. Saad Islam/.test(t) ? [] : [i + 1]))
  check(
    from > 0 && pages.length > 1 && missing.length === 0,
    `${label}: printed from scroll position ${Math.round(from)}, "By Dr. Saad Islam" is on all ${pages.length} pages${missing.length ? ` (missing on page ${missing.join(', ')})` : ''}`,
  )
  const back = await page
    .waitForFunction((top) => Math.abs(window.scrollY - top) < 2, from, { timeout: 5000 })
    .then(() => true)
    .catch(() => false)
  check(back, `${label}: the scroll position is restored after printing`)
}

/** Fraction of non-transparent, non-black pixels in a canvas and its overlay tag. */
async function canvasStats(locator) {
  return locator.evaluate((el) => {
    const ctx = el.getContext('2d')
    const { data } = ctx.getImageData(0, 0, el.width, el.height)
    let lit = 0
    let colourful = 0
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      if (r + g + b > 30) lit++
      if (Math.max(r, g, b) - Math.min(r, g, b) > 60) colourful++
    }
    const n = data.length / 4
    return { width: el.width, height: el.height, lit: lit / n, colourful: colourful / n, overlay: el.dataset.overlay ?? '' }
  })
}

/**
 * Keeps a copy of a canvas's pixels in the page under `name`, so two
 * renderings can be compared without sending the pixels to Node.
 */
async function snapshotCanvas(locator, name) {
  await locator.evaluate((el, key) => {
    const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height)
    window.__canvasSnapshots = { ...(window.__canvasSnapshots ?? {}), [key]: data }
  }, name)
}

/** Mean absolute difference per color channel (0..255) between two snapshots; Infinity when they do not match in size. */
async function snapshotDiff(page, a, b) {
  return page.evaluate(([x, y]) => {
    const s = window.__canvasSnapshots ?? {}
    const p = s[x]
    const q = s[y]
    if (!p || !q || p.length !== q.length) return Infinity
    let sum = 0
    for (let i = 0; i < p.length; i += 4) sum += Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])
    return sum / ((3 * p.length) / 4)
  }, [a, b])
}

// ---------------------------------------------------------------------------
// Sample predictions against the Python reference
// ---------------------------------------------------------------------------

const BAND_ORDER = ['low', 'possible', 'likely']
const BAND_NAME = { Low: 'low', Possible: 'possible', Likely: 'likely' }

/** Band of a calibrated probability (MODEL_INTERFACE.md: Low < screen <= Possible < high <= Likely). */
function bandOf(p, t) {
  return p >= t.high ? 'likely' : p >= t.screen ? 'possible' : 'low'
}

/** Bands the browser may show for `p`: every band between those of p - margin and p + margin. */
function bandsNear(p, t, margin) {
  const lo = BAND_ORDER.indexOf(bandOf(Math.max(0, p - margin), t))
  const hi = BAND_ORDER.indexOf(bandOf(Math.min(1, p + margin), t))
  return BAND_ORDER.slice(lo, hi + 1)
}

/**
 * Overall band of lib/results.ts and training/evaluate.py overall_band(): the
 * "abnormal" band, raised to Likely when any condition (experimental or not)
 * is Likely. A Possible condition is a borderline finding and does not raise
 * it. Without an "abnormal" task: the highest condition band.
 */
function overallBandOf(tasks, bands) {
  const diseases = tasks.filter((t) => t.key !== 'abnormal' && bands[t.key])
  if (tasks.some((t) => t.key === 'abnormal') && bands.abnormal) {
    return diseases.some((t) => bands[t.key] === 'likely') ? 'likely' : bands.abnormal
  }
  let overall = 'low'
  for (const t of diseases) {
    if (BAND_ORDER.indexOf(bands[t.key]) > BAND_ORDER.indexOf(overall)) overall = bands[t.key]
  }
  return overall
}

/** Every overall band reachable when each task takes any band within the margin. */
function overallBandsNear(tasks, choices) {
  const keys = Object.keys(choices)
  const ambiguous = keys.filter((k) => choices[k].length > 1)
  if (ambiguous.length > 12) return [...BAND_ORDER]
  const found = new Set()
  const bands = Object.fromEntries(keys.map((k) => [k, choices[k][0]]))
  const walk = (i) => {
    if (i === ambiguous.length) {
      found.add(overallBandOf(tasks, bands))
      return
    }
    for (const b of choices[ambiguous[i]]) {
      bands[ambiguous[i]] = b
      walk(i + 1)
    }
  }
  walk(0)
  return BAND_ORDER.filter((b) => found.has(b))
}

const pct = (p) => `${(p * 100).toFixed(1)}%`

/** Condition name without its last bracket ("Glaucoma (suspect)" -> "Glaucoma"): experimental names gain ", experimental" inside it. */
const baseName = (spec, key) => (spec.tasks.find((t) => t.key === key)?.name ?? key).replace(/\s*\([^)]*\)$/, '')

/** Adds a manifest sample through the /analyze sample gallery and waits for its result. */
async function addSampleThroughUi(page, file) {
  const button = page.locator(`[data-testid="sample-button"][data-sample="${file}"]`)
  if ((await button.count()) === 0 && (await page.getByTestId('sample-show-more').count()) > 0) {
    await page.getByTestId('sample-show-more').click()
  }
  await button.click()
  const name = file.split('/').pop()
  await card(page, name).waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForFunction(
    (n) => {
      const el = document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)
      return el && ['done', 'needs-modality', 'error'].includes(el.getAttribute('data-status') ?? '')
    },
    name,
    { timeout: RESULT_TIMEOUT },
  )
  return name
}

/** Background of a Low summary box (index.css --color-risk-low-bg, #eef5ef). */
const LOW_GREEN_BG = 'rgb(238, 245, 239)'

/** Title at the top of a card whose next step is more urgent than the band advice because of one finding (advice.ts ATTENTION_TITLE). */
const ATTENTION_TITLE = {
  low: 'Low overall, but one borderline finding needs attention',
  possible: 'Uncertain overall result, but one borderline finding needs attention',
  likely: 'Features suggesting an eye condition were found',
}
/** Title of each band when no finding needs more than the band advice (advice.ts OVERALL_MESSAGE). */
const BAND_TITLE = {
  low: 'No strong signs of eye disease were found',
  possible: 'Uncertain: the AI cannot tell either way',
  likely: 'Features suggesting an eye condition were found',
}
/** Time words of the band messages that would read softer than a more urgent next step. */
const BAND_SOFT = {
  low: /No strong signs/,
  possible: /An eye examination is the way to find out\.$/m,
  likely: /checked by an eye care professional soon/,
}

/**
 * The top of a card (test-only photos), on every band: when the next step is
 * more urgent than the advice of the overall band because of one finding, the
 * top never reads softer than it. It says that one finding needs attention
 * (ATTENTION_TITLE), names it (a borderline one as such) and gives the next
 * step's title (the same as the Next step section) and its time frame,
 * which the borderline note repeats; the screen reader announcement and the
 * printed card say the same. A Low card is then not green and its badge has
 * no green check; Possible and Likely keep their own colours. With the band
 * advice as the next step the band's message stays (a Low card: the routine
 * time frame in the borderline note). The overall band never changes.
 */
async function checkCardTop(page, c, name, e, spec, said) {
  const band = e.summary.band
  const label = { low: 'Low', possible: 'Possible', likely: 'Likely' }[band]
  const sum = c.locator('[data-testid="result-summary"]')
  const attention = await sum.getAttribute('data-attention')
  const title = (await c.locator('[data-testid="overall-title"]').innerText()).trim()
  const nextTitle = (await c.locator('[data-testid="next-steps"] h4').first().innerText()).trim()
  const badge = (await c.locator('[data-testid="overall-band"]').innerText()).trim()
  const bg = await sum.evaluate((el) => getComputedStyle(el).backgroundColor)
  const message = (await c.locator('[data-testid="overall-message"]').innerText()).trim()
  const border = c.locator('[data-testid="borderline-findings"]')
  const borderText = (await border.count()) ? await border.innerText() : ''
  check(badge === label, `${name}: the overall band stays ${label} ("${badge}")`)
  if (!e.next_step_urgency) {
    check(attention === '', `${name}: next step of the band advice, no attention message at the top`)
    check(title === BAND_TITLE[band], `${name}: the band message stays ("${title}")`)
    check(!/should be checked\./.test(borderText), `${name}: the borderline note never says a bare "should be checked"`)
    if (band === 'low') {
      check(
        !/should be checked/.test(borderText) || /should be checked at your next routine eye exam\./.test(borderText),
        `${name}: the borderline note gives the routine time frame of the next step`,
      )
    }
    return
  }
  check(attention === e.next_step_urgency, `${name}: the top of the card carries the next step urgency "${attention}" (expected "${e.next_step_urgency}")`)
  check(title === ATTENTION_TITLE[band], `${name}: the top says one finding needs attention ("${title}")`)
  check(!BAND_SOFT[band].test(message), `${name}: the top never keeps the softer ${label} wording above a more urgent next step ("${message}")`)
  if (band === 'low') {
    check(bg !== LOW_GREEN_BG, `${name}: the summary box is not the reassuring green (${bg})`)
    check((await c.locator('[data-testid="overall-band"] svg').count()) === 0, `${name}: the Low badge has no green check`)
  } else {
    check(bg !== LOW_GREEN_BG && (await c.locator('[data-testid="overall-band"] svg').count()) === 1, `${name}: the ${label} card keeps its own colours and badge icon (${bg})`)
  }
  const key = await c.locator('[data-testid="overall-attention"]').getAttribute('data-key')
  const finding = (await c.locator('[data-testid="attention-finding"]').innerText()).trim()
  const task = spec.tasks.find((t) => t.key === key)
  const borderline = (e.summary.borderline ?? []).includes(key)
  check(borderline || e.tasks[key]?.band === 'likely', `${name}: the finding named at the top (${key}) is a flagged condition`)
  check(
    finding.startsWith(baseName(spec, key)) && (borderline ? /\(Possible, borderline finding\)$/ : /\(Likely\)$/).test(finding),
    `${name}: the top names the finding with its band ("${finding}")`,
  )
  check(!task?.experimental || /experimental/.test(finding), `${name}: an experimental finding keeps its label at the top`)
  check(!borderline || /Borderline means uncertain/.test(message), `${name}: the top says that a borderline finding is uncertain`)
  const stepShown = (await c.locator('[data-testid="attention-next-step"]').innerText()).trim()
  check(stepShown === nextTitle, `${name}: the top gives the next step "${nextTitle}" (shows "${stepShown}")`)
  const when = /have it checked ([^.]+)\./.exec(message)?.[1] ?? ''
  check(when !== '', `${name}: the top gives the time frame ("${when}")`)
  check(!/should be checked\./.test(borderText) && (!/should be checked/.test(borderText) || borderText.includes(`should be checked ${when}.`)), `${name}: the borderline note gives the same time frame`)
  if (borderline) check(borderText.includes(`checked ${when}`), `${name}: the borderline note asks for the check in the same time frame`)
  check(!/Mention (it|them) at your eye exam/.test(borderText), `${name}: the borderline note never sends a finding to a later eye exam than the next step`)
  const step = c.locator('[data-testid="next-steps"]')
  check((await step.getAttribute('data-urgency')) === attention, `${name}: top and next step have the same urgency`)
  // Screen reader: the same message.
  check(
    said.includes(`overall result ${label}, `) && said.includes(`finding needs attention: ${finding}`) && said.includes(`next step: ${nextTitle}`) && said.includes(when),
    `${name}: the screen reader announcement says the same ("${said}")`,
  )
  // Print: the top of the printed card says the same.
  await page.emulateMedia({ media: 'print' })
  const printed = (await c.locator('[data-testid="overall-attention"]').isVisible()) && (await c.locator('[data-testid="overall-title"]').isVisible())
  const printedText = printed ? await sum.innerText() : ''
  await page.emulateMedia({ media: null })
  check(printed && printedText.includes(finding) && printedText.includes(nextTitle) && printedText.includes(when), `${name}: the printed card carries the same message at the top`)
}

/**
 * Loads every manifest sample through the UI and compares with
 * tests/fixtures/sample-expectations.json (training/make_sample_expectations.py):
 * detected image type, the band of each condition, the overall band and the
 * "Any abnormality" band, then the probabilities of the JSON report.
 */
async function checkSamplePredictions(page, manifest) {
  if (manifest.stub === true) {
    console.log('  SKIPPED: the served manifest is a stub (random demo models)')
    return
  }
  // Trained models: missing or outdated expectations mean the comparison was forgotten, so they fail.
  const stale = (why) => {
    const msg = `${why} (run training/make_sample_expectations.py WEB_DIR; E2E_ALLOW_STALE=1 skips this check)`
    if (ALLOW_STALE) console.log(`  SKIPPED: ${msg}`)
    else check(false, msg)
  }
  if (!existsSync(EXPECTATIONS)) {
    stale(`${EXPECTATIONS} does not exist`)
    return
  }
  const exp = JSON.parse(readFileSync(EXPECTATIONS, 'utf8'))
  if (exp.manifest_version !== manifest.version) {
    stale(`sample expectations are for manifest version ${exp.manifest_version}, the served manifest is ${manifest.version}`)
    return
  }
  const served = { gate: manifest.gate?.file, fundus: manifest.models?.fundus?.file, oct: manifest.models?.oct?.file }
  const otherFiles = Object.entries(served).filter(([k, f]) => exp.model_files?.[k] !== f)
  if (otherFiles.length > 0) {
    stale(
      `sample expectations were made with other model files (${otherFiles
        .map(([k, f]) => `${k}: ${exp.model_files?.[k] ?? 'none'}, served ${f}`)
        .join('; ')})`,
    )
    return
  }
  const margin = Number.isFinite(exp.band_margin) ? exp.band_margin : 0.01
  const samples = manifest.samples ?? []
  check(samples.length > 0 && samples.every((s) => exp.samples?.[s.file]), `expectations cover all ${samples.length} manifest samples`)
  console.log(`  info ${EXPECTATIONS}; band margin ${margin}`)

  const names = []
  for (const s of samples) {
    if (!exp.samples?.[s.file]) continue
    names.push([s, await addSampleThroughUi(page, s.file), exp.samples[s.file]])
  }
  // Test-only photos (tests/fixtures/extra-samples.json) with a borderline finding, or a finding that needs
  // care sooner than the band advice, which no gallery sample has: uploaded the way a reader would.
  const extras = Object.entries(exp.extra_samples ?? {})
  check(extras.length > 0, `expectations include ${extras.length} test-only photo(s) with a borderline finding or a finding more urgent than the band advice`)
  const sameDay = (e) => e.next_step_urgency === 'urgent' || e.next_step_urgency === 'emergency'
  for (const b of ['low', 'possible', 'likely']) {
    check(
      extras.some(([, e]) => e.summary.band === b && sameDay(e)),
      `a test-only photo with a ${b} overall result has a finding that needs a doctor the same or the next day (or sooner)`,
    )
  }
  /** What the screen reader was told when each test-only photo finished (the status region). */
  const announced = new Map()
  for (const [file, e] of extras) {
    await page.setInputFiles('[data-testid="file-input"]', join(root, file))
    const name = file.split('/').pop()
    await ensureAnalyzedAs(page, name, e.modality)
    const said = await page
      .waitForFunction((n) => {
        const t = document.querySelector('[data-testid="status"]')?.textContent ?? ''
        return t.startsWith(`Analysis complete for "${n}"`) ? t : false
      }, name, { timeout: 10_000 })
      .then((h) => h.jsonValue(), () => '')
    announced.set(name, said)
    names.push([{ file }, name, e])
  }

  for (const [, name, e] of names) {
    const c = card(page, name)
    const status = await c.getAttribute('data-status')
    if (status !== 'done') {
      check(false, `${name}: analyzed (status ${status})`)
      continue
    }
    // Image type check (gate).
    const top = await c.getAttribute('data-gate-top')
    const probs = e.gate.probabilities ?? { [e.gate.label]: e.gate.confidence }
    const tops = Object.keys(probs).filter((l) => probs[l] >= e.gate.confidence - margin)
    check(tops.includes(top), `${name}: detected image type "${top}" (Python: ${e.gate.label}, ${pct(e.gate.confidence)})`)
    const sureEdge = Math.abs(e.gate.confidence - e.gate.min_confidence) < margin
    const modalities = new Set([e.modality])
    if (sureEdge) modalities.add(e.sample_modality).add(e.gate.label)
    const modality = await c.getAttribute('data-modality')
    check(modalities.has(modality), `${name}: analyzed as ${modality} (Python: ${e.modality}, decided by ${e.modality_source})`)
    if (modality !== e.modality) {
      console.log(`  info ${name}: gate confidence is at the threshold; condition checks skipped for the other model`)
      continue
    }
    // Conditions and summary.
    const spec = manifest.models[modality]
    const choices = {}
    const ui = Object.fromEntries(
      await c
        .locator('[data-testid="condition-row"]')
        .evaluateAll((els) => els.map((el) => [el.getAttribute('data-key'), el.getAttribute('data-band')])),
    )
    const flaggedWrong = []
    const lowWrong = []
    let flaggedN = 0
    let lowN = 0
    for (const t of spec.tasks) {
      const te = e.tasks[t.key]
      if (!te) {
        check(false, `${name}: expectations have the task ${t.key}`)
        continue
      }
      const near = bandsNear(te.p, t.thresholds, margin)
      choices[t.key] = near
      if (bandOf(te.p, t.thresholds) !== te.band) {
        check(false, `${name}: ${t.key} expected band ${te.band} agrees with p ${te.p} and the served thresholds`)
      }
      if (t.key === 'abnormal') continue
      const shown = ui[t.key] ?? null
      if (te.band === 'low') {
        lowN++
        if (shown !== null && !near.includes(shown)) lowWrong.push(`${t.key} ${pct(te.p)} shown ${shown}`)
      } else {
        flaggedN++
        if (shown === null || !near.includes(shown)) flaggedWrong.push(`${t.key} ${pct(te.p)} ${te.band}, shown ${shown ?? 'missing'}`)
      }
    }
    const expectedBands = Object.fromEntries(Object.entries(e.tasks).map(([k, v]) => [k, v.band]))
    if (overallBandOf(spec.tasks, expectedBands) !== e.summary.band) {
      check(false, `${name}: expected overall band ${e.summary.band} follows the rules of lib/results.ts`)
    }
    check(flaggedWrong.length === 0, `${name}: ${flaggedN} condition(s) expected Possible or Likely shown with that band${flaggedWrong.length ? `: ${flaggedWrong.join('; ')}` : ''}`)
    check(lowWrong.length === 0, `${name}: ${lowN} condition(s) expected Low not shown as Possible or Likely${lowWrong.length ? `: ${lowWrong.join('; ')}` : ''}`)

    const overall = await c.locator('[data-testid="result-summary"]').getAttribute('data-band')
    const overallOk = overallBandsNear(spec.tasks, choices)
    check(overallOk.includes(e.summary.band), `${name}: expected overall band ${e.summary.band} is reachable within the band margin`)
    check(overallOk.includes(overall), `${name}: overall band ${overall} (Python: ${e.summary.band}${overallOk.length > 1 ? `, accepted ${overallOk.join('/')}` : ''})`)
    if (overallOk.length === 1) check(overall === e.summary.band, `${name}: overall band equals the Python overall band ${e.summary.band}`)
    // Borderline findings (Possible conditions) never raise the overall band; on a Low card they are named in the summary.
    const possibleRows = Object.entries(ui)
      .filter(([, b]) => b === 'possible')
      .map(([k]) => k)
    const borderBox = c.locator('[data-testid="borderline-findings"]')
    if (overall === 'low') {
      if (possibleRows.length === 0) {
        check((await borderBox.count()) === 0, `${name}: Low result without Possible conditions has no borderline note`)
      } else {
        const named = (await borderBox.count()) ? await borderBox.locator('[data-testid="borderline-names"]').innerText() : ''
        const missing = possibleRows.filter((k) => !named.includes(baseName(spec, k)))
        check(missing.length === 0, `${name}: Low result names its ${possibleRows.length} borderline finding(s)${missing.length ? `, missing ${missing.join(', ')}` : ''}`)
      }
    } else if (possibleRows.length > 0) {
      check((await borderBox.count()) === 1, `${name}: ${overall} result lists its ${possibleRows.length} borderline finding(s)`)
      const named = (await borderBox.count()) ? await borderBox.locator('[data-testid="borderline-names"]').innerText() : ''
      const missing = possibleRows.filter((k) => !named.includes(baseName(spec, k)))
      check(missing.length === 0, `${name}: ${overall} result names its borderline finding(s)${missing.length ? `, missing ${missing.join(', ')}` : ''}`)
    }
    // On a Low result each borderline finding comes with its own test numbers (overall.borderline_by_condition), never the pooled ones.
    if (overall === 'low' && possibleRows.length > 0 && (await borderBox.count())) {
      const body = await borderBox.innerText()
      const byCond = spec.overall?.borderline_by_condition ?? {}
      for (const k of possibleRows) {
        const b = byCond[k]
        if (!b) continue
        const own = `${b.condition.low_with_borderline.toLocaleString('en-US')} of ${b.condition.n.toLocaleString('en-US')}`
        check(body.includes(own), `${name}: borderline ${k} quotes its own test numbers (${own})`)
      }
      const pooled = spec.overall?.no_condition?.low_with_borderline
      check(!(pooled && body.includes(`${pooled.toLocaleString('en-US')} of`)), `${name}: the borderline note does not quote the pooled share of all conditions`)
      const signs = c.locator('[data-testid="warning-signs"]')
      if (await signs.count()) check(/Warning signs of the borderline finding/.test(await signs.innerText()), `${name}: warning signs are those of the borderline finding(s)`)
    }
    // A Likely condition that raised the overall band is named, and the summary score says "on its own".
    const disagreement = c.locator('[data-testid="summary-disagreement"]')
    const raisedBy = e.summary.raised_by ?? []
    const unambiguous = overallOk.length === 1 && choices.abnormal?.length === 1 && raisedBy.every((k) => choices[k]?.length === 1)
    if (e.summary.raised_by_condition && unambiguous) {
      const said = (await disagreement.count()) ? await disagreement.innerText() : ''
      const missing = raisedBy.filter((k) => !said.includes(baseName(spec, k)))
      check(said !== '' && missing.length === 0, `${name}: says which Likely condition raised the overall result (${raisedBy.join(', ')})${missing.length ? `, missing ${missing.join(', ')}` : ''}`)
      check(/on its own/.test(await c.locator('[data-testid="abnormal-score"]').innerText()), `${name}: the summary score is labeled "on its own"`)
    } else if (!e.summary.raised_by_condition && unambiguous && e.tasks.abnormal) {
      check((await disagreement.count()) === 0, `${name}: no "raised by" sentence when no condition raised the overall result`)
    }
    // Test-only photos: the next step keeps the borderline finding's own urgency (or the routine Low advice).
    if (e.next_step_urgency !== undefined && overall === e.summary.band && (e.summary.borderline ?? []).every((k) => choices[k]?.length === 1)) {
      const urgency = await c.locator('[data-testid="next-steps"]').getAttribute('data-urgency')
      check(urgency === (e.next_step_urgency ?? ''), `${name}: next step urgency "${urgency}" (expected "${e.next_step_urgency ?? ''}")`)
    }
    // Test-only photos: the top of a card never reads softer than its next step (advice.ts overallMessageFor),
    // on every band, on screen, for the screen reader and in print.
    if (
      e.next_step_urgency !== undefined &&
      overall === e.summary.band &&
      overallOk.length === 1 &&
      Object.entries(e.tasks).every(([k, t]) => k === 'abnormal' || t.band === 'low' || choices[k]?.length === 1)
    ) {
      await checkCardTop(page, c, name, e, spec, announced.get(name) ?? '')
    } else if (e.next_step_urgency !== undefined) {
      console.log(`  info ${name}: a flagged probability is within the band margin of a cut-off; the top of the card is not checked`)
    }
    const expectBorder = e.summary.borderline ?? []
    if (overall === e.summary.band && expectBorder.length > 0 && expectBorder.every((k) => choices[k]?.length === 1)) {
      const named = (await borderBox.count()) ? await borderBox.locator('[data-testid="borderline-names"]').innerText() : ''
      const missing = expectBorder.filter((k) => !named.includes(baseName(spec, k)))
      check(missing.length === 0, `${name}: borderline findings as in Python (${expectBorder.join(', ')})${missing.length ? `, missing ${missing.join(', ')}` : ''}`)
    }
    check(await c.locator('[data-testid="children-note"]').isVisible(), `${name}: the "not for children" line is shown`)
    if (e.tasks.abnormal) {
      const text = (await c.locator('[data-testid="abnormal-score"]').count()) ? await c.locator('[data-testid="abnormal-score"]').innerText() : ''
      const m = /\((Low|Possible|Likely)\b/.exec(text)
      const shown = m ? BAND_NAME[m[1]] : null
      const ok = choices.abnormal
      check(shown !== null && ok.includes(shown), `${name}: "Any abnormality" band ${shown} (Python: ${e.tasks.abnormal.band}, ${pct(e.tasks.abnormal.p)})`)
      if (!e.summary.raised_by_condition && overallOk.length === 1 && ok.length === 1) {
        check(overall === shown, `${name}: the overall band equals the "Any abnormality" band (no condition raised it)`)
      }
    }
    // The DR severity grade only next to a flagged DR estimate; an experimental summary score carries its badge and reason.
    if (ui.dr !== undefined) {
      const gradeShown = (await c.locator('[data-testid="dr-grade"]').count()) === 1
      check(gradeShown === (ui.dr !== 'low'), `${name}: DR severity grade ${ui.dr === 'low' ? 'hidden next to a Low' : 'shown with a flagged'} diabetic retinopathy estimate`)
    }
    const abnSpec = spec.tasks.find((t) => t.key === 'abnormal')
    if (abnSpec) {
      const tagged = (await c.locator('[data-testid="abnormal-experimental"]').count()) === 1
      check(tagged === !!abnSpec.experimental, `${name}: the summary score is ${abnSpec.experimental ? '' : 'not '}labeled experimental, as in the manifest`)
    }
  }

  /** Manifest entry of a task, for its thresholds. */
  const taskSpec = (kind, key) => manifest.models[kind].tasks.find((t) => t.key === key)
  // Exact numbers: the JSON report carries probabilities to 4 decimals.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-json').click()])
  const path = join(SHOTS, 'e2e-sample-results.json')
  await download.saveAs(path)
  const report = JSON.parse(readFileSync(path, 'utf8'))
  for (const [, name, e] of names) {
    const img = report.images.find((i) => i.file_name === name)
    if (!img) {
      check(false, `${name}: in the JSON report`)
      continue
    }
    if (img.modality !== e.modality) continue // gate at its threshold, see above
    let maxDiff = 0
    let worst = ''
    const diff = (what, a, b) => {
      const d = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) : Infinity
      if (d > maxDiff) {
        maxDiff = d
        worst = `${what} browser ${a} python ${b}`
      }
    }
    for (const [label, p] of Object.entries(e.gate.probabilities ?? {})) diff(`gate ${label}`, img.image_type_check?.probabilities?.[label], p)
    for (const [key, te] of Object.entries(e.tasks)) {
      const got = key === 'abnormal' ? img.overall?.probability : img.conditions.find((x) => x.key === key)?.probability
      diff(key, got, te.p)
    }
    if (e.dr_grade && img.dr_severity) e.dr_grade.probabilities.forEach((p, i) => diff(`DR grade ${i}`, img.dr_severity.probabilities[i], p))
    check(maxDiff <= margin, `${name}: report probabilities within ${margin} of Python (largest difference ${maxDiff.toExponential(1)}${worst && maxDiff > 0.0005 ? `, ${worst}` : ''})`)
    // The report's next step is the card's: never softer (test-only photos with a known next step).
    if (e.next_step_urgency !== undefined && img.overall_band === e.summary.band && (e.summary.borderline ?? []).every((k) => bandsNear(e.tasks[k].p, taskSpec(e.modality, k).thresholds, margin).length === 1)) {
      const c = card(page, name)
      const cardTitle = (await c.locator('[data-testid="next-steps"] h4').first().innerText()).trim()
      const cardUrgency = (await c.locator('[data-testid="next-steps"]').getAttribute('data-urgency')) || null
      const ns = img.next_step ?? {}
      check(
        ns.level === (e.next_step_urgency ?? 'routine') && ns.title === cardTitle && (cardUrgency ? ns.condition !== null && ns.level === cardUrgency : ns.condition === null),
        `${name}: report next step ${JSON.stringify(ns)} matches the card ("${cardTitle}", ${cardUrgency ?? 'routine'})`,
      )
      check(img.overall_result?.message === (await c.locator('[data-testid="overall-title"]').innerText()).trim(), `${name}: report message is the card's ("${img.overall_result?.message}")`)
    }
  }
  await page.getByTestId('clear-all').click()
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (BASE_URL && MODELS_OVERRIDE) throw new Error('E2E_MODELS_DIR cannot be used with E2E_BASE_URL (the models are those of the server)')
  mkdirSync(SHOTS, { recursive: true })
  let snapshot = null
  let server = null
  let serverLog = ''
  let base
  let manifest
  if (BASE_URL) {
    base = BASE_URL
    // The manifest the page is served, from the server under test.
    const res = await fetch(`${base}/models/manifest.json`, { cache: 'no-store' })
    if (!res.ok) throw new Error(`${base}/models/manifest.json: HTTP ${res.status}`)
    manifest = await res.json()
  } else {
    if (!existsSync(join(root, 'dist', 'index.html'))) {
      console.log('dist/ is missing: building first')
      execSync('npm run build', { cwd: root, stdio: 'inherit' })
    }
    snapshot = await snapshotDist()
    if (MODELS_OVERRIDE) installModels(MODELS_OVERRIDE, snapshot)
    // The manifest the page is served, not the one in public/.
    manifest = JSON.parse(readFileSync(join(snapshot, 'models', 'manifest.json'), 'utf8'))
  }
  const stub = manifest.stub === true
  const fundusDiseases = manifest.models.fundus.tasks.filter((t) => t.key !== 'abnormal').length
  const octDiseases = manifest.models.oct.tasks.filter((t) => t.key !== 'abnormal').length
  console.log(`served manifest version ${manifest.version}, stub ${stub}`)
  if (!BASE_URL) {
    const port = await freePort()
    base = `http://127.0.0.1:${port}`
    const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
    // --bypass-lock: another `vite preview` of this project (for example a
    // developer's) must not stop the test, which uses its own port and dist copy.
    const args = ['preview', '--outDir', snapshot, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock']
    server = spawn(process.execPath, [viteBin, ...args], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    server.stdout.on('data', (d) => (serverLog += d))
    server.stderr.on('data', (d) => (serverLog += d))
  }

  const { chromium } = loadPlaywright()
  let browser
  const errors = []
  try {
    await waitForHttp(`${base}/`)
    console.log(BASE_URL ? `testing the server at ${base}` : `vite preview on ${base}`)
    browser = await chromium.launch({ args: CHROMIUM_ARGS })

    if (SAMPLES_ONLY) {
      step('Sample predictions match the Python reference (sample-expectations.json)')
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true })
      const sp = await ctx.newPage()
      watchErrors(sp, 'samples', errors)
      await sp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
      await checkSamplePredictions(sp, manifest)
      await ctx.close()
    } else {
      // ----------------------------------------------------------------- desktop
      step('Desktop 1440x900: upload an OCT scan and a fundus photo')
      const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true })
      const page = await desktop.newPage()
      watchErrors(page, 'desktop', errors)
      await page.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
      check(await page.evaluate(() => crossOriginIsolated === true), 'crossOriginIsolated is true')
      check((await page.locator('[data-testid="drop-zone"]').count()) === 1, 'drop zone is shown')
      check((await page.locator('[data-testid="sample-button"]').count()) > 0, 'sample gallery is shown')
      check(/By Dr\. Saad Islam/.test(await page.locator('body').innerText()), 'byline "By Dr. Saad Islam" is visible')
      const stubBanner = /Demo models: predictions are random/.test(await page.locator('body').innerText())
      check(stubBanner === stub, stub ? 'demo models banner is shown (stub manifest)' : 'no demo models banner (trained models)')
      await page.screenshot({ path: join(SHOTS, 'analyze-empty-desktop.png'), fullPage: true })

      await page.setInputFiles('[data-testid="file-input"]', [OCT_FILE, FUNDUS_FILE])
      await card(page, 'oct_kermany_test250_DME.jpg').waitFor({ timeout: 30_000 })
      check((await page.locator('[data-testid="image-card"]').count()) === 2, 'two image cards appear')

      // Model download progress should be visible at some point during the first run.
      const sawDownload = await page
        .locator('[data-testid="model-download"]')
        .waitFor({ state: 'visible', timeout: 20_000 })
        .then(() => true)
        .catch(() => false)
      check(sawDownload, 'model download progress panel is shown on the first run')
      if (sawDownload) await page.screenshot({ path: join(SHOTS, 'analyze-downloading-desktop.png') })

      const octHow = await ensureAnalyzedAs(page, 'oct_kermany_test250_DME.jpg', 'oct')
      const fundusHow = await ensureAnalyzedAs(page, 'fundus_idrid_test39_grade2.jpg', 'fundus')
      console.log(`  info OCT modality decided by: ${octHow}; fundus modality decided by: ${fundusHow}`)
      check(true, 'both results are done with the right modality (gate or override flow)')

      const octCard = card(page, 'oct_kermany_test250_DME.jpg')
      const fundusCard = card(page, 'fundus_idrid_test39_grade2.jpg')
      check((await octCard.getAttribute('data-modality')) === 'oct', 'OCT image analyzed with the OCT model')
      check((await fundusCard.getAttribute('data-modality')) === 'fundus', 'fundus image analyzed with the fundus model')

      for (const [c, n, label] of [
        [octCard, octDiseases, 'OCT'],
        [fundusCard, fundusDiseases, 'fundus'],
      ]) {
        check((await c.locator('[data-testid="result-summary"]').count()) === 1, `${label}: summary driven by "abnormal" is shown`)
        check((await c.locator('[data-testid="abnormal-p"]').count()) === 1, `${label}: any-abnormality score is shown`)
        const overallBand = await c.locator('[data-testid="result-summary"]').getAttribute('data-band')
        const overallBadge = (await c.locator('[data-testid="overall-band"]').innerText()).trim().toLowerCase()
        check(overallBadge === overallBand, `${label}: the overall badge shows the overall band (${overallBadge})`)
        check(await c.locator('[data-testid="children-note"]').isVisible(), `${label}: the "not for children" line is shown`)
        const rows = await c.locator('[data-testid="condition-row"]').count()
        check(rows === n, `${label}: condition list has ${n} rows (got ${rows})`)
        const ps = await c.locator('[data-testid="condition-p"]').allInnerTexts()
        const bands = await c.locator('[data-testid="condition-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-band')))
        const rank = { low: 0, possible: 1, likely: 2 }
        // "<0.1%" lies below 0.1 and ">99%" above 99: halfway to 0 and 100 orders them correctly.
        const percent = (s) => {
          const v = parseFloat(s.replace(/^[<>]/, ''))
          return s.startsWith('<') ? v / 2 : s.startsWith('>') ? (v + 100) / 2 : v
        }
        const keys = ps.map((s, i) => [rank[bands[i]] ?? -1, percent(s.trim())])
        check(
          keys.every(([b, v], i) => i === 0 || b < keys[i - 1][0] || (b === keys[i - 1][0] && v <= keys[i - 1][1])),
          `${label}: conditions are sorted by band, then probability`,
        )
        const cardText = await c.innerText()
        check(!/\bNaN\b|\bundefined\b/.test(cardText), `${label}: no "NaN" or "undefined" on the card`)
        if (stub) {
          // "Test " is hidden below the sm breakpoint, so match "AUC: pending".
          check(/AUC: pending/.test(cardText), `${label}: null metrics show "pending"`)
        } else {
          const kind = label === 'OCT' ? 'oct' : 'fundus'
          const rowsInfo = await c
            .locator('[data-testid="condition-row"]')
            .evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-key'), text: e.innerText })))
          const wrong = rowsInfo
            .filter((r) => {
              const auc = manifest.models[kind].tasks.find((t) => t.key === r.key)?.metrics?.auc
              return typeof auc === 'number' && /AUC: pending/.test(r.text)
            })
            .map((r) => r.key)
          check(wrong.length === 0, `${label}: conditions with a test AUC do not show "pending"${wrong.length ? ` (${wrong.join(', ')})` : ''}`)
        }
        check((await c.locator('[data-testid="next-steps"]').count()) === 1, `${label}: next steps with emergency note are shown`)
        check(
          /Demo models, predictions are random/.test(cardText) === stub,
          stub ? `${label}: inline stub note is shown` : `${label}: no demo models note (trained models)`,
        )
        check(/Processed on your device/.test(await c.locator('[data-testid="timing"]').innerText()), `${label}: timing and on-device note`)
        const stats = await canvasStats(c.locator('[data-testid="heatmap-canvas"]'))
        check(stats.width > 0 && stats.lit > 0.05, `${label}: heatmap canvas has image pixels (${(stats.lit * 100).toFixed(0)}% lit)`)
        check(stats.overlay !== '' && stats.colourful > 0.01, `${label}: heatmap overlay is drawn (${stats.overlay})`)
      }
      check((await octCard.locator('[data-testid="dr-grade"]').count()) === 0, 'OCT result has no DR severity block')
      const grade = fundusCard.locator('[data-testid="dr-grade"]')
      check((await grade.count()) === 1, 'fundus result has the DR severity block')
      check((await grade.locator('li').count()) === manifest.models.fundus.grade.labels.length, 'DR severity shows all grades')
      check(
        (await fundusCard.locator('[data-testid="condition-row"][data-key="dr"] [data-testid="dr-grade"]').count()) === 1,
        'DR severity sits under the diabetic retinopathy row',
      )

      step('Heatmap controls')
      const canvas = fundusCard.locator('[data-testid="heatmap-canvas"]')
      const before = await canvasStats(canvas)
      const select = fundusCard.locator('[data-testid="heatmap-select"]')
      const options = await select.locator('option').evaluateAll((els) => els.map((e) => e.value))
      const other = options.find((v) => v !== before.overlay)
      await select.selectOption(other)
      await page.waitForTimeout(100)
      const after = await canvasStats(canvas)
      check(after.overlay === other, `heatmap selector switches the overlay (${before.overlay} -> ${other})`)
      // Compare pixels with the "Image only" rendering: a color fundus photo is
      // already colorful, so counting colorful pixels says nothing here.
      await snapshotCanvas(canvas, 'overlay60')
      await fundusCard.getByLabel('Heatmap opacity').fill('0')
      await page.waitForTimeout(100)
      await snapshotCanvas(canvas, 'opacity0')
      await fundusCard.getByLabel('Heatmap opacity').fill('60')
      await page.waitForTimeout(100)
      await fundusCard.getByRole('radio', { name: 'Image only' }).click()
      await page.waitForTimeout(100)
      await snapshotCanvas(canvas, 'imageOnly')
      const diff0 = await snapshotDiff(page, 'opacity0', 'imageOnly')
      const diff60 = await snapshotDiff(page, 'overlay60', 'imageOnly')
      check(diff0 < 1, `opacity slider at 0% shows the image without the heatmap (mean difference from "Image only" ${diff0.toFixed(2)})`)
      check(diff60 > 3, `the heatmap at 60% opacity clearly changes the image (mean difference from "Image only" ${diff60.toFixed(1)})`)
      await fundusCard.getByRole('radio', { name: 'Heatmap' }).click()
      await fundusCard.getByRole('radio', { name: 'Original' }).click()
      check(await fundusCard.locator('img[alt^="Original upload"]').isVisible(), 'view toggle shows the original upload')
      const pressedKeys = () =>
        fundusCard
          .locator('[data-testid="condition-row"]:has([data-testid="show-heatmap"][aria-pressed="true"])')
          .evaluateAll((els) => els.map((e) => e.getAttribute('data-key')))
      check((await pressedKeys()).length === 0, 'no "Show heatmap" button is pressed in the original view')
      await fundusCard.getByRole('radio', { name: 'Image only' }).click()
      check((await pressedKeys()).length === 0, 'no "Show heatmap" button is pressed in the image only view')
      await fundusCard.getByRole('radio', { name: 'Heatmap' }).click()
      check(await canvas.isVisible(), 'view toggle returns to the heatmap')
      const drawn = (await canvasStats(canvas)).overlay
      const pressedNow = await pressedKeys()
      check(pressedNow.length <= 1 && pressedNow.every((k) => k === drawn), `only the drawn heatmap's button is pressed (${pressedNow.join(', ')})`)
      const current = (await canvasStats(canvas)).overlay
      const row2 = fundusCard.locator(`[data-testid="condition-row"]:not([data-key="${current}"])`).first()
      const key2 = await row2.getAttribute('data-key')
      await row2.getByRole('button', { name: /^Show heatmap/ }).click()
      await page.waitForTimeout(100)
      check((await canvasStats(canvas)).overlay === key2, '"Show heatmap" on a condition row selects its heatmap')
      check(JSON.stringify(await pressedKeys()) === JSON.stringify([key2]), '"Show heatmap" leaves only that row pressed')
      await fundusCard.getByRole('radio', { name: 'Image only' }).click()
      await row2.getByRole('button', { name: /^Show heatmap/ }).click()
      await page.waitForTimeout(100)
      check(
        (await canvasStats(canvas)).overlay === key2 && JSON.stringify(await pressedKeys()) === JSON.stringify([key2]),
        '"Show heatmap" in the image only view brings the heatmap back and presses its button',
      )

      step('Modality override (Auto / Fundus photo / OCT scan)')
      await octCard.getByRole('radio', { name: 'Fundus photo' }).click()
      await page.waitForFunction(
        () => document.querySelector('[data-testid="image-card"][data-filename="oct_kermany_test250_DME.jpg"]')?.getAttribute('data-modality') === 'fundus',
        null,
        { timeout: RESULT_TIMEOUT },
      )
      check(true, 'forcing "Fundus photo" re-analyzes the OCT image with the fundus model')
      check(/You chose to analyze this image as|You chose a retinal fundus photo/.test(await octCard.innerText()), 'a caveat explains the user override')
      await octCard.getByRole('radio', { name: 'OCT scan' }).click()
      await page.waitForFunction(
        () => document.querySelector('[data-testid="image-card"][data-filename="oct_kermany_test250_DME.jpg"]')?.getAttribute('data-modality') === 'oct',
        null,
        { timeout: RESULT_TIMEOUT },
      )
      check(true, 'switching back to "OCT scan" restores the OCT analysis')

      step('Rejected files and paste')
      await page.setInputFiles('[data-testid="file-input"]', [
        { name: 'scan.tif', mimeType: 'image/tiff', buffer: Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 0, 0]) },
      ])
      const rej = page.locator('[data-testid="rejected-files"]')
      await rej.waitFor({ timeout: 10_000 })
      check(/TIFF files cannot be read/.test(await rej.innerText()), 'TIFF upload is rejected with an export-as-JPG/PNG message')
      check((await page.locator('[data-testid="image-card"]').count()) === 2, 'rejected file does not create a card')

      await page.evaluate(async () => {
        const blob = await (await fetch('/samples/oct_kermany_test500_DRUSEN.jpg')).blob()
        const dt = new DataTransfer()
        dt.items.add(new File([blob], 'image.png', { type: 'image/jpeg' }))
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      })
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="image-card"]').length === 3, null, { timeout: 10_000 })
      const pasted = page.locator('[data-testid="image-card"]').nth(2)
      check(/^Pasted image/.test((await pasted.getAttribute('data-filename')) ?? ''), 'pasting an image adds it as "Pasted image ..."')
      await page.waitForFunction(
        () => ['done', 'needs-modality'].includes(document.querySelectorAll('[data-testid="image-card"]')[2]?.getAttribute('data-status') ?? ''),
        null,
        { timeout: RESULT_TIMEOUT },
      )
      await pasted.getByTestId('remove-image').first().click()
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="image-card"]').length === 2, null, { timeout: 10_000 })
      check(true, 'removing an image removes its card')
      const announced = await page.locator('[data-testid="status"]').innerText()
      check(/Removed/.test(announced), `status live region announces changes ("${announced}")`)

      step('Browser decoding: transparent PNG sent as application/octet-stream')
      // Uniform gray 180 everywhere; the left half is fully transparent. The
      // contract ignores alpha (PIL convert('RGB')), so the OCT canvas the model
      // sees must be uniformly gray, not half black (canvas 2D premultiplies).
      const tpng = new PNG({ width: 64, height: 64 })
      for (let i = 0; i < 64 * 64; i++) tpng.data.set([180, 180, 180, i % 64 < 32 ? 0 : 255], i * 4)
      const tname = 'transparent-half'
      await page.setInputFiles('[data-testid="file-input"]', [
        { name: tname, mimeType: 'application/octet-stream', buffer: PNG.sync.write(tpng) },
      ])
      await ensureAnalyzedAs(page, tname, 'oct')
      check(true, 'a PNG reported as application/octet-stream is accepted and analyzed')
      const tcard = card(page, tname)
      await tcard.getByLabel('Heatmap opacity').fill('0')
      await page.waitForTimeout(100)
      const tstats = await canvasStats(tcard.locator('[data-testid="heatmap-canvas"]'))
      check(tstats.lit > 0.97, `transparent pixels keep their RGB (${(tstats.lit * 100).toFixed(0)}% of the model canvas is gray, not black)`)
      check((await tcard.getByTestId('transparency-note').count()) === 0, 'no transparency warning when the raw pixels could be read')
      await tcard.getByTestId('remove-image').first().click()
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="image-card"]').length === 2, null, { timeout: 10_000 })

      step('Report: JSON download and print layout')
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-json').click()])
      const jsonPath = join(SHOTS, 'e2e-results.json')
      await download.saveAs(jsonPath)
      const report = JSON.parse(readFileSync(jsonPath, 'utf8'))
      check(report.author === 'By Dr. Saad Islam', 'JSON report carries "By Dr. Saad Islam"')
      check(
        report.models?.manifest_version === manifest.version && report.models?.demo_models === stub,
        `JSON report names the served models (version ${report.models?.manifest_version}, demo ${report.models?.demo_models})`,
      )
      check(report.images.length === 2, `JSON report has 2 images (got ${report.images.length})`)
      check(report.images.some((i) => i.modality === 'fundus' && i.dr_severity), 'JSON report includes the DR severity distribution')
      check(/not validated for children/.test(report.children ?? ''), 'JSON report says the models are not for children')
      check(
        report.images.every(
          (i) => i.overall_result?.rule === 'abnormal band, raised to likely when any condition is likely' && i.overall_result?.band === i.overall_band,
        ),
        'JSON report gives each overall result with its rule',
      )
      check(!/data:image|blob:/.test(readFileSync(jsonPath, 'utf8')), 'JSON report contains no image data')

      await page.screenshot({ path: join(SHOTS, 'analyze-results-desktop.png'), fullPage: true })
      await fundusCard.screenshot({ path: join(SHOTS, 'analyze-card-fundus-desktop.png') })
      await octCard.screenshot({ path: join(SHOTS, 'analyze-card-oct-desktop.png') })

      await page.emulateMedia({ media: 'print' })
      check(await page.getByTestId('print-header').isVisible(), 'print: report header is visible')
      const ph = await page.getByTestId('print-header').innerText()
      check(
        /By Dr\. Saad Islam/.test(ph) && ph.includes(`Model version: ${manifest.version}`) && /Printed: \S/.test(ph),
        `print: header has byline, model version (${manifest.version}) and date`,
      )
      check(!(await page.locator('header').first().isVisible()), 'print: site navigation is hidden')
      check(!(await page.locator('#main ~ footer').isVisible()), 'print: site footer is hidden')
      check(!(await page.getByTestId('drop-zone').isVisible()), 'print: upload controls are hidden')
      check(await page.getByTestId('print-footer').isVisible(), 'print: disclaimer footer is visible')
      check(await page.getByTestId('print-children').isVisible(), 'print: the "not for children" line is printed')
      check(await fundusCard.locator('[data-testid="children-note"]').isVisible(), 'print: the result card keeps its "not for children" line')
      check(await fundusCard.locator('[data-testid="heatmap-canvas"]').isVisible(), 'print: heatmap image is included')
      check(!(await fundusCard.locator('[data-testid="heatmap-select"]').isVisible()), 'print: heatmap controls are hidden')
      const pdf = await page.pdf({ path: join(SHOTS, 'analyze-report.pdf'), format: 'A4', printBackground: true })
      check(pdf.length > 10_000, `print: PDF rendered (${Math.round(pdf.length / 1024)} KB)`)
      await page.screenshot({ path: join(SHOTS, 'analyze-print-preview.png'), fullPage: true })
      await page.emulateMedia({ media: 'screen' })
      // Printing from a scrolled page (the normal case) must keep the byline footer on every page.
      await checkScrolledPrint(page, 'print: report', 1500, 'analyze-report-scrolled.pdf')
      {
        const cp = await desktop.newPage()
        watchErrors(cp, 'conditions print', errors)
        await cp.goto(`${base}/conditions`, { waitUntil: 'networkidle' })
        await checkScrolledPrint(cp, 'print: conditions guide', 3000, 'conditions-scrolled.pdf')
        await cp.close()
      }

      step('Clear all')
      await page.getByTestId('clear-all').click()
      check((await page.locator('[data-testid="image-card"]').count()) === 0, '"Clear all" removes every result')

      step('Sample predictions match the Python reference (sample-expectations.json)')
      await checkSamplePredictions(page, manifest)
      await desktop.close()

      // ----------------------------------------------------- a new deployment
      step('A page opened before a new deployment asks to reload instead of blaming the connection')
      {
        // No watchErrors: the 404 below is the point of this step.
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
        const sp = await ctx.newPage()
        await sp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        // The new deployment: this page's engine chunk is gone, and the start page loads another entry script.
        await sp.route(/\/assets\/inference\.worker-[^/]*\.js(\?.*)?$/, (r) =>
          r.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>Page not found</title>' }),
        )
        await sp.route(`${base}/`, async (r) => {
          const res = await r.fetch()
          const body = (await res.text()).replace(/\/assets\/index-[^"]+\.js/g, '/assets/index-newdeploy.js')
          await r.fulfill({ response: res, body })
        })
        const first = manifest.samples?.find((x) => x.modality === 'fundus') ?? manifest.samples?.[0]
        if (first) {
          const name = await addSampleThroughUi(sp, first.file)
          const c = card(sp, name)
          const err = (await c.locator('[data-testid="item-error"]').count()) ? await c.locator('[data-testid="item-error"]').innerText() : ''
          check(/OpthaAI was updated since this page was opened/.test(err), `stale page: says the site was updated (${err.slice(0, 80) || (await c.getAttribute('data-status'))})`)
          check(!/internet connection|offline/i.test(err), 'stale page: does not blame the connection')
          check(/Save or print any results/.test(err), 'stale page: asks to save or print results before reloading')
          check(await c.getByTestId('reload-page').isVisible(), 'stale page: offers a "Reload page" button')
          check((await c.getByRole('button', { name: 'Try again' }).count()) === 0, 'stale page: no "Try again" that cannot help')
          await sp.screenshot({ path: join(SHOTS, 'analyze-site-updated.png'), fullPage: false })
        }
        await ctx.close()
      }

      // ------------------------------------------------------------------ mobile
      step('Mobile 390x844: Home sample flow and keyboard file chooser')
      const mobile = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      })
      const m = await mobile.newPage()
      // Register a file chooser listener up front: Playwright enables chooser
      // interception asynchronously, so a listener added just before the key
      // press can miss the first chooser.
      m.on('filechooser', () => undefined)
      watchErrors(m, 'mobile', errors)
      await m.goto(`${base}/`, { waitUntil: 'networkidle' })
      await m.screenshot({ path: join(SHOTS, 'home-mobile.png'), fullPage: false })
      const hero = m.getByTestId('upload-hero')
      check(await hero.isVisible(), 'Home shows the upload entry card')
      check((await m.getByRole('button', { name: /take a photo/i }).count()) === 0, 'no camera button on touch devices (phone photos of the eye do not work)')
      check(!/Drag and drop/.test(await hero.getByTestId('drop-zone').innerText()), 'touch devices are not told to drag and drop')
      const fundusSample = hero.locator('[data-testid="sample-button"][data-sample*="fundus"]').first()
      const sampleFile = (await fundusSample.getAttribute('data-sample')).split('/').pop()
      await fundusSample.click()
      await m.waitForURL(/\/analyze$/)
      check(true, 'choosing a sample on Home opens /analyze')
      const how = await ensureAnalyzedAs(m, sampleFile, 'fundus')
      check(how === 'gate' || how === 'prompt' || how === 'override', `sample analyzed as fundus (decided by ${how === 'gate' ? 'gate or sample type' : how})`)
      const mcard = card(m, sampleFile)
      // The DR severity grade is shown only when diabetic retinopathy is flagged; otherwise a short note says why not.
      const drBand = await mcard.locator('[data-testid="condition-row"][data-key="dr"]').getAttribute('data-band')
      if (drBand === 'low') {
        check(
          (await mcard.locator('[data-testid="dr-grade"]').count()) === 0 && (await mcard.locator('[data-testid="dr-grade-hidden"]').count()) === 1,
          'mobile: DR severity grade hidden, with a note, when diabetic retinopathy is Low',
        )
      } else {
        check((await mcard.locator('[data-testid="dr-grade"]').count()) === 1, 'mobile: DR severity block renders')
      }
      const mstats = await canvasStats(mcard.locator('[data-testid="heatmap-canvas"]'))
      check(mstats.overlay !== '', 'mobile: heatmap canvas renders')
      const overflow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check(overflow <= 0, `mobile: no horizontal overflow (${overflow}px)`)
      await mcard.scrollIntoViewIfNeeded()
      await m.screenshot({ path: join(SHOTS, 'analyze-result-mobile.png'), fullPage: false })
      await m.screenshot({ path: join(SHOTS, 'analyze-results-mobile-full.png'), fullPage: true })

      // Keyboard: focus "Choose images" and press Enter, which must open the file chooser.
      await m.getByTestId('choose-files').focus()
      const [chooser] = await Promise.all([m.waitForEvent('filechooser', { timeout: 10_000 }), m.keyboard.press('Enter')])
      check(chooser.isMultiple(), 'keyboard: Enter on "Choose images" opens a multi-file chooser')
      await chooser.setFiles([OCT_FILE])
      await ensureAnalyzedAs(m, 'oct_kermany_test250_DME.jpg', 'oct')
      check((await m.locator('[data-testid="image-card"]').count()) === 2, 'mobile: second image analyzed')
      await card(m, 'oct_kermany_test250_DME.jpg').scrollIntoViewIfNeeded()
      await m.screenshot({ path: join(SHOTS, 'analyze-oct-mobile.png'), fullPage: false })
      await mobile.close()

      // ------------------------------------------------------------------ image quality hints
      step('Laptop 1366x657: image quality hints above the summary, the About toggle under the viewer starts closed')
      {
        const laptop = await browser.newContext({ viewport: { width: 1366, height: 657 }, deviceScaleFactor: 1 })
        const lp = await laptop.newPage()
        watchErrors(lp, 'laptop', errors)
        await lp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const darkName = 'dark-fundus.png'
        const plainName = basename(FUNDUS_FILE)
        await lp.setInputFiles('[data-testid="file-input"]', [
          { name: darkName, mimeType: 'image/png', buffer: darkenedPng(FUNDUS_PNG, 0.22) },
          { name: plainName, mimeType: 'image/jpeg', buffer: readFileSync(FUNDUS_FILE) },
        ])
        await ensureAnalyzedAs(lp, darkName, 'fundus')
        await ensureAnalyzedAs(lp, plainName, 'fundus')
        const where = await card(lp, darkName).evaluate((el) => {
          const callouts = el.querySelectorAll('[data-testid="quality-warnings"]')
          const q = callouts[0]
          const viewer = el.querySelector('section[aria-label="Image and heatmap"]')
          const summary = el.querySelector('[data-testid="result-summary"]')
          return {
            count: callouts.length,
            hints: q ? q.querySelectorAll('li').length : 0,
            viewer: !!viewer,
            inViewer: !!q && !!viewer && viewer.contains(q),
            beforeSummary: !!q && !!summary && (q.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          }
        })
        check(where.count === 1 && where.hints > 0, `image quality hints: one callout on the card of a darkened photo (${where.count} callout(s), ${where.hints} hint(s))`)
        check(where.viewer && !where.inViewer, 'image quality hints: not inside the heatmap viewer')
        check(where.beforeSummary, 'image quality hints: before the result summary in document order')
        const kinds = new Set()
        for (const name of [darkName, plainName]) {
          const c = card(lp, name)
          const hinted = (await c.locator('[data-testid="quality-warnings"]').count()) > 0
          kinds.add(hinted)
          const toggle = c.locator('section[aria-label="Image and heatmap"] button[aria-expanded]')
          const found = (await toggle.count()) === 1 && (await toggle.isVisible())
          const label = found ? (await toggle.innerText()).trim() : ''
          const expanded = found ? await toggle.getAttribute('aria-expanded') : null
          const expected = hinted ? 'About the heatmap' : 'About the heatmap and image quality'
          check(
            found && expanded === 'false' && label === expected,
            `laptop: ${name} (${hinted ? 'with' : 'without'} quality hints): the toggle under the viewer is closed and reads "${expected}" (${found ? `got "${label}", aria-expanded ${expanded}` : 'no visible toggle'})`,
          )
        }
        check(kinds.size === 2, 'laptop: the toggle was checked on a card with quality hints and on one without')
        await laptop.close()
      }

      // ------------------------------------------------------------------ small phone
      step('Small phone 360x640: choosing the type in the image type prompt keeps the result in view')
      {
        const phone = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
        const pp = await phone.newPage()
        watchErrors(pp, 'small phone', errors)
        await pp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const name = basename(PROMPT_FILE)
        await pp.setInputFiles('[data-testid="file-input"]', [PROMPT_FILE])
        const pc = card(pp, name)
        await pp.waitForFunction(
          (n) => ['done', 'needs-modality', 'error'].includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
          name,
          { timeout: RESULT_TIMEOUT },
        )
        if ((await pc.getAttribute('data-status')) !== 'needs-modality') {
          if (stub) console.log('  info the demo image type check was sure about the gradient image, so there was no prompt to answer')
          else check(false, `small phone: the image type check asks for the type of a gradient image (status ${await pc.getAttribute('data-status')})`)
        } else {
          const button = pc.getByTestId('choose-fundus')
          const below = await button.evaluate((el) => Math.round(el.getBoundingClientRect().top - window.innerHeight))
          console.log(`  info "Analyze as fundus photo" starts ${below > 0 ? `${below}px below` : 'on'} the first screen`)
          // A tap scrolls the button into view first, as the reader would.
          await button.tap()
          await pp.waitForFunction(
            (n) => {
              const el = document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)
              return el?.getAttribute('data-status') === 'done' && el.getAttribute('data-modality') === 'fundus'
            },
            name,
            { timeout: RESULT_TIMEOUT },
          )
          // Let the page settle (the card scroll holds for 1.5 s).
          await pp.waitForTimeout(2000)
          const at = await pc.evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top), y: Math.round(window.scrollY), h: window.innerHeight }))
          check(
            at.top >= 0 && at.top < at.h,
            `small phone: after "Analyze as fundus photo" the card top is on the screen (top ${at.top}px, window ${at.h}px, scrollY ${at.y})`,
          )
        }
        await phone.close()
      }

      // ------------------------------------------------------------------ image type radio group
      step('Laptop 1366x657: answering the image type prompt with the radio group keeps focus on the radio')
      {
        const laptop = await browser.newContext({ viewport: { width: 1366, height: 657 }, deviceScaleFactor: 1 })
        const lp = await laptop.newPage()
        watchErrors(lp, 'radio group', errors)
        await lp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const name = basename(PROMPT_FILE)
        await lp.setInputFiles('[data-testid="file-input"]', [PROMPT_FILE])
        const rc = card(lp, name)
        await lp.waitForFunction(
          (n) => ['done', 'needs-modality', 'error'].includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
          name,
          { timeout: RESULT_TIMEOUT },
        )
        if ((await rc.getAttribute('data-status')) !== 'needs-modality') {
          if (stub) console.log('  info the demo image type check was sure about the gradient image, so there was no prompt to answer')
          else check(false, `radio group: the image type check asks for the type of a gradient image (status ${await rc.getAttribute('data-status')})`)
        } else {
          // Keyboard: the checked option (Auto) takes focus, then the right arrow chooses "Fundus photo".
          await rc.locator('[role="radio"][aria-checked="true"]').focus()
          await lp.keyboard.press('ArrowRight')
          const focusedRadio = () =>
            rc.evaluate((el) => {
              const a = document.activeElement
              return a && el.contains(a) && a.getAttribute('role') === 'radio' ? (a.textContent ?? '').trim() : `${a?.tagName ?? 'nothing'}${a === el ? ' (the card)' : ''}`
            })
          // The card scroll request runs 120 ms after the choice; give it time.
          await lp.waitForTimeout(600)
          const soon = await focusedRadio()
          await lp.waitForFunction(
            (n) => {
              const el = document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)
              return el?.getAttribute('data-status') === 'done' && el.getAttribute('data-modality') === 'fundus'
            },
            name,
            { timeout: RESULT_TIMEOUT },
          )
          const end = await focusedRadio()
          check(
            soon === 'Fundus photo' && end === 'Fundus photo',
            `radio group: after the right arrow chose "Fundus photo", focus stays on that radio (just after: ${soon}; with the result: ${end})`,
          )
        }
        await laptop.close()
      }

      // ------------------------------------------------------------------ reader scrolls during the analysis
      step('Laptop 1366x657: a reader who scrolls while the image is analyzed keeps their place when the result appears')
      {
        const laptop = await browser.newContext({ viewport: { width: 1366, height: 657 }, deviceScaleFactor: 1 })
        // The fundus and OCT models are held back until the reader has scrolled (the image type model is not).
        const held = new Set([manifest.models.fundus.file, manifest.models.oct.file])
        let release
        const released = new Promise((r) => (release = r))
        await laptop.route(
          (url) => held.has(basename(url.pathname)),
          async (route) => {
            await released
            await route.continue()
          },
        )
        const lp = await laptop.newPage()
        watchErrors(lp, 'reader scroll', errors)
        await lp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const name = basename(FUNDUS_FILE)
        await lp.setInputFiles('[data-testid="file-input"]', [FUNDUS_FILE])
        const rc = card(lp, name)
        const statusIs = (list) =>
          lp.waitForFunction(
            ([n, l]) => l.includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
            [name, list],
            { timeout: RESULT_TIMEOUT },
          )
        await statusIs(['analyzing', 'needs-modality', 'error'])
        // The demo gate may be unsure: answer the prompt (that brings the card into view too).
        if ((await rc.getAttribute('data-status')) === 'needs-modality') {
          await rc.getByTestId('choose-fundus').click()
          await statusIs(['analyzing', 'error'])
        }
        // The card is scrolled to the top and held there for 1.5 s; the reader scrolls after that.
        await lp.waitForTimeout(2000)
        const before = await lp.evaluate(() => Math.round(window.scrollY))
        await lp.mouse.move(683, 330)
        await lp.mouse.wheel(0, 300)
        await lp.waitForTimeout(400)
        const at = () => rc.evaluate((el) => ({ y: Math.round(window.scrollY), top: Math.round(el.getBoundingClientRect().top), h: window.innerHeight, status: el.getAttribute('data-status') }))
        const read = await at()
        release()
        await statusIs(['done', 'error'])
        // Let the page settle (the download panel goes and the heatmap is drawn).
        await lp.waitForTimeout(1500)
        const end = await at()
        check(
          read.status === 'analyzing' && read.y >= before + 200,
          `reader scroll: the wheel scrolled the page while the image was analyzed (scrollY ${before} to ${read.y}, card ${read.status})`,
        )
        check(
          end.status === 'done' && Math.abs(end.y - read.y) <= 8 && end.top > -end.h,
          `reader scroll: when the result appears the page stays where the reader left it instead of jumping to the drop zone under the results (scrollY ${read.y} to ${end.y}, card top ${read.top}px to ${end.top}px)`,
        )
        await laptop.close()
      }

      // ------------------------------------------------------------------ phone gallery sample
      step('Phone 390x844: a sample tapped in the gallery (first analysis, models downloading) ends with its card near the top')
      {
        const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
        const pp = await phone.newPage()
        watchErrors(pp, 'phone gallery', errors)
        await pp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const sample = pp.locator('[data-testid="sample-button"][data-sample*="fundus"]').first()
        const name = basename((await sample.getAttribute('data-sample')) ?? '')
        // A tap scrolls the sample into view first, as the reader would.
        await sample.tap()
        await pp.waitForFunction(
          (n) => ['done', 'error'].includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
          name,
          { timeout: RESULT_TIMEOUT },
        )
        // Let the page settle (the card scroll holds for 1.5 s, the download panel goes).
        await pp.waitForTimeout(2000)
        const at = await card(pp, name).evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top), y: Math.round(window.scrollY), h: window.innerHeight }))
        check(
          Math.abs(at.top - 16) <= 8,
          `phone gallery: the card of the tapped sample ends near the top of the screen (top ${at.top}px, window ${at.h}px, scrollY ${at.y})`,
        )
        await phone.close()
      }

      // ------------------------------------------------------------------ laptop and desktop gallery sample, models held back
      // Every model file is answered about 2 s after its request, so the
      // download panel comes and goes above the results after the card was
      // first placed. 1920x1000 runs twice: at full speed a card that is never
      // scrolled ends 375px down when the panel goes, while with the CPU
      // slowed scroll anchoring can keep such a card 160px down. The card must
      // end at the scroll padding (16px), give or take 8px.
      for (const { width, height, cpu } of [
        { width: 1366, height: 657, cpu: 4 },
        { width: 1920, height: 1000, cpu: 4 },
        { width: 1920, height: 1000, cpu: 1 },
      ]) {
        const label = `${width}x${height}${cpu > 1 ? `, CPU ${cpu}x slower` : ''}`
        step(`${label}, models held back 2 s: a sample clicked in the gallery (first analysis) ends with its card near the top`)
        const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
        const held = new Set([manifest.gate?.file, manifest.models.fundus.file, manifest.models.oct.file].filter(Boolean))
        await ctx.route(
          (url) => held.has(basename(url.pathname)),
          async (route) => {
            await new Promise((r) => setTimeout(r, 2000))
            await route.continue()
          },
        )
        const gp = await ctx.newPage()
        watchErrors(gp, `gallery ${label}`, errors)
        await gp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        if (cpu > 1) await (await ctx.newCDPSession(gp)).send('Emulation.setCPUThrottlingRate', { rate: cpu })
        const sample = gp.locator('[data-testid="sample-button"][data-sample*="fundus"]').first()
        const name = basename((await sample.getAttribute('data-sample')) ?? '')
        await sample.click()
        await gp.waitForFunction(
          (n) => ['done', 'error'].includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
          name,
          { timeout: RESULT_TIMEOUT },
        )
        // Let the page settle (the download panel goes, the heatmap is drawn).
        await gp.waitForFunction(() => !document.querySelector('[data-testid="model-download"]'), null, { timeout: RESULT_TIMEOUT })
        await gp.waitForTimeout(1500)
        const at = await card(gp, name).evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top), y: Math.round(window.scrollY), h: window.innerHeight }))
        check(
          Math.abs(at.top - 16) <= 8,
          `${label}: the card of the clicked sample ends near the top of the window (top ${at.top}px, window ${at.h}px, scrollY ${at.y})`,
        )
        await ctx.close()
      }

      // ------------------------------------------------------------------ reader scrolls before the card scroll starts
      // The sample image is answered 1.5 s late; the reader wheels while it
      // downloads. The card scroll that follows the click must not start: the
      // app makes no scroll call after the reader's wheel.
      step('1366x657: a reader who scrolls, tabs or clicks while a sample is still downloading keeps their place; focus is not left on an element the new card pushes down')
      {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 657 }, deviceScaleFactor: 1 })
        await ctx.addInitScript(() => {
          window.__appScrolls = []
          window.__lastWheel = -1
          const log = (what) => window.__appScrolls.push({ what, t: performance.now() })
          const siv = Element.prototype.scrollIntoView
          Element.prototype.scrollIntoView = function (...a) {
            log('scrollIntoView')
            return siv.apply(this, a)
          }
          for (const name of ['scrollTo', 'scrollBy']) {
            const orig = window[name]
            window[name] = function (...a) {
              log(name)
              return orig.apply(this, a)
            }
          }
          window.addEventListener('wheel', () => (window.__lastWheel = performance.now()), { capture: true, passive: true })
        })
        let slowSamples = false
        await ctx.route(
          (url) => slowSamples && url.pathname.includes('/samples/'),
          async (route) => {
            await new Promise((r) => setTimeout(r, 1500))
            await route.continue()
          },
        )
        const rp = await ctx.newPage()
        watchErrors(rp, 'early reader scroll', errors)
        await rp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        const sample = rp.locator('[data-testid="sample-button"][data-sample*="fundus"]').first()
        const name = basename((await sample.getAttribute('data-sample')) ?? '')
        await sample.scrollIntoViewIfNeeded()
        slowSamples = true
        await sample.click()
        await rp.waitForTimeout(400)
        const cardBeforeWheel = await card(rp, name).count()
        await rp.mouse.move(683, 200)
        await rp.mouse.wheel(0, 300)
        await rp.waitForFunction(
          (n) => ['done', 'error'].includes(document.querySelector(`[data-testid="image-card"][data-filename="${n}"]`)?.getAttribute('data-status') ?? ''),
          name,
          { timeout: RESULT_TIMEOUT },
        )
        await rp.waitForTimeout(1500)
        const got = await rp.evaluate(() => ({ wheel: window.__lastWheel, after: window.__appScrolls.filter((c) => c.t > window.__lastWheel) }))
        check(
          got.wheel > 0 && got.after.length === 0,
          `early reader scroll: no app scroll after the reader's wheel (wheel at ${Math.round(got.wheel)} ms, ${got.after.length} later app scroll calls${got.after.length ? `: ${got.after.map((c) => c.what).join(', ')}` : ''})`,
        )
        check(cardBeforeWheel === 0, `early reader scroll: the wheel came while the sample was still downloading (no card yet: ${cardBeforeWheel === 0})`)

        // With a result shown, a sample in the gallery under the results is
        // started with Enter (answered 1.5 s late) and the reader acts while
        // it downloads. Two cases:
        // - they click the "Image only" view of the first result: focus stays
        //   on that radio (still on screen) when the new card arrives;
        // - they press Tab to the next sample, which the new card then pushes
        //   far down the page: focus moves to the new card instead of being
        //   left off screen.
        const allDone = (n) =>
          rp.waitForFunction(
            (min) => {
              const cards = [...document.querySelectorAll('[data-testid="image-card"]')]
              return cards.length > min && cards.every((c) => ['done', 'error'].includes(c.getAttribute('data-status') ?? ''))
            },
            n,
            { timeout: RESULT_TIMEOUT },
          )
        const focusNow = () =>
          rp.evaluate(() => {
            const a = document.activeElement
            const r = a?.getBoundingClientRect()
            return {
              marked: !!a?.hasAttribute('data-e2e-mark'),
              card: a?.getAttribute('data-testid') === 'image-card',
              onScreen: !!r && r.bottom > 0 && r.top < window.innerHeight,
              what: a ? `${a.tagName.toLowerCase()} ${(a.getAttribute('data-sample') ?? a.getAttribute('data-filename') ?? a.textContent ?? '').trim().slice(0, 40)}` : 'none',
            }
          })

        let cardsBefore = await rp.locator('[data-testid="image-card"]').count()
        await rp.locator('[data-testid="sample-button"]').nth(1).focus()
        await rp.keyboard.press('Enter')
        await rp.waitForTimeout(300)
        const imageOnly = card(rp, name).getByRole('radio', { name: 'Image only' })
        await imageOnly.click()
        await imageOnly.evaluate((el) => el.setAttribute('data-e2e-mark', ''))
        await allDone(cardsBefore)
        await rp.waitForTimeout(1500)
        let f = await focusNow()
        check(
          f.marked && f.onScreen,
          `early reader click: after Enter on a sample and a click on the first result's "Image only" view while it downloads, focus stays on that radio when the new card arrives (focus on ${f.what})`,
        )

        cardsBefore = await rp.locator('[data-testid="image-card"]').count()
        await rp.locator('[data-testid="sample-button"]').nth(2).focus()
        await rp.keyboard.press('Enter')
        await rp.waitForTimeout(300)
        await rp.keyboard.press('Tab')
        await allDone(cardsBefore)
        await rp.waitForTimeout(1500)
        f = await focusNow()
        check(
          f.onScreen || f.card,
          `early reader keyboard: after Enter on a sample and Tab while it downloads, focus is not left off screen when the new card arrives (focus on ${f.what}, on screen: ${f.onScreen})`,
        )

        // A double click on a sample adds it once (the second click of a double click is ignored).
        cardsBefore = await rp.locator('[data-testid="image-card"]').count()
        slowSamples = false
        await rp.locator('[data-testid="sample-button"]').nth(3).dblclick()
        await allDone(cardsBefore)
        await rp.waitForTimeout(800)
        const added = (await rp.locator('[data-testid="image-card"]').count()) - cardsBefore
        check(added === 1, `double click on a sample adds one image (${added} added)`)
        await ctx.close()
      }

      // ------------------------------------------------------------------ focus on "Cancel download" when the panel goes
      // A keyboard reader on the download panel's "Cancel download" button
      // (focused from script here, which is not reader input) is not left on
      // <body> when the panel goes away: focus moves on to the image card.
      step('1366x657: focus on "Cancel download" moves to the image card when the download panel goes away')
      {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 657 }, deviceScaleFactor: 1 })
        const held = new Set([manifest.gate?.file, manifest.models.fundus.file, manifest.models.oct.file].filter(Boolean))
        await ctx.route(
          (url) => held.has(basename(url.pathname)),
          async (route) => {
            await new Promise((r) => setTimeout(r, 2000))
            await route.continue()
          },
        )
        const cp = await ctx.newPage()
        watchErrors(cp, 'cancel focus', errors)
        await cp.goto(`${base}/analyze`, { waitUntil: 'networkidle' })
        await cp.locator('[data-testid="sample-button"][data-sample*="fundus"]').first().click()
        // First let the page give the new card focus (its 120 ms timer), so
        // that a pass below comes from the panel's own focus move. Then put
        // focus on "Cancel download" while the panel is up (it shows once
        // for the engine and again, longer, for the held models).
        await cp.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'image-card', null, { timeout: RESULT_TIMEOUT })
        await cp.waitForFunction(
          () => {
            const b = document.querySelector('[data-testid="cancel-download"]')
            b?.focus({ preventScroll: true })
            return !!b && document.activeElement === b
          },
          null,
          { timeout: RESULT_TIMEOUT, polling: 50 },
        )
        await cp.waitForFunction(() => !document.querySelector('[data-testid="model-download"]'), null, { timeout: RESULT_TIMEOUT })
        const onCard = await cp.evaluate(() => ({
          card: document.activeElement?.getAttribute('data-testid') === 'image-card',
          what: document.activeElement?.tagName.toLowerCase() ?? 'none',
        }))
        check(onCard.card, `cancel focus: when the download panel goes away, focus moves from "Cancel download" to the image card (focus on ${onCard.what})`)
        await ctx.close()
      }

      // ------------------------------------------------------------------ home desktop
      step('Desktop home')
      const home = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
      const hp = await home.newPage()
      watchErrors(hp, 'home', errors)
      await hp.goto(`${base}/`, { waitUntil: 'networkidle' })
      check(await hp.getByTestId('upload-hero').isVisible(), 'desktop Home shows the upload entry card')
      await hp.screenshot({ path: join(SHOTS, 'home-desktop.png'), fullPage: false })
      await home.close()
    }

    step('Console and network')
    for (const e of errors) console.log(`  ${e}`)
    check(errors.length === 0, `no console errors, page errors or failed requests (${errors.length})`)
  } catch (e) {
    failures++
    console.error(`\nE2E crashed: ${e instanceof Error ? e.stack : e}`)
    for (const err of errors) console.error(`  ${err}`)
  } finally {
    await browser?.close().catch(() => undefined)
    server?.kill('SIGTERM')
    if (snapshot) rmSync(snapshot, { recursive: true, force: true })
  }
  if (failures > 0) {
    if (serverLog) console.log(`\n--- vite preview log ---\n${serverLog.slice(-2000)}`)
    console.log(`\nE2E FAILED: ${failures} check(s) failed`)
    process.exit(1)
  }
  console.log(`\nE2E PASSED. Screenshots in ${SHOTS}`)
}

await main()
