/**
 * Drop zone hint: grammatical in every combination of touch or mouse input,
 * compact or full layout, and whether pasting is offered.
 * By Dr. Saad Islam
 */
import { describe, expect, it } from 'vitest'
import { dropZoneHint } from '../src/features/analyzer/dropZoneHint.ts'

describe('drop zone hint', () => {
  it('joins two ways to add images with "or"', () => {
    expect(dropZoneHint({ coarse: false, compact: true, paste: false })).toBe('Drag and drop or choose files.')
    expect(dropZoneHint({ coarse: false, compact: false, paste: false })).toBe(
      'Drag and drop images here or choose files. JPG, PNG, WebP, BMP or GIF. You can add several images at once.',
    )
  })

  it('lists three ways to add images as "a, b or c" when paste is offered', () => {
    expect(dropZoneHint({ coarse: false, compact: true, paste: true })).toBe('Drag and drop, choose files or paste an image.')
    expect(dropZoneHint({ coarse: false, compact: false, paste: true })).toBe(
      'Drag and drop images here, choose files or paste an image (Ctrl+V or Cmd+V). JPG, PNG, WebP, BMP or GIF. You can add several images at once.',
    )
  })

  it('never mentions drag and drop or keyboard paste on touch devices', () => {
    for (const compact of [false, true]) {
      for (const paste of [false, true]) {
        const hint = dropZoneHint({ coarse: true, compact, paste })
        expect(hint).toMatch(/^Choose /)
        expect(hint).not.toMatch(/drag|drop|paste|Ctrl/i)
      }
    }
  })

  it('never leaves a list without "or" and always ends with a full stop', () => {
    for (const coarse of [false, true]) {
      for (const compact of [false, true]) {
        for (const paste of [false, true]) {
          const hint = dropZoneHint({ coarse, compact, paste })
          expect(hint).toMatch(/\.$/)
          expect(hint).not.toMatch(/, choose files\./)
          expect(hint).not.toMatch(/\.\./)
          expect(hint).toMatch(/^[A-Z]/)
        }
      }
    }
  })
})
