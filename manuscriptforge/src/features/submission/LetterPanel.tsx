import { AlertTriangle, Check, Copy, Download, FileText, Mail, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { AiError } from '../../core/ai/provider';
import { exportFileName } from '../../core/export';
import { letterPdfDefinition, renderPdf, unsupportedScript } from '../../core/export/pdf';
import { exportLetterDocx } from '../../core/export/reportDocx';
import type { Book } from '../../core/model/book';
import { LETTER_PURPOSES, LETTER_TONES, type LetterPurpose, type LetterTone } from '../../core/submission/letter';
import { languageName } from '../../core/text/language';
import { countWords } from '../../core/text/words';
import type { Letter } from '../../data/submissions';
import { Button, ConfirmDialog, Spinner } from '../../ui/components';
import { formatDate, formatDateTime } from '../../ui/format';
import { loadPdfFonts } from '../export/pdf-fonts';

/**
 * Letters to the author of a submission. Drafted from a template or by the
 * AI, always from the assessment, always editable. The app sends nothing:
 * the publisher copies the letter or saves it as a file.
 */
export function LetterPanel({ book }: { book: Book }) {
  const { platform, reportError, notify } = useApp();
  const { submissions, provider, suggestionsVersion, touchSuggestions, allowFor } = useAi();
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [purpose, setPurpose] = useState<LetterPurpose>(book.decision === 'accept' ? 'accept' : book.decision === 'decline' ? 'decline' : 'revise');
  const [tone, setTone] = useState<LetterTone>(book.decision === 'decline' ? 'kind' : 'encouraging');
  const [note, setNote] = useState('');
  const [inBookLanguage, setInBookLanguage] = useState(false);
  const [hasAssessment, setHasAssessment] = useState(true);
  const [signature, setSignature] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<null | 'ai' | 'rewrite' | 'pdf' | 'docx'>(null);
  const [change, setChange] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const loadedFor = useRef<string | null>(null);

  const load = useCallback(async (select?: string) => {
    const [list, assessment, publisher] = await Promise.all([submissions.letters(book.id), submissions.getAssessment(book.id), submissions.getPublisher()]);
    setLetters(list);
    setHasAssessment(!!assessment);
    setSignature([publisher.name, publisher.house].filter(Boolean).join(', '));
    const current = list.find((l) => l.id === (select ?? selected)) ?? list[0] ?? null;
    setSelected(current?.id ?? null);
    // Typing is never overwritten by a reload: the text is only replaced when another letter is shown.
    if (current && (loadedFor.current !== current.id || select)) {
      loadedFor.current = current.id;
      setText(current.body);
    }
    if (!current) loadedFor.current = null;
  }, [submissions, book.id, selected]);

  useEffect(() => {
    load().catch((e) => reportError('submission', e, 'The letters could not be loaded.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, selected, suggestionsVersion]);

  const letter = letters?.find((l) => l.id === selected) ?? null;
  const foreign = book.language !== 'en' && book.language !== 'und';

  const draft = async (withAi: boolean) => {
    if (withAi && !(await allowFor(book.id))) return;
    if (withAi) setBusy('ai');
    try {
      const made = await submissions.draftLetter(book.id, { purpose, tone, note: note.trim() || undefined, language: inBookLanguage ? book.language : 'en' }, withAi ? provider : null);
      setNote('');
      await load(made.id);
      touchSuggestions();
    } catch (e) {
      reportError('submission', e, e instanceof AiError ? e.message : 'The letter could not be written.');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!letter || text === letter.body) return;
    try {
      await submissions.saveLetter(letter.id, text);
      setLetters(await submissions.letters(book.id));
    } catch (e) {
      reportError('submission', e, 'The letter could not be saved.');
    }
  };

  const rewrite = async () => {
    if (!letter || !provider || !change.trim() || !(await allowFor(book.id))) return;
    setBusy('rewrite');
    try {
      await save();
      await submissions.rewriteLetter(letter.id, change.trim(), provider);
      setChange('');
      await load(letter.id);
    } catch (e) {
      reportError('submission', e, 'The letter could not be rewritten.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older webviews: select the text so that Ctrl+C works.
      const box = document.querySelector<HTMLTextAreaElement>('[data-testid="letter-text"]');
      box?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const exportAs = async (format: 'docx' | 'pdf' | 'txt') => {
    if (!letter) return;
    if (format !== 'txt') setBusy(format);
    try {
      await save();
      const bytes = format === 'docx' ? exportLetterDocx(text) : format === 'pdf' ? await renderPdf(letterPdfDefinition(text), await loadPdfFonts()) : new TextEncoder().encode(text);
      const name = exportFileName(`Letter to ${book.author || 'the author'} about ${book.title}`, format);
      const path = await platform.saveFile(name, format, bytes);
      if (path) notify('success', `Saved ${name}.`);
    } catch (e) {
      reportError('submission', e, 'The letter could not be saved as a file.');
    } finally {
      setBusy(null);
    }
  };

  if (letters === null) return <Spinner label="Loading letters…" />;

  return (
    <>
      <section className="card" data-testid="letter-options">
        <h2><Mail size={18} /> A letter to {book.author || 'the author'}</h2>
        {!hasAssessment && (
          <p className="notice notice-warning">This manuscript has not been assessed yet, so a letter can only thank the author and state your decision. Write the assessment first for a letter that gives reasons.</p>
        )}
        <div className="letter-controls">
          <fieldset>
            <legend>What the letter says</legend>
            {LETTER_PURPOSES.map((p) => (
              <label key={p.value} className="radio-row">
                <input type="radio" name="purpose" checked={purpose === p.value} onChange={() => setPurpose(p.value)} />
                <span><strong>{p.label}.</strong> {p.description}</span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Tone</legend>
            <div className="segmented" role="group" aria-label="Tone">
              {LETTER_TONES.map((t) => (
                <button key={t.value} type="button" className={tone === t.value ? 'is-active' : ''} onClick={() => setTone(t.value)} data-testid={`tone-${t.value}`}>
                  {t.value === 'kind' && purpose === 'decline' ? 'Kind rejection' : t.label}
                </button>
              ))}
            </div>
            <p className="fine-print">{LETTER_TONES.find((t) => t.value === tone)?.description}</p>
            <label className="field">
              <span className="field-label">Anything you want said (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: we would gladly see her next book" aria-label="Anything you want said" />
            </label>
            {foreign && (
              <label className="check-row">
                <input type="checkbox" checked={inBookLanguage} onChange={(e) => setInBookLanguage(e.target.checked)} />
                <span>Write in {languageName(book.language)}, the language of the book (AI only)</span>
              </label>
            )}
          </fieldset>
        </div>
        <div className="row-start">
          {busy === 'ai' ? <Spinner label="The AI is writing the letter…" /> : (
            <>
              <Button variant="primary" icon={<Sparkles size={16} />} disabled={!provider || !!busy} title={provider ? undefined : 'Load an AI model in Settings first, or start from the template.'} onClick={() => void draft(true)} data-testid="letter-ai">Write with AI</Button>
              <Button icon={<FileText size={16} />} disabled={!!busy} onClick={() => void draft(false)} data-testid="letter-template">Start from the template</Button>
            </>
          )}
          <span className="muted">Signed: {signature || 'no name set'}. Change it under Settings, Publisher.</span>
        </div>
      </section>

      {letter && (
        <section className="card letter-card" data-testid="letter">
          <div className="decision-row">
            {letters.length > 1 ? (
              <select value={letter.id} aria-label="Letter" onChange={(e) => { void save(); setSelected(e.target.value); }}>
                {letters.map((l) => (
                  <option key={l.id} value={l.id}>
                    {LETTER_PURPOSES.find((p) => p.value === l.purpose)?.label}, {formatDateTime(l.createdAt)}{l.sentAt ? ' (sent)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <h2>{LETTER_PURPOSES.find((p) => p.value === letter.purpose)?.label}</h2>
            )}
            <span className="muted">{countWords(text)} words · first draft {letter.source === 'ai' ? `by ${letter.model || 'the AI'}` : 'from the template'}</span>
            <span className="grow" />
            <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setDeleting(true)}>Delete</Button>
          </div>
          <textarea className="manuscript-input letter-text" rows={20} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void save()} aria-label="The letter" data-testid="letter-text" />
          {letter.warnings.length > 0 && text === letter.body && (
            <ul className="letter-warnings" data-testid="letter-warnings">
              {letter.warnings.map((warning) => <li key={warning}><AlertTriangle size={14} /> {warning}</li>)}
            </ul>
          )}
          {unsupportedScript(text) && <p className="notice notice-warning">The PDF font cannot print {unsupportedScript(text)}. Save this letter as Word or text instead.</p>}
          <div className="letter-rewrite">
            <input value={change} onChange={(e) => setChange(e.target.value)} placeholder='Ask the AI for a change, for example "shorter" or "less formal"' aria-label="Change to ask for" onKeyDown={(e) => e.key === 'Enter' && void rewrite()} />
            {busy === 'rewrite' ? <Spinner label="Rewriting…" /> : <Button icon={<Wand2 size={15} />} disabled={!provider || !change.trim() || !!busy} onClick={() => void rewrite()} data-testid="letter-rewrite">Rewrite</Button>}
          </div>
          <div className="row-start">
            <Button icon={copied ? <Check size={15} /> : <Copy size={15} />} onClick={() => void copy()} data-testid="letter-copy">{copied ? 'Copied' : 'Copy'}</Button>
            <Button icon={<Download size={15} />} disabled={!!busy} onClick={() => void exportAs('docx')} data-testid="letter-docx">{busy === 'docx' ? 'Saving…' : 'Save as Word'}</Button>
            <Button icon={<Download size={15} />} disabled={!!busy} onClick={() => void exportAs('pdf')} data-testid="letter-pdf">{busy === 'pdf' ? 'Saving…' : 'Save as PDF'}</Button>
            <Button icon={<Download size={15} />} disabled={!!busy} onClick={() => void exportAs('txt')}>Save as text</Button>
            <span className="grow" />
            <label className="check-inline" title="Keeps a note in the record of this submission. It does not send anything.">
              <input
                type="checkbox"
                checked={!!letter.sentAt}
                onChange={async (e) => {
                  const sent = e.target.checked;
                  // Shown at once, then written down.
                  setLetters((list) => list?.map((l) => (l.id === letter.id ? { ...l, sentAt: sent ? new Date().toISOString() : null } : l)) ?? list);
                  await save();
                  await submissions.markSent(letter.id, sent);
                  await load(letter.id);
                  touchSuggestions();
                }}
                data-testid="letter-sent"
              />
              {letter.sentAt ? `I sent this on ${formatDate(letter.sentAt)}` : 'I have sent this letter'}
            </label>
          </div>
          <p className="fine-print">
            ManuscriptForge never sends anything itself. Copy the letter into your own email, or save it and attach or print it. Read it through first: it is a draft, and it goes out under your name.
          </p>
        </section>
      )}

      {deleting && letter && (
        <ConfirmDialog
          title="Delete this letter?"
          message="The draft is deleted. The record of the submission keeps the note that it was written."
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setDeleting(false);
            loadedFor.current = null;
            void submissions.deleteLetter(letter.id).then(() => { setSelected(null); touchSuggestions(); }).catch((e) => reportError('submission', e));
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  );
}
