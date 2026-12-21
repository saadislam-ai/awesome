/**
 * Choosing a typeface. The list holds, in this order: the fonts already in
 * the open book's own fonts folder, the fonts shipped with the app grouped by
 * kind (serif, sans serif, typewriter), and every other font installed on
 * this computer.
 *
 * A book keeps its own copy of each font it uses, so it prints the same on
 * any computer. FontSelect does that: choosing a font of this computer copies
 * it into the book first (the store's chooseFont) and then hands the name on.
 */
import { useState } from 'react';
import { FONT_CATALOG, bookFonts, fontInfo, type FontKind } from '@borderless/core';
import { useStore } from '../state/store';

const GROUPS: [FontKind, string][] = [['serif', 'Serif'], ['sans', 'Sans serif'], ['typewriter', 'Typewriter']];

export interface FontOptionsProps {
  /** Which kinds of shipped fonts to offer (all when left out). Fonts of the book and of the computer are always offered. */
  kinds?: FontKind[];
  /** Offer the fonts in the open book's fonts folder. */
  book?: boolean;
  /** Offer the fonts installed on this computer. */
  installed?: boolean;
  /** The font chosen now: when it is in none of the lists it is still shown, marked as not found. */
  value?: string;
}

export function FontOptions(props: FontOptionsProps) {
  const installed = useStore((s) => s.installedFonts);
  // Drawn again whenever the open book changes (a font was copied into it).
  useStore((s) => s.rev);
  const inBook = props.book ? bookFonts() : [];
  const taken = new Set([...FONT_CATALOG, ...inBook].map((f) => f.family.toLowerCase()));
  const onComputer = props.installed ? (installed ?? []).filter((f) => !taken.has(f.family.toLowerCase())) : [];
  const value = props.value ?? '';
  const listed = !value || taken.has(value.toLowerCase()) || onComputer.some((f) => f.family.toLowerCase() === value.toLowerCase());
  return (
    <>
      {!listed && <option value={value}>{value} (not found)</option>}
      {inBook.length > 0 && (
        <optgroup label="In this book">
          {inBook.map((f) => <option key={f.family} value={f.family} title={f.description}>{f.family}</option>)}
        </optgroup>
      )}
      {GROUPS.filter(([kind]) => !props.kinds || props.kinds.includes(kind)).map(([kind, label]) => {
        const faces = FONT_CATALOG.filter((f) => f.kind === kind);
        if (faces.length === 0) return null;
        return (
          <optgroup key={kind} label={label}>
            {faces.map((f) => <option key={f.family} value={f.family} title={f.description}>{f.family}</option>)}
          </optgroup>
        );
      })}
      {props.installed && installed === null && <optgroup label="On this computer"><option disabled>Looking for the fonts of this computer...</option></optgroup>}
      {onComputer.length > 0 && (
        <optgroup label="On this computer">
          {onComputer.map((f) => <option key={f.family} value={f.family}>{f.family}</option>)}
        </optgroup>
      )}
    </>
  );
}

/**
 * A typeface chooser for the open book: the book's own fonts, the shipped
 * ones and the fonts of this computer. A font of this computer is copied
 * into the book before `onChange` is called.
 */
export function FontSelect(props: { value: string; kinds?: FontKind[]; onChange: (family: string) => void; label?: string }) {
  const chooseFont = useStore((s) => s.chooseFont);
  const [copying, setCopying] = useState('');
  const pick = async (name: string) => {
    if (fontInfo(name)) {
      props.onChange(fontInfo(name)!.family);
      return;
    }
    setCopying(name);
    try {
      const family = await chooseFont(name);
      if (family) props.onChange(family);
    } finally {
      setCopying('');
    }
  };
  return (
    <select className="select" aria-label={props.label} aria-busy={copying !== ''} disabled={copying !== ''} value={copying || props.value} onChange={(e) => void pick(e.target.value)}>
      <FontOptions kinds={props.kinds} book installed value={props.value} />
    </select>
  );
}
