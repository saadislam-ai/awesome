/**
 * Dataset credits for the About page, read from the manifest of the installed
 * model version like the Models page: each dataset's name, link, license and
 * image counts come from `models.<kind>.datasets` (and `gate.datasets` when a
 * future manifest lists them), and the pretrained weights from
 * `manifest.pretrained`. The hand-written citation in content/site.ts that
 * matches a dataset adds what the manifest does not carry: what the images
 * are and the formal reference.
 *
 * While the manifest is loading, failed to load or lists no datasets for a
 * model (stub models), that model's datasets fall back to the hand-written
 * list. The image type check falls back to it whenever the manifest lists no
 * datasets for it, which is the case for every manifest written so far.
 *
 * By Dr. Saad Islam
 */
import { DATA_CITATIONS, type Citation, type CitationGroup } from '../../content/site.ts'
import type { DatasetSpec, Manifest } from '../../lib/manifest.ts'
import { datasetImages, datasetNote, datasetUse, pretrainedWeights, type PretrainedSpec } from './modelCard.ts'

export interface DatasetCredit {
  name: string
  /** Link to the dataset. */
  url: string | null
  license: string | null
  /** What the images are, from the matching hand-written citation. */
  role: string | null
  /** Formal reference, from the matching hand-written citation. */
  reference: string | null
  /** Link of the citation (for example a paper DOI) when it differs from `url`. */
  referenceUrl: string | null
  /** How many images the installed model version used (see `datasetUsage`); null when not known. */
  usage: string | null
  /**
   * The manifest's caveat for this dataset (`note`), for example that it was
   * split per image because it has no patient IDs, so its results may be
   * optimistic. Null when there is none.
   */
  note: string | null
}

export interface DatasetCreditGroup {
  key: CitationGroup
  title: string
  /** True when the list is read from the manifest of the installed model version. */
  fromManifest: boolean
  credits: DatasetCredit[]
}

export interface DataCredits {
  groups: DatasetCreditGroup[]
  /** Pretrained weights the networks started from (manifest only). */
  pretrained: PretrainedSpec[]
  /** True when at least one group is read from the manifest. */
  fromManifest: boolean
}

export const CREDIT_GROUP_TITLE: Record<CitationGroup, string> = {
  fundus: 'Fundus photo model',
  oct: 'OCT scan model',
  gate: 'Image type check only',
}

/** Group names inside a sentence. */
const CREDIT_GROUP_NOUN: Record<CitationGroup, string> = {
  fundus: 'fundus photo model',
  oct: 'OCT scan model',
  gate: 'image type check',
}

const GROUPS: CitationGroup[] = ['fundus', 'oct', 'gate']

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** URL without scheme, "www.", query, fragment or trailing slash, lower case. */
export function normalizeUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * True when one name is the other followed by more words, e.g. the manifest's
 * "ODIR-5K (Ocular Disease Intelligent Recognition)" and the citation's
 * "ODIR-5K". "EyePACS" does not match "EyePACS-AIROGS-light".
 */
function namesMatch(a: string, b: string): boolean {
  const [short, long] = [normalizeName(a), normalizeName(b)].sort((x, y) => x.length - y.length)
  if (!short || !long.startsWith(short)) return false
  return long.length === short.length || !/[a-z0-9-]/.test(long.charAt(short.length))
}

/**
 * The hand-written citation of a manifest dataset: same URL first, then same
 * name (or a name that starts with the citation's name). Citations of the same
 * group are preferred.
 */
export function findCitation(d: Pick<DatasetSpec, 'name' | 'url'>, group: CitationGroup, citations: Citation[] = DATA_CITATIONS): Citation | undefined {
  const ordered = [...citations.filter((c) => c.group === group), ...citations.filter((c) => c.group !== group)]
  const url = text(d.url)
  if (url) {
    const byUrl = ordered.find((c) => normalizeUrl(c.url) === normalizeUrl(url))
    if (byUrl) return byUrl
  }
  const name = text(d.name)
  return name ? ordered.find((c) => namesMatch(c.name, name)) : undefined
}

/** Datasets the manifest lists for a group, skipping malformed entries. */
function manifestDatasets(manifest: Manifest | null, group: CitationGroup): DatasetSpec[] {
  if (!manifest) return []
  const list: unknown = group === 'gate' ? manifest.gate?.datasets : manifest.models?.[group]?.datasets
  if (!Array.isArray(list)) return []
  return list.filter((d): d is DatasetSpec => typeof d === 'object' && d !== null && text((d as DatasetSpec).name) !== null)
}

function fromManifest(d: DatasetSpec, group: CitationGroup, citations: Citation[]): DatasetCredit {
  const c = findCitation(d, group, citations)
  const url = text(d.url) ?? c?.url ?? null
  const referenceUrl = c && (!url || normalizeUrl(c.url) !== normalizeUrl(url)) ? c.url : null
  return {
    name: text(d.name) ?? c?.name ?? '',
    url,
    // The manifest records the terms of the data actually used; the
    // hand-written license is only a fallback for a manifest without one.
    license: text(d.license) ?? c?.license ?? null,
    role: c?.role ?? null,
    reference: c?.reference ?? null,
    referenceUrl,
    usage: datasetUsage(d),
    note: datasetNote(d),
  }
}

function fromCitation(c: Citation): DatasetCredit {
  return {
    name: c.name,
    url: c.url,
    license: c.license,
    role: c.role,
    reference: c.reference,
    referenceUrl: null,
    usage: null,
    note: null,
  }
}

/** Dataset credits grouped by model, plus the pretrained weights. */
export function dataCredits(manifest: Manifest | null, citations: Citation[] = DATA_CITATIONS): DataCredits {
  const groups = GROUPS.map((key): DatasetCreditGroup => {
    const listed = manifestDatasets(manifest, key)
    return listed.length > 0
      ? { key, title: CREDIT_GROUP_TITLE[key], fromManifest: true, credits: listed.map((d) => fromManifest(d, key, citations)) }
      : { key, title: CREDIT_GROUP_TITLE[key], fromManifest: false, credits: citations.filter((c) => c.group === key).map(fromCitation) }
  }).filter((g) => g.credits.length > 0)
  return {
    groups,
    pretrained: manifest ? pretrainedWeights(manifest) : [],
    fromManifest: groups.some((g) => g.fromManifest),
  }
}

/**
 * How many images of a dataset the installed model version used, as a short
 * sentence without a full stop: "3,200 images used (1,920 training, 640
 * validation, 640 test)", "1,744 images used, all for testing" or "Not used
 * to train or test this model version". Null when the manifest does not say.
 */
export function datasetUsage(d: DatasetSpec): string | null {
  const c = datasetImages(d)
  const explicit = text(d.use) ? datasetUse(d) : null
  if (!c || c.total === null) return explicit ? `Used for ${explicit}` : null
  if (c.total === 0) return 'Not used to train or test this model version'
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
  const total = `${fmt(c.total)} ${c.total === 1 ? 'image' : 'images'} used`
  const splits = (
    [
      [c.train, 'training', 'training'],
      [c.val, 'validation', 'validation'],
      [c.test, 'test', 'testing'],
    ] as const
  ).filter(([n]) => n !== null && n > 0)
  if (splits.length > 1) return `${total} (${splits.map(([n, label]) => `${fmt(n ?? 0)} ${label}`).join(', ')})`
  if (splits.length === 1) return `${total}, all for ${splits[0][2]}`
  return explicit ? `${total} (${explicit})` : total
}

/** Where the credits come from, as one sentence for the About page. */
export function creditsSourceText(credits: DataCredits, version: string | null): string {
  const listed = credits.groups.filter((g) => g.fromManifest).map((g) => CREDIT_GROUP_NOUN[g.key])
  if (listed.length === 0) {
    return 'The number of images used from each dataset will be listed here once the trained models are installed.'
  }
  const names = listed.length === 1 ? listed[0] : `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}`
  return `The datasets of the ${names}, with their licenses and the number of images used, are read from the installed model version${version ? ` (${version})` : ''}.`
}
