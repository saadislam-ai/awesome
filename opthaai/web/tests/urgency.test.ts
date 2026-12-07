/**
 * Conditions guide urgency texts follow the site's emergency rule: sudden
 * loss of vision, a curtain or shadow over vision, a shower of new floaters or
 * flashes, or a new or sudden dark or distorted spot in central vision always
 * means same-day or emergency eye care, whatever the condition's usual
 * urgency. Routine advice stays routine. The site-wide emergency wording
 * (footer, result cards, printed report, JSON export, FAQ, terms) names every
 * one of these signs.
 * By Dr. Saad Islam
 */
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_CONDITIONS } from '../src/content/conditions.ts'
import { DISCLAIMER_SHORT, EMERGENCY_SYMPTOMS, EMERGENCY_TEXT } from '../src/content/safety.ts'
import { DISCLAIMER_TEXT, EMERGENCY_LINE } from '../src/features/analyzer/copy.ts'

/** Warning signs that need same-day care. */
const WARNING = /distort|dark (spot|patch)|missing spot|curtain|shadow|floaters|flashes|loss of (central )?vision|vision loss|loss or marked worsening/i
const SAME_DAY = /same-day|same day|emergency|today|immediately/i
/** Slower timeframes that must never be attached to a warning sign. */
const SLOWER = /within (a few |one to two )?(days|weeks)|promptly|in the coming|see a professional soon/i

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter(Boolean)
}

describe('conditions guide urgency', () => {
  it('sends every warning sign to same-day or emergency care', () => {
    for (const c of ALL_CONDITIONS) {
      for (const s of sentences(c.urgency.text)) {
        if (!WARNING.test(s)) continue
        expect(s, `${c.modality}.${c.key}`).toMatch(SAME_DAY)
        expect(s, `${c.modality}.${c.key}`).not.toMatch(SLOWER)
      }
    }
  })

  it('says when to seek same-day care in every entry, including routine ones', () => {
    for (const c of ALL_CONDITIONS) {
      expect(c.urgency.text, `${c.modality}.${c.key}`).toMatch(SAME_DAY)
    }
  })

  it('names the central vision warning signs for the macular conditions', () => {
    const macular = ['amd', 'myopia', 'cscr', 'macular_scar', 'cnv', 'drusen', 'dme', 'erm', 'vid']
    for (const c of ALL_CONDITIONS.filter((x) => macular.includes(x.key))) {
      const warn = sentences(c.urgency.text).filter((s) => /central vision/i.test(s) && /dark|distort/i.test(s))
      expect(warn.length, `${c.modality}.${c.key}`).toBeGreaterThan(0)
      for (const s of warn) expect(s, `${c.modality}.${c.key}`).toMatch(/same-day/)
    }
  })

  it('keeps the usual urgency of each condition', () => {
    const level = Object.fromEntries(ALL_CONDITIONS.map((c) => [`${c.modality}.${c.key}`, c.urgency.level]))
    expect(level).toMatchObject({
      'fundus.cataract': 'routine',
      'fundus.myopia': 'routine',
      'fundus.retinitis_pigmentosa': 'routine',
      'oct.drusen': 'routine',
      'oct.erm': 'routine',
      'fundus.amd': 'soon',
      'fundus.cscr': 'soon',
      'oct.vid': 'soon',
      'oct.cnv': 'prompt',
      'fundus.retinal_detachment': 'emergency',
    })
  })
})

/** The required emergency signs, each as it may be worded on the site. */
const REQUIRED_SIGNS: [string, RegExp][] = [
  ['sudden loss of vision', /sudden (vision loss|loss)/i],
  ['flashes', /flashes/i],
  ['new floaters', /floaters/i],
  ['a curtain or shadow over vision', /curtain/i],
  ['a sudden dark or distorted spot in central vision', /dark[^.]*distorted spot in your central vision/i],
]

describe('site-wide emergency wording', () => {
  it('names every required sign in the emergency sentence and the symptom list', () => {
    for (const [sign, re] of REQUIRED_SIGNS) {
      expect(EMERGENCY_TEXT, sign).toMatch(re)
      expect(EMERGENCY_SYMPTOMS.join('; '), sign).toMatch(sign === 'sudden loss of vision' ? /sudden loss/i : re)
    }
    expect(EMERGENCY_TEXT).toMatch(/seek emergency care immediately/)
  })

  it('uses the same text in the analyzer report and JSON export as on the pages', () => {
    expect(EMERGENCY_LINE).toBe(EMERGENCY_TEXT)
    expect(DISCLAIMER_TEXT).toBe(DISCLAIMER_SHORT)
  })

  it('names the central vision sign wherever the pages list the emergency signs', () => {
    // Sentences that list the general emergency signs (flashes and floaters together),
    // outside the conditions guide, whose condition-specific texts are checked above.
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name)
        return e.isDirectory() ? walk(p) : ['.ts', '.tsx'].includes(extname(e.name)) ? [p] : []
      })
    })('src').filter((f) => !f.endsWith('conditions.ts'))
    let lists = 0
    for (const f of files) {
      const text = readFileSync(f, 'utf8').replace(/\s+/g, ' ')
      for (const s of sentences(text)) {
        if (!/flashes/i.test(s) || !/floaters/i.test(s)) continue
        lists++
        expect(s, f).toMatch(/central vision/i)
      }
    }
    // safety.ts, site.ts, faq.tsx and Disclaimer.tsx.
    expect(lists).toBeGreaterThanOrEqual(4)
  })
})
