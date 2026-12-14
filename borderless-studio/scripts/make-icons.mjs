// Builds the app icons of Borderless Studio from apps/desktop/src-tauri/icons/icon-source.typ.
//
//   node scripts/make-icons.mjs            writes into apps/desktop/src-tauri/icons
//   node scripts/make-icons.mjs <folder>   writes into another folder (to look before replacing)
//   node scripts/make-icons.mjs <folder> <drawing.typ>   the same, from another drawing
//
// Every picture is drawn by Typst at its own size instead of being shrunk from one large picture,
// so the small ones stay sharp; sizes of 48 pixels and under use the small-size mark (three lines).
// The Windows icon (icon.ico) is put together here from those pictures. The macOS icon (icon.icns)
// comes from "tauri icon", which knows that file's older small formats.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const desktop = join(root, 'apps', 'desktop');
const icons = join(desktop, 'src-tauri', 'icons');
const out = resolve(process.argv[2] ?? icons);
const source = resolve(process.argv[3] ?? join(icons, 'icon-source.typ'));
const typst = join(root, 'tools', 'typst', process.platform === 'win32' ? 'typst.exe' : 'typst');
const work = mkdtempSync(join(tmpdir(), 'borderless-icons-'));

function draw(px, file) {
  execFileSync(typst, ['compile', '--format', 'png', '--ppi', '72', '--input', `px=${px}`, source, file], { stdio: 'inherit' });
  return file;
}

// The loose pictures that tauri.conf.json and the Windows Store packaging look for.
const PNGS = {
  '32x32.png': 32, '64x64.png': 64, '128x128.png': 128, '128x128@2x.png': 256, 'icon.png': 512,
  'Square30x30Logo.png': 30, 'Square44x44Logo.png': 44, 'Square71x71Logo.png': 71, 'Square89x89Logo.png': 89,
  'Square107x107Logo.png': 107, 'Square142x142Logo.png': 142, 'Square150x150Logo.png': 150,
  'Square284x284Logo.png': 284, 'Square310x310Logo.png': 310, 'StoreLogo.png': 50,
};

try {
  mkdirSync(out, { recursive: true });
  for (const [name, px] of Object.entries(PNGS)) draw(px, join(out, name));

  // icon.ico: a short header, one 16 byte entry for each size, then the pictures (PNG data, as "tauri icon" writes them).
  const sizes = [16, 24, 32, 48, 64, 256];
  const pictures = sizes.map((px) => readFileSync(draw(px, join(work, `ico-${px}.png`))));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((px, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(px === 256 ? 0 : px, at);
    header.writeUInt8(px === 256 ? 0 : px, at + 1);
    header.writeUInt8(0, at + 2);
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(pictures[i].length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += pictures[i].length;
  });
  writeFileSync(join(out, 'icon.ico'), Buffer.concat([header, ...pictures]));

  // icon.icns from the official tool, made from the largest picture.
  const big = draw(1024, join(work, 'icon-1024.png'));
  const toolOut = join(work, 'tool');
  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tauri', 'icon', big, '-o', toolOut], { cwd: desktop, stdio: 'ignore' });
  copyFileSync(join(toolOut, 'icon.icns'), join(out, 'icon.icns'));
  console.log('Icons written to', out);
} finally {
  rmSync(work, { recursive: true, force: true });
}
