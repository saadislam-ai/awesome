/**
 * Building the files of the Export screen, one at a time, apart from the
 * screen itself: a build goes on when the publisher leaves the screen to keep
 * writing, and the results are kept per book in the exports folder
 * (exports/.build-results.json, core build/results.ts), so that they are
 * there again after leaving the screen or closing the app.
 */
import { create } from 'zustand';
import {
  loadExportResults, relativeToBook, saveExportResults, sourceStamp, stampFor,
  type BuildContext, type CoverExport, type ExportRecord, type ExportResults, type MovedExports, type PreflightReport, type Project, type SourceStamp, type STAMP_PARTS,
} from '@borderless/core';
import { useStore } from '../state/store';
import { describeFailure } from '../ui/errors';
import { saveBookNow } from '../ui/useBook';
import { coverSkip, staleParts } from './exportTodos';

/** One file to build. */
export interface ExportJob {
  key: string;
  /** What the bar says while it is built: "Amazon KDP paperback cover". */
  label: string;
  /** What the file is made from, to tell later whether the book changed since. Null for samples and copies. */
  made: keyof typeof STAMP_PARTS | null;
  /** A cover built in the same run as its inside pages waits for them, and is not built when their page count is wrong. */
  needs?: string;
  build(ctx: BuildContext): Promise<{ record: Omit<ExportRecord, 'key' | 'builtAt' | 'seconds' | 'stamp'>; moved?: (MovedExports | undefined)[] }>;
}

export interface ExportProgress {
  total: number;
  /** The file being built, counted from 1. */
  index: number;
  label: string;
  stopping: boolean;
  built: number;
  attention: number;
}

interface ExportRunState {
  /** The book the records belong to. */
  bookDir: string | null;
  loaded: boolean;
  records: Record<string, ExportRecord>;
  moved: ExportResults['moved'] | null;
  /** The fingerprint of the book as it is now, to compare with the one of each file. */
  stamp: SourceStamp | null;
  progress: ExportProgress | null;
  current: string | null;
  queued: string[];
  load(project: Project): Promise<void>;
  refreshStamp(): Promise<void>;
  run(jobs: ExportJob[], opts?: { everything?: boolean }): Promise<void>;
  stop(): void;
  dismissMoved(): Promise<void>;
  /** Keep a file built on another screen (a cover built on the Cover screen), so Export and Ready? show it. */
  keep(project: Project, record: ExportRecord): Promise<void>;
}

/** What Export keeps of a cover file and its checks, whether it was built on Export or on the Cover screen. */
export function coverRecord(project: Project, cover: CoverExport, report: PreflightReport): Omit<ExportRecord, 'key' | 'builtAt' | 'seconds' | 'stamp'> {
  const g = cover.plan.geometry;
  return {
    file: cover.pdfPath ? relativeToBook(project, cover.pdfPath) : '', ok: cover.ok, reports: [report], pages: cover.plan.pages,
    own: cover.own ? { name: cover.own.name, changes: cover.own.changes } : undefined,
    facts: g ? { widthIn: g.widthIn, heightIn: g.heightIn, spine: g.spineWidthIn, pages: g.pages, spineBasis: g.spineBasis, standard: cover.pdfStandard ?? null } : undefined,
  };
}

/** A file that needs the publisher's attention: not built, failed, or with a problem to fix. */
export function needsAttention(r: ExportRecord): boolean {
  return Boolean(r.failure || r.skipped || !r.ok || r.reports.some((p) => !p.ready));
}

export { staleParts };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const useExportRun = create<ExportRunState>((set, get) => ({
  bookDir: null,
  loaded: false,
  records: {},
  moved: null,
  stamp: null,
  progress: null,
  current: null,
  queued: [],

  async load(project) {
    if (get().bookDir === project.dir && get().loaded) {
      void get().refreshStamp();
      return;
    }
    // The records of another book are not shown while this one's are read.
    if (get().bookDir !== project.dir) set({ bookDir: project.dir, loaded: false, records: {}, moved: null, stamp: null });
    try {
      const saved = await loadExportResults(project);
      if (get().bookDir !== project.dir) return;
      set({ records: { ...saved.records, ...currentRecords(get(), project) }, moved: saved.moved ?? null, loaded: true });
    } catch {
      if (get().bookDir === project.dir) set({ loaded: true });
    }
    void get().refreshStamp();
  },

  async refreshStamp() {
    const project = useStore.getState().project;
    if (!project || project.dir !== get().bookDir) return;
    try {
      const stamp = await sourceStamp(project);
      if (project.dir === get().bookDir) set({ stamp });
    } catch {
      // Without a fingerprint no file is called out of date; nothing else depends on it.
    }
  },

  async run(jobs, opts = {}) {
    const project = useStore.getState().project;
    if (!project || get().progress || jobs.length === 0) return;
    if (get().bookDir !== project.dir) await get().load(project);
    saveBookNow();
    const saved: Record<string, ExportRecord> = { ...get().records };
    const done: Record<string, ExportRecord> = {};
    const moved: string[] = [];
    let movedFolder = '';
    let stopped = false;
    set({ progress: { total: jobs.length, index: 0, label: '', stopping: false, built: 0, attention: 0 }, queued: jobs.map((j) => j.key), current: null });
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      if (get().progress?.stopping || useStore.getState().project !== project) {
        stopped = true;
        break;
      }
      set((s) => ({ progress: { ...s.progress!, index: i + 1, label: job.label }, current: job.key }));
      const t0 = performance.now();
      const builtAt = () => new Date().toISOString();
      let record: ExportRecord;
      const skip = job.needs && done[job.needs] ? coverSkip(done[job.needs]) : null;
      if (skip) {
        record = { key: job.key, file: '', builtAt: builtAt(), ok: false, skipped: skip, reports: [] };
      } else {
        try {
          const ctx = await useStore.getState().buildContext();
          if (ctx.project !== project) throw new Error('Another book was opened, so this file was not built.');
          const stamp = job.made ? await sourceStamp(project).catch(() => null) : null;
          const res = await job.build(ctx);
          record = { ...res.record, key: job.key, builtAt: builtAt(), seconds: (performance.now() - t0) / 1000, stamp: stamp && job.made ? stampFor(job.made, stamp) : undefined };
          for (const m of res.moved ?? []) {
            if (m?.files.length) {
              moved.push(...m.files);
              movedFolder = m.folder;
            }
          }
        } catch (e) {
          const f = describeFailure(`${job.label}: the file could not be made.`, e);
          record = { key: job.key, file: '', builtAt: builtAt(), ok: false, failure: { text: f.text, details: f.details }, reports: [] };
        }
      }
      done[job.key] = record;
      saved[job.key] = record;
      const attention = needsAttention(record);
      if (get().bookDir === project.dir) {
        set((s) => ({
          records: { ...s.records, [job.key]: record },
          progress: { ...s.progress!, built: s.progress!.built + (record.file ? 1 : 0), attention: s.progress!.attention + (attention ? 1 : 0) },
        }));
      }
      const movedNow = moved.length ? { folder: movedFolder, files: [...new Set(moved)], at: new Date().toISOString() } : (get().bookDir === project.dir ? get().moved : null) ?? undefined;
      await saveExportResults(project, { schema: 1, savedAt: '', records: saved, moved: movedNow }).catch(() => undefined);
    }
    const total = jobs.length;
    const sameBook = get().bookDir === project.dir;
    if (sameBook && moved.length) set({ moved: { folder: movedFolder, files: [...new Set(moved)], at: new Date().toISOString() } });
    set({ progress: null, current: null, queued: [] });
    if (sameBook) void get().refreshStamp();
    const app = useStore.getState();
    const action = app.view !== 'export' && app.project === project ? { label: 'Open Export', run: () => useStore.getState().goTo({ view: 'export' }) } : undefined;
    const built = Object.values(done).filter((r) => r.file).length;
    const attention = Object.values(done).filter(needsAttention).length;
    if (stopped) {
      app.toast('info', `Stopped after ${plural(Object.keys(done).length, 'file')} of ${total}. The other files were not built: press Build everything to build them.`, { action });
    } else if (opts.everything && attention === 0) {
      app.toast('ok', `All exports are finished: ${plural(built, 'file')} built, all ready to upload.`, { action });
    } else if (attention > 0) {
      const made = built < total ? `${built} of ${plural(total, 'file')} built` : `${plural(built, 'file')} built`;
      app.toast('warn', `Finished: ${made}, ${attention} need${attention === 1 ? 's' : ''} attention.`, { action });
    } else if (Object.values(done).some((r) => r.reports.length)) {
      app.toast('ok', `Finished: ${plural(built, 'file')} built, ${built === 1 ? 'ready' : 'all ready'} to upload.`, { action });
    } else {
      app.toast('ok', `Finished: ${plural(built, 'file')} built.`, { action });
    }
  },

  stop() {
    const p = get().progress;
    if (p) set({ progress: { ...p, stopping: true } });
  },

  async dismissMoved() {
    const project = useStore.getState().project;
    set({ moved: null });
    if (!project || project.dir !== get().bookDir) return;
    await saveExportResults(project, { schema: 1, savedAt: '', records: get().records }).catch(() => undefined);
  },

  async keep(project, record) {
    if (get().bookDir !== project.dir || !get().loaded) await get().load(project);
    if (get().bookDir !== project.dir) return;
    set((s) => ({ records: { ...s.records, [record.key]: record } }));
    await saveExportResults(project, { schema: 1, savedAt: '', records: get().records, moved: get().moved ?? undefined }).catch(() => undefined);
    void get().refreshStamp();
  },
}));

/** Records of a run still going for this book (kept when the screen loads the saved ones). */
function currentRecords(s: ExportRunState, project: Project): Record<string, ExportRecord> {
  return s.bookDir === project.dir ? s.records : {};
}
