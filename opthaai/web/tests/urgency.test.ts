/**
 * Conditions guide urgency texts follow the site's emergency rule: sudden
 * loss of vision, a curtain or shadow over vision, a shower of new floaters or
 * flashes, or a new or sudden dark or distorted spot in central vision always
 * means same-day or emergency eye care, whatever the condition's usual
 * urgency. Routine advice stays routine.
 * By Dr. Saad Islam
 */
import { describe, expect, it } from 'vitest'
import { ALL_CONDITIONS } from '../src/content/conditions.ts'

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
