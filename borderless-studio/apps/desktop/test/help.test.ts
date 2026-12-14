import { describe, expect, it } from 'vitest';
import { ALL_ENTRIES, GETTING_STARTED, GLOSSARY, SHORTCUTS, helpEntry } from '../src/help/content';
import { australian, fold, searchHelp } from '../src/help/search';

const VIEWS = ['library', 'write', 'book', 'cover', 'export', 'publish', 'settings'];
const BOOK_TABS = ['details', 'editions', 'design', 'matter', 'backup'];
const PUBLISH_TABS = ['prices', 'listing', 'isbn', 'checklist', 'marketing', 'audiobook'];

describe('the help content', () => {
  it('has every word the screens link to', () => {
    for (const id of ['isbn', 'trim-size', 'bleed', 'spine', 'spine-width', 'safe-area', 'barcode', 'interior', 'cover-wrap', 'case-laminate', 'dust-jacket', 'epub', 'pdf-x', 'front-matter', 'back-matter', 'half-title', 'running-head', 'drop-capital', 'small-capitals', 'old-style-figures', 'widows-orphans', 'scene-break', 'bisac', 'keywords', 'list-price', 'royalty', 'printing-cost', 'expanded-distribution', 'wholesale-discount', 'returns', 'arc', 'reach-first', 'platform-rules', 'check-results']) {
      expect(helpEntry(id), id).toBeDefined();
    }
  });

  it('starts with the five steps in the order of the left rail', () => {
    expect(GETTING_STARTED.map((e) => e.id).slice(0, 6)).toEqual(['steps', 'step-write', 'step-book', 'step-cover', 'step-export', 'step-publish']);
  });

  it('has unique ids, valid places to go, and both Mac and Windows keys', () => {
    const ids = ALL_ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of [...GETTING_STARTED, ...GLOSSARY]) {
      for (const g of e.go ?? []) {
        expect(VIEWS, e.id).toContain(g.view);
        if (g.view === 'book' && g.tab) expect(BOOK_TABS, e.id).toContain(g.tab);
        if (g.view === 'publish' && g.tab) expect(PUBLISH_TABS, e.id).toContain(g.tab);
      }
    }
    for (const s of SHORTCUTS) {
      expect(s.mac.length, s.id).toBeGreaterThan(0);
      expect(s.win.length, s.id).toBeGreaterThan(0);
      expect(s.win, s.id).not.toMatch(/Cmd/);
    }
  });

  it('is written without long dashes or programmer words', () => {
    // What is shown on screen: titles, text, button labels and shortcuts (the other names are only for searching).
    const text = ALL_ENTRIES.map((e) => (e.part === 'keys' ? [e.group, e.action, e.mac, e.win] : [e.title, ...e.text, ...(e.go ?? []).map((g) => g.label)]).join(' ')).join(' ');
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toMatch(/\b(JSON|ENOENT|null|spec|IR|parse|render)\b/);
  });
});

describe('searching the help', () => {
  it('returns everything for an empty search', () => {
    const r = searchHelp('  ');
    expect(r.words.length).toBe(GLOSSARY.length);
    expect(r.keys.length).toBe(SHORTCUTS.length);
  });

  it('finds words in titles, other names and text, in all three parts', () => {
    expect(searchHelp('isbn').words[0].id).toBe('isbn');
    expect(searchHelp('Thorpe').words.map((e) => e.id)).toContain('isbn');
    expect(searchHelp('drop cap').words[0].id).toBe('drop-capital');
    expect(searchHelp('italic').keys.map((e) => e.id)).toContain('key-italic');
    expect(searchHelp('backup').start.map((e) => e.id)).toContain('backups');
    expect(searchHelp('Ctrl + /').keys.map((e) => e.id)).toContain('key-help');
  });

  it('needs every word, ignoring capitals and accents', () => {
    expect(fold('Éditions  Café')).toBe('editions cafe');
    expect(searchHelp('spine IngramSpark').words.map((e) => e.id)).toContain('spine-width');
    expect(searchHelp('zzzz nothing').words).toEqual([]);
  });
});

describe('help for every way of working', () => {
  it('finds words typed with American spelling', () => {
    expect(australian('color gray center')).toBe('colour grey centre');
    expect(australian('licensed')).toBe('licensed');
    expect(searchHelp('color').words.map((e) => e.id)).toEqual(searchHelp('colour').words.map((e) => e.id));
    expect(searchHelp('color').words.map((e) => e.id)).toContain('pdf-x');
  });

  it('lists the keys of the binder', () => {
    const binder = SHORTCUTS.filter((s) => s.action.startsWith('Binder:')).map((s) => s.id);
    for (const id of ['key-binder-move', 'key-binder-fold', 'key-binder-open', 'key-binder-rename-start', 'key-binder-menu', 'key-rename']) expect(binder).toContain(id);
    expect(searchHelp('F2').keys.map((e) => e.id)).toContain('key-binder-rename-start');
  });
});
