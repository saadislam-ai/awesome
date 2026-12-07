/**
 * Plain-text safety wording used in the analyzer report and JSON export.
 * Kept free of React so it can be used by pure modules and Node tests.
 * The disclaimer and emergency wording come from content/safety.ts, the same
 * text as components/common/SafetyNotices.tsx shows across the site.
 *
 * By Dr. Saad Islam
 */
import { DISCLAIMER_SHORT, EMERGENCY_TEXT } from '../../content/safety.ts'

export const DISCLAIMER_TEXT = DISCLAIMER_SHORT

export const EMERGENCY_LINE = EMERGENCY_TEXT

export const PRIVACY_LINE = 'Your image never leaves this device: the analysis runs entirely in your browser.'

export const STUB_LINE = 'Demo models: predictions are random.'

/**
 * Shown on every result card, in the printed report and in the JSON report.
 * Same wording as the FAQ ("Can it be used for children?") and the Models
 * page limitations.
 */
export const CHILDREN_LINE =
  "Not for children: the models were trained and tested mostly on images of adults' eyes and were not validated for children, so results for children's eyes (including babies born prematurely) are not reliable."
