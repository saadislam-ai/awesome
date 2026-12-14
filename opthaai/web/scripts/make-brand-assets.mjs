/**
 * Renders the brand assets in public/ with Playwright (Chromium):
 *   og-image.jpg (1200 x 630, from scripts/brand/og-image.html; JPEG so it
 *   stays well under the size limits of link preview services),
 *   icon-192.png and icon-512.png (public/favicon.svg at size, transparent
 *   corners), apple-touch-icon.png (180) and icon-maskable-512.png (a
 *   full-bleed ink square with the white drawing at 60% of the size; the
 *   operating system masks it), and favicon.ico (16, 32 and 48: the 16px
 *   entry is a simplified drawing, because the full one blurs at that size).
 *
 * The mark is a small drawing of a fundus photo: the optic disc, two vessel
 * arcades leaving it and the fovea (src/components/layout/Logo.tsx draws the
 * line version used in the header).
 *
 * Run: node scripts/make-brand-assets.mjs
 * Needs the `playwright` module (local or global) and an installed Chromium.
 * By Dr. Saad Islam
 */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pub = join(here, '..', 'public')

const INK = '#1B1C1E'
const WHITE = '#FFFFFF'

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  try {
    return require('playwright')
  } catch {
    const root = execSync('npm root -g').toString().trim()
    return createRequire(join(root, 'noop.js'))('playwright')
  }
}

/** The full favicon drawing (public/favicon.svg): an ink disc with the white fundus drawing. */
const FAVICON_SVG = readFileSync(join(pub, 'favicon.svg'), 'utf8').trim()

/** The 16px drawing: a bigger optic disc and two arcades, no fovea dot. */
const FAVICON_16_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="8" fill="${INK}"/><circle cx="10.4" cy="7.4" r="2.3" fill="${WHITE}"/><path d="M8.6 5.4C6.8 3.9 4.7 3.6 2.7 4.5M8.7 9.5C6.9 11.4 4.7 11.9 2.6 11.3" fill="none" stroke="${WHITE}" stroke-width="1.25" stroke-linecap="round"/></svg>`

/** The white drawing of favicon.svg without its ink disc, in the same 32-unit coordinates. */
const DRAWING = `<circle cx="21.2" cy="14.6" r="4.2" fill="${WHITE}"/><circle cx="10.6" cy="16.6" r="1.7" fill="${WHITE}"/><path d="M17.6 12.2C13.8 8.6 9.4 7.9 5.2 9.6M17.8 17.2C14 21 9.6 22.5 5.1 21.6" fill="none" stroke="${WHITE}" stroke-width="1.5" stroke-linecap="round"/>`

/** An SVG at `size` pixels showing `svg` (any viewBox) scaled to fill it. */
function sized(svg, size) {
  return svg.replace('<svg ', `<svg width="${size}" height="${size}" `)
}

/** ICO container holding PNG images (supported by every current browser). */
function pngsToIco(pngs) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  const entries = []
  let offset = 6 + 16 * pngs.length
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2)
    e.writeUInt8(0, 3)
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)])
}

const { chromium } = loadPlaywright()
const browser = await chromium.launch()
try {
  // Open Graph image.
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await og.goto(pathToFileURL(join(here, 'brand', 'og-image.html')).href)
  await og.evaluate(() => document.fonts.ready)
  const fonts = await og.evaluate(() => ['Literata', 'Atkinson Hyperlegible Next'].map((f) => document.fonts.check(`16px "${f}"`)))
  if (fonts.includes(false)) throw new Error('og-image.html: the fonts did not load (run npm install first)')
  await og.waitForTimeout(200)
  await og.screenshot({ path: join(pub, 'og-image.jpg'), type: 'jpeg', quality: 85 })
  await og.close()

  async function renderSvg(svg, size) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
    const buf = await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
    await page.close()
    return buf
  }

  /** Full-bleed ink square with the white drawing centered, its longer side at 60% of the size. */
  async function renderTile(size) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
    await page.setContent(
      `<html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${INK}"/><g id="d">${DRAWING}</g></svg></body></html>`,
    )
    await page.evaluate((s) => {
      const g = document.getElementById('d')
      // Bounds of the drawing including the round stroke ends (half the 1.5 stroke).
      const b = g.getBBox()
      const pad = 0.75
      const w = b.width + 2 * pad
      const h = b.height + 2 * pad
      const k = (0.6 * s) / Math.max(w, h)
      const tx = s / 2 - k * (b.x - pad + w / 2)
      const ty = s / 2 - k * (b.y - pad + h / 2)
      g.setAttribute('transform', `translate(${tx} ${ty}) scale(${k})`)
    }, size)
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: size, height: size } })
    await page.close()
    return buf
  }

  writeFileSync(join(pub, 'icon-192.png'), await renderSvg(sized(FAVICON_SVG, 192), 192))
  writeFileSync(join(pub, 'icon-512.png'), await renderSvg(sized(FAVICON_SVG, 512), 512))
  writeFileSync(join(pub, 'apple-touch-icon.png'), await renderTile(180))
  writeFileSync(join(pub, 'icon-maskable-512.png'), await renderTile(512))
  const ico = pngsToIco([
    { size: 16, data: await renderSvg(sized(FAVICON_16_SVG, 16), 16) },
    { size: 32, data: await renderSvg(sized(FAVICON_SVG, 32), 32) },
    { size: 48, data: await renderSvg(sized(FAVICON_SVG, 48), 48) },
  ])
  writeFileSync(join(pub, 'favicon.ico'), ico)
  console.log('Wrote og-image.jpg, icon-192.png, icon-512.png, apple-touch-icon.png, icon-maskable-512.png, favicon.ico')
} finally {
  await browser.close()
}
