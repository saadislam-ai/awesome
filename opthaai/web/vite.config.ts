/**
 * Vite configuration for OpthaAI (By Dr. Saad Islam).
 *
 * Security headers come from public/.htaccess (the production web server
 * rules, read by scripts/htaccess.ts), so local servers can never drift from
 * production:
 * - `vite preview` (used by the e2e suite) sends every header of the
 *   `Header always set` lines: Content-Security-Policy, Permissions-Policy,
 *   X-Frame-Options, the cross-origin isolation headers (COOP, COEP, CORP),
 *   X-Content-Type-Options and Referrer-Policy. The built site is therefore
 *   tested under the production CSP.
 * - `vite dev` sends the same headers except Content-Security-Policy, which
 *   would block the dev server's hot reload (inline React Refresh preamble,
 *   websocket). crossOriginIsolated is still true in dev, so onnxruntime-web
 *   can use multithreaded WebAssembly.
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readHtaccess, siteHeadersOf } from './scripts/htaccess.ts'

/** Production headers, for `vite preview`. */
export const previewHeaders: Record<string, string> = siteHeadersOf(readHtaccess().rules)

/** The same without the CSP, for the dev server (the CSP breaks hot reload). */
export const devHeaders: Record<string, string> = Object.fromEntries(
  Object.entries(previewHeaders).filter(([k]) => k.toLowerCase() !== 'content-security-policy'),
)

// Use the onnxruntime-web build that loads its WebAssembly glue from
// ort.env.wasm.wasmPaths (/ort/, filled by `npm run prepare-ort`) instead of the
// bundle variant that inlines a second copy of the glue code.
const ortWasmEntry = fileURLToPath(
  new URL('./node_modules/onnxruntime-web/dist/ort.wasm.min.mjs', import.meta.url),
)

const ortDir = fileURLToPath(new URL('./public/ort/', import.meta.url))

// Size of the WebAssembly runtime the worker downloads with progress (see
// src/lib/runtime.ts): part of the first-run download stated to users.
const ortWasmFile = fileURLToPath(
  new URL('./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url),
)
const ortWasmBytes = existsSync(ortWasmFile) ? statSync(ortWasmFile).size : 0

/**
 * Dev only: serve /ort/* (the onnxruntime-web runtime copied by prepare-ort)
 * as raw files. In dev, Vite tags the runtime's dynamic import() with
 * `?import` and then refuses to serve a public/ file as a module.
 * Production and `vite preview` serve public files directly.
 */
function serveOrtRaw(): Plugin {
  const types: Record<string, string> = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm' }
  return {
    name: 'opthaai-serve-ort-raw',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        if (!url.startsWith('/ort/')) return next()
        const name = basename(url.split('?')[0])
        const file = join(ortDir, name)
        const ext = name.slice(name.lastIndexOf('.'))
        if (!types[ext] || !existsSync(file)) return next()
        res.statusCode = 200
        res.setHeader('Content-Type', types[ext])
        res.setHeader('Content-Length', String(statSync(file).size))
        res.setHeader('Cache-Control', 'no-cache')
        for (const [k, v] of Object.entries(devHeaders)) res.setHeader(k, v)
        createReadStream(file).pipe(res)
      })
    },
  }
}

export default defineConfig({
  plugins: [serveOrtRaw(), react(), tailwindcss()],
  define: {
    __ORT_WASM_BYTES__: JSON.stringify(ortWasmBytes),
  },
  resolve: {
    alias: [{ find: /^onnxruntime-web\/wasm$/, replacement: ortWasmEntry }],
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  worker: {
    format: 'es',
  },
  server: {
    headers: devHeaders,
  },
  preview: {
    headers: previewHeaders,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
  },
})
