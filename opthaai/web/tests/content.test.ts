/**
 * Content checks: every manifest task has a conditions guide entry with a
 * unique anchor, the model card readers cope with the real manifest shapes,
 * and the sitemap lists every route.
 * By Dr. Saad Islam
 */
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { conditionEntries } from '../src/components/content/conditionList.ts'
import { datasetImages, datasetUse, perSourceMetrics, thresholdPercent } from '../src/components/content/modelCard.ts'
import { ALL_CONDITIONS, conditionAnchor, conditionContent, conditionHref } from '../src/content/conditions.ts'
import { DATA_CITATIONS, SOFTWARE_CREDITS } from '../src/content/site.ts'
import { ABNORMAL_KEY, validateManifest, type DatasetSpec } from '../src/lib/manifest.ts'

const manifest = validateManifest(JSON.parse(readFileSync('public/models/manifest.json', 'utf8')))
const DASHES = new RegExp(String.fromCharCode(0x5b, 0x2013, 0x2014, 0x5d))

describe('conditions guide', () => {
  it('covers every disease task of both models', () => {
    for (const kind of ['fundus', 'oct'] as const) {
      for (const t of manifest.models[kind].tasks) {
        if (t.key === ABNORMAL_KEY) continue
        expect(conditionContent(kind, t.key), `${kind}.${t.key}`).toBeDefined()
      }
    }
  })

  it('uses unique anchors, with oct-rvo for the OCT vein occlusion task', () => {
    const anchors = (['fundus', 'oct'] as const).flatMap((k) => conditionEntries(manifest, k).map((e) => e.anchor))
    expect(new Set(anchors).size).toBe(anchors.length)
    expect(conditionAnchor('fundus', 'rvo')).toBe('rvo')
    expect(conditionAnchor('oct', 'rvo')).toBe('oct-rvo')
    expect(conditionHref('oct', 'dme')).toBe('/conditions#dme')
  })

  it('has complete entries and no em or en dashes', () => {
    for (const c of ALL_CONDITIONS) {
      expect(c.summary.length, c.key).toBeGreaterThan(40)
      expect(c.symptoms.length, c.key).toBeGreaterThan(0)
      expect(c.riskFactors.length, c.key).toBeGreaterThan(0)
      expect(c.diagnosis && c.treatment && c.aiLooksFor && c.urgency.text, c.key).toBeTruthy()
      expect(JSON.stringify(c), c.key).not.toMatch(DASHES)
    }
    expect(JSON.stringify([DATA_CITATIONS, SOFTWARE_CREDITS])).not.toMatch(DASHES)
  })

  it('falls back to the guide while the manifest loads', () => {
    expect(conditionEntries(null, 'fundus').length).toBe(ALL_CONDITIONS.filter((c) => c.modality === 'fundus').length)
  })
})

describe('model card readers', () => {
  it('reads dataset image counts as a number or a split object', () => {
    const split = { name: 'x', images: { train: 10, val: 0, test: 5 } } as unknown as DatasetSpec
    expect(datasetImages(split)).toEqual({ train: 10, val: 0, test: 5, total: 15 })
    expect(datasetUse(split)).toBe('training, testing')
    expect(datasetImages({ name: 'y', images: 42 })?.total).toBe(42)
    expect(datasetUse({ name: 'z', use: 'train/test' })).toBe('training, testing')
    expect(datasetImages({ name: 'w' })).toBeNull()
  })

  it('reads per-source metrics defensively', () => {
    expect(perSourceMetrics(null)).toEqual([])
    expect(perSourceMetrics({ per_source: { IDRiD: { auc: 0.9, n_pos: 5, n_neg: 9 }, bad: 3 } })).toEqual([
      { source: 'IDRiD', auc: 0.9, qwk: null, referableAuc: null, nPos: 5, nNeg: 9, n: null },
    ])
  })

  it('formats thresholds as percentages, the way the analyzer shows them', () => {
    expect(thresholdPercent(0.3)).toBe('30%')
    expect(thresholdPercent(0.58)).toBe('58%')
    expect(thresholdPercent(0.072)).toBe('7.2%')
    // Rounded up onto the 0.1-point grid like formatPercent(t, thresholds), never down to "17%".
    expect(thresholdPercent(0.1739)).toBe('17.4%')
    expect(thresholdPercent(0.6)).toBe('60%')
    expect(thresholdPercent(null)).toBe('pending')
  })
})

describe('no em or en dashes anywhere', () => {
  // The site owner's rule, also checked with grep before commits. A grep for
  // U+2013/U+2014 needs a UTF-8 locale and must skip binary model weights
  // (LC_ALL=C.UTF-8 grep -rnIP ...), so this test covers every text file.
  // release/ (npm run package) and shots/ (e2e screenshots) are build and test output.
  const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'ort', 'models', 'release', 'shots'])
  const BINARY = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.onnx', '.wasm', '.woff', '.woff2', '.pdf', '.zip'])
  function textFiles(dir: string): string[] {
    const out: string[] = []
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) out.push(...textFiles(p))
      } else if (!BINARY.has(extname(e.name).toLowerCase())) {
        out.push(p)
      }
    }
    return out
  }
  it('finds none in any text file of the web project', () => {
    const files = [...textFiles('.'), 'public/models/manifest.json']
    expect(files.length).toBeGreaterThan(50)
    const hits = files.filter((f) => DASHES.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
})

describe('site-wide claims', () => {
  function srcFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name)
      return e.isDirectory() ? srcFiles(p) : ['.ts', '.tsx'].includes(extname(e.name)) ? [p] : []
    })
  }
  /** Source text with JSX line breaks and indentation folded to single spaces. */
  const sources = srcFiles('src').map((f) => ({ f, text: readFileSync(f, 'utf8').replace(/\s+/g, ' ') }))

  it('never says the models were trained only on adults (they were not validated for children)', () => {
    expect(sources.length).toBeGreaterThan(50)
    const hits = sources.filter(({ text }) => /trained (only )?on (images of )?adults/i.test(text)).map(({ f }) => f)
    expect(hits).toEqual([])
  })
})

describe('sitemap', () => {
  it('lists every route of the app on https://opthaai.com', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    const block = app.slice(app.indexOf('export const ROUTES'), app.indexOf('] as const'))
    const routes = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1])
    const sitemap = readFileSync('public/sitemap.xml', 'utf8')
    expect(routes.length).toBeGreaterThan(5)
    for (const r of routes) expect(sitemap).toContain(`<loc>https://opthaai.com${r}</loc>`)
  })
})
