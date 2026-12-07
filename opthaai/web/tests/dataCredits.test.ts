/**
 * About page dataset credits: read from the manifest like the Models page,
 * with the hand-written citations of content/site.ts added, and falling back
 * to those citations while the manifest lists no datasets. Every dataset must
 * show a license.
 * By Dr. Saad Islam
 */
import { existsSync, readFileSync } from 'node:fs'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  creditsSourceText,
  dataCredits,
  datasetUsage,
  findCitation,
  normalizeUrl,
  type DataCredits,
} from '../src/components/content/dataCredits.ts'
import { DATA_CITATIONS } from '../src/content/site.ts'
import { validateManifest, type DatasetSpec, type Manifest } from '../src/lib/manifest.ts'

const STUB = JSON.parse(readFileSync('tests/fixtures/manifest-stub.json', 'utf8')) as Record<string, unknown>
/** A manifest in the full schema of training/make_manifest.py, with made-up numbers. */
const FULL_SCHEMA = 'tests/fixtures/manifest-full-schema.json'
const MAKE_MANIFEST = '../training/make_manifest.py'

function manifestWith(patch: (m: Record<string, any>) => void): Manifest {
  const m = structuredClone(STUB) as Record<string, any>
  patch(m)
  return validateManifest(m)
}

/** DATASETS and PRETRAINED of training/make_manifest.py, read from its source. */
function makeManifestDatasets(): { fundus: DatasetSpec[]; oct: DatasetSpec[]; pretrained: DatasetSpec[] } {
  const src = readFileSync(MAKE_MANIFEST, 'utf8')
  const datasets = src.slice(src.indexOf('DATASETS = {'), src.indexOf('PRETRAINED = ['))
  const pretrainedAt = src.indexOf('PRETRAINED = [')
  const pretrained = src.slice(pretrainedAt, src.indexOf('\n]', pretrainedAt))
  const octAt = datasets.indexOf('"oct": [')
  const entries = (text: string): DatasetSpec[] =>
    text
      .split('dict(')
      .slice(1)
      .map((chunk) => {
        const field = (k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(chunk)?.[1]
        return { name: field('name') ?? '', license: field('license'), url: field('url') }
      })
  return { fundus: entries(datasets.slice(0, octAt)), oct: entries(datasets.slice(octAt)), pretrained: entries(pretrained) }
}

/**
 * Server-renders the About page credit list. The component is imported at run
 * time because the tests' tsconfig (tsconfig.node.json) has no JSX setting and
 * so cannot type-check a static .tsx import; Vitest transforms it either way.
 */
async function render(manifest: Manifest | null): Promise<string> {
  const path = '../src/components/content/DataCreditList.tsx'
  const { DataCreditList } = (await import(/* @vite-ignore */ path)) as { DataCreditList: FunctionComponent<{ credits: DataCredits }> }
  return renderToStaticMarkup(createElement(DataCreditList, { credits: dataCredits(manifest) }))
}

describe('About page dataset credits', () => {
  it('falls back to the hand-written list while the manifest is loading or lists no datasets', () => {
    for (const manifest of [null, validateManifest(structuredClone(STUB))]) {
      const credits = dataCredits(manifest)
      expect(credits.fromManifest).toBe(false)
      expect(credits.groups.map((g) => g.key)).toEqual(['fundus', 'oct', 'gate'])
      expect(credits.groups.flatMap((g) => g.credits).length).toBe(DATA_CITATIONS.length)
      for (const c of credits.groups.flatMap((g) => g.credits)) {
        expect(c.license, c.name).toBeTruthy()
        expect(c.reference, c.name).toBeTruthy()
        expect(c.usage).toBeNull()
      }
      expect(creditsSourceText(credits, manifest?.version ?? null)).toMatch(/once the trained models are installed/)
    }
  })

  it('gives every hand-written citation a license and a group', () => {
    for (const c of DATA_CITATIONS) {
      expect(c.license.trim(), c.name).not.toBe('')
      expect(['fundus', 'oct', 'gate']).toContain(c.group)
    }
  })

  it('reads names, licenses and image counts from the manifest and adds the matching citation', async () => {
    const manifest = manifestWith((m) => {
      m.models.fundus.datasets = [
        {
          name: 'ODIR-5K (Ocular Disease Intelligent Recognition)',
          license: 'MIT (Hugging Face mirror bumbledeep/odir)',
          url: 'https://huggingface.co/datasets/bumbledeep/odir',
          images: { train: 1920, val: 640, test: 640 },
        },
        { name: 'Messidor-2', license: 'Messidor-2 research licence (ADCIS)', url: 'https://www.adcis.net/en/third-party/messidor2/', images: { train: 0, val: 0, test: 1744 } },
        { name: 'IDRiD (Indian Diabetic Retinopathy Image Dataset)', license: 'CC BY 4.0', url: 'https://idrid.grand-challenge.org/', images: { train: 0, val: 0, test: 0 } },
        { name: 'A new dataset', url: 'https://example.org/new', images: 12, note: 'Split per image, so its results may be optimistic.' },
        { license: 'no name: skipped' },
        'not an object',
      ]
      m.pretrained = [{ name: 'timm weights', license: 'Apache 2.0', url: 'https://huggingface.co/timm' }, { license: 'no name' }]
    })
    const credits = dataCredits(manifest)
    expect(credits.fromManifest).toBe(true)
    const fundus = credits.groups.find((g) => g.key === 'fundus')!
    expect(fundus.fromManifest).toBe(true)
    expect(fundus.credits.map((c) => c.name)).toEqual([
      'ODIR-5K (Ocular Disease Intelligent Recognition)',
      'Messidor-2',
      'IDRiD (Indian Diabetic Retinopathy Image Dataset)',
      'A new dataset',
    ])
    const [odir, messidor, idrid, extra] = fundus.credits
    // License and link from the manifest; role and reference from site.ts.
    expect(odir.license).toBe('MIT (Hugging Face mirror bumbledeep/odir)')
    expect(odir.url).toBe('https://huggingface.co/datasets/bumbledeep/odir')
    expect(odir.reference).toMatch(/Peking University/)
    expect(odir.referenceUrl).toBe('https://odir2019.grand-challenge.org/')
    expect(odir.usage).toBe('3,200 images used (1,920 training, 640 validation, 640 test)')
    expect(messidor.referenceUrl).toBeNull()
    expect(messidor.usage).toBe('1,744 images used, all for testing')
    expect(idrid.reference).toMatch(/Porwal P/)
    expect(idrid.usage).toBe('Not used to train or test this model version')
    // No citation and no license in the manifest: still listed, license "not stated".
    expect(extra).toMatchObject({ role: null, reference: null, license: null, usage: '12 images used' })
    // The manifest's dataset caveat is credited with the dataset.
    expect(extra.note).toBe('Split per image, so its results may be optimistic.')
    expect(odir.note).toBeNull()
    // The OCT model and the image type check have no manifest datasets: hand-written list.
    expect(credits.groups.find((g) => g.key === 'oct')!.fromManifest).toBe(false)
    expect(credits.groups.find((g) => g.key === 'gate')!.credits.map((c) => c.name)).toEqual(
      DATA_CITATIONS.filter((c) => c.group === 'gate').map((c) => c.name),
    )
    expect(credits.pretrained).toEqual([{ name: 'timm weights', license: 'Apache 2.0', url: 'https://huggingface.co/timm' }])
    expect(creditsSourceText(credits, manifest.version)).toBe(
      `The datasets of the fundus photo model, with their licenses and the number of images used, are read from the installed model version (${manifest.version}).`,
    )
    const html = await render(manifest)
    expect(html).toContain('License: not stated')
    expect(html).toContain('Starting weights')
    expect(html).toContain('data-testid="dataset-credit-note"')
    expect(html).toContain('Split per image, so its results may be optimistic.')
  })

  it('uses gate datasets from the manifest when a future manifest lists them', () => {
    const manifest = manifestWith((m) => {
      m.gate.datasets = [{ name: 'Imagenette', license: 'Apache 2.0', url: 'https://github.com/fastai/imagenette', images: { train: 900, val: 100, test: 100 } }]
    })
    const gate = dataCredits(manifest).groups.find((g) => g.key === 'gate')!
    expect(gate.fromManifest).toBe(true)
    expect(gate.credits).toHaveLength(1)
    expect(gate.credits[0].reference).toMatch(/Howard J/)
  })

  it('matches citations by URL or by name, never by a longer word', () => {
    expect(normalizeUrl('https://www.Example.org/a/?x=1#y')).toBe('example.org/a')
    expect(findCitation({ name: 'EyePACS (Kaggle Diabetic Retinopathy Detection, subset)' }, 'fundus')?.name).toBe('EyePACS')
    expect(findCitation({ name: 'EyePACS-AIROGS-light' }, 'fundus')).toBeUndefined()
    expect(findCitation({ name: 'Something else', url: 'http://data.mendeley.com/datasets/rscbjbr9sj/3/' }, 'oct')?.name).toBe(
      'Kermany et al. 2018 (OCT)',
    )
  })

  it('describes image use for every shape of the images field', () => {
    expect(datasetUsage({ name: 'a' })).toBeNull()
    expect(datasetUsage({ name: 'a', use: 'train/test' })).toBe('Used for training, testing')
    expect(datasetUsage({ name: 'a', images: 1 })).toBe('1 image used')
    expect(datasetUsage({ name: 'a', images: 5, use: 'test' })).toBe('5 images used (testing)')
    expect(datasetUsage({ name: 'a', images: { train: 10, val: 0, test: 5 } } as unknown as DatasetSpec)).toBe(
      '15 images used (10 training, 5 test)',
    )
    expect(datasetUsage({ name: 'a', images: { train: 7 } } as unknown as DatasetSpec)).toBe('7 images used, all for training')
  })

  it.skipIf(!existsSync(MAKE_MANIFEST))('matches every dataset make_manifest.py records and shows its license', async () => {
    const recorded = makeManifestDatasets()
    expect(recorded.fundus.length).toBeGreaterThan(5)
    expect(recorded.oct.length).toBeGreaterThan(1)
    for (const kind of ['fundus', 'oct'] as const) {
      for (const d of recorded[kind]) {
        expect(d.license, d.name).toBeTruthy()
        const c = findCitation(d, kind)
        expect(c, `${kind}: ${d.name}`).toBeDefined()
        expect(c!.group, d.name).toBe(kind)
      }
    }
    const manifest = manifestWith((m) => {
      m.models.fundus.datasets = recorded.fundus.map((d) => ({ ...d, images: { train: 10, val: 2, test: 3 } }))
      m.models.oct.datasets = recorded.oct.map((d) => ({ ...d, images: { train: 10, val: 2, test: 3 } }))
      m.pretrained = recorded.pretrained
    })
    const credits = dataCredits(manifest)
    for (const g of credits.groups.filter((x) => x.key !== 'gate')) {
      expect(g.fromManifest).toBe(true)
      for (const c of g.credits) {
        expect(c.role, c.name).toBeTruthy()
        expect(c.reference, c.name).toBeTruthy()
      }
    }
    const html = await render(manifest)
    for (const d of [...recorded.fundus, ...recorded.oct]) {
      expect(html).toContain(`License: ${escapeHtml(d.license!)}`)
    }
    for (const p of recorded.pretrained) expect(html).toContain(escapeHtml(p.license!))
    // The AIROGS paper citation is kept next to the manifest entry.
    expect(html).toMatch(/AIROGS: Artificial Intelligence for RObust Glaucoma Screening challenge/)
    // The glaucoma components are listed once: by the manifest name, not again by the reference.
    expect(html.split('PAPILA').length - 1).toBe(1)
    expect((await render(null)).split('PAPILA').length - 1).toBe(1)
  })

  it('renders a full-schema manifest with a license for every dataset', async () => {
    const manifest = validateManifest(JSON.parse(readFileSync(FULL_SCHEMA, 'utf8')))
    const credits = dataCredits(manifest)
    expect(credits.fromManifest).toBe(true)
    const html = await render(manifest)
    for (const kind of ['fundus', 'oct'] as const) {
      for (const d of manifest.models[kind].datasets) {
        expect(html).toContain(escapeHtml(d.name))
        expect(html).toContain(`License: ${escapeHtml(d.license!)}`)
      }
    }
    expect(html).toContain('Starting weights')
    expect(html).not.toContain('License: not stated')
  })
})

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
}
