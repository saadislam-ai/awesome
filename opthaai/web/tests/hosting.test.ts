/**
 * Hosting configuration: model file URLs and their caching, and the security
 * headers shared by public/.htaccess (the production web server rules) and
 * `vite preview`.
 *
 * The cache classes are read from .htaccess with scripts/htaccess.ts: the
 * `SetEnvIf Request_URI` patterns are the Apache (PCRE) regular expressions
 * the server uses, so this checks the server's own rules. tests/apache-check.mjs
 * checks the same on a real Apache server.
 *
 * By Dr. Saad Islam
 */
import { describe, expect, it } from 'vitest'
import config, { devHeaders, previewHeaders } from '../vite.config.ts'
import { cacheClassesFor, cacheControlFor, lintHtaccess, parseHtaccess, readHtaccess, REQUIRED_SECURITY_HEADERS, siteHeadersOf } from '../scripts/htaccess.ts'
import { isContentHashedModelFile, isSafeModelFileName, modelFileUrl } from '../src/lib/model-files.ts'

const { rules } = readHtaccess()

/** Cache-Control of a model file path (exactly one cache class must match it). */
function cacheOf(path: string): string {
  const hits = cacheClassesFor(rules, path)
  expect(hits.map((h) => h.env), `exactly one cache class for ${path}`).toHaveLength(1)
  return cacheControlFor(rules, path, path) ?? ''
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

describe('.htaccess caching of /models', () => {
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
  it('.htaccess sends every security header on every response', () => {
    const h = siteHeadersOf(rules)
    for (const k of REQUIRED_SECURITY_HEADERS) expect(h[k], k).toBeTruthy()
    expect(h['Content-Security-Policy']).toMatch(/worker-src 'self' blob:/)
    expect(h['Content-Security-Policy']).toMatch(/script-src 'self' 'wasm-unsafe-eval'/)
    expect(h['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    expect(h['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(h['Cross-Origin-Resource-Policy']).toBe('same-origin')
  })

  it('vite preview sends exactly the production headers, read from .htaccess', () => {
    expect(previewHeaders).toEqual(siteHeadersOf(rules))
    expect(config.preview?.headers).toEqual(previewHeaders)
  })

  it('the dev server keeps cross-origin isolation but sends no CSP (it would break hot reload)', () => {
    const dev = config.server?.headers as Record<string, string>
    expect(dev).toEqual(devHeaders)
    expect(Object.keys(dev).some((k) => k.toLowerCase() === 'content-security-policy')).toBe(false)
    expect(dev['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(dev['Cross-Origin-Embedder-Policy']).toBe('require-corp')
  })

  it('fails loudly when a header is missing from .htaccess', () => {
    expect(() => siteHeadersOf(parseHtaccess('Header always set X-Frame-Options "DENY"'))).toThrow(/Content-Security-Policy/)
    expect(() => siteHeadersOf(parseHtaccess('# Header always set X-Frame-Options "DENY"'))).toThrow(/X-Frame-Options/)
  })

  it('passes the .htaccess safety checks (no 500 on Apache or LiteSpeed, ASCII only)', () => {
    expect(lintHtaccess(readHtaccess().text)).toEqual([])
  })

  it('catches .htaccess lines that would take the site down', () => {
    const ok = '# OpthaAI, by Dr. Saad Islam\n'
    expect(lintHtaccess(`${ok}RewriteEngine On\n`)).toEqual(['RewriteEngine must be inside <IfModule mod_rewrite.c>'])
    expect(lintHtaccess(`${ok}<IfModule mod_headers.c>\nHeader always set A "1"\n`)).toEqual(['<ifmodule mod_headers.c> is never closed'])
    expect(lintHtaccess(`${ok}Options +FollowSymLinks\n`).join()).toMatch(/cPanel servers allow only some Options/)
    expect(lintHtaccess(`${ok}<IfModule mod_headers.c>\nHeader always edit Set-Cookie a b\n</IfModule>\n`).join()).toMatch(/Header edit/)
    expect(lintHtaccess(`${ok}<If "%{HTTPS} == 'on'">\n</If>\n`).join()).toMatch(/<If>/)
    expect(lintHtaccess(`${ok}<IfModule mod_filter.c>\nAddOutputFilterByType DEFLATE text/html\n</IfModule>\n`)).toEqual([
      'DEFLATE must be inside <IfModule mod_deflate.c>',
    ])
    expect(lintHtaccess(`# OpthaAI ${String.fromCharCode(0x2014)} by Dr. Saad Islam\n`)).toHaveLength(2)
  })

  it('reads only unconditional site-wide headers as site headers', () => {
    const r = parseHtaccess(
      [
        'Header always set A "1"',
        'Header set Cache-Control "no-cache" env=X',
        '<FilesMatch "\\.html$">',
        '  Header always set Cache-Control "no-store"',
        '</FilesMatch>',
        'SetEnvIf Request_URI "^/x/" X',
      ].join('\n'),
    )
    expect(r.siteHeaders).toEqual({ A: '1' })
    expect(cacheControlFor(r, '/x/a.js', 'a.js')).toBe('no-cache')
    expect(cacheControlFor(r, '/x/a.html', 'a.html')).toBe('no-store')
    expect(cacheControlFor(r, '/y', 'y.png')).toBeNull()
  })
})
