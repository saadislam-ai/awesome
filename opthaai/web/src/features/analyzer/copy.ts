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
