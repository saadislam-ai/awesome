/**
 * Upload package for ChemiCloud (cPanel): `npm run package` builds the site,
 * then this script checks dist/ and writes
 *
 *   release/opthaai-site-<version>.zip
 *
 * with the contents of dist/ at the root of the zip (index.html, .htaccess,
 * assets/, models/, ort/, ...), ready to upload with cPanel's File Manager and
 * Extract into the document root of opthaai.com. Folders get permission 755
 * and files 644, which is what cPanel servers expect.
 *
 *   node scripts/package-site.mjs [distDir]
 *
 * Nothing but Node itself is needed (the zip is written here, with Node's
 * zlib). checkDist() is shared with scripts/deploy-rsync.mjs.
 *
 * By Dr. Saad Islam
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { crc32, deflateRawSync } from 'node:zlib'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HTACCESS_URL, lintHtaccess } from './htaccess.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

/** Files that must be in a complete build (beside the page files and the models of the manifest). */
const REQUIRED = ['index.html', '404.html', '.htaccess', 'models/manifest.json', 'ort/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.wasm']

/**
 * Problems that make `dist` unfit to upload: a missing file, a model the
 * manifest names that is not there, an .htaccess that differs from
 * public/.htaccess or fails lintHtaccess. Empty when it is complete.
 */
export function checkDist(dist) {
  const problems = []
  if (!existsSync(join(dist, 'index.html'))) return [`${dist} has no index.html: run npm run build first`]
  for (const f of REQUIRED) if (!existsSync(join(dist, f))) problems.push(`missing ${f}`)
  const htaccess = join(dist, '.htaccess')
  if (existsSync(htaccess)) {
    const text = readFileSync(htaccess, 'utf8')
    if (text !== readFileSync(HTACCESS_URL, 'utf8')) problems.push('.htaccess differs from public/.htaccess: run npm run build again')
    for (const p of lintHtaccess(text)) problems.push(`.htaccess: ${p}`)
  }
  const manifestFile = join(dist, 'models', 'manifest.json')
  if (existsSync(manifestFile)) {
    try {
      const m = JSON.parse(readFileSync(manifestFile, 'utf8'))
      for (const f of [m.gate?.file, m.models?.fundus?.file, m.models?.oct?.file]) {
        if (!f || !existsSync(join(dist, 'models', f))) problems.push(`the manifest names a model file that is missing: models/${f}`)
      }
    } catch (e) {
      problems.push(`models/manifest.json cannot be read (${e instanceof Error ? e.message : e})`)
    }
  }
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  for (const m of html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)) {
    if (!existsSync(join(dist, m[1]))) problems.push(`index.html loads ${m[1]}, which is missing`)
  }
  return problems
}

/** Every file and folder under `dir` (paths relative to it, with "/"), folders first, sorted. */
function listTree(dir) {
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, e.name)
      const rel = relative(dir, p).split(sep).join('/')
      if (e.isDirectory()) {
        out.push({ path: `${rel}/`, dir: true, abs: p })
        walk(p)
      } else if (e.isFile()) {
        out.push({ path: rel, dir: false, abs: p })
      }
    }
  }
  walk(dir)
  return out
}

/** MS-DOS date and time of a file (what zip headers store). */
function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

/** Already compressed formats: stored as they are. */
const STORE = /\.(png|jpe?g|gif|webp|ico|woff2?|zip|gz|br)$/i

/**
 * Writes a zip of everything in `dir` to `file` (deflate, or store for images
 * and other compressed files; Unix permissions 755 for folders, 644 for files).
 */
export function writeZip(dir, file) {
  const parts = []
  const central = []
  let offset = 0
  for (const entry of listTree(dir)) {
    const name = Buffer.from(entry.path, 'utf8')
    const { time, date } = dosDateTime(statSync(entry.abs).mtime)
    const data = entry.dir ? Buffer.alloc(0) : readFileSync(entry.abs)
    const store = entry.dir || STORE.test(entry.path)
    const body = store ? data : deflateRawSync(data, { level: 9 })
    const method = store ? 0 : 8
    const crc = entry.dir ? 0 : crc32(data)
    if (data.length >= 0xffffffff || offset >= 0xffffffff) throw new Error('package too large for a zip without ZIP64')

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed: 2.0
    local.writeUInt16LE(0x0800, 6) // names are UTF-8
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, name, body)

    const mode = entry.dir ? 0o40755 : 0o100644
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE((3 << 8) | 20, 4) // made by: Unix, zip 2.0
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt16LE(time, 12)
    cd.writeUInt16LE(date, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(body.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt16LE(0, 30) // extra
    cd.writeUInt16LE(0, 32) // comment
    cd.writeUInt16LE(0, 34) // disk
    cd.writeUInt16LE(0, 36) // internal attributes
    cd.writeUInt32LE(((mode << 16) | (entry.dir ? 0x10 : 0)) >>> 0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, name)

    offset += local.length + name.length + body.length
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0)
  const count = central.length / 2
  if (count > 0xffff) throw new Error('too many files for a zip without ZIP64')
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(count, 8)
  end.writeUInt16LE(count, 10)
  end.writeUInt32LE(cdSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  writeFileSync(file, Buffer.concat([...parts, ...central, end]))
  return { entries: count, files: listTree(dir).filter((e) => !e.dir).length }
}

function megabytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function main() {
  const dist = resolve(process.argv[2] || join(root, 'dist'))
  const problems = checkDist(dist)
  if (problems.length > 0) {
    console.error(`package-site: ${dist} is not ready to upload:\n  ${problems.join('\n  ')}`)
    process.exit(1)
  }
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const outDir = join(root, 'release')
  mkdirSync(outDir, { recursive: true })
  const zip = join(outDir, `opthaai-site-${version}.zip`)
  rmSync(zip, { force: true })
  const { files } = writeZip(dist, zip)
  const unpacked = listTree(dist)
    .filter((e) => !e.dir)
    .reduce((n, e) => n + statSync(e.abs).size, 0)
  console.log(`
package-site: wrote ${relative(process.cwd(), zip) || zip}
  ${files} files, ${megabytes(statSync(zip).size)} (${megabytes(unpacked)} unpacked), including .htaccess

Upload with cPanel File Manager (ChemiCloud):
  1. Log in to cPanel and open Files > File Manager.
  2. Settings (top right): tick "Show Hidden Files (dotfiles)", so you can see .htaccess.
  3. Open the document root of opthaai.com: public_html if it is the main domain
     of the cPanel account, otherwise the folder shown next to the domain in
     cPanel > Domains.
  4. Upload: choose ${zip.split(sep).pop()} and wait for 100%.
  5. Back in the folder, select the zip, choose Extract and extract it into the
     same folder (the document root). Allow it to replace existing files.
  6. Check that index.html, .htaccess, assets/, models/ and ort/ are now directly
     in the document root (not inside a subfolder), then delete the zip.
  7. Open https://opthaai.com/analyze and try a sample image.

When updating, do not delete the old files in assets/ and ort/ for a few days:
tabs opened before the update still use them (the site detects the update and
offers Reload). Delete the old ones after that.

With SSH instead: npm run deploy:rsync (see README.md, Deploy).
`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
