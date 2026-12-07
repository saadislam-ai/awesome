// Copies the onnxruntime-web WebAssembly runtime into public/ort/ so it is
// self-hosted (same origin, required by COEP: require-corp).
// The site sets ort.env.wasm.wasmPaths = '/ort/'. By Dr. Saad Islam.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// onnxruntime-web does not export package.json, so locate it directly.
const pkgDir = join(root, 'node_modules', 'onnxruntime-web')
const pkgJson = join(pkgDir, 'package.json')
if (!existsSync(pkgJson)) {
  console.error('[prepare-ort] onnxruntime-web is not installed, run npm install first')
  process.exit(1)
}
const dist = join(pkgDir, 'dist')
const out = join(root, 'public', 'ort')

// Only the plain WASM (CPU) build is used: executionProviders: ['wasm'].
const files = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']

mkdirSync(out, { recursive: true })
let copied = 0
for (const f of files) {
  const src = join(dist, f)
  const dst = join(out, f)
  if (!existsSync(src)) {
    console.error(`[prepare-ort] missing ${src}`)
    process.exit(1)
  }
  const s = statSync(src)
  if (existsSync(dst)) {
    const d = statSync(dst)
    if (d.size === s.size && d.mtimeMs >= s.mtimeMs) continue
  }
  copyFileSync(src, dst)
  copied++
}
const version = JSON.parse(readFileSync(pkgJson, 'utf8')).version
console.log(`[prepare-ort] onnxruntime-web ${version}: ${copied} file(s) copied to public/ort/`)
