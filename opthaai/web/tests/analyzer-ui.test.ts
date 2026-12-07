/**
 * Unit tests for the analyzer UI helpers: heatmap display aspect and image
 * label, the "Show heatmap" view request channel, compact sample captions and
 * credits, and the manifest error messages.
 * By Dr. Saad Islam
 */
import { describe, expect, it } from 'vitest'
import { CAM_ASPECT_LIMITS, camDisplayAspect } from '../src/lib/cam.ts'
import {
  heatmapImageLabel,
  modalityInSentence,
  onHeatmapViewRequest,
  requestHeatmapView,
} from '../src/features/analyzer/heatmapView.ts'
import {
  MANIFEST_ERROR_TEXT,
  manifestErrorDetail,
  manifestErrorKind,
} from '../src/features/analyzer/loadError.ts'
import { compactCaption, creditsByModality } from '../src/features/analyzer/samples.ts'

describe('camDisplayAspect', () => {
  it('shows OCT canvases at the aspect ratio of the upload', () => {
    expect(camDisplayAspect('oct', { width: 1024, height: 496 })).toBeCloseTo(1024 / 496, 10)
    expect(camDisplayAspect('oct', { width: 512, height: 496 })).toBeCloseTo(512 / 496, 10)
    expect(camDisplayAspect('oct', { width: 400, height: 600 })).toBeCloseTo(2 / 3, 10)
  })
  it('keeps fundus canvases square (letterboxed crop)', () => {
    expect(camDisplayAspect('fundus', { width: 1024, height: 680 })).toBe(1)
    expect(camDisplayAspect('fundus', { width: 300, height: 900 })).toBe(1)
  })
  it('clamps very wide or very tall scans', () => {
    expect(camDisplayAspect('oct', { width: 5000, height: 200 })).toBe(CAM_ASPECT_LIMITS.max)
    expect(camDisplayAspect('oct', { width: 100, height: 2000 })).toBe(CAM_ASPECT_LIMITS.min)
  })
  it('falls back to square for missing or invalid sizes', () => {
    expect(camDisplayAspect('oct', null)).toBe(1)
    expect(camDisplayAspect('oct', undefined)).toBe(1)
    expect(camDisplayAspect('oct', { width: 0, height: 496 })).toBe(1)
    expect(camDisplayAspect('oct', { width: 1024, height: Number.NaN })).toBe(1)
  })
})

describe('heatmap image label', () => {
  it('keeps the proper modality nouns inside a sentence', () => {
    expect(modalityInSentence('fundus')).toBe('fundus photo')
    expect(modalityInSentence('oct')).toBe('OCT B-scan')
  })
  it('names what the image shows in each view', () => {
    expect(heatmapImageLabel({ kind: 'oct', view: 'heatmap', fileName: 'a.png', heatmapFor: 'Drusen' })).toBe(
      'The OCT B-scan as seen by the AI model, with the heatmap for Drusen overlaid',
    )
    expect(heatmapImageLabel({ kind: 'fundus', view: 'image', fileName: 'a.png', heatmapFor: 'Glaucoma' })).toBe(
      'The fundus photo as seen by the AI model, without heatmap',
    )
    expect(heatmapImageLabel({ kind: 'fundus', view: 'heatmap', fileName: 'a.png', heatmapFor: null })).toBe(
      'The fundus photo as seen by the AI model, without heatmap',
    )
    expect(heatmapImageLabel({ kind: 'oct', view: 'original', fileName: 'scan.jpg', heatmapFor: 'Drusen' })).toBe(
      'Original upload: scan.jpg',
    )
  })
})

describe('heatmap view requests', () => {
  it('reach only the viewer of the same result, until unsubscribed', () => {
    const a = {}
    const b = {}
    let hitsA = 0
    let hitsB = 0
    const offA = onHeatmapViewRequest(a, () => hitsA++)
    const offB = onHeatmapViewRequest(b, () => hitsB++)
    requestHeatmapView(a)
    expect([hitsA, hitsB]).toEqual([1, 0])
    offA()
    requestHeatmapView(a)
    requestHeatmapView(b)
    expect([hitsA, hitsB]).toEqual([1, 1])
    offB()
    requestHeatmapView({})
  })
})

describe('compact sample captions', () => {
  it('drops the modality noun shown on the tile and the source in brackets', () => {
    expect(compactCaption('Fundus photo, moderate diabetic retinopathy (IDRiD test set)', 'fundus')).toBe(
      'Moderate diabetic retinopathy',
    )
    expect(compactCaption('OCT B-scan, drusen (Kermany test set)', 'oct')).toBe('Drusen')
  })
  it('leaves other captions readable', () => {
    expect(compactCaption('Healthy macula', 'oct')).toBe('Healthy macula')
    expect(compactCaption('Fundus photo', 'fundus')).toBe('Fundus photo')
    expect(compactCaption('(IDRiD)', 'fundus')).toBe('(IDRiD)')
    expect(compactCaption('Glaucoma suspect', 'unknown')).toBe('Glaucoma suspect')
  })
  it('lists credits once per modality', () => {
    const samples = [
      { modality: 'fundus', credit: 'IDRiD, CC BY 4.0' },
      { modality: 'fundus', credit: 'IDRiD, CC BY 4.0' },
      { modality: 'oct', credit: 'Kermany et al. 2018, CC BY 4.0' },
      { modality: 'oct', credit: ' ' },
    ]
    expect(creditsByModality(samples)).toBe('Fundus photos: IDRiD, CC BY 4.0; OCT B-scans: Kermany et al. 2018, CC BY 4.0')
    expect(creditsByModality([])).toBe('')
  })
})

describe('manifest load errors', () => {
  it('classifies the cause', () => {
    expect(manifestErrorKind(new TypeError('Failed to fetch'), false)).toBe('offline')
    expect(manifestErrorKind(new TypeError('Failed to fetch'))).toBe('network')
    expect(manifestErrorKind(new Error('Could not load the model manifest (HTTP 503)'))).toBe('server')
    expect(manifestErrorKind(new Error('Invalid model manifest: schema must be a number'))).toBe('invalid')
    expect(manifestErrorKind(new SyntaxError('Unexpected token < in JSON'))).toBe('invalid')
    expect(manifestErrorKind('boom')).toBe('network')
  })
  it('keeps raw browser and schema text out of the main message', () => {
    for (const text of Object.values(MANIFEST_ERROR_TEXT)) {
      expect(text).not.toMatch(/HTTP|schema|fetch|manifest|JSON/i)
      expect(text).toMatch(/Try again|try again/)
    }
    expect(manifestErrorDetail(new Error('Could not load the model manifest (HTTP 503)'))).toBe(
      'Could not load the model manifest (HTTP 503)',
    )
    expect(manifestErrorDetail('boom')).toBe('boom')
  })
})
