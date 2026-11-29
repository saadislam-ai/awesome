import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CatalogModel } from '../core/ai/catalog';
import { HttpProvider, isAbort, type AiProvider } from '../core/ai/provider';
import { AnalysisStore, type Analysis } from '../data/analysis';
import type { PlanKind } from '../core/edit/expand';
import { CloudProvider, cloudAccount, cloudHost, cloudLabel, DEFAULT_CLOUD, type CloudConfig } from '../core/ai/cloud';
import { EditStore, JobRunner, type EditJob, type NewJob, type RunnerState } from '../data/edits';
import { PlanStore, type Plan, type PlanOptions } from '../data/plans';
import { BatchStore, type Batch, type BatchTask } from '../data/batch';
import type { EditStrength } from '../core/edit/types';
import { SubmissionStore } from '../data/submissions';
import type { EngineBinary, Hardware, ModelFile } from '../platform/types';
import { Button, Modal } from '../ui/components';
import { describeError } from '../ui/format';
import { useApp } from './context';

export interface AiSettings {
  /** A folder with the publisher's own build of llama.cpp, when they use one. */
  engineDir: string;
  /** Model files that live outside the library's models folder. */
  extraModels: string[];
  /** The model loaded most recently, loaded again when a job needs one. */
  lastModel: string | null;
  /** Context size in tokens. */
  context: number;
  /** Layers on the graphics card. null lets the engine decide. */
  gpuLayers: number | null;
  cpuOnly: boolean;
  /** Address of an OpenAI-compatible server, used by the browser preview. */
  serverUrl: string;
  /** The publisher's reusable style guide, applied to every job that opts in. */
  styleGuide: string;
  setupDismissed: boolean;
  /** Measured speed per model file, in tokens per second. */
  speeds: Record<string, number>;
  /** Where the AI runs: on this computer, or at a cloud provider the publisher chose. */
  mode: 'local' | 'cloud';
  cloud: CloudConfig;
  /** Books the publisher has agreed to send to a cloud provider: book id to the host agreed to. */
  cloudConsent: Record<string, string>;
  /** The model file an overnight run loads. Null means the largest one installed. */
  overnightModel: string | null;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  engineDir: '', extraModels: [], lastModel: null, context: 8192, gpuLayers: null, cpuOnly: false, serverUrl: '', styleGuide: '',
  setupDismissed: false, speeds: {}, mode: 'local', cloud: DEFAULT_CLOUD, cloudConsent: {}, overnightModel: null,
};

export type ModelState =
  | { state: 'none' }
  | { state: 'loading'; path: string; name: string }
  | { state: 'ready'; path: string; name: string; speed?: number }
  | { state: 'error'; path?: string; name?: string; message: string };

export interface DownloadState {
  fileName: string;
  name: string;
  received: number;
  total: number;
  error?: string;
  cancel(): void;
}

interface AiState {
  /** True in the desktop app, where the built-in engine exists. */
  hasEngine: boolean;
  settings: AiSettings;
  updateSettings(patch: Partial<AiSettings>): void;
  hardware: Hardware | null;
  engines: EngineBinary[];
  models: ModelFile[];
  scanning: boolean;
  refresh(): Promise<void>;
  model: ModelState;
  provider: AiProvider | null;
  loadModel(path: string, overrides?: { cpuOnly?: boolean }): Promise<boolean>;
  unloadModel(): Promise<void>;
  measureSpeed(): Promise<number | null>;
  downloads: Record<string, DownloadState>;
  startDownload(entry: CatalogModel): void;
  addModelFile(): Promise<void>;
  removeModel(model: ModelFile): Promise<void>;
  chooseEngineFolder(): Promise<void>;
  edits: EditStore;
  runner: JobRunner;
  jobs: EditJob[];
  runnerState: RunnerState;
  refreshJobs(): Promise<void>;
  startJob(input: Omit<NewJob, 'model' | 'styleGuide'> & { useStyleGuide: boolean }): Promise<EditJob | null>;
  analyses: AnalysisStore;
  /** Runs the quick check, and queues the AI reading of the book when `deep` is set. */
  startAnalysis(bookId: string, deep: boolean, automatic?: boolean): Promise<Analysis | null>;
  /** True when a model is loaded, or one can be loaded on demand. */
  canRunAi: boolean;
  /** The analysis that is waiting, running or on hold, if any. */
  activeAnalysis: Analysis | null;
  /** Assessments, decisions and letters for manuscripts from new authors. */
  submissions: SubmissionStore;
  /** The overnight run in progress, or the last one. */
  batch: Batch | null;
  /** Starts an overnight run: whole-book jobs for the chosen books, worked through unattended. */
  startBatch(input: { books: { bookId: string; task: BatchTask }[]; model: string; strength: EditStrength; useStyleGuide: boolean }): Promise<Batch | null>;
  stopBatch(): Promise<void>;
  /** True when a key is saved for the chosen cloud provider. */
  cloudKey: boolean;
  /** Saves the API key for the chosen cloud provider in this computer's keychain. */
  saveCloudKey(key: string): Promise<void>;
  removeCloudKey(): Promise<void>;
  /** Sends one tiny request to the cloud provider to see that the key and the model name work. */
  testCloud(): Promise<{ ok: boolean; message: string }>;
  /** In cloud mode: makes sure the publisher has agreed to send this book. Resolves false when they have not, or the book is locked. */
  allowFor(bookId: string): Promise<boolean>;
  plans: PlanStore;
  /** Has the AI draw up a plan for a developmental edit or an expansion. Nothing is written until it is approved. */
  startPlan(bookId: string, kind: PlanKind, options: Omit<PlanOptions, 'styleGuide'> & { useStyleGuide: boolean }): Promise<Plan | null>;
  /** Carries out an approved plan: the writing is queued and its results appear in Review. */
  approvePlan(planId: string): Promise<EditJob | null>;
  /** The plan that is being drawn up, if any. */
  activePlan: Plan | null;
  /** Which part of the Review screen to show. */
  reviewTab: ReviewTab;
  setReviewTab(tab: ReviewTab): void;
  /** Changes whenever suggestions may have changed, so screens showing them can reload. */
  suggestionsVersion: number;
  touchSuggestions(): void;
}

export type ReviewTab = 'changes' | 'plans' | 'facts';

const Ctx = createContext<AiState | null>(null);

export function useAi(): AiState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useAi must be used inside AiProvider');
  return value;
}

export function modelName(model: ModelFile | undefined, path: string): string {
  return model?.meta?.name || model?.fileName || path.split(/[\\/]/).pop() || 'Model';
}

export function AiProvider({ initialSettings, children }: { initialSettings: AiSettings; children: ReactNode }) {
  const { platform, library, notify, reportError, refreshBooks } = useApp();
  const host = platform.ai;
  const [settings, setSettings] = useState(initialSettings);
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [engines, setEngines] = useState<EngineBinary[]>([]);
  const [models, setModels] = useState<ModelFile[]>([]);
  const [scanning, setScanning] = useState(false);
  const [engineModel, setEngineModel] = useState<ModelState>({ state: 'none' });
  const engineModelRef = useRef(engineModel);
  engineModelRef.current = engineModel;
  /** True once the first look for engines and models has finished. */
  const [scanned, setScanned] = useState(false);
  const [downloads, setDownloads] = useState<Record<string, DownloadState>>({});
  const [jobs, setJobs] = useState<EditJob[]>([]);
  const [runnerState, setRunnerState] = useState<RunnerState>({ jobId: null, preview: '', problem: null });
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  const [activeAnalysis, setActiveAnalysis] = useState<Analysis | null>(null);
  const [activePlan, setActivePlan] = useState<Plan | null>(null);
  const [reviewTab, setReviewTab] = useState<ReviewTab>('changes');

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const enginesRef = useRef(engines);
  enginesRef.current = engines;

  const updateSettings = useCallback(
    (patch: Partial<AiSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        void library.setSetting('ai', next).catch(() => undefined);
        return next;
      });
    },
    [library],
  );

  // In the browser preview there is no built-in engine: a server address stands in for it.
  // Cloud mode: ready as soon as a key is saved for the chosen provider.
  const cloudOn = settings.mode === 'cloud';
  const cloudConfig = settings.cloud;
  const account = cloudAccount(cloudConfig);
  const [cloudKey, setCloudKey] = useState(false);
  useEffect(() => {
    let cancelled = false;
    platform.cloud.hasKey(account).then((has) => !cancelled && setCloudKey(has)).catch(() => !cancelled && setCloudKey(false));
    return () => {
      cancelled = true;
    };
  }, [platform.cloud, account]);
  const { books } = useApp();
  const booksRef = useRef(books);
  booksRef.current = books;
  const [consentAsk, setConsentAsk] = useState<{ bookId: string; title: string; host: string; resolve(ok: boolean): void } | null>(null);

  const model: ModelState = useMemo(() => {
    if (cloudOn) return cloudKey && cloudConfig.model.trim() ? { state: 'ready', path: `cloud:${account}:${cloudConfig.model}`, name: `${cloudLabel(cloudConfig)} (cloud)` } : { state: 'none' };
    if (host) return engineModel;
    return settings.serverUrl ? { state: 'ready', path: settings.serverUrl, name: 'Custom server', speed: settings.speeds[settings.serverUrl] } : { state: 'none' };
  }, [cloudOn, cloudKey, cloudConfig, account, host, engineModel, settings.serverUrl, settings.speeds]);

  const provider = useMemo<AiProvider | null>(() => {
    if (model.state !== 'ready') return null;
    if (cloudOn) return new CloudProvider(cloudConfig, platform.cloud.transport);
    if (host) return host.provider(model.name);
    return new HttpProvider({ baseUrl: settings.serverUrl, kind: 'custom', label: model.name });
  }, [host, model, settings.serverUrl]);
  const providerRef = useRef(provider);
  providerRef.current = provider;

  const edits = useMemo(() => new EditStore(platform.db, library), [platform.db, library]);
  const submissions = useMemo(() => new SubmissionStore(platform.db, library), [platform.db, library]);
  const analyses = useMemo(() => new AnalysisStore(platform.db, library, submissions), [platform.db, library, submissions]);
  const plans = useMemo(() => new PlanStore(platform.db, library), [platform.db, library]);

  const batches = useMemo(() => new BatchStore(library, edits, analyses), [library, edits, analyses]);
  const [batch, setBatch] = useState<Batch | null>(null);

  const refreshJobs = useCallback(async () => {
    setJobs(await edits.listJobs());
    setActiveAnalysis(await analyses.active());
    setActivePlan(await plans.active());
    // An overnight run moves on by itself: the next step is queued as soon as the one before it is done.
    const current = await batches.get();
    if (current?.state !== 'running') return setBatch(current);
    const advanced = await batches.advance();
    setBatch(advanced);
    if (advanced.state === 'done') {
      void platform.keepAwake(false);
      const done = advanced.items.filter((i) => i.state === 'done').length;
      notify('success', `The overnight run has finished: ${done} of ${advanced.items.length} book${advanced.items.length === 1 ? '' : 's'} done.`);
      void library.addLog('info', 'batch', 'Overnight run finished', advanced.items.map((i) => `${i.title}: ${i.note}`).join('\n')).catch(() => undefined);
    } else if (advanced.items.some((i) => i.state === 'waiting')) {
      window.setTimeout(() => runnerRef.current?.kick(), 50);
    }
  }, [edits, analyses, plans, batches, platform, library, notify]);

  const timers = useRef<{ state?: number; jobs?: number }>({});
  const runner = useMemo(
    () =>
      new JobRunner(
        [edits, analyses, plans],
        (job) => {
          const current = providerRef.current;
          if (!current || current.kind !== 'cloud') return current;
          // A cloud model is only ever given a book the publisher has agreed to send, and never a locked one.
          const book = booksRef.current.find((b) => b.id === (job as { bookId?: string }).bookId);
          const target = cloudHost(settingsRef.current.cloud);
          if (!book || book.neverCloud) return { blocked: 'This book is locked against cloud AI. Switch to the local model in Settings to continue this job.' };
          if (settingsRef.current.cloudConsent[book.id] !== target) return { blocked: `You have not agreed to send this book to ${target}. Start the job again to be asked, or switch to the local model.` };
          return current;
        },
        () => {
          // The runner reports on every word of a reply: keep screen updates modest.
          if (timers.current.state === undefined) {
            timers.current.state = window.setTimeout(() => {
              timers.current.state = undefined;
              setRunnerState(runnerRef.current!.state);
            }, 120);
          }
          window.clearTimeout(timers.current.jobs);
          timers.current.jobs = window.setTimeout(() => {
            void refreshJobs();
            setSuggestionsVersion((v) => v + 1);
          }, 250);
        },
      ),
    [edits, analyses, plans, refreshJobs],
  );
  const runnerRef = useRef<JobRunner | null>(null);
  runnerRef.current = runner;

  const refresh = useCallback(async () => {
    if (!host) return setScanned(true);
    setScanning(true);
    try {
      const dir = settingsRef.current.engineDir || undefined;
      const [foundEngines, foundModels, info, status] = await Promise.all([
        host.findEngines(dir),
        host.listModels(settingsRef.current.extraModels),
        host.hardware(dir),
        host.engineStatus(),
      ]);
      setEngines(foundEngines);
      setModels(foundModels);
      setHardware(info);
      setEngineModel((current) => {
        if (status.running && status.model) {
          const found = foundModels.find((m) => m.path === status.model);
          return { state: 'ready', path: status.model, name: modelName(found, status.model), speed: settingsRef.current.speeds[status.model] };
        }
        return current.state === 'ready' ? { state: 'none' } : current;
      });
    } catch (e) {
      reportError('ai', e, 'Could not check the AI engine.');
    } finally {
      setScanning(false);
      setScanned(true);
    }
  }, [host, reportError]);

  /** Settles once the jobs that were cut short by the last closing have been put on hold. */
  const recovered = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    recovered.current = (async () => {
      // An overnight run picks its own work up again further down, and says so itself.
      const overnight = (await batches.get())?.state === 'running';
      const interrupted = await edits.recoverInterrupted();
      const interruptedAnalyses = await analyses.recoverInterrupted();
      const interruptedPlans = await plans.recoverInterrupted();
      if (!overnight) await refreshJobs();
      if (interruptedPlans) notify('info', 'A plan was being made when the app closed. Open Review, Plans to resume it.');
      if (interrupted && !overnight) notify('info', 'An AI editing job was interrupted when the app closed. Open Review to resume it.');
      if (interruptedAnalyses && !overnight) notify('info', 'An analysis was interrupted when the app closed. Open Analysis to resume it.');
    })().catch((e) => reportError('ai', e));
    void refresh();
    // Runs once when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const measureSpeed = useCallback(async (): Promise<number | null> => {
    const current = providerRef.current;
    if (!current) return null;
    try {
      const started = Date.now();
      const result = await current.chat({ messages: [{ role: 'user', content: 'Write four sentences describing a lighthouse at night.' }], maxTokens: 120, temperature: 0.7 });
      const speed = result.tokensPerSecond ?? (result.completionTokens ? result.completionTokens / ((Date.now() - started) / 1000) : null);
      return speed ? Math.round(speed * 10) / 10 : null;
    } catch (e) {
      if (!isAbort(e)) reportError('ai', e, 'The speed test failed.');
      return null;
    }
  }, [reportError]);

  const loadModel = useCallback(
    async (path: string, overrides: { cpuOnly?: boolean } = {}): Promise<boolean> => {
      if (!host) return false;
      const engine = enginesRef.current[0];
      const found = modelsRef.current.find((m) => m.path === path);
      const name = modelName(found, path);
      if (!engine) {
        setEngineModel({ state: 'error', path, name, message: 'The AI engine (llama.cpp) is not installed. See "AI engine" in Settings.' });
        return false;
      }
      setEngineModel({ state: 'loading', path, name });
      try {
        const s = settingsRef.current;
        const limit = found?.meta?.contextLength ?? s.context;
        await host.startEngine({
          binary: engine.path,
          model: path,
          context: Math.min(s.context, limit),
          gpuLayers: s.gpuLayers,
          cpuOnly: overrides.cpuOnly ?? s.cpuOnly,
        });
        setEngineModel({ state: 'ready', path, name, speed: s.speeds[path] });
        updateSettings({ lastModel: path, ...(overrides.cpuOnly !== undefined ? { cpuOnly: overrides.cpuOnly } : {}) });
        void library.addLog('info', 'ai', `Loaded model ${name}`, path).catch(() => undefined);
        return true;
      } catch (e) {
        const message = describeError(e);
        setEngineModel({ state: 'error', path, name, message });
        void library.addLog('error', 'ai', `Could not load model ${name}`, message).catch(() => undefined);
        return false;
      }
    },
    [host, library, updateSettings],
  );

  // Measure the speed of a newly loaded model once, in the background. Never in cloud mode:
  // there, nothing is sent to the provider unless the publisher asked for it, and every request is paid for.
  useEffect(() => {
    if (cloudOn || model.state !== 'ready' || model.speed !== undefined || !provider) return;
    let cancelled = false;
    void measureSpeed().then((speed) => {
      if (cancelled || speed === null) return;
      updateSettings({ speeds: { ...settingsRef.current.speeds, [model.path]: speed } });
      if (host) setEngineModel((current) => (current.state === 'ready' && current.path === model.path ? { ...current, speed } : current));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.state, model.state === 'ready' ? model.path : '', provider]);

  const unloadModel = useCallback(async () => {
    if (host) {
      await host.stopEngine();
      setEngineModel({ state: 'none' });
    } else updateSettings({ serverUrl: '' });
  }, [host, updateSettings]);

  const startDownload = useCallback(
    (entry: CatalogModel) => {
      if (!host) return;
      const handle = host.downloadModel(entry.url, entry.fileName, (p) =>
        setDownloads((all) => (all[entry.id] ? { ...all, [entry.id]: { ...all[entry.id], received: p.received, total: p.total || entry.sizeBytes } } : all)),
      );
      setDownloads((all) => ({ ...all, [entry.id]: { fileName: entry.fileName, name: entry.name, received: 0, total: entry.sizeBytes, cancel: handle.cancel } }));
      void library.addLog('info', 'ai', `Started downloading ${entry.name}`, entry.url).catch(() => undefined);
      handle.promise
        .then(async () => {
          setDownloads(({ [entry.id]: _done, ...rest }) => rest);
          notify('success', `${entry.name} was downloaded.`);
          await refresh();
        })
        .catch((e) => {
          const message = describeError(e);
          if (message === 'cancelled') {
            setDownloads(({ [entry.id]: _stopped, ...rest }) => rest);
            notify('info', `Download of ${entry.name} was stopped. Start it again to continue where it left off.`);
          } else {
            setDownloads((all) => (all[entry.id] ? { ...all, [entry.id]: { ...all[entry.id], error: message } } : all));
            void library.addLog('error', 'ai', `Download of ${entry.name} failed`, message).catch(() => undefined);
          }
        });
    },
    [host, library, notify, refresh],
  );

  const addModelFile = useCallback(async () => {
    if (!host) return;
    const path = await host.pickModelFile();
    if (!path) return;
    if (!settingsRef.current.extraModels.includes(path)) updateSettings({ extraModels: [...settingsRef.current.extraModels, path] });
    settingsRef.current = { ...settingsRef.current, extraModels: [...new Set([...settingsRef.current.extraModels, path])] };
    await refresh();
  }, [host, refresh, updateSettings]);

  const removeModel = useCallback(
    async (target: ModelFile) => {
      if (!host) return;
      if (engineModel.state !== 'none' && 'path' in engineModel && engineModel.path === target.path) {
        await host.stopEngine();
        setEngineModel({ state: 'none' });
      }
      if (target.inLibrary) await host.removeModel(target.path);
      else {
        const extraModels = settingsRef.current.extraModels.filter((p) => p !== target.path);
        updateSettings({ extraModels });
        settingsRef.current = { ...settingsRef.current, extraModels };
      }
      if (settingsRef.current.lastModel === target.path) updateSettings({ lastModel: null });
      await refresh();
    },
    [host, engineModel, refresh, updateSettings],
  );

  const chooseEngineFolder = useCallback(async () => {
    if (!host) return;
    const dir = await host.pickEngineFolder();
    if (!dir) return;
    updateSettings({ engineDir: dir });
    settingsRef.current = { ...settingsRef.current, engineDir: dir };
    await refresh();
  }, [host, refresh, updateSettings]);

  /**
   * Asks, once per book and provider, before any of a book's text goes to a
   * cloud AI. A book that is locked against cloud AI is always refused.
   * In local mode there is nothing to ask.
   */
  const allowFor = useCallback<AiState['allowFor']>(
    async (bookId) => {
      const current = settingsRef.current;
      if (current.mode !== 'cloud') return true;
      const book = await library.getBook(bookId);
      if (!book) return false;
      const target = cloudHost(current.cloud);
      if (book.neverCloud) {
        notify('error', `"${book.title}" is locked against cloud AI, so nothing was sent. Switch to the local model in Settings, or remove the lock under Rules in the editor.`);
        return false;
      }
      if (current.cloudConsent[bookId] === target) return true;
      return new Promise<boolean>((resolve) => setConsentAsk({ bookId, title: book.title, host: target, resolve }));
    },
    [library, notify],
  );

  const answerConsent = async (answer: 'send' | 'cancel' | 'lock') => {
    const ask = consentAsk;
    if (!ask) return;
    setConsentAsk(null);
    if (answer === 'send') {
      const cloudConsent = { ...settingsRef.current.cloudConsent, [ask.bookId]: ask.host };
      updateSettings({ cloudConsent });
      settingsRef.current = { ...settingsRef.current, cloudConsent };
      await library.addLog('info', 'cloud', `Agreed to send "${ask.title}" to ${ask.host}`).catch(() => undefined);
    } else if (answer === 'lock') {
      await library.updateBook(ask.bookId, { neverCloud: true }).catch(() => undefined);
      await refreshBooks();
      notify('info', `"${ask.title}" is now locked against cloud AI.`);
    }
    ask.resolve(answer === 'send');
  };

  const saveCloudKey = useCallback<AiState['saveCloudKey']>(
    async (key) => {
      await platform.cloud.setKey(cloudAccount(settingsRef.current.cloud), key);
      setCloudKey(true);
    },
    [platform.cloud],
  );

  const removeCloudKey = useCallback(async () => {
    await platform.cloud.deleteKey(cloudAccount(settingsRef.current.cloud));
    setCloudKey(false);
  }, [platform.cloud]);

  const testCloud = useCallback<AiState['testCloud']>(async () => {
    try {
      const reply = await new CloudProvider(settingsRef.current.cloud, platform.cloud.transport).chat({ messages: [{ role: 'user', content: 'Reply with the single word: ready' }], maxTokens: 30 });
      return { ok: true, message: `It answered: "${reply.text.trim().slice(0, 60)}"` };
    } catch (e) {
      return { ok: false, message: describeError(e) };
    }
  }, [platform.cloud]);

  const startBatch = useCallback<AiState['startBatch']>(
    async ({ books: chosen, model: modelPath, strength, useStyleGuide }) => {
      try {
        const cloudMode = settingsRef.current.mode === 'cloud';
        // In cloud mode every book needs the publisher's agreement first. Books without it are left out.
        const allowed: typeof chosen = [];
        for (const choice of chosen) if (await allowFor(choice.bookId)) allowed.push(choice);
        if (!allowed.length) return null;
        if (!cloudMode && host && modelPath && engineModelRef.current.state !== 'loading' && !(engineModelRef.current.state === 'ready' && engineModelRef.current.path === modelPath)) {
          notify('info', 'Loading the model for the overnight run.');
          if (!(await loadModel(modelPath))) throw new Error('The model for the overnight run could not be loaded.');
        }
        if (!providerRef.current) throw new Error(cloudMode ? 'Save an API key for the cloud AI first.' : 'Load an AI model first.');
        const started = await batches.start({ books: allowed, model: cloudMode ? '' : modelPath, modelName: providerRef.current.label, strength, styleGuide: useStyleGuide ? settingsRef.current.styleGuide : '' });
        if (!cloudMode && modelPath) updateSettings({ overnightModel: modelPath });
        await platform.keepAwake(true);
        await refreshJobs();
        window.setTimeout(() => runner.kick(), 50);
        return started;
      } catch (e) {
        reportError('batch', e, e instanceof Error ? e.message : 'The overnight run could not be started.');
        return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batches, host, notify, platform, refreshJobs, reportError, runner],
  );

  const stopBatch = useCallback(async () => {
    for (const id of await batches.openWork()) await runner.pause(id);
    await batches.stop();
    await platform.keepAwake(false);
    await refreshJobs();
  }, [batches, platform, refreshJobs, runner]);

  // An overnight run that was cut short by a restart carries on by itself, once the models have been found.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !scanned) return;
    resumed.current = true;
    void (async () => {
      // First the interrupted jobs are put on hold. Only then can they be taken up again.
      await recovered.current;
      const current = await batches.get();
      if (current?.state !== 'running') return;
      notify('info', 'An overnight run was interrupted. It is being continued.');
      if (current.model && host && settingsRef.current.mode !== 'cloud') await loadModel(current.model);
      for (const id of await batches.openWork()) await runner.resume(id);
      await platform.keepAwake(true);
      await refreshJobs();
    })().catch((e) => reportError('batch', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanned]);

  const startJob = useCallback<AiState['startJob']>(
    async ({ useStyleGuide, ...input }) => {
      try {
        if (!(await allowFor(input.bookId))) return null;
        // Load the last used model if none is loaded, so a job can be started in one step.
        if (!providerRef.current && host && settingsRef.current.mode !== 'cloud' && settingsRef.current.lastModel) {
          notify('info', 'Loading the AI model. Editing starts when it is ready.');
          await loadModel(settingsRef.current.lastModel);
        }
        const current = providerRef.current;
        const job = await edits.createJob({ ...input, styleGuide: useStyleGuide ? settingsRef.current.styleGuide : '', model: current?.label ?? '' });
        await refreshJobs();
        // Give the screen a moment to pick up a freshly loaded model before work starts.
        window.setTimeout(() => runner.kick(), 50);
        return job;
      } catch (e) {
        reportError('ai', e, 'The editing job could not be started.');
        return null;
      }
    },
    [allowFor, edits, host, loadModel, notify, refreshJobs, reportError, runner],
  );

  const startAnalysis = useCallback<AiState['startAnalysis']>(
    async (bookId, deep, automatic = false) => {
      try {
        if (deep && !(await allowFor(bookId))) return null;
        if (deep && !providerRef.current && host && settingsRef.current.mode !== 'cloud' && settingsRef.current.lastModel) {
          notify('info', 'Loading the AI model. The analysis starts when it is ready.');
          await loadModel(settingsRef.current.lastModel);
        }
        const analysis = await analyses.start(bookId, { deep, model: deep ? (providerRef.current?.label ?? '') : '', automatic: automatic && !deep });
        await Promise.all([refreshJobs(), refreshBooks()]);
        setSuggestionsVersion((v) => v + 1);
        if (deep) window.setTimeout(() => runner.kick(), 50);
        return analysis;
      } catch (e) {
        reportError('analysis', e, 'The analysis could not be started.');
        return null;
      }
    },
    [allowFor, analyses, host, loadModel, notify, refreshBooks, refreshJobs, reportError, runner],
  );

  const startPlan = useCallback<AiState['startPlan']>(
    async (bookId, kind, { useStyleGuide, ...options }) => {
      try {
        if (!(await allowFor(bookId))) return null;
        if (!providerRef.current && host && settingsRef.current.mode !== 'cloud' && settingsRef.current.lastModel) {
          notify('info', 'Loading the AI model. Planning starts when it is ready.');
          await loadModel(settingsRef.current.lastModel);
        }
        const plan = await plans.create(bookId, kind, { ...options, styleGuide: useStyleGuide ? settingsRef.current.styleGuide : '' }, providerRef.current?.label ?? '');
        await refreshJobs();
        setSuggestionsVersion((v) => v + 1);
        window.setTimeout(() => runner.kick(), 50);
        return plan;
      } catch (e) {
        reportError('ai', e, 'The plan could not be started.');
        return null;
      }
    },
    [allowFor, plans, host, loadModel, notify, refreshJobs, reportError, runner],
  );

  const approvePlan = useCallback<AiState['approvePlan']>(
    async (planId) => {
      try {
        const planned = await plans.get(planId);
        if (planned && !(await allowFor(planned.bookId))) return null;
        if (!providerRef.current && host && settingsRef.current.mode !== 'cloud' && settingsRef.current.lastModel) {
          notify('info', 'Loading the AI model. Writing starts when it is ready.');
          await loadModel(settingsRef.current.lastModel);
        }
        const job = await plans.approve(planId, edits, providerRef.current?.label ?? '');
        await Promise.all([refreshJobs(), refreshBooks()]);
        setSuggestionsVersion((v) => v + 1);
        window.setTimeout(() => runner.kick(), 50);
        return job;
      } catch (e) {
        reportError('ai', e, 'The plan could not be carried out.');
        return null;
      }
    },
    [allowFor, plans, edits, host, loadModel, notify, refreshBooks, refreshJobs, reportError, runner],
  );

  // When a model becomes ready, continue any queued work.
  useEffect(() => {
    if (provider) runner.kick();
  }, [provider, runner]);

  const value: AiState = {
    hasEngine: !!host, settings, updateSettings, hardware, engines, models, scanning, refresh, model, provider, loadModel, unloadModel,
    measureSpeed, downloads, startDownload, addModelFile, removeModel, chooseEngineFolder, edits, runner, jobs, runnerState, refreshJobs,
    batch, startBatch, stopBatch, cloudKey, saveCloudKey, removeCloudKey, testCloud, allowFor,
    submissions, plans, startPlan, approvePlan, activePlan, reviewTab, setReviewTab,
    startJob, analyses, startAnalysis, activeAnalysis, canRunAi: model.state === 'ready' || (!cloudOn && !!host && !!settings.lastModel),
    suggestionsVersion, touchSuggestions: () => setSuggestionsVersion((v) => v + 1),
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      {consentAsk && (
        <Modal
          title="Send this book to a cloud AI?"
          size="md"
          dismissable={false}
          onClose={() => void answerConsent('cancel')}
          footer={
            <>
              <Button onClick={() => void answerConsent('lock')} data-testid="consent-lock">Never for this book</Button>
              <span className="grow" />
              <Button onClick={() => void answerConsent('cancel')} data-testid="consent-cancel">Cancel</Button>
              <Button variant="danger" onClick={() => void answerConsent('send')} data-testid="consent-send">Send to {consentAsk.host}</Button>
            </>
          }
        >
          <div className="consent" data-testid="cloud-consent">
            <p>
              You are in <strong>cloud mode</strong>. To do this, text from <strong>"{consentAsk.title}"</strong> will be sent over the internet to <strong>{consentAsk.host}</strong>, passage by passage.
            </p>
            <p>It leaves this computer. What happens to it there is governed by that provider's terms, not by this app. If the manuscript is confidential or belongs to an author who has not agreed to this, cancel and switch to the local model instead.</p>
            <p className="fine-print">You are asked once for each book and provider. "Never for this book" locks it, so it cannot be sent by mistake later.</p>
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
