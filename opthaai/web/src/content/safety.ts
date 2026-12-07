/**
 * Medical safety wording shared by the whole site (single source of truth):
 * the emergency signs and the "not a diagnosis" line. Plain strings, free of
 * React, so pages, the analyzer report, the JSON export and Node tests all
 * use the same text (components/common/SafetyNotices.tsx and
 * features/analyzer/copy.ts re-export them).
 *
 * The emergency signs follow the site's rule: sudden loss of vision, a
 * curtain or shadow over vision, a shower of new floaters or flashes, or a
 * sudden dark or distorted spot in central vision needs same-day or
 * emergency eye care (tests/urgency.test.ts checks this).
 *
 * By Dr. Saad Islam
 */

/** The red-flag symptoms that need emergency care, as a list. */
export const EMERGENCY_SYMPTOMS: readonly string[] = [
  'sudden loss or dimming of vision',
  'new flashes of light',
  'a sudden shower of new floaters',
  'a curtain or shadow over part of your vision',
  'a sudden dark, missing or distorted spot in your central vision',
  'eye pain, especially with redness, headache or nausea',
]

/** The same signs in one sentence (footer, result cards, printed report, JSON export). */
export const EMERGENCY_TEXT =
  'If you have sudden vision loss, flashes of light, new floaters, a curtain or shadow over your vision, a sudden dark or distorted spot in your central vision, or eye pain, seek emergency care immediately. Do not wait for an online result.'

export const DISCLAIMER_SHORT =
  'OpthaAI is an educational screening aid, not a medical device and not a diagnosis. Results can be wrong. Always consult a qualified eye care professional.'
