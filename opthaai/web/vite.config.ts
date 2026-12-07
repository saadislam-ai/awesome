/**
 * Vite configuration for OpthaAI (By Dr. Saad Islam).
 *
 * The dev server and the preview server send the same cross-origin isolation
 * headers as production (see vercel.json) so that `crossOriginIsolated` is true
 * locally and onnxruntime-web can use multithreaded WebAssembly.
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const isolationHeaders: Record<string, string> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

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
        for (const [k, v] of Object.entries(isolationHeaders)) res.setHeader(k, v)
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
    headers: isolationHeaders,
  },
  preview: {
    headers: isolationHeaders,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
  },
})
