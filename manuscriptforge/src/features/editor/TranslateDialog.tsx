import { Languages } from 'lucide-react';
import { useRef, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { languageSupport } from '../../core/ai/languages';
import { isAbort } from '../../core/ai/provider';
import { bibleNames } from '../../core/analysis/bible';
import { translateChapter } from '../../core/edit/translate';
import type { Block } from '../../core/model/blocks';
import type { Book } from '../../core/model/book';
import { LANGUAGE_NAMES, languageName } from '../../core/text/language';
import { Button, Field, Modal } from '../../ui/components';
import { BlockView } from './BlocksView';

const draftTitle = (book: Book, to: string) => `${book.title} (${languageName(to)}, machine draft)`;

/**
 * The translation helper: a rough working translation of one chapter,
 * saved into a separate "machine draft" book. The manuscript itself is
 * never changed.
 */
export function TranslateDialog({ book, chapter, onClose }: { book: Book; chapter: { id: string; title: string; blocks: Block[] }; onClose(): void }) {
  const { library, books, refreshBooks, notify, reportError } = useApp();
  const { provider, model, settings, hasEngine, analyses, allowFor } = useAi();
  const [to, setTo] = useState(book.language === 'en' ? 'es' : 'en');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ blocks: Block[]; untranslated: number; to: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const support = model.state === 'ready' ? languageSupport({ name: model.name, kind: settings.mode === 'cloud' ? 'cloud' : hasEngine ? 'local' : 'custom' }, to) : null;
  const sourceSupport = model.state === 'ready' ? languageSupport({ name: model.name, kind: settings.mode === 'cloud' ? 'cloud' : hasEngine ? 'local' : 'custom' }, book.language) : null;

  const run = async () => {
    if (!provider || !(await allowFor(book.id))) return;
    abort.current = new AbortController();
    setResult(null);
    setProgress({ done: 0, total: 1 });
    try {
      const bible = await analyses.getBible(book.id);
      const translated = await translateChapter(
        provider, chapter.blocks,
        { from: book.language, to, bookType: book.bookType, names: bible ? bibleNames(bible) : [], terms: bible?.glossary ?? [] },
        { signal: abort.current.signal, onProgress: (done, total) => setProgress({ done, total }) },
      );
      setResult({ ...translated, to });
    } catch (e) {
      if (!isAbort(e)) reportError('translate', e, 'The translation could not be made.');
    } finally {
      setProgress(null);
    }
  };

  const save = async () => {
    if (!result) return;
    try {
      const title = draftTitle(book, result.to);
      const existing = books.find((b) => b.title === title && b.category === book.category);
      if (!existing) {
        await library.createBook({
          category: book.category, title, author: book.author, bookType: book.bookType, genre: book.genre, language: result.to, tags: ['machine translation'],
          chapters: [{ title: chapter.title, blocks: result.blocks }],
        });
      } else {
        const heads = await library.listChapters(existing.id);
        const same = heads.find((h) => h.title === chapter.title);
        const target = same ?? (await library.addChapter(existing.id, null, chapter.title));
        await library.saveChapter(target.id, result.blocks);
      }
      await refreshBooks();
      notify('success', `Saved in "${title}". You will find it in the Library.`);
      onClose();
    } catch (e) {
      reportError('translate', e, 'The translation could not be saved.');
    }
  };

  return (
    <Modal
      title="Translation helper"
      size="lg"
      onClose={() => { abort.current?.abort(); onClose(); }}
      footer={
        <>
          <span className="push-left muted">{result ? `The draft goes into a separate book: "${draftTitle(book, result.to)}".` : 'The manuscript itself is not changed.'}</span>
          <Button onClick={() => { abort.current?.abort(); onClose(); }}>{progress ? 'Stop' : 'Close'}</Button>
          {result
            ? <Button variant="primary" onClick={() => void save()} data-testid="translate-save">Save the draft</Button>
            : <Button variant="primary" icon={<Languages size={16} />} disabled={!provider || !!progress || to === book.language} onClick={() => void run()} data-testid="translate-run">{progress ? `Translating: passage ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Translate this chapter'}</Button>}
        </>
      }
    >
      <div className="setup-scroll translate" data-testid="translate-dialog">
        <p className="muted">
          A rough working translation of <strong>{chapter.title}</strong>, for reading a manuscript in a language you read more easily, or as a first draft for a translator.
          It is a machine draft: not fit to publish as it stands, and it can get idiom, humour and names of things wrong.
        </p>
        <div className="form-grid">
          <Field label="From"><input value={languageName(book.language)} disabled aria-label="From" /></Field>
          <Field label="Into">
            <select value={to} onChange={(e) => { setTo(e.target.value); setResult(null); }} aria-label="Translate into">
              {Object.entries(LANGUAGE_NAMES).filter(([code]) => code !== 'und' && code !== book.language).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </Field>
        </div>
        {!provider && <p className="notice notice-warning">Load an AI model in Settings first.</p>}
        {[sourceSupport, support].filter((s) => s?.message).map((s, index) => <p key={index} className={`notice ${s!.level === 'weak' ? 'notice-warning' : 'notice-info'}`} data-testid="translate-language-note">{s!.message}</p>)}
        {result && (
          <>
            {result.untranslated > 0 && <p className="notice notice-warning">{result.untranslated} paragraph{result.untranslated === 1 ? ' was' : 's were'} not translated by the model and {result.untranslated === 1 ? 'is' : 'are'} left in the original language.</p>}
            <div className="translate-columns manuscript manuscript-readonly" data-testid="translate-result">
              <div><h4>{languageName(book.language)}</h4>{chapter.blocks.map((block, index) => <BlockView key={index} block={block} />)}</div>
              <div><h4>{languageName(result.to)} (machine draft)</h4>{result.blocks.map((block, index) => <BlockView key={index} block={block} />)}</div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
