/**
 * Export screen: build the files to upload (inside pages, cover, ebook) for
 * every format and platform, check each finished file, and say in one place
 * what is left to do before uploading. Builds run one file at a time in
 * views/exportRun.ts, so they go on when the screen is left; the results are
 * kept in the exports folder and shown again when the screen is opened.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, BookOpen, CheckCircle2, CircleAlert, FileText, FileType2, FileUp, FolderOpen, Image as ImageIcon, ListChecks, Loader2, Play, Square, Tablet } from 'lucide-react';
import {
  EPUBCHECK_MISSING, JAVA_MISSING, exportCover, exportDocx, exportEbookCover, exportEpub, exportInterior, coverKindsFor, languageProblem, ownCoverInUse,
  ownInteriorInUse, preflightCoverFile, preflightEpubFile, preflightInteriorFile, readingDirection, relativeToBook, reversesPages, rightToLeftSetupStep,
  setOwnInteriorReversed, trimAvailability, validateIsbn,
  type BookFormat, type Check, type CoverKind, type ExportRecord, type PlatformId, type PlatformSpec, type PreflightReport, type Project, type SpecSet, type ToolInfo,
} from '@borderless/core';
import { EpubPreview } from './EpubPreview';
import { ManuscriptCard } from './ManuscriptExport';
import { useStore } from '../state/store';
import { BookTitle } from '../App';
import { FailNotice, fmtNumber } from '../ui/kit';
import { PlaceButton, PreflightList, PreflightVerdict } from '../ui/PreflightList';
import { placeOf } from '../ui/checkPlaces';
import { FileName, PathText } from '../ui/PathText';
import { needsAttention, staleParts, useExportRun, type ExportJob } from './exportRun';
import { collectTodos, type Todo, type UploadFile } from './exportTodos';

type CriticView = 'accepted' | 'original';

/* ------------------------------------------------------------------ */
/* Names of the files, as the rows and the bar show them               */
/* ------------------------------------------------------------------ */

const COVER_ROW: Record<CoverKind, string> = { paperback: 'cover', 'case-laminate': 'hardcover case', 'dust-jacket': 'dust jacket' };
const COVER_BAR: Record<CoverKind, string> = { paperback: 'cover', 'case-laminate': 'case', 'dust-jacket': 'dust jacket' };

const formatWord = (f: BookFormat) => (f.label || f.type).toLowerCase();
const platformName = (specs: SpecSet | null, p: PlatformId) => specs?.platforms[p]?.displayName ?? p;

function joinAnd(list: string[]): string {
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** "Built today at 2:22 pm", "Built yesterday at 9:05 am", "Built on 12 Dec at 4:40 pm". */
export function builtWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const time = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day(d) === day(now)) return `Built today at ${time}`;
  if (day(d) === day(yesterday)) return `Built yesterday at ${time}`;
  const date = d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `Built on ${date} at ${time}`;
}

const keyOf = {
  interior: (f: BookFormat, p: PlatformId) => `interior:${f.id}:${p}`,
  cover: (f: BookFormat, p: PlatformId, kind: CoverKind) => `cover:${f.id}:${p}:${kind}`,
  ebook: (f: BookFormat) => `ebook:${f.id}`,
};

/* ------------------------------------------------------------------ */
/* The jobs                                                            */
/* ------------------------------------------------------------------ */

function interiorJob(project: Project, specs: SpecSet | null, f: BookFormat, p: PlatformId, criticView: CriticView): ExportJob {
  return {
    key: keyOf.interior(f, p), made: 'interior',
    label: `${platformName(specs, p)} ${formatWord(f)} inside pages`,
    async build(ctx) {
      const interior = await exportInterior(ctx, { formatId: f.id, platform: p, criticView });
      const report = await preflightInteriorFile(ctx, interior, p);
      const m = interior.margins.margins;
      const order = interior.warnings.find((w) => w.code === 'reverse-order')?.message;
      return {
        record: {
          file: interior.pdfPath ? relativeToBook(project, interior.pdfPath) : '', ok: interior.ok, reports: [report],
          own: interior.own ? { name: interior.own.name, changes: interior.own.changes } : undefined,
          facts: {
            pages: interior.pageCount, blankAdded: interior.blankPagesAdded, trimW: interior.page.trimWidthIn, trimH: interior.page.trimHeightIn, bleed: interior.page.bleedIn,
            pdfW: interior.page.pdfWidthIn, pdfH: interior.page.pdfHeightIn, inside: m.inside, outside: m.outside, top: m.top, bottom: m.bottom,
            standard: interior.pdfStandard ?? null, reversed: Boolean(interior.reversed),
          },
          notes: order && interior.pdfPath ? [order] : undefined,
        },
        moved: [interior.moved],
      };
    },
  };
}

function coverJob(project: Project, specs: SpecSet | null, f: BookFormat, p: PlatformId, kind: CoverKind, needs?: string): ExportJob {
  return {
    key: keyOf.cover(f, p, kind), made: 'cover', needs,
    label: `${platformName(specs, p)} ${formatWord(f)} ${COVER_BAR[kind]}`,
    async build(ctx) {
      const cover = await exportCover(ctx, { formatId: f.id, platform: p, kind });
      const report = await preflightCoverFile(ctx, cover, { formatId: f.id, platform: p, kind });
      const g = cover.plan.geometry;
      return {
        record: {
          file: cover.pdfPath ? relativeToBook(project, cover.pdfPath) : '', ok: cover.ok, reports: [report], pages: cover.plan.pages,
          own: cover.own ? { name: cover.own.name, changes: cover.own.changes } : undefined,
          facts: g ? { widthIn: g.widthIn, heightIn: g.heightIn, spine: g.spineWidthIn, pages: g.pages, spineBasis: g.spineBasis, standard: cover.pdfStandard ?? null } : undefined,
        },
        moved: [cover.moved],
      };
    },
  };
}

function ebookJob(project: Project, specs: SpecSet | null, f: BookFormat, criticView: CriticView): ExportJob {
  return {
    key: keyOf.ebook(f), made: 'ebook', label: 'Ebook file (EPUB)',
    async build(ctx) {
      const stores = f.platforms.filter((p) => specs?.platforms[p]?.ebook);
      const notes: string[] = [];
      const moved = [];
      // The covers first, so that the EPUB carries the current one.
      for (const p of stores) {
        const c = await exportEbookCover(ctx, { formatId: f.id, platform: p });
        moved.push(c.moved);
        if (!c.ok) notes.push(`The ebook cover for ${platformName(specs, p)} could not be made. ${c.warnings.map((w) => w.message).join(' ')}`.trim());
      }
      const epub = await exportEpub(ctx, { formatId: f.id, criticView });
      moved.push(epub.moved);
      const reports: PreflightReport[] = [];
      for (const p of stores) reports.push(await preflightEpubFile(ctx, epub, p));
      return {
        record: {
          file: relativeToBook(project, epub.epubPath), ok: epub.ok, reports, epubIssues: epub.check.issues, notes: notes.length ? notes : undefined,
          facts: {
            sizeKb: Math.round(epub.sizeBytes / 1024), files: epub.result.spine.length, checkRan: epub.check.ran, checkPassed: epub.check.passed,
            errors: epub.check.errors, warnings: epub.check.warnings, checker: epub.check.checker,
          },
        },
        moved,
      };
    },
  };
}

function docxJob(project: Project, layout: 'manuscript' | 'retail', criticView: CriticView): ExportJob {
  return {
    key: `docx:${layout}`, made: 'docx', label: layout === 'manuscript' ? 'Word file in manuscript format' : 'Word file for stores',
    async build(ctx) {
      const formatId = (project.book.formats.find((x) => x.type === 'ebook') ?? project.book.formats[0]).id;
      const res = await exportDocx(ctx, { formatId, layout, criticView });
      return {
        record: {
          file: relativeToBook(project, res.docxPath), ok: res.ok, reports: [], notes: res.warnings.length ? res.warnings.map((w) => w.message) : undefined,
          facts: { sizeKb: Math.round(res.sizeBytes / 1024), footnotes: res.footnotes },
        },
        moved: [res.moved],
      };
    },
  };
}

function extraEpubJob(project: Project, key: string, label: string, formatId: string, criticView: CriticView, opts: { sampleChapters?: number; sampleEnding?: string; notice?: string; variant: string }): ExportJob {
  return {
    key, made: null, label,
    async build(ctx) {
      const epub = await exportEpub(ctx, { formatId, criticView, ...opts });
      return {
        record: {
          file: relativeToBook(project, epub.epubPath), ok: epub.ok, reports: [], epubIssues: epub.check.issues,
          facts: { sizeKb: Math.round(epub.sizeBytes / 1024), files: epub.result.spine.length, checkRan: epub.check.ran, checkPassed: epub.check.passed, errors: epub.check.errors, warnings: epub.check.warnings, checker: epub.check.checker },
        },
        moved: [epub.moved],
      };
    },
  };
}

/** Samples and review copies are read on a screen or a desk printer, so they are ordinary PDFs, not press files. */
function extraPdfJob(project: Project, key: string, label: string, formatId: string, platform: PlatformId, criticView: CriticView, opts: { sampleChapters?: number; sampleEnding?: string; notice?: string; watermark?: string; variant: string }): ExportJob {
  return {
    key, made: null, label,
    async build(ctx) {
      const interior = await exportInterior(ctx, { formatId, platform, criticView, pdfStandard: 'plain', ...opts });
      return {
        record: {
          file: interior.pdfPath ? relativeToBook(project, interior.pdfPath) : '', ok: interior.ok, reports: [],
          notes: interior.ok ? undefined : interior.warnings.filter((w) => w.severity === 'fail').map((w) => w.message),
          facts: { pages: interior.pageCount },
        },
        moved: [interior.moved],
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/* One file                                                            */
/* ------------------------------------------------------------------ */

interface RowProps {
  rowKey: string;
  icon: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  record?: ExportRecord;
  onBuild: () => void;
  buildLabel?: string;
  actions?: ReactNode;
  children?: ReactNode;
  /** Names of the stores, when one file has a report for each. */
  storeNames?: (p: PlatformId) => string;
  onAction?: (action: 'reverse-own') => void;
}

function FileRow(props: RowProps) {
  const host = useStore((s) => s.host);
  const project = useStore((s) => s.project)!;
  const current = useExportRun((s) => s.current);
  const queued = useExportRun((s) => s.queued);
  const running = useExportRun((s) => s.progress !== null);
  const stamp = useExportRun((s) => s.stamp);
  const [showChecks, setShowChecks] = useState(false);
  const r = props.record;
  const abs = r?.file ? project.path(r.file) : '';
  const busy = current === props.rowKey;
  const waiting = !busy && queued.includes(props.rowKey);
  const stale = staleParts(r, stamp).length > 0;
  const checks = r?.reports.reduce((n, p) => n + p.checks.length, 0) ?? 0;
  return (
    <div className="target-block export-row">
      <div className="target">
        <div className="row export-row-title" style={{ gap: 8 }}>{props.icon}<div>{props.title}{props.note && <div className="small dim">{props.note}</div>}</div></div>
        <div className="row wrap export-row-buttons">
          {abs && (
            <>
              {props.actions}
              <button className="btn small" onClick={() => void host.ui?.openPath(abs)}>Open</button>
              <button className="btn small" onClick={() => void host.ui?.revealPath(abs)}>Show in folder</button>
            </>
          )}
          <button className={`btn small${stale || !r ? ' primary' : ''}`} disabled={running} title={running && !busy ? 'Another file is being built. This button works again when it is finished.' : undefined} onClick={props.onBuild}>
            {busy ? <Loader2 size={13} className="spin" /> : <Play size={13} />} {busy ? 'Building...' : waiting ? 'Waiting...' : props.buildLabel ?? (r?.file ? 'Rebuild' : 'Build')}
          </button>
        </div>
      </div>
      {r && (
        <div className="row wrap small export-when">
          <span className="dim">{r.skipped || r.failure || !r.file ? builtWhen(r.builtAt).replace(/^Built/, 'Tried') : builtWhen(r.builtAt)}{r.seconds ? ` (${r.seconds.toFixed(1)} s)` : ''}{!r.file && !r.skipped && !r.failure ? '. No file was made: put right what the checks below show, then build it again.' : ''}</span>
          {stale && <span className="export-stale"><AlertTriangle size={13} /> The book has changed since this file was built.</span>}
        </div>
      )}
      {r?.failure && <FailNotice failure={{ text: r.failure.text, details: r.failure.details ?? '' }} style={{ marginTop: 8 }} />}
      {r?.skipped && <div className="notice warn small" style={{ marginTop: 8 }}><AlertTriangle size={15} /><span>{r.skipped}</span></div>}
      {props.children}
      {r?.notes?.map((n, i) => <div key={i} className="small" style={{ marginTop: 6 }}>{n}</div>)}
      {abs && <div className="small faint selectable export-path"><PathText path={abs} /></div>}
      {r && r.reports.length > 0 && (
        <div className="row wrap small" style={{ marginTop: 8 }}>
          {r.reports.map((p) => (
            <span key={`${p.platform}-${p.kind}`} className="row" style={{ gap: 6 }}>
              {r.reports.length > 1 && <b>{props.storeNames?.(p.platform) ?? p.platform}:</b>}
              <PreflightVerdict report={p} />
            </span>
          ))}
          <button type="button" className="btn ghost small" aria-expanded={showChecks} onClick={() => setShowChecks(!showChecks)}>
            <ListChecks size={13} /> {showChecks ? 'Hide the checks' : `Show the checks (${checks})`}
          </button>
        </div>
      )}
      {showChecks && r?.reports.map((p) => (
        <div key={`${p.platform}-${p.kind}`} style={{ marginTop: 6 }}>
          {r.reports.length > 1 && <div className="small"><b>{props.storeNames?.(p.platform) ?? p.platform}</b></div>}
          <PreflightList report={p} onAction={props.onAction} />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* What is left to do                                                  */
/* ------------------------------------------------------------------ */

function TodoItem(props: { todo: Todo; total: number; warn?: boolean; onRun: (jobs: ExportJob[]) => void; onAction: (action: 'reverse-own', report?: PreflightReport) => void }) {
  const t = props.todo;
  const running = useExportRun((s) => s.progress !== null);
  const where = t.files.length > 1 && t.files.length === props.total ? `In all ${t.files.length} files.` : t.files.length > 1 ? `In ${t.files.length} files: ${t.files.join('; ')}.` : t.files[0] ? `File: ${t.files[0]}.` : '';
  return (
    <div className={`issue ${props.warn ? 'warn' : 'fail'} export-todo`}>
      {props.warn ? <AlertTriangle size={15} color="var(--warn)" /> : <CircleAlert size={15} color="var(--fail)" />}
      <div className="selectable grow">
        <div><b>{t.title}.</b>{t.detail ? ` ${t.detail}` : ''}</div>
        {t.fix && <div className="small dim">What to do: {t.fix}</div>}
        {where && <div className="small dim">{where}</div>}
      </div>
      <div className="row wrap export-todo-buttons">
        {t.check && t.report && <PlaceButton place={placeOf(t.check, t.report, { supplied: t.supplied })} onAction={(a) => props.onAction(a, t.report)} className="btn small" />}
        {t.jobs && t.jobs.length > 0 && <button type="button" className="btn small" disabled={running} onClick={() => props.onRun(t.jobs!)}><Play size={13} /> {t.jobsLabel}</button>}
      </div>
    </div>
  );
}

function BeforeUpload(props: { files: UploadFile[]; onRun: (jobs: ExportJob[]) => void; onAction: (action: 'reverse-own', report?: PreflightReport) => void }) {
  const records = useExportRun((s) => s.records);
  const stamp = useExportRun((s) => s.stamp);
  const loaded = useExportRun((s) => s.loaded);
  const { must, optional, built } = useMemo(() => collectTodos(props.files, records, stamp), [props.files, records, stamp]);
  if (!loaded || props.files.length === 0) return null;
  if (built === 0 && must.every((t) => t.id === 'not-built')) {
    return (
      <div className="card export-summary">
        <h2 style={{ margin: 0 }}>Nothing is built yet</h2>
        <p className="dim small" style={{ margin: '6px 0 0' }}>Press Build everything to make every file below and check it against what each platform needs. You can keep writing while the files are built.</p>
      </div>
    );
  }
  const total = props.files.length;
  return (
    <div className={`card export-summary${must.length ? ' has-todo' : ' all-good'}`}>
      <h2 style={{ margin: 0 }} tabIndex={-1} id="export-summary">
        {must.length
          ? `Before you upload: ${must.length} thing${must.length === 1 ? '' : 's'} to do`
          : optional.length ? `Ready to upload. ${optional.length} optional thing${optional.length === 1 ? '' : 's'} to look at.` : 'Ready to upload: every file passed its checks.'}
      </h2>
      {must.length > 0 && <div className="issues">{must.map((t) => <TodoItem key={t.id} todo={t} total={total} onRun={props.onRun} onAction={props.onAction} />)}</div>}
      {optional.length > 0 && (
        must.length ? (
          <details style={{ marginTop: 8 }}>
            <summary className="small dim" style={{ cursor: 'pointer' }}>{optional.length} optional thing{optional.length === 1 ? '' : 's'} to look at</summary>
            <div className="issues">{optional.map((t) => <TodoItem key={t.id} todo={t} total={total} warn onRun={props.onRun} onAction={props.onAction} />)}</div>
          </details>
        ) : <div className="issues">{optional.map((t) => <TodoItem key={t.id} todo={t} total={total} warn onRun={props.onRun} onAction={props.onAction} />)}</div>
      )}
    </div>
  );
}

/** The bar while files are built. */
function BuildBar() {
  const progress = useExportRun((s) => s.progress);
  const stop = useExportRun((s) => s.stop);
  if (!progress) return null;
  return (
    <div className="card export-bar" role="status" aria-live="polite">
      <div className="row wrap">
        <Loader2 size={16} className="spin" />
        <b className="grow">Building {progress.index} of {progress.total}: {progress.label}</b>
        <button type="button" className="btn small" disabled={progress.stopping} onClick={stop}><Square size={12} /> {progress.stopping ? 'Stopping after this file...' : 'Stop after this file'}</button>
      </div>
      <progress max={progress.total} value={Math.max(0, progress.index - 1)} aria-label="Files built" />
      <div className="small dim">You can keep writing. The results stay here until you build again.</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The screen                                                          */
/* ------------------------------------------------------------------ */

export function ExportView() {
  const project = useStore((s) => s.project)!;
  const host = useStore((s) => s.host);
  const specs = useStore((s) => s.specs);
  const goTo = useStore((s) => s.goTo);
  const toastError = useStore((s) => s.toastError);
  const recall = useStore((s) => s.recallForBook);
  const remember = useStore((s) => s.rememberForBook);
  const rev = useStore((s) => s.rev);
  const records = useExportRun((s) => s.records);
  const moved = useExportRun((s) => s.moved);
  const running = useExportRun((s) => s.progress !== null);
  const runJobs = useExportRun((s) => s.run);
  const [accept, setAcceptState] = useState(() => recall<boolean>('export:accept', false));
  const setAccept = (v: boolean) => {
    setAcceptState(v);
    remember('export:accept', v);
  };
  const [tools, setTools] = useState<Record<string, ToolInfo>>({});

  useEffect(() => {
    void useExportRun.getState().load(project);
  }, [project]);
  // The fingerprint of the book follows saved changes (a short pause, so typing in another screen is not slowed).
  useEffect(() => {
    const t = window.setTimeout(() => void useExportRun.getState().refreshStamp(), 800);
    return () => window.clearTimeout(t);
  }, [rev]);
  useEffect(() => {
    void Promise.all([host.toolInfo('typst'), host.toolInfo('epubcheck'), host.toolInfo('java')]).then(([typst, epubcheck, java]) => setTools({ typst, epubcheck, java }));
  }, [host]);

  const criticView: CriticView = accept ? 'accepted' : 'original';
  const formats = project.book.formats.filter((f) => f.enabled);
  const run = (jobs: ExportJob[], everything = false) => void runJobs(jobs, { everything });

  // The files to upload, in the order Build everything makes them: each interior, then its covers; then the ebooks.
  const uploads: UploadFile[] = useMemo(() => {
    const out: UploadFile[] = [];
    for (const f of formats) {
      if (f.type === 'ebook') continue;
      for (const p of f.platforms) {
        const spec = specs?.platforms[p];
        if (!spec?.print?.formats[f.type as 'paperback' | 'hardcover']) continue;
        const name = platformName(specs, p);
        const label = formats.filter((x) => x.type !== 'ebook').length > 1 ? `${f.label || f.id}, ${name}` : name;
        out.push({ key: keyOf.interior(f, p), name: `${label}: inside pages (interior)`, job: interiorJob(project, specs, f, p, criticView) });
        for (const kind of coverKindsFor(spec, f)) {
          out.push({ key: keyOf.cover(f, p, kind), name: `${label}: ${COVER_ROW[kind]}`, job: coverJob(project, specs, f, p, kind, keyOf.interior(f, p)) });
        }
      }
    }
    for (const f of formats.filter((x) => x.type === 'ebook')) {
      out.push({ key: keyOf.ebook(f), name: formats.filter((x) => x.type === 'ebook').length > 1 ? `${f.label || f.id}: ebook file (EPUB)` : 'Ebook file (EPUB)', job: ebookJob(project, specs, f, criticView) });
    }
    return out;
    // rev: formats and platforms are edited in place on the Book screen.
  }, [project, specs, criticView, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Put the pages of your own interior PDF in reverse order for the printers that ask for it, and build the inside pages again. */
  const reverseOwn = async (report?: PreflightReport) => {
    const f = formats.find((x) => x.id === report?.formatId);
    if (!f) return;
    try {
      const ctx = await useStore.getState().buildContext();
      await setOwnInteriorReversed(ctx, f.id, true);
      useStore.getState().touch();
      run(f.platforms.filter((p) => specs?.platforms[p] && reversesPages(specs.platforms[p]!, readingDirection(project.book.language))).map((p) => interiorJob(project, specs, f, p, criticView)));
    } catch (e) {
      toastError('The pages were not put in reverse order.', e);
    }
  };
  const keepOwnOrder = async (f: BookFormat) => {
    try {
      const ctx = await useStore.getState().buildContext();
      await setOwnInteriorReversed(ctx, f.id, false);
      useStore.getState().touch();
      run(f.platforms.filter((p) => specs?.platforms[p] && reversesPages(specs.platforms[p]!, readingDirection(project.book.language))).map((p) => interiorJob(project, specs, f, p, criticView)));
    } catch (e) {
      toastError('The order of your PDF was not changed back.', e);
    }
  };

  // Samples and advance reader copies: the same builders with a few chapters, or with a notice and a watermark.
  const firstAuthor = project.book.contributors[0]?.name ?? '';
  const [sampleChapters, setSampleChapters] = useState(3);
  const [sampleEnding, setSampleEnding] = useState(
    `This is the end of the sample.\n\n${project.book.title}${firstAuthor ? ' by ' + firstAuthor : ''} is available as an ebook and in print.${project.book.publisherWebsite ? '\n\n' + project.book.publisherWebsite : ''}`,
  );
  const [arcNotice, setArcNotice] = useState('Advance reader copy. Not for sale. This is an uncorrected proof: please check any quotation against the finished book.');
  const [arcMark, setArcMark] = useState('Advance reader copy');
  const ebookFormat = formats.find((f) => f.type === 'ebook');
  const printFormat = formats.find((f) => f.type !== 'ebook' && f.platforms.some((p) => specs?.platforms[p]?.print));
  const printPlatform = printFormat?.platforms.find((p) => specs?.platforms[p]?.print);

  const attention = uploads.filter((u) => records[u.key] && needsAttention(records[u.key])).length;
  const builtCount = uploads.filter((u) => records[u.key]?.file).length;
  const storeNames = (p: PlatformId) => platformName(specs, p);
  const movedRel = moved ? relativeToBook(project, moved.folder) : '';
  const epubProblem = tools.epubcheck && !tools.epubcheck.found ? EPUBCHECK_MISSING : tools.java && !tools.java.found ? JAVA_MISSING : null;

  return (
    <>
      <div className="topbar">
        <BookTitle />
        {builtCount > 0 && (attention
          ? <span className="badge fail"><CircleAlert size={12} /> {attention} file{attention === 1 ? '' : 's'} need{attention === 1 ? 's' : ''} attention</span>
          : <span className="badge ok"><CheckCircle2 size={12} /> {builtCount} file{builtCount === 1 ? '' : 's'} ready to upload</span>)}
        <div className="grow" />
        <label className="check small" title="Without this, files use the text as it was before the suggested changes">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> Apply pending tracked changes
        </label>
        <button className="btn" onClick={() => void host.ui?.openPath(project.path('exports'))}><FolderOpen size={15} /> Exports folder</button>
        <button className="btn primary" disabled={running || uploads.length === 0} onClick={() => run(uploads.map((u) => u.job), true)}>
          {running ? <Loader2 size={14} className="spin" /> : <Play size={14} />} Build everything
        </button>
      </div>
      <div className="page">
        <div className="page-narrow export-page">
          <BuildBar />
          {tools.typst && !tools.typst.found && (
            <div className="notice fail"><CircleAlert size={16} /><span>Part of the app is missing: the typesetting engine (Typst), which makes every PDF. No PDF can be made until it is back. Please reinstall Borderless Studio, then press Build again.</span></div>
          )}
          {epubProblem && (
            <div className="notice warn">
              <AlertTriangle size={16} />
              <span className="grow">Ebooks are made, but they cannot be checked the way the stores check them. {epubProblem.problem.replace(/^The ebook was made, but it could not be checked\. /, '')} {epubProblem.todo.replace('then press Rebuild on the ebook row', 'then press Rebuild on the ebook row below')}</span>
              <button type="button" className="btn small" onClick={() => goTo({ view: 'settings', field: 'settings.tools' })}>Open Settings, Tools</button>
            </div>
          )}
          {moved && moved.files.length > 0 && (
            <div className="notice export-moved">
              <FolderOpen size={16} />
              <span className="grow">Earlier files were moved to <PathText path={movedRel} /> so that you cannot upload them by mistake ({moved.files.length} file{moved.files.length === 1 ? '' : 's'}: they had the earlier title of the book in their names).</span>
              <button type="button" className="btn small" onClick={() => void host.ui?.revealPath(moved.folder)}>Show in folder</button>
              <button type="button" className="btn small" onClick={() => void useExportRun.getState().dismissMoved()}>OK</button>
            </div>
          )}
          <BeforeUpload files={uploads} onRun={(jobs) => run(jobs)} onAction={(_a, report) => void reverseOwn(report)} />
          {formats.length === 0 && <div className="empty"><h2>No format is switched on</h2><p>Switch on a paperback, hardcover or ebook under Book, Formats.</p><button className="btn" onClick={() => goTo({ view: 'book', tab: 'editions' })}>Open Book, Formats</button></div>}
          {formats.map((f) => {
            const isbn = f.isbn ? validateIsbn(f.isbn) : null;
            const stores = f.platforms.filter((p) => specs?.platforms[p]?.ebook).map((p) => platformName(specs, p));
            return (
              <div className="card" key={f.id}>
                <div className="row wrap">
                  {f.type === 'ebook' ? <Tablet size={18} className="dim" /> : <FileText size={18} className="dim" />}
                  <h2 style={{ margin: 0 }}>{f.label || f.id}</h2>
                  {f.type !== 'ebook' && <span className="badge">{f.trim.replace('x', ' x ')} in, {f.paper} paper, {f.ink === 'bw' ? 'black ink' : f.ink.replace('-', ' ')}</span>}
                  {f.largePrint && <span className="badge accent">Large print</span>}
                  <div className="grow" />
                  {!f.isbn ? <span className="badge">No ISBN</span> : isbn?.valid ? <span className="badge ok">ISBN {f.isbn}</span> : <span className="badge fail" title={isbn?.problem}>ISBN not valid</span>}
                </div>
                {f.type === 'ebook' ? (
                  <>
                    {formats.some((x) => ownInteriorInUse(x)) && <div className="small dim" style={{ marginTop: 8 }}>The ebook is made from the manuscript, not from your own interior PDF.</div>}
                    <EpubRow format={f} record={records[keyOf.ebook(f)]} rowKey={keyOf.ebook(f)} storeNames={storeNames}
                      title={<b>Ebook file (EPUB){stores.length ? ` for ${joinAnd(stores)}` : ''}</b>}
                      note={stores.length === 0 ? 'No store is ticked for this format under Book, Formats.' : stores.length === 1 ? `Checked against what ${stores[0]} needs.` : `One file serves ${stores.length === 2 ? 'both' : `all ${stores.length}`}: it is checked against what each one needs.`}
                      onBuild={() => run([ebookJob(project, specs, f, criticView)])} />
                  </>
                ) : (
                  f.platforms.map((p) => <PrintRows key={p} f={f} p={p} spec={specs?.platforms[p]} criticView={criticView} records={records} onRun={run} onReverse={(report) => void reverseOwn(report)} onKeepOrder={() => void keepOwnOrder(f)} label={platformName(specs, p)} />)
                )}
                {f.platforms.length === 0 && <div className="small dim" style={{ marginTop: 8 }}>No platform is ticked for this format. Tick one under Book, Formats.</div>}
              </div>
            );
          })}
          {(ebookFormat || printFormat) && (
            <div className="card" style={{ marginTop: 12 }}>
              <div className="row"><BookOpen size={18} className="dim" /><h2 style={{ margin: 0 }}>Samples and advance copies</h2></div>
              <p className="dim small" style={{ margin: '6px 0 10px' }}>A sample holds the opening chapters and a last page that says where to find the book. An advance reader copy is the whole book for reviewers, marked as not for sale. Neither is a file for a store upload.{printFormat && ownInteriorInUse(printFormat) ? ' Both are typeset from the manuscript, not taken from your own interior PDF.' : ''}</p>
              <div className="row wrap small" style={{ gap: 14, alignItems: 'flex-start' }}>
                <label>Chapters in the sample<br /><input className="input" type="number" min={1} max={99} value={sampleChapters} style={{ width: 90 }} onChange={(e) => setSampleChapters(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} /></label>
                <label className="grow" style={{ minWidth: 240 }}>Last page of the sample<br /><textarea className="textarea" rows={3} value={sampleEnding} onChange={(e) => setSampleEnding(e.target.value)} /></label>
              </div>
              {ebookFormat && <EpubRow format={ebookFormat} rowKey="sample/epub" record={records['sample/epub']} title={<><b>Sample</b> <span className="dim">as an ebook (EPUB)</span></>}
                onBuild={() => run([extraEpubJob(project, 'sample/epub', 'Sample as an ebook', ebookFormat.id, criticView, { sampleChapters, sampleEnding, variant: 'sample' })])} />}
              {printFormat && printPlatform && (
                <FileRow rowKey="sample/pdf" icon={<FileText size={15} className="dim" />} title={<><b>Sample</b> <span className="dim">as a PDF with the pages of the {formatWord(printFormat)}</span></>} record={records['sample/pdf']}
                  onBuild={() => run([extraPdfJob(project, 'sample/pdf', 'Sample as a PDF', printFormat.id, printPlatform, criticView, { sampleChapters, sampleEnding, variant: 'sample' })])}>
                  <PagesNote record={records['sample/pdf']} />
                </FileRow>
              )}
              <div className="row wrap small" style={{ gap: 14, alignItems: 'flex-start', marginTop: 14 }}>
                {printFormat && printPlatform && <label>Watermark across each PDF page<br /><input className="input" value={arcMark} style={{ width: 220 }} onChange={(e) => setArcMark(e.target.value)} /></label>}
                <label className="grow" style={{ minWidth: 240 }}>Notice on the copyright page<br /><textarea className="textarea" rows={2} value={arcNotice} onChange={(e) => setArcNotice(e.target.value)} /></label>
              </div>
              {ebookFormat && <EpubRow format={ebookFormat} rowKey="arc/epub" record={records['arc/epub']} title={<><b>Advance reader copy</b> <span className="dim">as an ebook (EPUB)</span></>}
                onBuild={() => run([extraEpubJob(project, 'arc/epub', 'Advance reader copy as an ebook', ebookFormat.id, criticView, { notice: arcNotice, variant: 'arc' })])} />}
              {printFormat && printPlatform && (
                <FileRow rowKey="arc/pdf" icon={<FileText size={15} className="dim" />} title={<><b>Advance reader copy</b> <span className="dim">as a PDF with the watermark</span></>} record={records['arc/pdf']}
                  onBuild={() => run([extraPdfJob(project, 'arc/pdf', 'Advance reader copy as a PDF', printFormat.id, printPlatform, criticView, { notice: arcNotice, watermark: arcMark.trim() || undefined, variant: 'arc' })])}>
                  <PagesNote record={records['arc/pdf']} />
                </FileRow>
              )}
            </div>
          )}
          <ManuscriptCard criticView={criticView} row={(job) => (
            <FileRow rowKey="manuscript/pdf" icon={<FileText size={15} className="dim" />} title={<><b>Manuscript for submission (typewriter style)</b> <span className="dim">as a PDF</span></>}
              record={records['manuscript/pdf']} onBuild={() => run([job])}>
              {records['manuscript/pdf']?.file && <div className="small dim" style={{ marginTop: 6 }}>{fmtNumber(Number(records['manuscript/pdf'].facts?.pages ?? 0))} pages, about {fmtNumber(Number(records['manuscript/pdf'].facts?.words ?? 0))} words</div>}
            </FileRow>
          )} />
          <div className="card" style={{ marginTop: 12 }}>
            <div className="row"><FileType2 size={18} className="dim" /><h2 style={{ margin: 0 }}>Word files</h2></div>
            <FileRow rowKey="docx:manuscript" icon={<FileType2 size={15} className="dim" />} title={<><b>Manuscript format</b> <span className="dim">for agents, editors and beta readers</span></>}
              note="12 pt, double spaced, a header with name, title and page number; the title page has no number." record={records['docx:manuscript']} onBuild={() => run([docxJob(project, 'manuscript', criticView)])}>
              <DocxNote record={records['docx:manuscript']} />
            </FileRow>
            <FileRow rowKey="docx:retail" icon={<FileType2 size={15} className="dim" />} title={<><b>Word file for stores</b> <span className="dim">that convert it themselves, such as Draft2Digital</span></>}
              note="Chapters as Heading 1." record={records['docx:retail']} onBuild={() => run([docxJob(project, 'retail', criticView)])}>
              <DocxNote record={records['docx:retail']} />
            </FileRow>
          </div>
        </div>
      </div>
    </>
  );
}

/** The inside pages and the covers of one print format at one platform. */
function PrintRows(props: {
  f: BookFormat; p: PlatformId; spec?: PlatformSpec; criticView: CriticView; records: Record<string, ExportRecord>; label: string;
  onRun: (jobs: ExportJob[]) => void; onReverse: (report?: PreflightReport) => void; onKeepOrder: () => void;
}) {
  const project = useStore((s) => s.project)!;
  const specs = useStore((s) => s.specs);
  const { f, p, spec } = props;
  if (!spec?.print?.formats[f.type as 'paperback' | 'hardcover']) {
    return <div className="small dim" style={{ marginTop: 10 }}>The rules for {spec?.displayName ?? p} have nothing for a {f.type}, so nothing is built for it.</div>;
  }
  const avail = trimAvailability(spec, f);
  const key = keyOf.interior(f, p);
  const r = props.records[key];
  const facts = r?.facts ?? {};
  const direction = readingDirection(project.book.language);
  // A book read from right to left needs a setting on the platform's website as well (none where the language is refused).
  const step = languageProblem(spec, f.type, project.book.language) ? '' : rightToLeftSetupStep(spec, f, direction);
  const ownInside = ownInteriorInUse(f);
  const reversedOwn = Boolean(ownInside?.reverseForPrinter && reversesPages(spec, direction));
  return (
    <div>
      {step && <div className="notice small" style={{ marginTop: 10 }}><ArrowLeftRight size={15} /><span>{step}</span></div>}
      <FileRow
        rowKey={key} record={r}
        icon={ownInside ? <FileUp size={15} className="dim" /> : <FileText size={15} className="dim" />}
        title={<><b>{props.label}: inside pages (interior)</b>{ownInside && <> <span className="badge accent">Your own PDF</span></>}</>}
        note={ownInside
          ? <>Your own PDF &quot;<FileName name={ownInside.name} />&quot; is checked and copied, not typeset here.{avail.pages ? ` ${spec.displayName} prints ${avail.pages.min} to ${fmtNumber(avail.pages.max)} pages.` : ''}</>
          : avail.pages ? `${spec.displayName} prints ${avail.pages.min} to ${fmtNumber(avail.pages.max)} pages.` : undefined}
        onBuild={() => props.onRun([interiorJob(project, specs, f, p, props.criticView)])}
        buildLabel={ownInside ? (r?.file ? 'Check and copy again' : 'Check and copy') : undefined}
        onAction={() => props.onReverse(r?.reports[0])}
      >
        {avail.problem && !r && <div className="notice fail small" style={{ marginTop: 8 }}>{avail.problem}</div>}
        {r?.file && Number(facts.pages) > 0 && (
          <div className="row wrap small" style={{ marginTop: 8 }}>
            <span className="badge">{fmtNumber(Number(facts.pages))} pages{facts.blankAdded ? ` (${facts.blankAdded} blank added)` : ''}</span>
            {r.own ? (
              <>
                <span className="badge">pages {String(facts.pdfW)} x {String(facts.pdfH)} in</span>
                <span className="badge">{r.own.changes.length ? 'copy with changes' : 'copied as it is'}</span>
              </>
            ) : (
              <>
                <span className="badge">trim {String(facts.trimW)} x {String(facts.trimH)} in{facts.bleed ? `, bleed ${String(facts.bleed)} in` : ''}</span>
                <span className="badge" title="Inside (gutter), outside, top and bottom margins of the text">margins: inside {String(facts.inside)}, outside {String(facts.outside)}, top {String(facts.top)}, bottom {String(facts.bottom)} in</span>
              </>
            )}
            {facts.standard && <span className="badge">{String(facts.standard)}</span>}
          </div>
        )}
        {r?.own && r.own.changes.length > 0 && <div className="small" style={{ marginTop: 6 }}>{r.own.changes.join(' ')}</div>}
        {reversedOwn && (
          <div className="row wrap small" style={{ marginTop: 6 }}>
            <span className="dim">You asked for your PDF to be copied in reverse page order for {spec.displayName}.</span>
            <button type="button" className="btn ghost small" onClick={props.onKeepOrder}>Keep the order of my PDF instead</button>
          </div>
        )}
      </FileRow>
      {coverKindsFor(spec, f).map((kind) => {
        const ck = keyOf.cover(f, p, kind);
        const cr = props.records[ck];
        const cf = cr?.facts ?? {};
        const ownCover = ownCoverInUse(f, p, kind);
        const interiorPages = Number(facts.pages ?? 0);
        const outOfStep = cr?.file && r?.file && interiorPages > 0 && cr.pages && cr.pages !== interiorPages;
        return (
          <FileRow key={kind} rowKey={ck} record={cr}
            icon={ownCover ? <FileUp size={15} className="dim" /> : <ImageIcon size={15} className="dim" />}
            title={<><b>{props.label}: {COVER_ROW[kind]}</b>{ownCover && <> <span className="badge accent">Your own PDF</span></>}</>}
            note={ownCover ? <>Your own PDF &quot;<FileName name={ownCover.name} />&quot; is checked and copied, not made here.</> : undefined}
            onBuild={() => props.onRun([coverJob(project, specs, f, p, kind)])}
            buildLabel={ownCover ? (cr?.file ? 'Check and copy again' : 'Check and copy') : undefined}
          >
            {cr?.file && cf.widthIn !== undefined && (
              <div className="row wrap small" style={{ marginTop: 8 }}>
                <span className="badge">{cr.own ? 'needed: ' : ''}{String(cf.widthIn)} x {String(cf.heightIn)} in</span>
                <span className="badge" title={String(cf.spineBasis ?? '')}>spine {String(cf.spine)} in for {String(cf.pages)} pages</span>
                {cf.standard && <span className="badge">{String(cf.standard)}</span>}
              </div>
            )}
            {outOfStep && <div className="notice warn small" style={{ marginTop: 8 }}><AlertTriangle size={15} /><span>This cover was made for {cr!.pages} pages, but the inside pages now have {interiorPages}. Build the cover again, so that the spine fits.</span></div>}
          </FileRow>
        );
      })}
    </div>
  );
}

function PagesNote({ record }: { record?: ExportRecord }) {
  return record?.file && record.facts?.pages ? <div className="small dim" style={{ marginTop: 6 }}>{fmtNumber(Number(record.facts.pages))} pages</div> : null;
}

function DocxNote({ record }: { record?: ExportRecord }) {
  if (!record?.file || !record.facts) return null;
  const n = Number(record.facts.footnotes ?? 0);
  return <div className="small dim" style={{ marginTop: 6 }}>{fmtNumber(Number(record.facts.sizeKb ?? 0))} KB, {n} footnote{n === 1 ? '' : 's'}</div>;
}

/** Buttons for looking at a finished EPUB: the quick look inside the app, and Amazon's Kindle Previewer when it is installed. */
function EpubLook(props: { path: string }) {
  const host = useStore((s) => s.host);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const goTo = useStore((s) => s.goTo);
  const [open, setOpen] = useState(false);
  const kindle = async () => {
    try {
      const started = await host.launchTool?.('kindle-previewer', [props.path]);
      if (started) toast('ok', 'Kindle Previewer is starting with this ebook. The first conversion can take a minute.');
      else {
        toast('info', 'Kindle Previewer was not found on this computer. It is a free Amazon program for Mac and Windows that shows an ebook as Kindle devices do: search for "Kindle Previewer" on the KDP help pages, install it, then press this button again. If it is installed in an unusual place, choose where it is under Settings, Tools, Location.', {
          action: { label: 'Open Settings, Tools', run: () => goTo({ view: 'settings', field: 'settings.tools' }) },
        });
      }
    } catch (e) {
      toastError('Kindle Previewer could not be started.', e, { todo: 'Open Kindle Previewer yourself and open the ebook file in it (press Show in folder to find the file), or press this button again.' });
    }
  };
  return (
    <>
      <button className="btn small" onClick={() => setOpen(true)} title="A quick look at the ebook at the width of a phone, an e-reader or a tablet">Preview</button>
      <button className="btn small" onClick={() => void kindle()} title="Open the ebook in Amazon's Kindle Previewer, which shows it exactly as Kindle devices and apps do">Kindle Previewer</button>
      {open && <EpubPreview path={props.path} onClose={() => setOpen(false)} />}
    </>
  );
}

function EpubRow(props: { format: BookFormat; rowKey: string; record?: ExportRecord; onBuild(): void; title: ReactNode; note?: ReactNode; storeNames?: (p: PlatformId) => string }) {
  const project = useStore((s) => s.project)!;
  const selectDoc = useStore((s) => s.selectDoc);
  const r = props.record;
  const facts = r?.facts ?? {};
  const abs = r?.file ? project.path(r.file) : '';
  const issues = r?.epubIssues ?? [];
  return (
    <FileRow rowKey={props.rowKey} record={r} icon={<Tablet size={15} className="dim" />} title={props.title} note={props.note} onBuild={props.onBuild}
      actions={abs ? <EpubLook path={abs} /> : undefined} storeNames={props.storeNames}>
      {r?.file && (
        <div className="row wrap small" style={{ marginTop: 8 }}>
          {facts.checkRan ? (
            facts.checkPassed
              ? <span className="badge ok"><CheckCircle2 size={12} /> {String(facts.checker)}: no errors{Number(facts.warnings) ? `, ${String(facts.warnings)} warning${Number(facts.warnings) === 1 ? '' : 's'}` : ''}</span>
              : <span className="badge fail"><CircleAlert size={12} /> {String(facts.checker)}: {String(facts.errors)} error{Number(facts.errors) === 1 ? '' : 's'}</span>
          ) : <span className="badge warn">Not checked by EPUBCheck</span>}
          <span className="badge">{fmtNumber(Number(facts.sizeKb ?? 0))} KB</span>
          <span className="badge">{String(facts.files)} files in reading order</span>
        </div>
      )}
      {issues.length > 0 && (
        <div className="issues">
          {issues.map((i, k) => (
            <div key={k} className={`issue ${i.severity === 'warning' ? 'warn' : 'fail'}`}>
              <CircleAlert size={15} color={i.severity === 'warning' ? 'var(--warn)' : 'var(--fail)'} />
              <div className="selectable">
                <div>{i.explanation}</div>
                <div className="small dim">{i.id}: {i.message}{i.path ? <> (<PathText path={i.path} />{i.line ? `, line ${i.line}` : ''})</> : ''}</div>
              </div>
              {i.nodeId && <button className="btn small where" onClick={() => selectDoc(i.nodeId!, { nodeId: i.nodeId!, from: 0, to: 0, line: i.srcLine })}>Show in "{i.nodeTitle}"</button>}
            </div>
          ))}
        </div>
      )}
    </FileRow>
  );
}
