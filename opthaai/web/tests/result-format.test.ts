/**
 * One probability, one number: the result summary, the condition row, the
 * probability bar's text alternative and the next-step advice all format a
 * probability against the task's band thresholds, so a value just below a
 * threshold never reads as the threshold itself next to the lower band.
 * By Dr. Saad Islam
 */
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelResult, TaskResult } from '../src/lib/inference-protocol.ts'
import { band } from '../src/lib/math.ts'
import { summarizeResult, type ResultSummary } from '../src/lib/results.ts'
import { nextStepFor, type NextStep } from '../src/features/analyzer/advice.ts'

const TH = { screen: 0.3, high: 0.7 }

function task(key: string, index: number, p: number): TaskResult {
  return { key, index, name: key === 'abnormal' ? 'Any abnormality' : key, experimental: false, logit: 0, p, band: band(p, TH), thresholds: TH }
}

/**
 * Components are imported at run time: the tests' tsconfig has no JSX
 * setting, so it cannot type-check a static .tsx import (Vitest transforms
 * it either way).
 */
async function load<T>(path: string, name: string): Promise<T> {
  return ((await import(/* @vite-ignore */ path)) as Record<string, T>)[name]
}

function textOf(html: string, testId: string): string[] {
  return [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1].trim())
}

describe('probabilities near a band threshold', () => {
  // Any abnormality just below its Possible cut-off (Low), dr just below its Likely cut-off (Possible).
  const tasks = [task('dr', 0, 0.6996), task('glaucoma', 1, 0.05), task('abnormal', 2, 0.2996)]
  const result = {
    kind: 'fundus',
    manifestVersion: 'test',
    stub: false,
    tasks,
    abnormal: tasks[2],
    cam: null,
    grade: null,
    canvas: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
    box: null,
    original: { width: 1, height: 1 },
    quality: { warnings: [] },
    timing: { totalMs: 1 },
  } as unknown as ModelResult
  const summary = summarizeResult(result)

  it('shows the same number in the summary, the condition row and the bar label', async () => {
    expect(summary.abnormal?.band).toBe('low')
    expect(summary.headline?.key).toBe('dr')
    const Summary = await load<FunctionComponent<{ summary: ResultSummary; step: NextStep }>>('../src/features/analyzer/ResultSummary.tsx', 'ResultSummary')
    const List = await load<FunctionComponent<Record<string, unknown>>>('../src/features/analyzer/ConditionList.tsx', 'ConditionList')
    const { MemoryRouter } = await import('react-router-dom')
    // React separates adjacent text nodes with empty comments; drop them to read the text.
    const summaryHtml = renderToStaticMarkup(createElement(Summary, { summary, step: nextStepFor('fundus', summary) })).replace(/<!-- -->/g, '')
    const listHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(List, { result, diseases: summary.diseases, spec: undefined, heatmapKey: null, onShowHeatmap: () => {}, heatmapAvailable: false }),
      ),
    )
    // Any abnormality: 29.9% (Low), never "30% (Low)" next to a 30% Possible cut-off.
    expect(textOf(summaryHtml, 'abnormal-p')).toEqual(['29.9%'])
    expect(summaryHtml).toContain('Estimated probability 29.9%. Possible from 30%, Likely from 70%.')
    // The headline and its condition row agree: 69.9% (Possible), not 70%.
    const rows = Object.fromEntries(
      [...listHtml.matchAll(/data-key="([^"]+)"[\s\S]*?data-testid="condition-p"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]),
    )
    expect(rows.dr).toBe('69.9%')
    expect(summaryHtml).toMatch(new RegExp(`Most notable finding:</span> dr, ${rows.dr.replace('.', '\\.')} \\(\\s*Possible`))
    expect(listHtml).toContain('Estimated probability 69.9%. Possible from 30%, Likely from 70%.')
  })
})
