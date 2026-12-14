/**
 * Form control styles shared by the analyzer and any other form: field
 * labels (sans bold), native selects (outlined, 3px corners) and range
 * inputs (ink accent). Class strings, so the existing markup keeps its
 * structure, ids and accessible names.
 *
 *   <label htmlFor={id} className={fieldLabelClass}>Heatmap for</label>
 *   <select id={id} className={selectClass}>...</select>
 *   <input type="range" className={rangeClass} />
 *
 * By Dr. Saad Islam
 */

/** Field label: sans 700, 0.875rem, ink. */
export const fieldLabelClass = 'block font-sans text-[0.875rem] leading-snug font-bold text-ink'

/** Native select: full width, 2.75rem tall, 1.5px outline, white, sans 1rem. */
export const selectClass =
  'min-h-11 w-full rounded-ctl border-[1.5px] border-rule-strong bg-paper px-3 font-sans text-base text-ink'

/** Range input: full width, ink accent. */
export const rangeClass = 'w-full accent-ink'
