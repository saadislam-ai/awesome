/**
 * Lines, paragraphs and scenes of imported text.
 *
 * In the app every line of prose is a paragraph (see markdown/parse.ts). Many
 * text and Markdown files are written the other way: their paragraphs are
 * broken into lines of about the same length ("hard wrapped" at 72 or 80
 * columns, as e-mail programs, Project Gutenberg and many text editors do),
 * and a blank line ends a paragraph. Imported as they are, such files would
 * give a paragraph for every line. The functions here find out whether a
 * file was wrapped and join the lines of each paragraph again, keeping the
 * line breaks the author meant: a Markdown line that ends with a backslash or
 * two spaces, lines inside :::verse and :::typed passages, and, in a text
 * file, short lines such as verse or an address.
 *
 * A file whose paragraphs are long lines (one paragraph per line, as the app
 * itself writes them) is not wrapped and is left as it is.
 *
 * The last part splits the text of an imported chapter at its scene breaks,
 * so that a chapter with scenes becomes a chapter made of scenes in the
 * binder, and a chapter without them a plain chapter.
 */

/** Lines longer than this are never the result of wrapping. */
const LONGEST_WRAPPED = 120;
/** Files wrapped narrower than this are not taken for wrapped text (a list of short lines is not). */
const NARROWEST_WRAP = 50;

const firstWord = (line: string): string => line.trim().split(/\s+/)[0] ?? '';

/** The line was broken because the next word no longer fitted within `width` characters. */
export function brokenForWidth(line: string, next: string, width: number): boolean {
  return line.trimEnd().length + 1 + firstWord(next).length > width;
}

/**
 * The width a file's paragraphs were wrapped at, or null when they were not
 * wrapped. `pairs` are the lines of prose that are followed by another line
 * of the same paragraph block, each with that next line. A file counts as
 * wrapped when hardly any of those lines is long, and most of them end where
 * the next word would have passed the widest of them.
 */
export function wrapWidth(pairs: [string, string][]): number | null {
  if (pairs.length === 0) return null;
  const lengths = pairs.map(([line]) => line.trimEnd().length);
  const long = lengths.filter((n) => n > LONGEST_WRAPPED).length;
  if (long > pairs.length * 0.1) return null;
  const width = Math.max(0, ...lengths.filter((n) => n <= LONGEST_WRAPPED));
  if (width < NARROWEST_WRAP) return null;
  const broken = pairs.filter(([line, next]) => line.trimEnd().length <= LONGEST_WRAPPED && brokenForWidth(line, next, width)).length;
  return broken >= pairs.length * 0.6 ? width : null;
}

/** A line that ends with a deliberate line break: a backslash, or two or more spaces. */
const HARD_BREAK = /(?:\\| {2,})$/;

/** Lines of Markdown that start a block of their own and are never joined to the line before. */
const BLOCK_START = /^\s{0,3}(?:#{1,6}(?:\s|$)|[-+*]\s|\d{1,9}[.)]\s|>|\||<[A-Za-z!/]|::|\[\^[^\]]+\]:|\[[^\]]+\]:\s|={3,}\s*$|-{3,}\s*$|(?:\*\s*){3,}$|(?:_\s*){3,}$|(?:-\s*){3,}$|!\[)/;
/** A thematic (scene) break or the underline of a heading: a line of its own that never takes a continuation. */
const RULE_LINE = /^\s{0,3}(?:(?:\*\s*){3,}|(?:_\s*){3,}|(?:-\s*){3,}|=+\s*)$/;
/** Blocks whose wrapped lines continue them: a list item, a quote and a note. */
const TAKES_CONTINUATION = /^\s{0,3}(?:[-+*]\s|\d{1,9}[.)]\s|>|\[\^[^\]]+\]:)/;
const quoted = (line: string): string | undefined => /^\s{0,3}>\s?(.*)$/.exec(line)?.[1];

/** Containers whose lines are kept exactly as typed. */
const KEEP_LINES = new Set(['verse', 'typed']);

/**
 * Markdown with hard-wrapped paragraphs joined into one line each. Lines that
 * end with a backslash or two spaces stay line breaks (written with a
 * backslash); fenced code, :::verse and :::typed passages, headings, tables
 * and other blocks keep their lines, and a wrapped list item, quote or note
 * is joined like a paragraph. A file that was not wrapped keeps its lines.
 */
export function unwrapMarkdown(md: string): string {
  const lines = md.split('\n');
  // Prose that may continue the line before ("text"), a line that starts a block of its own ("block"),
  // a line kept exactly as it is ("keep"), and empty lines.
  const kinds: ('text' | 'block' | 'keep' | 'blank')[] = [];
  let fence: string | null = null;
  const containers: string[] = [];
  for (const line of lines) {
    if (fence) {
      kinds.push('keep');
      if (line.trimStart().startsWith(fence)) fence = null;
      continue;
    }
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = f[1];
      kinds.push('keep');
      continue;
    }
    const open = /^\s*:{3,}\s*([A-Za-z][\w-]*)/.exec(line);
    if (open) {
      containers.push(open[1].toLowerCase());
      kinds.push('keep');
      continue;
    }
    if (/^\s*:{3,}\s*$/.test(line)) {
      containers.pop();
      kinds.push('keep');
      continue;
    }
    if (containers.some((c) => KEEP_LINES.has(c))) kinds.push('keep');
    else if (!line.trim()) kinds.push('blank');
    // A numbered list starts a new block only with "1." (as in Markdown): "1999. That year" goes on with the paragraph.
    else if (BLOCK_START.test(line) && !(kinds[kinds.length - 1] === 'text' && /^\s{0,3}(?!1[.)])\d{1,9}[.)]\s/.test(line))) kinds.push('block');
    else kinds.push('text');
  }

  /** The text the next line adds when it continues line i, or undefined when it does not. */
  const continuation = (i: number): string | undefined => {
    if (i + 1 >= lines.length || HARD_BREAK.test(lines[i])) return undefined;
    const [a, b] = [kinds[i], kinds[i + 1]];
    if ((a !== 'text' && a !== 'block') || (b !== 'text' && b !== 'block')) return undefined;
    if (a === 'block' && (RULE_LINE.test(lines[i]) || !TAKES_CONTINUATION.test(lines[i]))) return undefined;
    if (b === 'text') return lines[i + 1].trim();
    // A quoted line continued by another quoted line of prose.
    const qa = quoted(lines[i]);
    const qb = quoted(lines[i + 1]);
    return qa?.trim() && qb?.trim() && !BLOCK_START.test(qb) ? qb.trim() : undefined;
  };

  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (kinds[i] === 'text' && kinds[i + 1] === 'text' && !HARD_BREAK.test(lines[i])) pairs.push([lines[i], lines[i + 1]]);
  }
  const width = wrapWidth(pairs);

  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (kinds[i] === 'keep' || kinds[i] === 'blank') {
      out.push(line);
      continue;
    }
    if (width !== null) {
      for (let next = continuation(i); next !== undefined; next = continuation(i)) {
        line = `${line.trimEnd()} ${next}`;
        i++;
      }
    }
    // A deliberate break before more text of the same paragraph (or quote) is written as a backslash.
    const goesOn = kinds[i + 1] === 'text' || (quoted(line) !== undefined && quoted(lines[i + 1] ?? '')?.trim());
    if (/(?<![\\ ]) {2,}$/.test(line) && goesOn) line = line.replace(/ {2,}$/, '\\');
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Markdown with each line break typed as two spaces at the end of a line
 * written with a backslash instead, so that removing spaces at the ends of
 * lines does not lose it. Only a break followed by more text of the same
 * paragraph is changed; code is left alone.
 */
export function keepSpaceBreaks(md: string): string {
  const lines = md.split('\n');
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (line.trimStart().startsWith(fence)) fence = null;
      continue;
    }
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = f[1];
      continue;
    }
    const next = lines[i + 1] ?? '';
    if (!/[^\s\\] {2,}$/.test(line) || !next.trim()) continue;
    const q = quoted(line);
    const goesOn = q !== undefined ? !!quoted(next)?.trim() : !BLOCK_START.test(next) && !/^\s*:{3,}/.test(next);
    if (goesOn) lines[i] = line.replace(/ +$/, '\\');
  }
  return lines.join('\n');
}

/**
 * The paragraphs of a plain text block (lines with no blank line between
 * them), as the app writes them. In a wrapped file a line broken only because
 * the next word did not fit is joined to the next; a shorter line (verse, an
 * address, a signature) keeps its break, written as "\n" (the importer makes
 * it a backslash break). In a file that is not wrapped every line break in a
 * block is kept.
 */
export function joinWrappedBlock(block: string[], width: number | null, standsAlone: (line: string) => boolean = () => false): string {
  const parts = block.map((l) => l.trim()).filter(Boolean);
  let out = parts[0] ?? '';
  for (let i = 1; i < parts.length; i++) {
    const wrapped = width !== null && !standsAlone(parts[i]) && !standsAlone(parts[i - 1]) && brokenForWidth(parts[i - 1], parts[i], width);
    out += wrapped ? ` ${parts[i]}` : `\n${parts[i]}`;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Scenes                                                              */
/* ------------------------------------------------------------------ */

/** A scene break on a line of its own: ***, * * *, ___ or (after an empty line) ---. */
const SCENE_BREAK = /^\s{0,3}(?:(?:\*\s*){3,}|(?:_\s*){3,}|(?:-\s*){3,})$/;
const NOTE_DEFINITION = /^\[\^([^\]]+)\]:\s?/;

/**
 * The text of an imported chapter cut at its scene breaks, outside code,
 * call-out boxes, verse and typed passages. A note's text goes with the
 * scene that refers to it, because each scene is a document of its own.
 * Returns the text unchanged for a chapter without scene breaks. Empty pieces
 * (a break at the very start or end) are dropped, so a chapter whose only
 * break is at its start or end gives one piece.
 */
export function splitScenes(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const notes: { label: string; lines: string[] }[] = [];
  const kept: string[] = [];
  const cuts: number[] = [];
  let fence: string | null = null;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      kept.push(line);
      if (line.trimStart().startsWith(fence)) fence = null;
      continue;
    }
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = f[1];
      kept.push(line);
      continue;
    }
    if (/^\s*:{3,}\s*[A-Za-z]/.test(line)) depth++;
    else if (/^\s*:{3,}\s*$/.test(line) && depth > 0) depth--;
    const note = depth === 0 ? NOTE_DEFINITION.exec(line) : null;
    if (note) {
      // The definition and its indented continuation lines.
      const body = [line];
      while (i + 1 < lines.length && (/^(?: {4}|\t)\S/.test(lines[i + 1]) || (!lines[i + 1].trim() && /^(?: {4}|\t)\S/.test(lines[i + 2] ?? '')))) body.push(lines[++i]);
      notes.push({ label: note[1], lines: body });
      continue;
    }
    const prevBlank = kept.length === 0 || !kept[kept.length - 1].trim();
    if (depth === 0 && SCENE_BREAK.test(line) && (prevBlank || !/^\s*-/.test(line))) {
      cuts.push(kept.length);
      kept.push('');
      continue;
    }
    kept.push(line);
  }
  const pieces: string[] = [];
  let from = 0;
  for (const cut of [...cuts, kept.length]) {
    pieces.push(kept.slice(from, cut).join('\n').trim());
    from = cut + 1;
  }
  const scenes = pieces.filter(Boolean);
  if (cuts.length === 0 || scenes.length === 0) return [markdown];
  // Each note goes to the first scene that refers to it, or to the last scene.
  const withNotes = scenes.map((s) => ({ text: s, notes: [] as string[] }));
  for (const n of notes) {
    const ref = `[^${n.label}]`;
    const home = withNotes.find((s) => s.text.split(ref).length > 1) ?? withNotes[withNotes.length - 1];
    home.notes.push(n.lines.join('\n').trimEnd());
  }
  return withNotes.map((s) => `${[s.text, ...s.notes].join('\n\n')}\n`);
}
