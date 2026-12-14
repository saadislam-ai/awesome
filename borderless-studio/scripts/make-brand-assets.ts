/**
 * Makes the picture files of the publisher's mark that ship with the app, from
 * the one drawing in resources/typst/lib/brand.typ:
 *
 *   resources/brand/publisher-logo.png   the mark for ebook title pages
 *
 *   npx tsx scripts/make-brand-assets.ts
 *
 * The ebook picture follows what the ebook stores accept everywhere: one PNG
 * of 600 x 600 pixels, 8 bit RGB, no transparency and no colour profile, on a
 * white background, with the standard mark in the colours for light
 * backgrounds (navy page, gold lines) and about 10 % clear space on each side.
 * Run this again whenever brand.typ changes; the result is the same on every
 * run.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, flattenAlpha, imageInfo, type RasterImage } from '../packages/core/src/index';
import { NodeHost } from '../packages/host-node/src/index';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/\\/g, '/');
const host = new NodeHost();

const NAVY = '#14213d';
const GOLD = '#c8963e';
const PIXELS = 600;
/** Share of the picture the mark may fill, leaving 10 % clear on each side. */
const FILL = 0.8;

// One inch at 600 pixels per inch. The visible mark is 0.965 of its size wide, and its width is the larger side.
const source = `#import "lib/brand.typ": brand-mark
#set page(width: 1in, height: 1in, margin: 0pt, fill: white)
#place(center + horizon, brand-mark(${FILL}in / 0.965, page: rgb("${NAVY}"), lines: rgb("${GOLD}")))
`;

async function main(): Promise<void> {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'borderless-brand-')).replace(/\\/g, '/');
  try {
    fs.mkdirSync(`${work}/lib`);
    fs.copyFileSync(`${root}/resources/typst/lib/brand.typ`, `${work}/lib/brand.typ`);
    fs.writeFileSync(`${work}/logo.typ`, source);
    const res = await host.runTool('typst', ['compile', '--root', work, '--ignore-system-fonts', '--format', 'png', '--ppi', String(PIXELS), `${work}/logo.typ`, `${work}/logo.png`], { cwd: work, timeoutMs: 60_000 });
    if (res.code !== 0) throw new Error(`Typst could not draw the mark: ${res.stderr || res.stdout}`);
    // Typst writes a picture with a transparency channel; ebooks need an opaque one.
    const drawn = decodePng(new Uint8Array(fs.readFileSync(`${work}/logo.png`)));
    const flat = drawn.channels === 2 || drawn.channels === 4 ? flattenAlpha(drawn, [255, 255, 255]) : drawn;
    const plain: RasterImage = { width: flat.width, height: flat.height, channels: flat.channels, data: flat.data };
    if (plain.width !== PIXELS || plain.height !== PIXELS || plain.channels !== 3) {
      throw new Error(`Expected an RGB picture of ${PIXELS} x ${PIXELS} pixels, got ${plain.width} x ${plain.height} with ${plain.channels} channels.`);
    }
    const bytes = encodePng(plain);
    const out = `${root}/resources/brand/publisher-logo.png`;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, bytes);
    const info = imageInfo(bytes);
    console.log(`${out}: ${info.width} x ${info.height} pixels, ${info.color}, ${info.bitsPerChannel} bit, transparency ${info.hasAlpha ? 'yes' : 'no'}, colour profile ${info.hasIccProfile ? 'yes' : 'no'}, ${bytes.length} bytes`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
