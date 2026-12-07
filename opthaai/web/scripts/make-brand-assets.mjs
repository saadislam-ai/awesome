/**
 * Renders the brand assets in public/ with Playwright (Chromium):
 *   og-image.jpg (1200 x 630, from scripts/brand/og-image.html; JPEG so it
 *   stays well under the size limits of link preview services),
 *   apple-touch-icon.png (180), icon-192.png, icon-512.png,
 *   icon-maskable-512.png (safe-zone padded) and favicon.ico (16 + 32).
 *
 * Run: node scripts/make-brand-assets.mjs
 * Needs the global `playwright` module and an installed Chromium.
 * By Dr. Saad Islam
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pub = join(here, '..', 'public')

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  try {
    return require('playwright')
  } catch {
    const root = execSync('npm root -g').toString().trim()
    return createRequire(join(root, 'noop.js'))('playwright')
  }
}

/** The logo mark (same drawing as src/components/layout/Logo.tsx). */
function markSvg({ size, padding = 0, rounded = true, background = '#152943' }) {
  const inner = 40
  const scale = (size - padding * 2) / inner
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${rounded ? size * 0.275 : 0}" fill="${background}"/>
  <g transform="translate(${padding} ${padding}) scale(${scale})">
    <path d="M5.5 20c3.6-6.2 8.8-9.3 14.5-9.3S30.9 13.8 34.5 20c-3.6 6.2-8.8 9.3-14.5 9.3S9.1 26.2 5.5 20Z" fill="#fff"/>
    <circle cx="20" cy="20" r="6.4" fill="#20a69a"/>
    <circle cx="20" cy="20" r="2.7" fill="#0c1a2e"/>
    <circle cx="22.3" cy="17.8" r="1.2" fill="#fff"/>
  </g>
</svg>`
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
  await og.waitForTimeout(200)
  await og.screenshot({ path: join(pub, 'og-image.jpg'), type: 'jpeg', quality: 85 })
  await og.close()

  // Icons from the logo mark.
  async function renderSvg(svg, size) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
    const buf = await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
    await page.close()
    return buf
  }

  writeFileSync(join(pub, 'apple-touch-icon.png'), await renderSvg(markSvg({ size: 180, padding: 14, rounded: false }), 180))
  writeFileSync(join(pub, 'icon-192.png'), await renderSvg(markSvg({ size: 192 }), 192))
  writeFileSync(join(pub, 'icon-512.png'), await renderSvg(markSvg({ size: 512 }), 512))
  writeFileSync(join(pub, 'icon-maskable-512.png'), await renderSvg(markSvg({ size: 512, padding: 72, rounded: false }), 512))
  const ico = pngsToIco([
    { size: 16, data: await renderSvg(markSvg({ size: 16 }), 16) },
    { size: 32, data: await renderSvg(markSvg({ size: 32 }), 32) },
  ])
  writeFileSync(join(pub, 'favicon.ico'), ico)
  console.log('Wrote og-image.jpg, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-512.png, favicon.ico')
} finally {
  await browser.close()
}
