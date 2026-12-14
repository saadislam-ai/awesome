/**
 * The bundled typefaces as <option>s grouped by kind (serif, sans serif,
 * typewriter), for every place a typeface is chosen.
 */
import { FONT_CATALOG, type FontKind } from '@borderless/core';

const GROUPS: [FontKind, string][] = [['serif', 'Serif'], ['sans', 'Sans serif'], ['typewriter', 'Typewriter']];

export function FontOptions(props: { kinds?: FontKind[] }) {
  return (
    <>
      {GROUPS.filter(([kind]) => !props.kinds || props.kinds.includes(kind)).map(([kind, label]) => {
        const faces = FONT_CATALOG.filter((f) => f.kind === kind);
        if (faces.length === 0) return null;
        return (
          <optgroup key={kind} label={label}>
            {faces.map((f) => <option key={f.family} value={f.family} title={f.description}>{f.family}</option>)}
          </optgroup>
        );
      })}
    </>
  );
}
