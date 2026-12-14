/**
 * The fonts shipped with the app. All are under the SIL Open Font License,
 * except Special Elite (Apache License 2.0); both allow embedding in PDFs and
 * EPUBs and redistribution with software. Each font folder holds its licence.
 *
 * `smcp` (real small capitals) and `onum` (old style figures) were read from
 * each font's OpenType tables; when a font lacks small capitals the Typst
 * library falls back to scaled capitals.
 */
import type { Script } from '../i18n/languages';

/**
 * What a typeface looks like, which decides its fallback fonts and the
 * generic family named in the ebook. "typewriter" faces imitate typed text:
 * wide letters and slab serifs; in Courier Prime every letter has the same
 * width (Special Elite looks typed but its letters vary in width).
 */
export type FontKind = 'serif' | 'sans' | 'typewriter';

export interface FontInfo {
  family: string;
  /** Folder under resources/fonts. */
  dir: string;
  kind: FontKind;
  /** Every character takes the same width, as on a typewriter. */
  fixedPitch?: boolean;
  scripts: Script[];
  smcp: boolean;
  onum: boolean;
  /** Height of a capital letter as a fraction of the font size (used to size drop capitals). */
  capHeightEm: number;
  /** Height of the small letters (x, v, w, z, measured from the outlines) as a fraction of the font size. */
  xHeightEm?: number;
  /**
   * Has raised figures of its own (the OpenType "sups" feature) for every digit
   * the face prints, including its script's own digits. Without them, note
   * numbers are ordinary figures set smaller and raised (book.typ).
   */
  raisedFigures?: boolean;
  hasItalic: boolean;
  hasBold: boolean;
  license: string;
  source: string;
  description: string;
  /** Regular, italic, bold and bold italic files, for embedding in ebooks. */
  files: { regular: string; italic?: string; bold?: string; boldItalic?: string };
}

export const FONT_CATALOG: FontInfo[] = [
  {
    family: 'EB Garamond', dir: 'EBGaramond', kind: 'serif', scripts: ['latin', 'cyrillic', 'greek'], smcp: true, onum: true, raisedFigures: true, capHeightEm: 0.65, xHeightEm: 0.405,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/octaviopardo/EBGaramond12',
    description: 'A faithful revival of Claude Garamont\'s type. Elegant and economical; the Borderless house face.',
    files: { regular: 'EBGaramond-Regular.otf', italic: 'EBGaramond-Italic.otf', bold: 'EBGaramond-Bold.otf', boldItalic: 'EBGaramond-BoldItalic.otf' },
  },
  {
    family: 'Crimson Pro', dir: 'CrimsonPro', kind: 'serif', scripts: ['latin'], smcp: false, onum: true, raisedFigures: true, capHeightEm: 0.573, xHeightEm: 0.42,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/Fonthausen/CrimsonPro',
    description: 'A contemporary old style serif with a slightly larger body than Garamond. Clear at small sizes.',
    files: { regular: 'CrimsonPro-Regular.ttf', italic: 'CrimsonPro-Italic.ttf', bold: 'CrimsonPro-Bold.ttf', boldItalic: 'CrimsonPro-BoldItalic.ttf' },
  },
  {
    family: 'Libre Baskerville', dir: 'LibreBaskerville', kind: 'serif', scripts: ['latin'], smcp: false, onum: false, raisedFigures: true, capHeightEm: 0.77, xHeightEm: 0.53,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/impallari/Libre-Baskerville',
    description: 'A wide, sturdy Baskerville. Set it a point smaller than Garamond.',
    files: { regular: 'LibreBaskerville-Regular.ttf', italic: 'LibreBaskerville-Italic.ttf', bold: 'LibreBaskerville-Bold.ttf', boldItalic: 'LibreBaskerville-BoldItalic.ttf' },
  },
  {
    family: 'Source Sans 3', dir: 'SourceSans3', kind: 'sans', scripts: ['latin', 'cyrillic', 'greek'], smcp: true, onum: true, raisedFigures: true, capHeightEm: 0.66, xHeightEm: 0.486,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/adobe-fonts/source-sans',
    description: 'A calm humanist sans serif for headings, call-outs, tables and children\'s books.',
    files: { regular: 'SourceSans3-Regular.otf', italic: 'SourceSans3-It.otf', bold: 'SourceSans3-Bold.otf', boldItalic: 'SourceSans3-BoldIt.otf' },
  },
  {
    family: 'Noto Serif Bengali', dir: 'NotoSerifBengali', kind: 'serif', scripts: ['bengali', 'latin'], smcp: false, onum: false, capHeightEm: 0.622, xHeightEm: 0.536,
    hasItalic: false, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/notofonts/bengali',
    description: 'Bangla text face with full conjunct support. The default for Bangla books.',
    files: { regular: 'NotoSerifBengali-Regular.ttf', bold: 'NotoSerifBengali-Bold.ttf' },
  },
  {
    family: 'Noto Sans Bengali', dir: 'NotoSansBengali', kind: 'sans', scripts: ['bengali', 'latin'], smcp: false, onum: false, capHeightEm: 0.622, xHeightEm: 0.536,
    hasItalic: false, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/notofonts/bengali',
    description: 'Bangla sans serif for headings and captions.',
    files: { regular: 'NotoSansBengali-Regular.ttf', bold: 'NotoSansBengali-Bold.ttf' },
  },
  {
    family: 'Tiro Bangla', dir: 'TiroBangla', kind: 'serif', scripts: ['bengali', 'latin'], smcp: true, onum: false, raisedFigures: true, capHeightEm: 0.699, xHeightEm: 0.477,
    hasItalic: true, hasBold: false, license: 'SIL OFL 1.1', source: 'https://github.com/TiroTypeworks/Indigo',
    description: 'A literary Bangla face by Tiro Typeworks with a true italic. No bold weight.',
    files: { regular: 'TiroBangla-Regular.ttf', italic: 'TiroBangla-Italic.ttf' },
  },
  {
    family: 'Amiri', dir: 'Amiri', kind: 'serif', scripts: ['arabic', 'latin'], smcp: false, onum: false, capHeightEm: 0.646, xHeightEm: 0.42,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/aliftype/amiri',
    description: 'A classical Naskh in the tradition of the Bulaq press, made for books. The default for Arabic, Persian and Urdu.',
    files: { regular: 'Amiri-Regular.ttf', italic: 'Amiri-Italic.ttf', bold: 'Amiri-Bold.ttf', boldItalic: 'Amiri-BoldItalic.ttf' },
  },
  {
    family: 'Noto Naskh Arabic', dir: 'NotoNaskhArabic', kind: 'sans', scripts: ['arabic', 'latin'], smcp: false, onum: false, capHeightEm: 0.7, xHeightEm: 0.536,
    hasItalic: false, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/notofonts/arabic',
    description: 'A plain, open Naskh for headings, captions and screen reading.',
    files: { regular: 'NotoNaskhArabic-Regular.ttf', bold: 'NotoNaskhArabic-Bold.ttf' },
  },
  {
    family: 'Noto Serif Hebrew', dir: 'NotoSerifHebrew', kind: 'serif', scripts: ['hebrew', 'latin'], smcp: false, onum: false, capHeightEm: 0.714, xHeightEm: 0.536,
    hasItalic: false, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/notofonts/hebrew',
    description: 'Hebrew text face with vowel points. The default for Hebrew books.',
    files: { regular: 'NotoSerifHebrew-Regular.ttf', bold: 'NotoSerifHebrew-Bold.ttf' },
  },
  {
    family: 'Noto Serif Devanagari', dir: 'NotoSerifDevanagari', kind: 'serif', scripts: ['devanagari', 'latin'], smcp: false, onum: false, capHeightEm: 0.715, xHeightEm: 0.536,
    hasItalic: false, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/notofonts/devanagari',
    description: 'Devanagari text face with full conjunct support, for Hindi, Marathi and Nepali.',
    files: { regular: 'NotoSerifDevanagari-Regular.ttf', bold: 'NotoSerifDevanagari-Bold.ttf' },
  },
  // Typewriter faces. Latin letters only (with the accents of French, Spanish,
  // German, Portuguese and other western and central European languages);
  // no Cyrillic or Greek. None has a narrow no-break space (U+202F), which is
  // taken from the next font in the fallback list.
  {
    family: 'Courier Prime', dir: 'CourierPrime', kind: 'typewriter', fixedPitch: true, scripts: ['latin'], smcp: false, onum: false, capHeightEm: 0.58, xHeightEm: 0.451,
    hasItalic: true, hasBold: true, license: 'SIL OFL 1.1', source: 'https://github.com/quoteunquoteapps/CourierPrime',
    description: 'A clean typewriter face, every letter the same width, with a real italic and bold. The face of manuscripts and screenplays.',
    files: { regular: 'CourierPrime-Regular.ttf', italic: 'CourierPrime-Italic.ttf', bold: 'CourierPrime-Bold.ttf', boldItalic: 'CourierPrime-BoldItalic.ttf' },
  },
  {
    family: 'Special Elite', dir: 'SpecialElite', kind: 'typewriter', fixedPitch: false, scripts: ['latin'], smcp: false, onum: false, capHeightEm: 0.69, xHeightEm: 0.482,
    hasItalic: false, hasBold: false, license: 'Apache License 2.0', source: 'https://github.com/google/fonts/tree/main/apache/specialelite',
    description: 'An old, worn typewriter with inky, uneven letters. For titles, letters and short passages. No italic or bold: emphasis is underlined, as on a typewriter.',
    files: { regular: 'SpecialElite-Regular.ttf' },
  },
];

/** The typewriter faces, in the order they are offered. */
export const TYPEWRITER_FONTS: string[] = FONT_CATALOG.filter((f) => f.kind === 'typewriter').map((f) => f.family);

/** The face used for typed passages (:::typed) unless the design names another. */
export const DEFAULT_TYPED_FONT = 'Courier Prime';

export function isTypewriterFont(family: string): boolean {
  return fontInfo(family)?.kind === 'typewriter';
}

export function fontInfo(family: string): FontInfo | undefined {
  return FONT_CATALOG.find((f) => f.family.toLowerCase() === family.toLowerCase());
}

export function fontCaps(family: string): { smcp: boolean; onum: boolean } {
  const f = fontInfo(family);
  return { smcp: f?.smcp ?? false, onum: f?.onum ?? false };
}

export function supportsBengali(family: string): boolean {
  return fontInfo(family)?.scripts.includes('bengali') ?? false;
}

/** Whether a font prints a script. Fonts that are not in the catalogue (added by the author) are trusted. */
export function fontSupports(family: string, script: Script): boolean {
  const info = fontInfo(family);
  return info ? info.scripts.includes(script) : true;
}

/**
 * Font fallback chain for a primary family: Latin, Cyrillic and Greek glyphs
 * always resolve (EB Garamond), and so do Bangla, Arabic, Hebrew and
 * Devanagari, so a stray word in another script never prints as empty boxes.
 * A typewriter face falls back to Courier Prime, then to DejaVu Sans Mono
 * (built into Typst; it has Cyrillic and Greek), so a missing character keeps
 * the width of typed text. The kind is read from the catalogue when not given.
 */
export function fontStack(primary: string, kind: FontKind = fontInfo(primary)?.kind ?? 'serif'): string[] {
  const latin = kind === 'sans' ? ['Source Sans 3'] : kind === 'typewriter' ? ['Courier Prime', 'DejaVu Sans Mono', 'EB Garamond'] : ['EB Garamond'];
  const others = kind === 'sans'
    ? ['Noto Sans Bengali', 'Noto Naskh Arabic', 'Noto Serif Hebrew', 'Noto Serif Devanagari']
    : ['Noto Serif Bengali', 'Amiri', 'Noto Serif Hebrew', 'Noto Serif Devanagari'];
  const out = [primary];
  for (const f of [...latin, ...others]) if (!out.includes(f)) out.push(f);
  return out;
}

/** The generic CSS family that stands in for a font the reading app does not have. */
export function genericFamily(family: string): 'serif' | 'sans-serif' | 'monospace' {
  const kind = fontInfo(family)?.kind;
  return kind === 'sans' ? 'sans-serif' : kind === 'typewriter' ? 'monospace' : 'serif';
}

/**
 * Which styles a font really has, for every catalogue font in a list. The
 * Typst library reads this to replace a missing italic or bold: typewriter
 * faces underline the words, as a typist would; another face without bold
 * (Tiro Bangla) borrows the bold of the next fonts in its fallback list.
 * Nothing is slanted or thickened by the software. (A missing italic in a
 * face for a script without italics, such as Bangla, stays upright.)
 */
export interface FontStyleFacts {
  italic: boolean;
  bold: boolean;
  /** A typewriter face: emphasis it lacks is underlined, and note numbers are raised ordinary figures. */
  typewriter: boolean;
  /** Has raised figures of its own for note numbers (see FontInfo.raisedFigures). */
  raisedFigures: boolean;
}

export function fontStyles(families: string[]): Record<string, FontStyleFacts> {
  const out: Record<string, FontStyleFacts> = {};
  for (const fam of families) {
    const info = fontInfo(fam);
    if (info) out[info.family.toLowerCase()] = { italic: info.hasItalic, bold: info.hasBold, typewriter: info.kind === 'typewriter', raisedFigures: Boolean(info.raisedFigures) };
  }
  return out;
}
