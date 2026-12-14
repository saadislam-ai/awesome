import { describe, expect, it } from 'vitest';
import { baseName, describeFailure, errorText, explainError, isPlainSentence, specProblemText, checkerProblemText } from '../src/ui/errors';

describe('turning errors into words for people', () => {
  it('reads the text of anything thrown', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('plain text')).toBe('plain text');
    expect(errorText({ message: 'from an object' })).toBe('from an object');
    expect(errorText(42)).toBe('42');
  });

  it('explains a missing file from Node, Rust on a Mac and Rust on Windows', () => {
    for (const raw of [
      "ENOENT: no such file or directory, open '/Users/s/Books/the-river/manuscript/chapter-3.md'",
      'Could not read "/Users/s/Books/the-river/manuscript/chapter-3.md": No such file or directory (os error 2)',
      'Could not read "C:/Users/s/Books/the-river/manuscript/chapter-3.md": The system cannot find the file specified. (os error 2)',
    ]) {
      const x = explainError(new Error(raw));
      expect(x.kind).toBe('not-found');
      expect(x.reason).toContain('"chapter-3.md" was not found');
      expect(x.todo).toMatch(/connect the drive/);
      expect(x.details).toBe(raw);
    }
  });

  it('explains a folder that cannot be written, a full disk and a file in the way', () => {
    expect(explainError(new Error("EACCES: permission denied, mkdir '/Volumes/Locked/books'")).kind).toBe('not-allowed');
    expect(explainError(new Error('Could not write "C:/x/book.json": Access is denied. (os error 5)')).kind).toBe('not-allowed');
    expect(explainError(new Error('ENOSPC: no space left on device, write')).reason).toBe('The disk is full.');
    expect(explainError(new Error('There is not enough space on the disk. (os error 112)')).kind).toBe('disk-full');
    expect(explainError(new Error("ENOTDIR: not a directory, mkdir '/tmp/not-a-folder.txt/books'")).kind).toBe('not-a-folder');
  });

  it('names a damaged settings file in plain words and keeps the technical text apart', () => {
    const raw = 'book.json could not be read: The file /tmp/lib/books/harbour/book.json is not valid JSON: Unexpected end of JSON input';
    const x = explainError(new Error(raw));
    expect(x.kind).toBe('damaged-file');
    expect(x.reason).toBe("This book's settings file (book.json) is damaged: its text is cut short or not in the form the app expects.");
    expect(x.todo).toContain('Your chapters are safe');
    expect(x.reason).not.toMatch(/JSON input|Unexpected/);
    expect(x.details).toBe(raw);
  });

  it('recognises a missing program and says where to look', () => {
    expect(explainError(new Error('The typesetting engine (Typst) could not be started. Check Settings, Tools.')).kind).toBe('missing-program');
    expect(explainError(new Error('Run "npm run fetch-tools" to download EPUBCheck.')).reason).toContain('EPUBCheck');
    expect(explainError(new Error('EPUBCheck needs Java, which was not found on this computer.')).kind).toBe('missing-program');
    const kp = explainError(new Error('kindle-previewer was not found.'));
    expect(kp.kind).toBe('missing-program');
    expect(kp.todo).toContain('free program from Amazon');
  });

  it('recognises no network', () => {
    expect(explainError(new TypeError('Failed to fetch')).kind).toBe('no-network');
    expect(explainError(new Error('The request could not be sent: dns error: failed to lookup address')).kind).toBe('no-network');
  });

  it('keeps a message that is already written for people', () => {
    const raw = '"/x/y" is not a Borderless Studio book folder (no book.json found).';
    expect(isPlainSentence(raw)).toBe(true);
    const x = explainError(new Error(raw));
    expect(x.kind).toBe('plain');
    expect(x.reason).toBe(raw);
  });

  it('never shows programmer text as the reason', () => {
    for (const raw of ['cannot divide by zero', "TypeError: Cannot read properties of undefined (reading 'id')", 'error: expected expression\n  \u250C\u2500 main.typ:12:3']) {
      const x = explainError(new Error(raw));
      expect(x.kind).toBe('unknown');
      expect(x.reason).toBe('');
      expect(x.todo).toContain('Show details');
    }
  });

  it('builds a whole message: what did not happen, why, what to do', () => {
    const f = describeFailure('The book settings could not be saved', new Error('ENOSPC: no space left on device'));
    expect(f.text).toBe('The book settings could not be saved. The disk is full. Free some space on the disk (empty the bin or move large files), then try again.');
    expect(f.details).toBe('ENOSPC: no space left on device');
    const own = describeFailure('Your listing could not be saved.', new Error('cannot divide by zero'), 'Your text is still on screen and will be saved again when you type.');
    expect(own.text).toBe('Your listing could not be saved. Your text is still on screen and will be saved again when you type.');
    // A plain message is not repeated under Show details.
    expect(describeFailure('The book could not be added.', new Error('That folder is already in the library.')).details).toBe('');
  });

  it('writes no long dashes', () => {
    const all = ['ENOSPC', 'EACCES', 'ENOTDIR', 'not valid JSON', 'typst was not found', 'Failed to fetch', 'ENOENT', 'x'].map((r) => describeFailure('Something could not be done.', new Error(r)).text).join(' ');
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('a folder where a file should be', () => {
  it('names the file the app tried to write', () => {
    const x = explainError(new Error("EISDIR: illegal operation on a directory, rename '/b/.book.json.1.tmp' -> '/b/book.json'"));
    expect(x.kind).toBe('not-a-folder');
    expect(x.reason).toBe('A folder is in the way where a file should be ("book.json").');
    expect(x.todo).toContain('Move or rename that folder');
  });
});

describe('problems with the platform rule files', () => {
  it('says which copy is not used and keeps the checker text for the details', () => {
    const f = specProblemText({ file: '/lib/specs/kdp.json', message: 'Your edited copy of kdp.json has errors and was not used: pricing: Required' });
    expect(f.text).toContain('Your edited platform rules file kdp.json has mistakes');
    expect(f.text).toContain('Open Settings, Platform rules');
    expect(f.details).toBe('/lib/specs/kdp.json\npricing: Required');
    expect(specProblemText({ file: 'x', message: 'Something else.' }).text).toBe('Something else.');
  });
});

describe('problems from the spelling and grammar checkers', () => {
  it('keeps the plain part, says what to do and moves the technical text to the details', () => {
    const s = checkerProblemText('The dictionary could not be loaded: TypeError: Failed to fetch');
    expect(s.text).toMatch(/^The spelling dictionary could not be loaded, so spelling is not checked\. Close the book and open it again\./);
    expect(s.text).not.toContain('TypeError');
    expect(s.details).toBe('TypeError: Failed to fetch');
    const g = checkerProblemText('The grammar check did not run: worker crashed');
    expect(g.text).toContain('Press "Check grammar in this document" to try again.');
    expect(g.details).toBe('worker crashed');
  });
  it('leaves a message it does not know as it is, with no details', () => {
    const raw = 'No spelling dictionary for "xx" was found. Put a Hunspell dictionary (index.aff and index.dic) in the folder dictionaries/xx inside your library folder.';
    expect(checkerProblemText(raw)).toEqual({ text: raw, details: '' });
  });
});

describe('naming the file in a failed save', () => {
  it('names the real file, not the hidden file a save writes first', () => {
    expect(baseName('/b/.listing.json.3904.621dc877.tmp')).toBe('listing.json');
    expect(baseName('C:/b/.book.json.12.17f3a2b4c5d6e7f8.tmp')).toBe('book.json');
    expect(baseName('/b/listing.json')).toBe('listing.json');
    expect(baseName('/b/.hidden')).toBe('.hidden');
  });

  it('says what to do when a book file cannot be written, without naming the hidden file', () => {
    const x = explainError(new Error("EACCES: permission denied, open '/Books/the-river/.listing.json.3904.621dc877.tmp'"));
    expect(x.kind).toBe('not-allowed');
    expect(x.reason).toContain('"listing.json"');
    expect(x.reason).not.toContain('.tmp');
    expect(x.todo).toMatch(/read only/);
    expect(x.details).toContain('.tmp');
  });
});
