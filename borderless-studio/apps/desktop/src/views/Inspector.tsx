/**
 * The inspector beside the editor: details of the selected item, review of
 * tracked changes and typography, version history, and search across the book.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronRight, History, ListChecks, MessageSquare, RotateCcw, Search, SlidersHorizontal, Sparkles, SpellCheck, X } from 'lucide-react';
import {
  KIND_TITLES, STATUSES, applyAllChanges, applyEdits, buildPattern, changeResult, findDashes, parseCritic, placeInBook, replaceInProject, searchProject, searchText, summariseEdits,
  typographyEdits, type BinderNode, type CriticSpan, type DocStatus, type SearchMatch, type SnapshotInfo,
} from '@borderless/core';
import { useStore } from '../state/store';
import { Field, Modal, Seg, fmtNumber } from '../ui/kit';
import type { EditorHandle } from '../editor/MarkdownEditor';
import type { SpellStatus } from '../editor/spell';
import { CheckPanel } from './CheckPanel';
import { AssistantPanel } from './AssistantPanel';

export type InspectorTab = 'details' | 'review' | 'check' | 'assistant' | 'history' | 'search';

interface Props {
  /** The item chosen in the binder. */
  node: BinderNode | null;
  /** The item whose text is open in the editor: the chosen item, or the only scene of a chapter made of one scene. */
  doc: BinderNode | null;
  /** Ctrl or Cmd + F in the editor opens Search for this document, with the selected words; Ctrl or Cmd + Shift + H for the whole book. */
  find: { query: string; n: number; scope: 'doc' | 'book' } | null;
  tab: InspectorTab;
  onTab(t: InspectorTab): void;
  editor: React.RefObject<EditorHandle | null>;
  /** Current text of the open document (updated shortly after typing stops). */
  text: string;
  words: number;
  /** Ask the writer view to reload the open document from disk. */
  onReload(): void;
  /** Words of the open document that the spell checker does not know. */
  misspelled: Set<string>;
  spellStatus: SpellStatus;
  /** Words in the current selection, for the assistant. */
  selectionWords: number;
}

export function Inspector(props: Props) {
  const { node, doc, tab } = props;
  const pending = useMemo(() => parseCritic(props.text).filter((s) => s.kind !== 'highlight').length, [props.text]);
  return (
    <div className="pane inspector">
      <div className="head">
        <div className="tabs">
          <button aria-label="Details" aria-pressed={tab === 'details'} className={tab === 'details' ? 'on' : ''} onClick={() => props.onTab('details')} title="Details"><SlidersHorizontal size={14} /><span className="lbl">Details</span></button>
          <button aria-label={`Review${pending > 0 ? `, ${pending} waiting` : ''}`} aria-pressed={tab === 'review'} className={tab === 'review' ? 'on' : ''} onClick={() => props.onTab('review')} title="Tracked changes, comments and typography">
            <ListChecks size={14} /><span className="lbl">Review</span>{pending > 0 && <span className="count neutral">{pending}</span>}
          </button>
          <button aria-label={`Check${props.misspelled.size > 0 ? `, ${props.misspelled.size} words marked` : ''}`} aria-pressed={tab === 'check'} className={tab === 'check' ? 'on' : ''} onClick={() => props.onTab('check')} title="Spelling, style and consistency"><SpellCheck size={14} /><span className="lbl">Check</span>{props.misspelled.size > 0 && <span className="count">{props.misspelled.size}</span>}</button>
          <button aria-label="Assistant" aria-pressed={tab === 'assistant'} className={tab === 'assistant' ? 'on' : ''} onClick={() => props.onTab('assistant')} title="Writing assistant (optional, off unless you switch it on)"><Sparkles size={14} /><span className="lbl">Assistant</span></button>
          <button aria-label="History" aria-pressed={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => props.onTab('history')} title="Earlier versions"><History size={14} /><span className="lbl">History</span></button>
          <button aria-label="Search" aria-pressed={tab === 'search'} className={tab === 'search' ? 'on' : ''} onClick={() => props.onTab('search')} title="Search this document (Ctrl or Cmd + F) or the whole book (Ctrl or Cmd + Shift + H)"><Search size={14} /><span className="lbl">Search</span></button>
        </div>
      </div>
      <div className="scroll">
        {tab === 'details' && (node ? <Details node={node} doc={doc} words={props.words} /> : <div className="dim">Select an item in the binder.</div>)}
        {tab === 'review' && <Review {...props} />}
        {tab === 'history' && (doc?.file ? <Snapshots node={doc} editor={props.editor} onReload={props.onReload} /> : <div className="dim">Open a document to see its earlier versions.</div>)}
        {tab === 'check' && <CheckPanel text={props.text} editor={props.editor} misspelled={props.misspelled} spellStatus={props.spellStatus} />}
        {tab === 'assistant' && (doc?.file ? <AssistantPanel editor={props.editor} selectionWords={props.selectionWords} onReview={() => props.onTab('review')} /> : <div className="dim">Open a document to use the assistant.</div>)}
        {tab === 'search' && <SearchPanel editor={props.editor} onReload={props.onReload} doc={doc} text={props.text} find={props.find} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Details({ node, doc, words }: { node: BinderNode; doc: BinderNode | null; words: number }) {
  const project = useStore((s) => s.project)!;
  const touch = useStore((s) => s.touch);
  const toastError = useStore((s) => s.toastError);
  useStore((s) => s.rev);
  const patchNode = (id: string, p: Partial<BinderNode>) =>
    void project.updateNode(id, p).then(touch, (e) => toastError('The change to this document\'s details could not be saved.', e));
  const patch = (p: Partial<BinderNode>) => patchNode(node.id, p);
  // A chapter made of one scene shows the chapter's details and, under them, those of its text.
  const text = doc && doc.id !== node.id ? doc : node;
  const patchText = (p: Partial<BinderNode>) => patchNode(text.id, p);
  const isDoc = Boolean(text.file);
  const target = text.target ?? 0;
  return (
    <>
      <Field label="Title">
        <input dir="auto" className="input" key={node.id + node.title} defaultValue={node.title} onBlur={(e) => e.target.value !== node.title && patch({ title: e.target.value })} />
      </Field>
      {(node.type === 'chapter' || node.type === 'part') && (
        <Field label="Subtitle (optional)">
          <input dir="auto" className="input" key={node.id + 'sub'} defaultValue={node.subtitle ?? ''} onBlur={(e) => patch({ subtitle: e.target.value })} />
        </Field>
      )}
      <div className="row wrap">
        <span className="badge">{KIND_TITLES[node.kind] ?? (node.type === 'doc' ? 'Scene' : node.type)}</span>
        {node.generated && <span className="badge accent">Built automatically from the book details</span>}
      </div>
      {node.type === 'chapter' && (
        <label className="check">
          <input type="checkbox" checked={node.numbered !== false} onChange={(e) => patch({ numbered: e.target.checked })} />
          Numbered chapter
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={node.include !== false} onChange={(e) => patch({ include: e.target.checked })} />
        Include in exports
      </label>
      {node.kind === 'epigraph' && (
        <Field label="Source of the quotation" hint="Shown under the epigraph, for example: Anne Morrow Lindbergh, Gift from the Sea">
          <input dir="auto" className="input" key={node.id + 'src'} defaultValue={String(node.data?.source ?? '')} onBlur={(e) => patch({ data: { ...(node.data ?? {}), source: e.target.value } })} />
        </Field>
      )}
      {isDoc && !node.generated && (
        <>
          <Field label="Status">
            <select className="select" value={text.status ?? 'draft'} onChange={(e) => patchText({ status: e.target.value as DocStatus })}>
              {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </select>
          </Field>
          <Field label="Point of view">
            <input dir="auto" className="input" key={text.id + 'pov'} defaultValue={text.pov ?? ''} onBlur={(e) => patchText({ pov: e.target.value })} placeholder="Whose eyes are we seeing through?" />
          </Field>
          <Field label="Synopsis" hint="Shown on the index card for this document.">
            <textarea dir="auto" className="textarea" rows={4} key={text.id + 'syn'} defaultValue={text.synopsis ?? ''} onBlur={(e) => patchText({ synopsis: e.target.value })} />
          </Field>
          <Field label="Labels" hint="Separate with commas.">
            <input dir="auto" className="input" key={text.id + 'lab'} defaultValue={(text.labels ?? []).join(', ')} onBlur={(e) => patchText({ labels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
          </Field>
          <Field label="Word target for this document">
            <input className="input" type="number" min={0} step={100} key={text.id + 'tgt'} defaultValue={target || ''} onBlur={(e) => patchText({ target: Number(e.target.value) || 0 })} />
          </Field>
          {target > 0 && (
            <div>
              <div className="progress" style={{ width: '100%' }}><div style={{ width: `${Math.min(100, (words / target) * 100)}%` }} /></div>
              <div className="small dim" style={{ marginTop: 3 }}>{fmtNumber(words)} of {fmtNumber(target)} words</div>
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function spanPreview(s: CriticSpan) {
  const cut = (t: string) => (t.length > 140 ? t.slice(0, 140) + '...' : t);
  if (s.kind === 'insert') return <ins>{cut(s.text)}</ins>;
  if (s.kind === 'delete') return <del>{cut(s.text)}</del>;
  if (s.kind === 'substitute') return <><del>{cut(s.text)}</del> <ChevronRight size={11} /> <ins>{cut(s.newText ?? '')}</ins></>;
  return <span>{cut(s.note ?? s.text.replace(/^@\S+:?\s*/, ''))}</span>;
}

function Review(props: Props) {
  const project = useStore((s) => s.project)!;
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const { text, editor } = props;
  const [askAll, setAskAll] = useState<{ accept: boolean; count: number } | null>(null);
  const style = project.book.style;
  const spans = useMemo(() => parseCritic(text).filter((s) => s.kind !== 'highlight'), [text]);
  const changes = spans.filter((s) => s.kind !== 'comment');
  const edits = useMemo(() => typographyEdits(text, style), [text, style]);
  const summary = summariseEdits(edits);
  const dashes = useMemo(() => (style.dashPolicy.mode === 'allow' ? [] : findDashes(text, style.dashPolicy.includeTypedHyphens)), [text, style]);
  const [dashIndex, setDashIndex] = useState(0);

  const doc = props.doc;
  if (!doc?.file) return <div className="dim">Open a document to review its changes.</div>;

  const resolve = (s: CriticSpan, accept: boolean) => {
    const view = editor.current?.view();
    if (!view) return;
    const insert = s.kind === 'comment' ? '' : changeResult(s, accept);
    view.dispatch({ changes: { from: s.start, to: s.kind === 'comment' ? s.end : s.endWithMeta, insert }, userEvent: 'input.review' });
  };
  /** Accept or reject every tracked change, after keeping the text as it is now as a version in History. */
  const resolveAll = async (accept: boolean) => {
    setAskAll(null);
    const handle = editor.current;
    if (!handle) return;
    try {
      await handle.flush();
      await project.snapshotDoc(doc.id, accept ? 'before accept all' : 'before reject all');
    } catch (e) {
      toastError('Nothing was changed, because a version of the text as it is now could not be kept first.', e);
      return;
    }
    const now = handle.getText();
    const count = parseCritic(now).filter((s) => s.kind !== 'highlight' && s.kind !== 'comment').length;
    handle.setText(applyAllChanges(now, accept));
    toast(
      'ok',
      `${count === 1 ? 'The change was' : `${count} changes were`} ${accept ? 'accepted' : 'rejected'}. Undo (Ctrl or Cmd + Z) brings back the suggestion${count === 1 ? '' : 's'}, and the text as it was is kept in the History tab.`,
    );
  };
  const clean = (asSuggestions: boolean) => {
    if (edits.length === 0) return;
    editor.current?.setText(applyEdits(text, edits, asSuggestions));
    toast('ok', asSuggestions ? `${edits.length} typography suggestions added for review.` : `${edits.length} typography fixes applied. Undo brings the text back.`);
  };
  const nextDash = () => {
    if (dashes.length === 0) return;
    const d = dashes[dashIndex % dashes.length];
    editor.current?.reveal(d.from, d.to);
    setDashIndex(dashIndex + 1);
  };

  return (
    <>
      <div className="card" style={{ padding: 10 }}>
        <div className="row"><h3 className="grow">Typography</h3></div>
        {edits.length === 0 ? (
          <div className="small dim" style={{ marginTop: 4 }}>Quotes, apostrophes, ellipses and spacing are clean.</div>
        ) : (
          <>
            <div className="small" style={{ margin: '4px 0 8px' }}>
              {summary.quotes > 0 && <div>{summary.quotes} straight quotes or apostrophes</div>}
              {summary.ellipsis > 0 && <div>{summary.ellipsis} ellipses to normalise</div>}
              {summary.dash > 0 && <div>{summary.dash} dashes to replace</div>}
              {summary.spaces > 0 && <div>{summary.spaces} doubled spaces</div>}
            </div>
            <div className="row">
              <button className="btn small primary" onClick={() => clean(false)}>Fix all</button>
              <button className="btn small" onClick={() => clean(true)} title="Add each fix as a tracked change you can accept or reject">Suggest instead</button>
            </div>
          </>
        )}
        {style.dashPolicy.mode !== 'allow' && (
          <div className={`notice ${dashes.length ? 'warn' : 'ok'} small`} style={{ marginTop: 8 }}>
            <div className="grow">
              {dashes.length === 0 ? 'No em or en dashes in this document.' : `${dashes.length} dash${dashes.length === 1 ? '' : 'es'} found (your house style avoids them).`}
            </div>
            {dashes.length > 0 && <button className="btn small" onClick={nextDash}>Show next</button>}
          </div>
        )}
      </div>

      <div className="row">
        <h3 className="grow">Tracked changes</h3>
        {changes.length > 0 && (
          <>
            <button className="btn small" onClick={() => setAskAll({ accept: true, count: changes.length })}>Accept all</button>
            <button className="btn small" onClick={() => setAskAll({ accept: false, count: changes.length })}>Reject all</button>
          </>
        )}
      </div>
      {spans.length === 0 && <div className="small dim">No tracked changes or comments. Switch on "Suggest" in the toolbar to record your edits as suggestions.</div>}
      {spans.map((s, i) => (
        <div className="review-item" key={`${s.start}-${i}`}>
          <div className="row small dim">
            {s.kind === 'comment' ? <MessageSquare size={13} /> : null}
            <span className="grow">{s.kind === 'comment' ? 'Comment' : s.kind === 'insert' ? 'Insertion' : s.kind === 'delete' ? 'Deletion' : 'Replacement'}{s.author ? ` by ${s.author}` : ''}</span>
            <button className="btn ghost small" onClick={() => editor.current?.reveal(s.start, s.end)}>Show</button>
          </div>
          <div className="txt selectable">{spanPreview(s)}</div>
          {s.kind !== 'comment' && s.note && <div className="small dim" style={{ marginBottom: 6 }}>{s.note}</div>}
          <div className="row">
            {s.kind === 'comment' ? (
              <button className="btn small" onClick={() => resolve(s, true)}><X size={13} /> Remove comment</button>
            ) : (
              <>
                <button className="btn small" onClick={() => resolve(s, true)}><Check size={13} /> Accept</button>
                <button className="btn small" onClick={() => resolve(s, false)}><X size={13} /> Reject</button>
              </>
            )}
          </div>
        </div>
      ))}
      {askAll && (
        <Modal
          title={askAll.accept ? `Accept all ${askAll.count} suggested change${askAll.count === 1 ? '' : 's'}?` : `Reject all ${askAll.count} suggested change${askAll.count === 1 ? '' : 's'}?`}
          onClose={() => setAskAll(null)}
          footer={
            <>
              <button className="btn" onClick={() => setAskAll(null)}>Cancel</button>
              <button className="btn primary" onClick={() => void resolveAll(askAll.accept)}>
                {askAll.accept ? 'Accept all' : 'Reject all'} {askAll.count}
              </button>
            </>
          }
        >
          <p>
            {askAll.accept
              ? `Every suggested change in this document becomes part of the text: ${askAll.count} in all.`
              : `Every suggested change in this document is dropped and the text stays as it was before them: ${askAll.count} in all.`}
            {' '}Comments stay.
          </p>
          <p className="dim">A version of the text as it is now is kept first, so you can bring it back from the History tab.</p>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function stampLabel(stamp: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/.exec(stamp);
  if (!m) return stamp;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return d.toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Snapshots({ node, editor, onReload }: { node: BinderNode; editor: Props['editor']; onReload(): void }) {
  const project = useStore((s) => s.project)!;
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const [list, setList] = useState<SnapshotInfo[]>([]);
  const [preview, setPreview] = useState<{ snap: SnapshotInfo; text: string } | null>(null);
  const [label, setLabel] = useState('');
  const refresh = () => void project.listSnapshots(node.id).then(setList);
  useEffect(refresh, [node.id, project]);

  const take = async () => {
    try {
      await editor.current?.flush();
      await project.snapshotDoc(node.id, label || 'manual');
      setLabel('');
      refresh();
      toast('ok', 'Snapshot saved.');
    } catch (e) {
      toastError('The snapshot was not saved.', e);
    }
  };
  const restore = async (snap: SnapshotInfo) => {
    try {
      await editor.current?.flush();
      await project.restoreSnapshot(node.id, snap.name);
      setPreview(null);
      onReload();
      refresh();
      toast('ok', 'The earlier version was restored. The text you had before is kept as a snapshot too.');
    } catch (e) {
      toastError('The earlier version was not restored. The text in the editor is unchanged.', e);
    }
  };

  return (
    <>
      <div className="small dim">
        Earlier versions of this document are saved automatically while you write, and before any large deletion. They are plain files in the book's snapshots folder.
      </div>
      <div className="row">
        <input className="input" dir="auto" aria-label="Name for a snapshot (optional)" placeholder="Name for a snapshot (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn" onClick={take}>Save now</button>
      </div>
      {list.length === 0 && <div className="small dim">No snapshots yet.</div>}
      <div>
        {list.map((s) => (
          <div className="snap" key={s.name}>
            <History size={13} className="faint" />
            <div className="grow">
              <div>{stampLabel(s.stamp)}</div>
              {s.label && <div className="small dim">{s.label}</div>}
            </div>
            <span className="small faint">{fmtNumber(Math.round(s.size / 6))} w</span>
            <button className="btn small" onClick={async () => setPreview({ snap: s, text: await project.readSnapshot(node.id, s.name) })}>View</button>
          </div>
        ))}
      </div>
      {preview && (
        <Modal
          title={`Version of ${stampLabel(preview.snap.stamp)}`}
          wide
          onClose={() => setPreview(null)}
          footer={
            <>
              <button className="btn" onClick={() => setPreview(null)}>Close</button>
              <button className="btn primary" onClick={() => void restore(preview.snap)}><RotateCcw size={14} /> Restore this version</button>
            </>
          }
        >
          <pre className="selectable" style={{ whiteSpace: 'pre-wrap', fontFamily: 'Georgia, serif', fontSize: 14, lineHeight: 1.6, margin: 0 }}>{preview.text}</pre>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

type SearchScope = 'doc' | 'book';

/**
 * Search. "This document" searches the open text as it is in the editor
 * (Ctrl or Cmd + F opens it there, with the selected words); "Whole book"
 * searches every document. Each result is a button that shows the words in
 * the editor; Enter in the search box shows the next one, Shift + Enter the
 * one before.
 */
function SearchPanel({ editor, onReload, doc, text, find }: { editor: Props['editor']; onReload(): void; doc: BinderNode | null; text: string; find: Props['find'] }) {
  const project = useStore((s) => s.project)!;
  const selectDoc = useStore((s) => s.selectDoc);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const [scope, setScope] = useState<SearchScope>(find?.scope ?? (doc?.file ? 'doc' : 'book'));
  const [query, setQuery] = useState(find?.query ?? '');
  const [replacement, setReplacement] = useState('');
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [current, setCurrent] = useState(-1);
  const box = useRef<HTMLInputElement>(null);
  const inDoc = scope === 'doc' && Boolean(doc?.file);

  // Ctrl or Cmd + F: this document, the selected words, the cursor in the box.
  useEffect(() => {
    if (!find) return;
    setScope(find.scope);
    if (find.query) setQuery(find.query);
    window.setTimeout(() => {
      box.current?.focus();
      box.current?.select();
    }, 0);
  }, [find?.n]);
  useEffect(() => {
    if (!find) box.current?.focus();
  }, []);

  const run = async () => {
    setCurrent(-1);
    if (inDoc && doc) {
      if (!query) {
        setMatches([]);
        setTotal(0);
        setError(undefined);
        return;
      }
      try {
        const r = searchText(editor.current?.getText() ?? text, buildPattern({ query, regex, caseSensitive, wholeWord }), doc.id, doc.title, 400);
        setMatches(r.matches);
        setTotal(r.total);
        setError(undefined);
      } catch (e) {
        setMatches([]);
        setTotal(0);
        setError(`This is not a valid search pattern: ${(e as Error).message}`);
      }
      return;
    }
    await editor.current?.flush();
    const r = await searchProject(project, { query, regex, caseSensitive, wholeWord, limit: 400 });
    setMatches(r.matches);
    setTotal(r.total);
    setError(r.error);
  };
  useEffect(() => {
    const t = window.setTimeout(() => void run(), 260);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, regex, caseSensitive, wholeWord, scope, doc?.id, inDoc ? text : '']);

  const show = (m: SearchMatch, i: number) => {
    setCurrent(i);
    // In the open document the words are shown at once; in another one, that document opens first.
    if (inDoc || m.nodeId === doc?.id) editor.current?.reveal(m.from, m.to);
    else selectDoc(m.nodeId, { nodeId: m.nodeId, from: m.from, to: m.to });
  };
  const onBoxKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || matches.length === 0) return;
    e.preventDefault();
    const i = current < 0 ? (e.shiftKey ? matches.length - 1 : 0) : (current + (e.shiftKey ? -1 : 1) + matches.length) % matches.length;
    show(matches[i], i);
    // The words are shown in the editor; the cursor stays in the box for the next Enter.
    window.setTimeout(() => box.current?.focus(), 0);
  };

  const replaceAll = async () => {
    setConfirm(false);
    if (inDoc && doc) {
      const handle = editor.current;
      if (!handle) return;
      try {
        await handle.flush();
        await project.snapshotDoc(doc.id, 'before replace');
        const pattern = buildPattern({ query, regex, caseSensitive, wholeWord });
        const now = handle.getText();
        let count = 0;
        const next = now.replace(pattern, (...args) => {
          count++;
          if (!regex) return replacement;
          const groups = args.slice(1, -2) as (string | undefined)[];
          return replacement.replace(/\$(\d)/g, (_, d: string) => groups[Number(d) - 1] ?? '');
        });
        if (count > 0) handle.setText(next);
        toast('ok', `${count} replacement${count === 1 ? '' : 's'} in this document. Undo (Ctrl or Cmd + Z) brings the text back.`);
        await run();
      } catch (e) {
        toastError('Nothing was replaced.', e);
      }
      return;
    }
    await editor.current?.flush();
    try {
      const r = await replaceInProject(project, { query, regex, caseSensitive, wholeWord }, replacement);
      toast('ok', `${r.replacements} replacement${r.replacements === 1 ? '' : 's'} in ${r.documentsChanged} document${r.documentsChanged === 1 ? '' : 's'}. Each changed document has a "before replace" version in History.`);
      onReload();
      await run();
    } catch (e) {
      toastError('Nothing was replaced.', e);
    }
  };

  const groups = useMemo(() => {
    const g: { nodeId: string; title: string; items: { m: SearchMatch; i: number }[] }[] = [];
    matches.forEach((m, i) => {
      const last = g[g.length - 1];
      if (last && last.nodeId === m.nodeId) last.items.push({ m, i });
      else g.push({ nodeId: m.nodeId, title: placeInBook(project.binder, m.nodeId).join(', ') || m.title, items: [{ m, i }] });
    });
    return g;
  }, [matches, project]);

  const where = inDoc ? 'this document' : 'the whole book';
  return (
    <>
      <Seg<SearchScope>
        value={inDoc ? 'doc' : 'book'}
        onChange={(s) => setScope(s)}
        label="Where to search"
        options={[
          ...(doc?.file ? [{ value: 'doc' as const, label: 'This document', title: 'Search the open document (Ctrl or Cmd + F)' }] : []),
          { value: 'book', label: 'Whole book', title: 'Search every chapter, scene and page (Ctrl or Cmd + Shift + H)' },
        ]}
      />
      <input
        ref={box}
        dir="auto"
        className={`input${error ? ' invalid' : ''}`}
        placeholder={inDoc ? 'Search this document' : 'Search the whole book'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onBoxKey}
        aria-label={inDoc ? 'Search this document' : 'Search the whole book'}
        title="Enter shows the next match, Shift + Enter the one before"
      />
      <div className="row wrap">
        <label className="check small"><input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} /> Regular expression</label>
        <label className="check small"><input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Match case</label>
        <label className="check small"><input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /> Whole word</label>
      </div>
      <div className="row">
        <input dir="auto" className="input" placeholder="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} aria-label="Replace with" />
        <button className="btn" disabled={!query || total === 0 || Boolean(error)} onClick={() => setConfirm(true)}>Replace all</button>
      </div>
      {error && <div className="notice fail small">{error}</div>}
      {query && !error && (
        <div className="small dim" role="status">
          {total === 0
            ? `No matches in ${where}.`
            : inDoc
              ? `${current >= 0 ? `${fmtNumber(current + 1)} of ` : ''}${fmtNumber(total)} match${total === 1 ? '' : 'es'} in this document${total > matches.length ? ` (showing the first ${matches.length})` : ''}`
              : `${fmtNumber(total)} match${total === 1 ? '' : 'es'} in ${groups.length} document${groups.length === 1 ? '' : 's'}${total > matches.length ? ` (showing the first ${matches.length})` : ''}`}
        </div>
      )}
      <div>
        {groups.map((g) => (
          <div key={g.nodeId}>
            {!inDoc && <div className="search-doc">{g.title} <span className="faint">({g.items.length})</span></div>}
            {g.items.map(({ m, i }) => (
              <button type="button" className={`search-hit${i === current ? ' on' : ''}`} key={i} onClick={() => show(m, i)}>
                {m.excerpt.slice(0, m.excerptFrom)}<mark>{m.excerpt.slice(m.excerptFrom, m.excerptTo)}</mark>{m.excerpt.slice(m.excerptTo)}
              </button>
            ))}
          </div>
        ))}
      </div>
      {confirm && (
        <Modal
          title={inDoc ? 'Replace in this document?' : 'Replace in the whole book?'}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="btn primary" onClick={() => void replaceAll()}>Replace {fmtNumber(total)}</button>
            </>
          }
        >
          {inDoc ? (
            <p>This replaces {fmtNumber(total)} match{total === 1 ? '' : 'es'} of <b className="selectable">{query}</b> with <b className="selectable">{replacement || '(nothing)'}</b> in this document.</p>
          ) : (
            <p>This replaces {fmtNumber(total)} match{total === 1 ? '' : 'es'} of <b className="selectable">{query}</b> with <b className="selectable">{replacement || '(nothing)'}</b> in {groups.length} document{groups.length === 1 ? '' : 's'}.</p>
          )}
          <p className="dim">A version of every changed document is kept first, so you can bring any of them back from the History tab.</p>
        </Modal>
      )}
    </>
  );
}
