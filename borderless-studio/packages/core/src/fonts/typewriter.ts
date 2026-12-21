/**
 * Typewriter faces in a book. They are much wider than book faces (every
 * letter of Courier Prime is 0.6 em wide, against about 0.36 em on average
 * for EB Garamond) and their small letters are taller, so a page set in one
 * needs other settings than a page set in Garamond. These were worked out by
 * setting real pages of the sample book in Typst:
 *
 *   - Size and line height: Courier Prime at 10 pt with a line height of 1.4
 *     gives about 48 characters a line on a 5.5 x 8.5 in page and about 55 on
 *     6 x 9 in, inside the comfortable range of 45 to 65, and its small
 *     letters then match 11 pt Garamond. Special Elite is narrower but its
 *     letters are taller, so it gets more space between lines: 10 pt with
 *     1.45. Neither goes below 10 pt, so notes, captions and labels, which
 *     follow the body size, stay at the 7 pt print on demand presses ask for.
 *     X Typewriter is as wide as Courier Prime (0.59 em a letter) and takes
 *     the same 10 pt with 1.4. Veteran Typewriter and Another Typewriter are
 *     narrower (about 61 and 57 characters a line on 5.5 x 8.5 in at 10 pt)
 *     with tall small letters, so they get 10 pt with 1.45, like Special
 *     Elite.
 *   - Ragged right: a typewriter cannot justify, and stretching the spaces of
 *     a fixed width face shows at once as uneven gaps.
 *   - No hyphenation: with a ragged right edge it is not needed, and typists
 *     rarely broke words.
 *   - No drop capital and no small capital opening words: neither face has
 *     small capitals, and a drop capital is a printer's device, not a
 *     typist's.
 *
 * When the body face of a book is a typewriter face these settings are used
 * at build time, in the same way the design is adapted to the book's
 * language, and the Design tab shows them as soon as the face is chosen.
 * Each setting is changed only while it still holds the template's value:
 * one the owner changed by hand is kept.
 */
import { designFromTemplate, type Design } from '../model/design';
import type { Block, Inline } from '../markdown/ir';
import { fontInfo, fontSupports, isTypewriterFont } from './catalog';
import { languageInfo } from '../i18n/languages';

export interface TypewriterBody {
  fontSizePt: number;
  lineHeight: number;
}

/** Body size and line height for each bundled typewriter face. Any other typewriter face gets the first. */
export const TYPEWRITER_BODY: Record<string, TypewriterBody> = {
  'Courier Prime': { fontSizePt: 10, lineHeight: 1.4 },
  'Special Elite': { fontSizePt: 10, lineHeight: 1.45 },
  'X Typewriter': { fontSizePt: 10, lineHeight: 1.4 },
  'Veteran Typewriter': { fontSizePt: 10, lineHeight: 1.45 },
  'Another Typewriter': { fontSizePt: 10, lineHeight: 1.45 },
};

/** The settings a typewriter face changes, as they stand in a design. */
interface TypeSettings {
  fontSizePt: number;
  lineHeight: number;
  justify: boolean;
  hyphenate: boolean;
  dropCap: boolean;
  leadIn: Design['chapterOpener']['leadIn'];
}

function settingsOf(d: Design): TypeSettings {
  return {
    fontSizePt: d.fontSizePt, lineHeight: d.lineHeight, justify: d.justify, hyphenate: d.hyphenate,
    dropCap: d.chapterOpener.dropCap.enabled, leadIn: d.chapterOpener.leadIn,
  };
}

function typewriterSettings(family: string): TypeSettings {
  const body = TYPEWRITER_BODY[fontInfo(family)?.family ?? ''] ?? TYPEWRITER_BODY['Courier Prime'];
  return { ...body, justify: false, hyphenate: false, dropCap: false, leadIn: 'none' };
}

const KEYS = ['fontSizePt', 'lineHeight', 'justify', 'hyphenate', 'dropCap', 'leadIn'] as const;
type Key = (typeof KEYS)[number];

function withSettings(d: Design, s: TypeSettings): Design {
  return {
    ...d, fontSizePt: s.fontSizePt, lineHeight: s.lineHeight, justify: s.justify, hyphenate: s.hyphenate,
    chapterOpener: { ...d.chapterOpener, dropCap: { ...d.chapterOpener.dropCap, enabled: s.dropCap }, leadIn: s.leadIn },
  };
}

/** What the design's template sets for these settings (for a template made for a typewriter face, the book defaults). */
function bookSettings(template: Design['template']): TypeSettings {
  const preset = designFromTemplate(template);
  return settingsOf(isTypewriterFont(preset.bodyFont) ? designFromTemplate('literary') : preset);
}

/**
 * Move each setting the app may still change (`free`) to its value in
 * `target`; settings the owner changed by hand keep their value. Returns
 * the new settings and which of them changed.
 */
function adapt(now: TypeSettings, target: TypeSettings, free: (k: Key) => boolean): { next: TypeSettings; changed: Key[] } {
  const next = { ...now } as Record<Key, unknown>;
  const changed: Key[] = [];
  for (const k of KEYS) {
    if (free(k) && now[k] !== target[k]) {
      next[k] = target[k];
      changed.push(k);
    }
  }
  return { next: next as unknown as TypeSettings, changed };
}

const andList = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The sentence that tells the author what a typewriter face changed. */
function typefaceNote(font: string, s: TypeSettings, changed: Key[]): string {
  const has = (k: Key) => changed.includes(k);
  const parts: string[] = [];
  if (has('fontSizePt') || has('lineHeight')) parts.push(`set at ${s.fontSizePt} pt with a line height of ${s.lineHeight}`);
  if (has('justify')) parts.push('ragged right');
  const without = [has('hyphenate') ? 'hyphens' : '', has('dropCap') ? 'a drop capital' : '', has('leadIn') ? 'small capital opening words' : ''].filter(Boolean);
  if (without.length) parts.push(`without ${andList(without)}`);
  return `${font} is a typewriter face, so the text is ${parts.join(', ')}. Change any of these in Design to use your own settings.`;
}

export interface TypefaceDesign {
  design: Design;
  /** What was changed, to tell the author. */
  notes: string[];
}

/**
 * The design as it is printed when the body face is a typewriter face: each
 * of the typewriter settings, except those the owner has changed from the
 * template's value (they are kept), and nothing at all when the face cannot
 * print the book's language (the language then brings its own font, see
 * i18n/design.ts).
 */
export function designForTypeface(design: Design, language = 'en'): TypefaceDesign {
  if (!isTypewriterFont(design.bodyFont)) return { design, notes: [] };
  if (!fontSupports(design.bodyFont, languageInfo(language).script)) return { design, notes: [] };
  const now = settingsOf(design);
  const template = settingsOf(designFromTemplate(design.template));
  const target = typewriterSettings(design.bodyFont);
  const { next, changed } = adapt(now, target, (k) => now[k] === template[k]);
  if (changed.length === 0) return { design, notes: [] };
  return { design: withSettings(design, next), notes: [typefaceNote(design.bodyFont, next, changed)] };
}

/**
 * A new body face chosen on the Design tab. Moving to a typewriter face
 * brings its settings, so what the Design tab shows is what is printed;
 * moving back to a book face restores the template's settings. Each setting
 * moves only while it still holds a value the app put there (the
 * template's, or the typewriter value): one the owner chose is kept.
 */
export function designWithBodyFont(design: Design, family: string): Design {
  const before = design.bodyFont;
  const next: Design = { ...design, bodyFont: family };
  const toTypewriter = isTypewriterFont(family);
  if (!toTypewriter && !isTypewriterFont(before)) return next;
  const now = settingsOf(design);
  const template = settingsOf(designFromTemplate(design.template));
  const book = bookSettings(design.template);
  const typed = isTypewriterFont(before) ? typewriterSettings(before) : null;
  const free = (k: Key) => now[k] === template[k] || now[k] === book[k] || (typed !== null && now[k] === typed[k]);
  return withSettings(next, adapt(now, toTypewriter ? typewriterSettings(family) : book, free).next);
}

/**
 * Size of typed passages as a share of the body size, chosen so that their
 * small letters are as tall as the body's: 0.9 for Courier Prime in an EB
 * Garamond book. Never larger than the body, never below 0.8.
 */
export function typedScale(bodyFont: string, typedFont: string): number {
  const body = fontInfo(bodyFont)?.xHeightEm;
  const typed = fontInfo(typedFont)?.xHeightEm;
  if (!body || !typed) return 0.9;
  return Math.round(Math.min(1, Math.max(0.8, body / typed)) * 100) / 100;
}

/**
 * Which styles of the typed passage face a book needs, so an ebook embeds
 * only those files: the regular always, italic, bold and bold italic only
 * when a typed passage uses them.
 */
export function typedStylesUsed(passages: Block[]): Set<string> {
  const used = new Set<string>(['normal-400']);
  const visit = (list: Inline[], italic: boolean, bold: boolean) => {
    for (const n of list) {
      if (n.t === 'text' && n.v.trim()) used.add(`${italic ? 'italic' : 'normal'}-${bold ? 700 : 400}`);
      if (n.t === 'fn') continue;
      if ('c' in n && Array.isArray(n.c)) visit(n.c as Inline[], italic || n.t === 'em', bold || n.t === 'strong');
    }
  };
  walkBlocksInlines(passages, (inl) => visit(inl, false, false));
  return used;
}

/** Call `fn` with the inline content of every paragraph, heading and list item in the blocks. */
function walkBlocksInlines(blocks: Block[], fn: (inl: Inline[]) => void): void {
  for (const b of blocks) {
    if (b.t === 'p' || b.t === 'h') fn(b.c);
    else if (b.t === 'quote' || b.t === 'callout' || b.t === 'align' || b.t === 'typed') walkBlocksInlines(b.c, fn);
    else if (b.t === 'list') b.items.forEach((it) => walkBlocksInlines(it, fn));
    else if (b.t === 'verse') b.stanzas.forEach((st) => st.forEach(fn));
  }
}
