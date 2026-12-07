/**
 * End-to-end test of the analyzer in a real browser (Playwright + Chromium).
 *
 *   npm run e2e            (builds, then runs this script)
 *   node tests/e2e.mjs     (uses the existing dist/)
 *
 * Starts `vite preview` on a free port, then:
 *  - checks crossOriginIsolated on /analyze;
 *  - uploads an OCT and a fundus sample with setInputFiles, waits for the
 *    image type check, forces the modality through the UI when the gate is
 *    unsure (the stub gate is random), and waits for both results;
 *  - checks result cards: summary, condition lists, DR severity block,
 *    heatmap canvas (with pixels), heatmap selector and opacity slider;
 *  - checks the Auto / Fundus / OCT override, paste, remove, a rejected TIFF,
 *    the JSON download, the print layout and the Home to /analyze sample flow
 *    on a phone-sized viewport (keyboard operated file chooser too);
 *  - fails on any console error, page error or failed request;
 *  - saves screenshots (desktop and mobile).
 *
 * Screenshots go to $SHOTS_DIR or /tmp/claude-0/s/420478219426/scratchpad/shots.
 *
 * By Dr. Saad Islam
 */
import { spawn, execSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const SHOTS = process.env.SHOTS_DIR || '/tmp/claude-0/s/420478219426/scratchpad/shots'
const SAMPLES = join(root, 'public', 'samples')
const OCT_FILE = join(SAMPLES, 'oct_kermany_test250_DME.jpg')
const FUNDUS_FILE = join(SAMPLES, 'fundus_idrid_test39_grade2.jpg')
const RESULT_TIMEOUT = 240_000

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

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(join(root, 'dist', 'index.html'))) {
    console.log('dist/ is missing: building first')
    execSync('npm run build', { cwd: root, stdio: 'inherit' })
  }
  mkdirSync(SHOTS, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(root, 'public', 'models', 'manifest.json'), 'utf8'))
  const fundusDiseases = manifest.models.fundus.tasks.filter((t) => t.key !== 'abnormal').length
  const octDiseases = manifest.models.oct.tasks.filter((t) => t.key !== 'abnormal').length

  const snapshot = await snapshotDist()
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
  // --bypass-lock: another `vite preview` of this project (for example a
  // developer's) must not stop the test, which uses its own port and dist copy.
  const args = ['preview', '--outDir', snapshot, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock']
  const server = spawn(process.execPath, [viteBin, ...args], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverLog = ''
  server.stdout.on('data', (d) => (serverLog += d))
  server.stderr.on('data', (d) => (serverLog += d))

  const { chromium } = loadPlaywright()
  let browser
  const errors = []
  try {
    await waitForHttp(`${base}/`)
    console.log(`vite preview on ${base}`)
    browser = await chromium.launch()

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
      const rows = await c.locator('[data-testid="condition-row"]').count()
      check(rows === n, `${label}: condition list has ${n} rows (got ${rows})`)
      const ps = await c.locator('[data-testid="condition-p"]').allInnerTexts()
      const bands = await c.locator('[data-testid="condition-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-band')))
      const rank = { low: 0, possible: 1, likely: 2 }
      const keys = ps.map((s, i) => [rank[bands[i]] ?? -1, s.startsWith('<') ? 0.5 : s.startsWith('>') ? 99.5 : parseFloat(s)])
      check(
        keys.every(([b, v], i) => i === 0 || b < keys[i - 1][0] || (b === keys[i - 1][0] && v <= keys[i - 1][1])),
        `${label}: conditions are sorted by band, then probability`,
      )
      check(/Validation AUC: pending/.test(await c.innerText()), `${label}: null metrics show "pending"`)
      check((await c.locator('[data-testid="next-steps"]').count()) === 1, `${label}: next steps with emergency note are shown`)
      check(/Demo models, predictions are random/.test(await c.innerText()), `${label}: inline stub note is shown`)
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
    await fundusCard.getByLabel('Heatmap opacity').fill('0')
    await page.waitForTimeout(100)
    const clear = await canvasStats(canvas)
    check(clear.colourful < after.colourful, 'opacity slider at 0% hides the heatmap colours')
    await fundusCard.getByLabel('Heatmap opacity').fill('60')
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
    check(report.images.length === 2, `JSON report has 2 images (got ${report.images.length})`)
    check(report.images.some((i) => i.modality === 'fundus' && i.dr_severity), 'JSON report includes the DR severity distribution')
    check(!/data:image|blob:/.test(readFileSync(jsonPath, 'utf8')), 'JSON report contains no image data')

    await page.screenshot({ path: join(SHOTS, 'analyze-results-desktop.png'), fullPage: true })
    await fundusCard.screenshot({ path: join(SHOTS, 'analyze-card-fundus-desktop.png') })
    await octCard.screenshot({ path: join(SHOTS, 'analyze-card-oct-desktop.png') })

    await page.emulateMedia({ media: 'print' })
    check(await page.getByTestId('print-header').isVisible(), 'print: report header is visible')
    const ph = await page.getByTestId('print-header').innerText()
    check(/By Dr\. Saad Islam/.test(ph) && /Model version: stub/.test(ph) && /Printed: \S/.test(ph), 'print: header has byline, model version and date')
    check(!(await page.locator('header').first().isVisible()), 'print: site navigation is hidden')
    check(!(await page.locator('#main ~ footer').isVisible()), 'print: site footer is hidden')
    check(!(await page.getByTestId('drop-zone').isVisible()), 'print: upload controls are hidden')
    check(await page.getByTestId('print-footer').isVisible(), 'print: disclaimer footer is visible')
    check(await fundusCard.locator('[data-testid="heatmap-canvas"]').isVisible(), 'print: heatmap image is included')
    check(!(await fundusCard.locator('[data-testid="heatmap-select"]').isVisible()), 'print: heatmap controls are hidden')
    const pdf = await page.pdf({ path: join(SHOTS, 'analyze-report.pdf'), format: 'A4', printBackground: true })
    check(pdf.length > 10_000, `print: PDF rendered (${Math.round(pdf.length / 1024)} KB)`)
    await page.screenshot({ path: join(SHOTS, 'analyze-print-preview.png'), fullPage: true })
    await page.emulateMedia({ media: 'screen' })

    step('Clear all')
    await page.getByTestId('clear-all').click()
    check((await page.locator('[data-testid="image-card"]').count()) === 0, '"Clear all" removes every result')
    await desktop.close()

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
    check((await mcard.locator('[data-testid="dr-grade"]').count()) === 1, 'mobile: DR severity block renders')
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

    // ------------------------------------------------------------------ home desktop
    step('Desktop home')
    const home = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    const hp = await home.newPage()
    watchErrors(hp, 'home', errors)
    await hp.goto(`${base}/`, { waitUntil: 'networkidle' })
    check(await hp.getByTestId('upload-hero').isVisible(), 'desktop Home shows the upload entry card')
    await hp.screenshot({ path: join(SHOTS, 'home-desktop.png'), fullPage: false })
    await home.close()

    step('Console and network')
    for (const e of errors) console.log(`  ${e}`)
    check(errors.length === 0, `no console errors, page errors or failed requests (${errors.length})`)
  } catch (e) {
    failures++
    console.error(`\nE2E crashed: ${e instanceof Error ? e.stack : e}`)
    for (const err of errors) console.error(`  ${err}`)
  } finally {
    await browser?.close().catch(() => undefined)
    server.kill('SIGTERM')
    rmSync(snapshot, { recursive: true, force: true })
  }
  if (failures > 0) {
    if (serverLog) console.log(`\n--- vite preview log ---\n${serverLog.slice(-2000)}`)
    console.log(`\nE2E FAILED: ${failures} check(s) failed`)
    process.exit(1)
  }
  console.log(`\nE2E PASSED. Screenshots in ${SHOTS}`)
}

await main()
