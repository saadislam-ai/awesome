/**
 * Hosting configuration: model file URLs and their caching (vercel.json),
 * and the security headers shared by vercel.json and `vite preview`.
 *
 * vercel.json `source` patterns use path-to-regexp syntax. `toRegExp` below
 * converts the two forms used for /models (a literal path, and one named
 * parameter with a custom pattern) the way path-to-regexp does, with Vercel's
 * options (case sensitive, strict).
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import config, { devHeaders, previewHeaders, REQUIRED_SECURITY_HEADERS, siteHeadersFromVercel } from '../vite.config.ts'
import { isContentHashedModelFile, isSafeModelFileName, modelFileUrl } from '../src/lib/model-files.ts'

interface Rule {
  source: string
  headers: Array<{ key: string; value: string }>
}
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { headers: Rule[] }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

function toRegExp(source: string): RegExp {
  const m = source.match(/^(.*):[A-Za-z_]+\((.*)\)$/)
  if (m) return new RegExp(`^${escape(m[1])}(?:${m[2]})$`)
  if (/[:(*]/.test(source)) throw new Error(`unsupported pattern in this test: ${source}`)
  return new RegExp(`^${escape(source)}$`)
}

const modelRules = vercel.headers
  .filter((r) => r.source.startsWith('/models/'))
  .map((r) => ({ ...r, re: toRegExp(r.source), cache: r.headers.find((h) => h.key === 'Cache-Control')?.value ?? '' }))

function cacheOf(path: string): string {
  const hits = modelRules.filter((r) => r.re.test(path))
  expect(hits.map((h) => h.source), `exactly one cache rule for ${path}`).toHaveLength(1)
  return hits[0].cache
}

describe('model files', () => {
  it('recognises content-hashed names from training/make_manifest.py', () => {
    for (const f of ['fundus-1a2b3c4d.onnx', 'gate-0123abcd.onnx', 'oct-deadbeef.onnx', 'fundus-b0-1a2b3c4d.onnx']) {
      expect(isContentHashedModelFile(f), f).toBe(true)
    }
    for (const f of ['gate.onnx', 'fundus.onnx', 'fundus-1a2b3c4.onnx', 'fundus-1A2B3C4D.onnx', 'fundus-1a2b3c4d.onnx.bak']) {
      expect(isContentHashedModelFile(f), f).toBe(false)
    }
  })

  it('loads models by the manifest file name, with ?v= only for unhashed names', () => {
    expect(modelFileUrl('/', 'fundus-1a2b3c4d.onnx', '2026.12.0')).toBe('/models/fundus-1a2b3c4d.onnx')
    expect(modelFileUrl('/', 'gate.onnx', 'stub')).toBe('/models/gate.onnx?v=stub')
    expect(modelFileUrl('/app', 'gate.onnx', '1 2')).toBe('/app/models/gate.onnx?v=1%202')
  })

  it('refuses names that are not plain file names', () => {
    for (const f of ['../secret.onnx', 'a/b.onnx', 'https://evil.example/x.onnx', '', '.onnx', 'x.onnx?y=1']) {
      expect(isSafeModelFileName(f), f).toBe(false)
      expect(() => modelFileUrl('/', f, 'v')).toThrow(/Invalid model file name/)
    }
  })
})

describe('vercel.json caching of /models', () => {
  it('always revalidates the manifest', () => {
    expect(cacheOf('/models/manifest.json')).toBe('no-cache')
  })

  it('caches hashed model files for a year as immutable', () => {
    for (const f of ['fundus-1a2b3c4d.onnx', 'gate-0123abcd.onnx', 'oct-deadbeef.onnx']) {
      const c = cacheOf(`/models/${f}`)
      expect(c).toMatch(/max-age=31536000/)
      expect(c).toMatch(/immutable/)
    }
  })

  it('gives unhashed names (the demo stubs) a short must-revalidate cache', () => {
    for (const f of ['gate.onnx', 'fundus.onnx', 'oct.onnx', 'fundus-1A2B3C4D.onnx', 'manifest.json.bak']) {
      const c = cacheOf(`/models/${f}`)
      expect(c).toMatch(/must-revalidate/)
      expect(c).not.toMatch(/immutable/)
      const age = Number(c.match(/max-age=(\d+)/)?.[1])
      expect(age).toBeLessThanOrEqual(3600)
    }
  })

  it('agrees with the client on which names are hashed', () => {
    for (const f of ['fundus-1a2b3c4d.onnx', 'gate.onnx', 'oct-deadbeef.onnx', 'x-1a2b3c4.onnx']) {
      expect(/immutable/.test(cacheOf(`/models/${f}`)), f).toBe(isContentHashedModelFile(f))
    }
  })
})

describe('security headers', () => {
  it('vercel.json sends every security header on every path', () => {
    const h = siteHeadersFromVercel(vercel)
    for (const k of REQUIRED_SECURITY_HEADERS) expect(h[k], k).toBeTruthy()
    expect(h['Content-Security-Policy']).toMatch(/worker-src 'self' blob:/)
    expect(h['Content-Security-Policy']).toMatch(/script-src 'self' 'wasm-unsafe-eval'/)
    expect(h['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    expect(h['Cross-Origin-Opener-Policy']).toBe('same-origin')
  })

  it('vite preview sends exactly the production headers, read from vercel.json', () => {
    expect(previewHeaders).toEqual(siteHeadersFromVercel(vercel))
    expect(config.preview?.headers).toEqual(previewHeaders)
  })

  it('the dev server keeps cross-origin isolation but sends no CSP (it would break hot reload)', () => {
    const dev = config.server?.headers as Record<string, string>
    expect(dev).toEqual(devHeaders)
    expect(Object.keys(dev).some((k) => k.toLowerCase() === 'content-security-policy')).toBe(false)
    expect(dev['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(dev['Cross-Origin-Embedder-Policy']).toBe('require-corp')
  })

  it('fails loudly when a header is missing from vercel.json', () => {
    expect(() => siteHeadersFromVercel({ headers: [{ source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] }] })).toThrow(
      /Content-Security-Policy/,
    )
    expect(() => siteHeadersFromVercel({ headers: [] })).toThrow(/no site-wide/)
  })
})
