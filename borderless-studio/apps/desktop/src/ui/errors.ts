/**
 * Turning a caught error into words for people. Every failure message in the
 * app says what did not happen and what to do; the raw text of the error is
 * kept apart, for "Show details".
 *
 * Pure functions only, so they can be tested without a browser
 * (apps/desktop/test/errors.test.ts).
 */

export type ErrorKind =
  | 'not-found'
  | 'not-allowed'
  | 'disk-full'
  | 'not-a-folder'
  | 'damaged-file'
  | 'missing-program'
  | 'no-network'
  | 'plain'
  | 'unknown';

export interface Explained {
  kind: ErrorKind;
  /** Why it failed, in one or two sentences for people. Empty when nothing useful can be said. */
  reason: string;
  /** What to do next, one sentence. */
  todo: string;
  /** The technical text of the error, for "Show details". */
  details: string;
}

/** The raw text of anything that was thrown. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message || e.name || 'Error';
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const m = (e as { message?: unknown }).message;
    if (typeof m === 'string') return m;
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  }
  return String(e);
}

/**
 * The last part of a path, for naming a file or folder in a message. Files
 * are written through a hidden temporary copy (".book.json.1234.5f3a.tmp")
 * that is renamed when complete; such a name is given as the real file.
 */
export function baseName(path: string): string {
  const parts = path.replace(/\\/g, '/').replace(/\/+$/, '').split('/');
  const name = parts[parts.length - 1] || path;
  return /^\.(.+)\.\d+\.[0-9a-z]+\.tmp$/i.exec(name)?.[1] ?? name;
}

/** A path named in an error text, in quotes or after "open" and the like. */
function pathIn(raw: string): string | null {
  const quoted = raw.match(/["'\u201C\u2018]((?:[A-Za-z]:)?[\\/][^"'\u201D\u2019]+)["'\u201D\u2019]/);
  if (quoted) return quoted[1];
  const bare = raw.match(/(?:^|\s)((?:[A-Za-z]:)?\/[^\s:,]+\.[A-Za-z0-9]{1,6})(?=[\s:,]|$)/);
  return bare ? bare[1] : null;
}

/** Names for the settings files people may meet in a message. */
const FILE_NAMES: Record<string, string> = {
  'book.json': "This book's settings file (book.json)",
  'binder.json': "The list of this book's chapters and scenes (binder.json)",
  'settings.json': "The app's settings file (settings.json)",
  'library.json': 'The list of books in the library (library.json)',
  'publisher.json': 'The publisher details file (publisher.json)',
  'isbns.json': 'The list of your ISBNs (isbns.json)',
};

const PROGRAMS: { id: string; test: RegExp; name: string }[] = [
  { id: 'kindle-previewer', test: /kindle.?previewer/i, name: 'Kindle Previewer' },
  { id: 'epubcheck', test: /epub.?check/i, name: 'EPUBCheck, the ebook checker,' },
  { id: 'java', test: /\bjava\b|\bjre\b|temurin/i, name: 'Java, which the ebook checker needs,' },
  { id: 'typst', test: /\btypst\b|typesetting engine/i, name: 'Typst, the typesetting program inside the app,' },
  { id: 'git', test: /\bgit\b/i, name: 'Git' },
  { id: 'pandoc', test: /\bpandoc\b/i, name: 'Pandoc' },
];

const MISSING_PROGRAM = /(was not found|not found on this computer|could not be started|cannot be started|is not installed|not installed|fetch-tools|needs java|could not start|no such file or directory|ENOENT|cannot find the file)/i;

/**
 * True when an error text is already written for people: a sentence that
 * starts with a capital letter, without system codes, file positions or
 * program output.
 */
export function isPlainSentence(raw: string): boolean {
  const t = raw.trim();
  if (!t || t.length > 400) return false;
  if (!/^["\u201C\u2018(]?[A-Z0-9/\\]/.test(t)) return false;
  if (/\n\s*(at |error:|warning:|│|\|)/i.test(t)) return false;
  const technical = /\b(E[A-Z]{3,}\b|os error \d+|errno|TypeError|ReferenceError|SyntaxError|RangeError|undefined|null|NaN|\[object |stack trace|panicked|invoke|rpc|JSON|ZodError|\.tsx?:\d+|\.js:\d+|\.rs:\d+)/;
  if (technical.test(t)) return false;
  if (/[{}]|=>|::/.test(t)) return false;
  return true;
}

/** Explain one caught error. */
export function explainError(e: unknown): Explained {
  const details = errorText(e);
  const raw = details;
  const path = pathIn(raw);
  const named = path ? `"${baseName(path)}"` : '';

  if (/ENOSPC|no space left|not enough space on the disk|disk (is )?full|quota exceeded|os error (28|112)\b/i.test(raw)) {
    return { kind: 'disk-full', reason: 'The disk is full.', todo: 'Free some space on the disk (empty the bin or move large files), then try again.', details };
  }
  if (/EACCES|EPERM|EROFS|permission denied|access is denied|access denied|operation not permitted|read-only file system|os error (5|13|30)\b/i.test(raw)) {
    return {
      kind: 'not-allowed',
      reason: `The app is not allowed to use ${named || 'that file or folder'}: it is protected, read only, or open in another program.`,
      todo: 'Close other programs that may be using it and check that the folder is not read only, then try again. If the folder is in a protected place, use a folder in your Documents instead.',
      details,
    };
  }
  if (/EISDIR|is a directory|illegal operation on a directory|os error 21\b/i.test(raw)) {
    const target = raw.match(/->\s*'([^']+)'/)?.[1];
    const where = target ? `"${baseName(target)}"` : named;
    return {
      kind: 'not-a-folder',
      reason: `A folder is in the way where a file should be${where ? ` (${where})` : ''}.`,
      todo: 'Move or rename that folder, then try again.',
      details,
    };
  }
  if (/ENOTDIR|not a directory|os error 20\b/i.test(raw)) {
    return {
      kind: 'not-a-folder',
      reason: `A file is in the way where a folder was expected${named ? ` (${named})` : ''}.`,
      todo: 'Move or rename that file, or choose another folder, then try again.',
      details,
    };
  }
  if (/is not valid JSON|Unexpected end of JSON|in JSON at position|Unexpected token .* JSON|JSON\.parse|ZodError|"code":\s*"invalid_|Expected [a-z]+, received/i.test(raw)) {
    const file = path ? baseName(path) : (raw.match(/\b([\w.-]+\.json)\b/)?.[1] ?? '');
    const who = FILE_NAMES[file] ?? (file ? `The file "${file}"` : 'A settings file');
    return {
      kind: 'damaged-file',
      reason: `${who} is damaged: its text is cut short or not in the form the app expects.`,
      todo: file === 'book.json' || file === 'binder.json'
        ? "Your chapters are safe in the book's folder. Restore the book from a backup, or press Show details and send the text to whoever helps you with the app."
        : 'Restore it from a backup, or press Show details and send the text to whoever helps you with the app.',
      details,
    };
  }
  const program = PROGRAMS.find((p) => p.test.test(raw));
  if (program && MISSING_PROGRAM.test(raw)) {
    return {
      kind: 'missing-program',
      reason: `${program.name} could not be found or started on this computer.`.replace(', could', ' could'),
      todo: program.id === 'kindle-previewer'
        ? 'Kindle Previewer is a free program from Amazon for Mac and Windows: install it, then try again. Settings, Tools shows where the app looks for it.'
        : 'Open Settings and look under Tools: it shows what is missing and how to fix it.',
      details,
    };
  }
  if (/failed to fetch|networkerror|network error|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|getaddrinfo|request could not be sent|dns error|could not connect|connection (was )?refused|internet connection appears to be offline|timed out/i.test(raw)) {
    return {
      kind: 'no-network',
      reason: 'There is no connection to the internet, or the service did not answer.',
      todo: 'Check the connection, then try again. Nothing else in the app needs the internet.',
      details,
    };
  }
  if (/ENOENT|no such file or directory|cannot find the (file|path) specified|os error [23]\b|does not exist|was not found/i.test(raw) && !isPlainSentence(raw)) {
    return {
      kind: 'not-found',
      reason: `The file or folder ${named || ''} was not found: it may have been moved, renamed or deleted, or it is on a drive that is not connected.`.replace('folder  was', 'folder was'),
      todo: 'Put it back or connect the drive, then try again.',
      details,
    };
  }
  if (isPlainSentence(raw)) {
    const sentence = /[.!?)"\u201D]$/.test(raw.trim()) ? raw.trim() : `${raw.trim()}.`;
    return { kind: 'plain', reason: sentence, todo: '', details };
  }
  return {
    kind: 'unknown',
    reason: '',
    todo: 'Try again. If it happens again, press Show details, then Copy details, and send the text to whoever helps you with the app.',
    details,
  };
}

/**
 * A failure message: what did not happen, why, and what to do. `what` is a
 * whole sentence such as "The book settings could not be saved."; `todo`
 * replaces the usual advice when the screen knows better.
 */
export function describeFailure(what: string, e: unknown, todo?: string): { text: string; details: string; kind: ErrorKind } {
  const x = explainError(e);
  const lead = what.trim() ? (/[.!?]$/.test(what.trim()) ? what.trim() : `${what.trim()}.`) : '';
  const advice = todo ?? x.todo;
  const text = [lead, x.reason, advice].filter(Boolean).join(' ');
  // The details are only worth showing when they say more than the message.
  const details = x.kind === 'plain' && x.reason.startsWith(x.details.trim()) ? '' : x.details;
  return { text, details, kind: x.kind };
}

/**
 * A problem found when the platform rule files were read, in people words.
 * The engine says "Your edited copy of kdp.json has errors and was not used:
 * <what the checker found>"; the checker's text goes to the details.
 */
export function specProblemText(p: { file: string; message: string }): { text: string; details: string } {
  const m = /^(Your edited copy|The bundled copy) of (\S+) has errors and was not used: ([\s\S]*)$/.exec(p.message);
  if (!m) return { text: p.message, details: p.file };
  const text = m[1] === 'Your edited copy'
    ? `Your edited platform rules file ${m[2]} has mistakes, so the app is using the rules that came with it. Open Settings, Platform rules to correct your copy or remove it.`
    : `The platform rules file ${m[2]} that came with the app is damaged, so those rules are missing. Install the app again to put it back.`;
  return { text, details: `${p.file}\n${m[3]}` };
}

/**
 * The spelling and grammar checkers report "The dictionary could not be
 * loaded: <what went wrong>" and "The grammar check did not run: <what went
 * wrong>". This keeps the first part in people words, adds what to do, and
 * moves the technical tail to the details. Other text is kept as it is.
 */
export function checkerProblemText(raw: string): { text: string; details: string } {
  const spell = /^The dictionary could not be loaded: ([\s\S]*)$/.exec(raw);
  if (spell) {
    return {
      text: 'The spelling dictionary could not be loaded, so spelling is not checked. Close the book and open it again. If that does not help, press "Show details" and pass the text on to whoever helps you.',
      details: spell[1],
    };
  }
  const grammar = /^The grammar check did not run: ([\s\S]*)$/.exec(raw);
  if (grammar) {
    return {
      text: 'The grammar check did not run. Press "Check grammar in this document" to try again. If it still does not run, press "Show details" and pass the text on to whoever helps you.',
      details: grammar[1],
    };
  }
  return { text: raw, details: '' };
}
