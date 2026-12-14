/**
 * Checking what is typed into a number field against its range, so that a
 * value outside the range is never applied. Pure functions, tested in
 * apps/desktop/test/numberRange.test.ts.
 */

export interface NumberRule {
  /** What the field sets, for the message: "Type size". */
  what: string;
  /** Unit written after the range: "pt", "in", "em". */
  unit?: string;
  min?: number;
  max?: number;
  /** Only whole numbers. */
  integer?: boolean;
}

export type NumberCheck = { ok: true; value: number } | { ok: false; error: string };

/** A number as people write it: no trailing zeros, no exponent. */
export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '';
  return String(Math.round(n * 10000) / 10000);
}

/** The sentence shown under the field when the value is refused. */
export function rangeMessage(rule: NumberRule): string {
  const unit = rule.unit ? ` ${rule.unit}` : '';
  const whole = rule.integer ? 'a whole number ' : '';
  if (rule.min !== undefined && rule.max !== undefined) {
    return rule.integer
      ? `${rule.what} can be ${whole}from ${fmtNum(rule.min)} to ${fmtNum(rule.max)}${unit}.`
      : `${rule.what} can be ${fmtNum(rule.min)} to ${fmtNum(rule.max)}${unit}.`;
  }
  if (rule.min !== undefined) return `${rule.what} must be ${whole}${fmtNum(rule.min)}${unit} or more.`;
  if (rule.max !== undefined) return `${rule.what} must be ${whole}${fmtNum(rule.max)}${unit} or less.`;
  return rule.integer ? `${rule.what} must be a whole number.` : `${rule.what} must be a number.`;
}

/** Check typed text. A comma is accepted as the decimal sign. */
export function checkNumber(text: string, rule: NumberRule): NumberCheck {
  const t = text.trim().replace(',', '.');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return { ok: false, error: rangeMessage(rule) };
  const value = Number(t);
  if (!Number.isFinite(value)) return { ok: false, error: rangeMessage(rule) };
  if (rule.integer && !Number.isInteger(value)) return { ok: false, error: rangeMessage(rule) };
  if (rule.min !== undefined && value < rule.min) return { ok: false, error: rangeMessage(rule) };
  if (rule.max !== undefined && value > rule.max) return { ok: false, error: rangeMessage(rule) };
  return { ok: true, value };
}

/**
 * The value one step up (dir 1) or down (dir -1) from `from`, as the arrow
 * keys give it: the next multiple of the step in that direction (11.3 with a
 * step of 0.25 goes up to 11.5 and down to 11.25), kept inside the range.
 */
export function stepNumber(from: number, dir: 1 | -1, step: number, min?: number, max?: number): number {
  const s = step > 0 ? step : 1;
  const units = from / s;
  // A value already on a step moves a whole step; one between steps moves to the nearest step on that side.
  const onStep = Math.abs(units - Math.round(units)) < 1e-9;
  let next = (onStep ? Math.round(units) + dir : dir > 0 ? Math.ceil(units) : Math.floor(units)) * s;
  next = Math.round(next * 1e6) / 1e6;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  return next;
}

/**
 * Split a field label such as "Type size (pt)" into what it sets and its
 * unit: { what: "Type size", unit: "pt" }. Labels without a unit in
 * brackets are kept whole.
 */
export function ruleFromLabel(label: string): { what: string; unit?: string } {
  const m = label.match(/^(.*?)\s*\(([^)]{1,6})\)\s*$/);
  if (m && /^[a-z%]+$/i.test(m[2])) return { what: m[1], unit: m[2] };
  return { what: label };
}
