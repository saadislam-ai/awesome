/**
 * Cover builder: design the cover once and lay it out for every format and
 * platform. The preview is drawn by the same code as the print file and shows
 * the trim, the folds of the spine, the safe zones and the barcode area. A
 * book without a printed format designs its ebook cover here: the front cover
 * alone, in the pixel size the store asks for.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, Box, CheckCircle2, CircleAlert, FileDown, FileText, FileUp, ImagePlus, Info, Loader2, Play, Tablet, Trash2 } from 'lucide-react';
import {
  COVER_KIND_LABEL, COVER_LAYOUTS, COVER_LAYOUT_INFO, FONT_CATALOG, barcodePlan, basename, checkOwnCover, chooseOwnCover, coverKindsFor, ebookPictureNote, exportCover, exportEbookCover,
  exportMockup, fillBackCover, frontPictureArea, imageInfo, isbnMistakeStopsCover, joinPath, judgeEbookPicture, largestFrontPicture, loadCoverDesign, ownCoverInUse, ownCoverKey, pixelText,
  pixelsFor, preflightCoverFile, previewCover, previewEbookCover, printPictureNote, printedPictureSize, readBackCoverSources, readingDirection, saveCoverDesign, sourceStamp, stampFor,
  type BackCoverSources, type BookFormat, type CoverDesign, type CoverExport, type CoverKind, type CoverPlan, type EbookCoverResult, type PictureVerdict, type PixelSize, type PlatformId,
  type PreflightReport, type PrintedSize,
} from '@borderless/core';
import { useStore } from '../state/store';
import { markPending, trackSave } from '../state/saving';
import { BookTitle } from '../App';
import { FailNotice, Field, Seg } from '../ui/kit';
import { describeFailure } from '../ui/errors';
import { FileImage } from '../ui/FileImage';
import { FileName, PathText } from '../ui/PathText';
import { IngramSpineFields } from '../ui/IngramSpine';
import { PreflightList, PreflightVerdict } from '../ui/PreflightList';
import { usePictureChooser } from '../ui/PdfPicture';
import { SaveSign } from '../ui/SaveSign';
import { saveBookNow } from '../ui/useBook';
import { saveBeforeClose } from '../editor/closeGuard';
import { coverTarget, formatChanged, insidePagesCheck, madePictureState, withInsidePages, type ShownFormat } from './coverResults';
import { coverRecord, useExportRun } from './exportRun';

function Colour(props: { label: string; value: string | null; fallback?: string; optional?: boolean; onChange: (v: string | null) => void }) {
  const value = props.value ?? props.fallback ?? '#000000';
  return (
    <Field label={props.label}>
      <div className="row" style={{ gap: 6 }}>
        <input type="color" value={value} onChange={(e) => props.onChange(e.target.value)} style={{ width: 34, height: 28, padding: 0, border: '1px solid var(--border-strong)', borderRadius: 6, background: 'none' }} aria-label={props.label} />
        <input className="input" value={props.value ?? ''} placeholder={props.optional ? 'as front' : ''} onChange={(e) => { const v = e.target.value.trim(); if (v === '' && props.optional) props.onChange(null); else if (/^#[0-9a-fA-F]{6}$/.test(v)) props.onChange(v); }} style={{ width: 96 }} aria-label={`${props.label}, colour code`} />
        {props.optional && props.value && <button className="btn ghost small" onClick={() => props.onChange(null)}>Reset</button>}
      </div>
    </Field>
  );
}

/** The size of a chosen picture and whether it is large enough, shown as soon as it is chosen. */
function PictureNote(props: { note: { verdict: PictureVerdict; text: string } | null }) {
  if (!props.note) return null;
  const { verdict, text } = props.note;
  return (
    <div className={`picture-note ${verdict}`} role="status">
      {verdict === 'enough' ? <CheckCircle2 size={13} color="var(--ok)" /> : verdict === 'low' ? <AlertTriangle size={13} color="var(--warn)" /> : <CircleAlert size={13} color="var(--fail)" />}
      <span className="selectable">{text}</span>
    </div>
  );
}

/** A notice above the preview, with a button that leads to where it is put right. */
function CoverNotice(props: { kind?: 'warn' | 'fail' | 'info'; icon?: ReactNode; children: ReactNode; action?: { label: string; run: () => void } }) {
  const kind = props.kind ?? 'info';
  return (
    <div className={`notice small${kind === 'info' ? '' : ` ${kind}`}`} role={kind === 'fail' ? 'alert' : undefined}>
      {props.icon ?? (kind === 'fail' ? <CircleAlert size={14} /> : kind === 'warn' ? <AlertTriangle size={14} color="var(--warn)" /> : <Info size={14} />)}
      <span className="grow selectable">{props.children}</span>
      {props.action && <button type="button" className="btn small" onClick={props.action.run}>{props.action.label}</button>}
    </div>
  );
}

/** Each text once, in order: the layout problems and the remarks of the drawing often say the same thing. */
const unique = (list: string[]): string[] => [...new Set(list.map((s) => s.trim()).filter(Boolean))];

/** A picture of the design and its size in pixels, read when it is chosen. */
type ArtSize = { path: string; px: PixelSize } | null;

export function CoverView() {
  const project = useStore((s) => s.project)!;
  const specs = useStore((s) => s.specs);
  // The author text of Settings, Publisher: used when the book has no About the Author page and no author text in its listing.
  const publisherBio = useStore((s) => s.publisher?.authorBio ?? '').trim();
  const host = useStore((s) => s.host);
  const buildContext = useStore((s) => s.buildContext);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const goTo = useStore((s) => s.goTo);
  const touch = useStore((s) => s.touch);
  const rememberForBook = useStore((s) => s.rememberForBook);
  const recallForBook = useStore((s) => s.recallForBook);
  useStore((s) => s.rev);
  const book = project.book;

  // A paperback or hardcover that goes to a platform has a printed cover. The ebook has the front cover alone.
  const printPlatformsOf = (f: BookFormat): PlatformId[] => (f.type === 'ebook' ? [] : f.platforms.filter((p) => specs?.platforms[p]?.print?.formats[f.type as 'paperback' | 'hardcover']));
  const printFormats = book.formats.filter((f) => printPlatformsOf(f).length > 0);
  const idlePrint = book.formats.filter((f) => f.type !== 'ebook' && f.enabled && printPlatformsOf(f).length === 0);
  const ebookFormat = book.formats.find((f) => f.type === 'ebook' && f.enabled) ?? book.formats.find((f) => f.type === 'ebook') ?? null;
  const choices = ebookFormat ? [...printFormats, ebookFormat] : printFormats;

  // The format, platform and cover kind last chosen for this book come back when the screen is opened again.
  const [formatChoice, setFormatChoice] = useState<string>(() => recallForBook<string>('coverFormat', ''));
  const format: BookFormat | null = choices.find((f) => f.id === formatChoice) ?? printFormats.find((f) => f.enabled) ?? printFormats[0] ?? ebookFormat;
  const ebookMode = !format || format.type === 'ebook';
  const chooseFormat = (id: string) => { setFormatChoice(id); rememberForBook('coverFormat', id); };

  const platforms = format && !ebookMode ? printPlatformsOf(format) : [];
  const [platformChoice, setPlatformChoice] = useState<PlatformId | null>(() => recallForBook<PlatformId | null>('coverPlatform', null));
  const platform: PlatformId | undefined = platformChoice && platforms.includes(platformChoice) ? platformChoice : platforms[0];
  const choosePlatform = (p: PlatformId) => { setPlatformChoice(p); rememberForBook('coverPlatform', p); };
  const kinds = format && !ebookMode && platform && specs?.platforms[platform] ? coverKindsFor(specs.platforms[platform]!, format) : [];
  const [kindChoice, setKindChoice] = useState<CoverKind | null>(() => recallForBook<CoverKind | null>('coverKind', null));
  const kind: CoverKind | undefined = kindChoice && kinds.includes(kindChoice) ? kindChoice : kinds[0];
  const chooseKind = (k: CoverKind) => { setKindChoice(k); rememberForBook('coverKind', k); };

  const ebookPlatformList = (ebookFormat?.platforms ?? []).filter((p) => specs?.platforms[p]?.ebook);
  const ebookPlatforms: PlatformId[] = ebookPlatformList.length ? ebookPlatformList : ['kdp'];
  const [ebookChoice, setEbookChoice] = useState<PlatformId | null>(() => recallForBook<PlatformId | null>('coverEbookPlatform', null));
  const ebookPlatform: PlatformId = ebookChoice && ebookPlatforms.includes(ebookChoice) ? ebookChoice : ebookPlatforms[0];
  const chooseEbookPlatform = (p: PlatformId) => { setEbookChoice(p); rememberForBook('coverEbookPlatform', p); };
  const ebookRules = specs?.platforms[ebookPlatform]?.ebook ?? null;
  const ebookSize: PixelSize | null = ebookRules ? { widthPx: ebookRules.cover.idealWidthPx, heightPx: ebookRules.cover.idealHeightPx } : null;
  const nameOf = (p: PlatformId): string => specs?.platforms[p]?.displayName ?? p;

  const [design, setDesign] = useState<CoverDesign | null>(null);
  const [loadFailure, setLoadFailure] = useState<{ text: string; details: string } | null>(null);
  const [loadRun, setLoadRun] = useState(0);
  const [sources, setSources] = useState<BackCoverSources | null>(null);
  // Which back cover texts were just taken from the book, for a note above the preview.
  const [filled, setFilled] = useState<{ blurb: boolean; bio: boolean } | null>(null);
  const [guides, setGuides] = useState(true);
  const [preview, setPreview] = useState<{ path: string; stamp: number } | null>(null);
  // The layout of the cover last drawn, with the format, platform and kind of cover it is for.
  const [drawn, setDrawn] = useState<{ plan: CoverPlan; target: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [isbnNote, setIsbnNote] = useState<{ text: string; mistyped: boolean } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [drawFailure, setDrawFailure] = useState<{ text: string; details: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [result, setResult] = useState<{ cover: CoverExport; preflight: PreflightReport } | null>(null);
  // The ebook covers made, with the size of the front picture they were made from.
  // Changes made on this screen to the design, the sizes or the cover PDF: a picture made at an earlier count is out of date.
  const [changes, setChanges] = useState(0);
  const [ebook, setEbook] = useState<{ list: (EbookCoverResult & { platform: PlatformId })[]; stamp: number; front: PixelSize | null; changes: number }>({ list: [], stamp: 0, front: null, changes: 0 });
  // The 3D picture, with the format, platform and kind of cover it shows.
  const [mockup, setMockup] = useState<{ path: string; stamp: number; changes: number; target: string } | null>(null);
  const targetKey = coverTarget(format?.id, platform, kind);
  // While another format, platform or kind of cover is drawn, the sizes, spine and page count of the last one are not shown.
  const plan = drawn && drawn.target === targetKey ? drawn.plan : null;
  // A 3D picture of another format, platform or kind of cover is not shown (it is still in the exports folder).
  const mockupState = mockup ? madePictureState(mockup, { changes, target: targetKey }) : 'hidden';
  const showMockup = Boolean(mockup && !ebookMode && mockupState !== 'hidden');
  const [art, setArt] = useState<{ front: ArtSize; wrap: ArtSize }>({ front: null, wrap: null });
  const [artRun, setArtRun] = useState(0);
  const request = useRef(0);
  const saveTimer = useRef<number | null>(null);
  // The design waiting in its short pause before it is written, and how to write it.
  const waiting = useRef<{ design: CoverDesign; save: (d: CoverDesign) => Promise<boolean> } | null>(null);
  // A change still in its pause is written at once when the screen is left or the window is closed.
  useEffect(() => {
    const now = (): Promise<boolean> => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
      const w = waiting.current;
      waiting.current = null;
      return w ? w.save(w.design) : Promise.resolve(true);
    };
    const unguard = saveBeforeClose(now);
    return () => {
      unguard();
      void now();
    };
  }, []);
  const pictures = usePictureChooser();
  // A finished cover PDF of the publisher's own for this format, platform and cover kind, used instead of the design.
  const ownRecord = format && !ebookMode && platform && kind ? (format.ownCovers?.[ownCoverKey(platform, kind)] ?? null) : null;
  const own = format && !ebookMode && platform && kind ? ownCoverInUse(format, platform, kind) : null;
  const [ownRev, setOwnRev] = useState(0);
  const [ownBusy, setOwnBusy] = useState(false);
  const [ownCheck, setOwnCheck] = useState<PreflightReport | null>(null);

  // The design, with an empty back cover text or author text filled from what the book already has.
  useEffect(() => {
    let alive = true;
    setLoadFailure(null);
    void (async () => {
      try {
        const loaded = await loadCoverDesign(project);
        const found = await readBackCoverSources(project).catch(() => null);
        if (!alive) return;
        const settingsBio = (useStore.getState().publisher?.authorBio ?? '').trim();
        const filled = found ? fillBackCover(loaded, { ...found, listingBio: found.listingBio || settingsBio }) : loaded;
        setSources(found);
        setDesign(filled);
        if (filled !== loaded) {
          setFilled({ blurb: filled.back.blurb !== loaded.back.blurb, bio: filled.back.bio !== loaded.back.bio });
          void trackSave('cover', saveCoverDesign(project, filled), { what: 'The back cover text taken from your book could not be saved with the cover design.' });
        }
      } catch (e) {
        if (alive) setLoadFailure(describeFailure('The cover design could not be read.', e));
      }
    })();
    return () => { alive = false; };
  }, [project, loadRun]);

  // The size of the chosen pictures, read again when a picture changes.
  const frontArt = design?.art.front ?? null;
  const wrapArt = design?.art.wrap ?? null;
  useEffect(() => {
    let alive = true;
    const read = async (rel: string | null): Promise<ArtSize> => {
      if (!rel) return null;
      try {
        const abs = /^([a-zA-Z]:)?[\\/]/.test(rel) ? rel : joinPath(project.dir, rel);
        const info = imageInfo(await host.readBinary(abs));
        return info.width > 0 && info.height > 0 ? { path: rel, px: { widthPx: info.width, heightPx: info.height } } : null;
      } catch {
        // A picture that cannot be read is reported by the preview and the checks.
        return null;
      }
    };
    void Promise.all([read(frontArt), read(wrapArt)]).then(([front, wrap]) => { if (alive) setArt({ front, wrap }); });
    return () => { alive = false; };
  }, [host, project, frontArt, wrapArt, artRun]);

  const draw = useCallback(async (d: CoverDesign) => {
    const id = ++request.current;
    if (ebookMode) {
      setBusy(true);
      try {
        saveBookNow();
        const res = await previewEbookCover(await buildContext(), { platform: ebookPlatform, design: d, guides, ppi: 110 });
        if (id !== request.current) return;
        setDrawn(null);
        setDrawFailure(null);
        setIsbnNote(null);
        setProblems(unique(res.warnings.filter((w) => w.severity === 'fail').map((w) => w.message)));
        setNotes(unique(res.warnings.filter((w) => w.severity === 'warn').map((w) => w.message)));
        setPreview(res.ok ? { path: res.pngPath, stamp: Date.now() } : null);
      } catch (e) {
        if (id === request.current) {
          setDrawFailure(describeFailure('The ebook cover could not be drawn.', e));
          setPreview(null);
        }
      } finally {
        if (id === request.current) setBusy(false);
      }
      return;
    }
    if (!format || !platform || !kind) return;
    setBusy(true);
    try {
      saveBookNow();
      // While the platform's spine width is not entered, the preview draws an estimated spine; no file is made from it.
      const res = await previewCover(await buildContext(), { formatId: format.id, platform, kind, guides, design: d, ppi: 110, estimateSpine: true });
      if (id !== request.current) return;
      setDrawn({ plan: res.plan, target: coverTarget(format.id, platform, kind) });
      setDrawFailure(null);
      // A missing or mistyped ISBN leaves the barcode box empty; it has its own notice with a button to the ISBN.
      const isbn = res.warnings.find((w) => w.code === 'barcode-isbn' || (w.code === 'barcode' && w.severity === 'fail')) ?? null;
      setIsbnNote(isbn ? { text: isbn.message, mistyped: isbn.code === 'barcode-isbn' } : null);
      // The missing spine width has its own panel and notice, so it is not repeated in red.
      setProblems(unique([...res.plan.problems, ...res.warnings.filter((w) => w.severity === 'fail' && w !== isbn).map((w) => w.message)]).filter((p) => p !== res.plan.spineMissing));
      // Why the publisher logo was left off the spine or the back cover, when it was.
      setNotes(unique(res.warnings.filter((w) => w.code === 'spine-logo' || w.code === 'back-logo').map((w) => w.message)));
      setPreview(res.ok ? { path: res.pngPath, stamp: Date.now() } : null);
    } catch (e) {
      if (id === request.current) {
        setDrawFailure(describeFailure('The cover could not be drawn.', e));
        setPreview(null);
      }
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, [buildContext, ebookMode, ebookPlatform, format, platform, kind, guides]);

  // Redraw when the target or the guides change, or when a cover PDF of the publisher's own is chosen or switched on or off.
  useEffect(() => {
    if (design) void draw(design);
    setResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format?.id, ebookMode, platform, kind, ebookPlatform, guides, design === null, ownRev]);

  // Redraw shortly after the spine width, the template size or the ISBN is changed on this screen or elsewhere.
  const bookKey = format && !ebookMode ? JSON.stringify([format.isbn, format.platformOptions.ingramspark ?? null, format.trim, format.paper, format.ink, format.binding]) : '';
  const drawnKey = useRef<ShownFormat>({ id: format?.id ?? '', key: bookKey });
  useEffect(() => {
    if (bookKey === drawnKey.current.key) return;
    const shown = { id: format?.id ?? '', key: bookKey };
    if (formatChanged(drawnKey.current, shown)) setChanges((n) => n + 1);
    drawnKey.current = shown;
    const t = window.setTimeout(() => { if (design) void draw(design); }, 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookKey]);
  useEffect(() => { if (ownRev) setChanges((n) => n + 1); }, [ownRev]);

  // Check the publisher's own cover PDF against what the platform needs for this format and page count.
  // It waits for the preview's layout, so the interior is never built twice at the same time for the page count.
  const planPages = plan && plan.geometry?.platform === platform && plan.kind === kind ? plan.pages : 0;
  useEffect(() => {
    // The result for another file or cover would mislead while the new check runs.
    setOwnCheck(null);
    if (!format || !platform || !kind || ebookMode || !ownCoverInUse(format, platform, kind) || !planPages) return;
    let alive = true;
    setOwnBusy(true);
    void (async () => {
      try {
        saveBookNow();
        const res = await checkOwnCover(await buildContext(), { formatId: format.id, platform, kind, pages: planPages });
        if (alive) setOwnCheck(res.report);
      } catch (e) {
        if (alive) toastError('Your cover PDF could not be checked.', e);
      } finally {
        if (alive) setOwnBusy(false);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format?.id, platform, kind, ownRev, planPages]);

  const chooseOwn = async (): Promise<void> => {
    if (!format || !platform || !kind) return;
    const file = await host.ui?.pickFile(`Choose the finished cover PDF for ${nameOf(platform)} (back cover, spine and front cover on one page)`, [{ name: 'PDF', extensions: ['pdf'] }]);
    if (!file) return;
    setOwnBusy(true);
    try {
      saveBookNow();
      const res = await chooseOwnCover(await buildContext(), { formatId: format.id, platform, kind }, file);
      if (!res.ok) {
        toastError('Your cover PDF could not be used.', res.problem ?? 'The PDF could not be read.');
        return;
      }
      touch();
      setOwnRev((n) => n + 1);
    } catch (e) {
      toastError('Your cover PDF could not be used.', e, { action: { label: 'Try again', run: chooseOwn } });
    } finally {
      setOwnBusy(false);
    }
  };
  /** One click between the cover made here and the publisher's own PDF; the PDF is kept when switching back. */
  const setOwnUse = (on: boolean) => {
    if (on && !ownRecord?.file) {
      void chooseOwn();
      return;
    }
    if (!ownRecord) return;
    ownRecord.use = on;
    touch();
    void trackSave('cover', project.saveBook(), { what: "The latest change to the book's settings could not be saved." });
    setOwnRev((n) => n + 1);
  };

  const saveDesign = (d: CoverDesign): Promise<boolean> =>
    trackSave('cover', saveCoverDesign(project, d), { what: 'The cover design could not be saved.', retry: () => void saveDesign(d) });

  const change = (fn: (d: CoverDesign) => void) => {
    if (!design) return;
    const next = structuredClone(design);
    fn(next);
    setDesign(next);
    setResult(null);
    setChanges((n) => n + 1);
    markPending('cover');
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    waiting.current = { design: next, save: saveDesign };
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      waiting.current = null;
      void saveDesign(next);
      void draw(next);
    }, 600);
  };

  /** Save a change still waiting, before a file is built from the design. */
  const flush = (): Promise<boolean> => {
    if (!design) return Promise.resolve(false);
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    waiting.current = null;
    return saveDesign(design);
  };

  const g = plan?.geometry ?? null;
  const minDpi = g?.minImageDpi ?? 300;
  // The area each picture is printed over, and the pixels it needs for it.
  const frontArea: PrintedSize | null = !ebookMode && g && design ? frontPictureArea(g, design) : null;
  const wrapArea: PrintedSize | null = !ebookMode && g ? printedPictureSize('wrap', g) : null;
  const ebookArea: PrintedSize | null = ebookSize ? { widthIn: ebookSize.widthPx / 300, heightIn: ebookSize.heightPx / 300 } : null;

  const pickArt = async (slot: 'front' | 'wrap') => {
    // A page of a PDF is drawn large enough for 300 dots per inch: on the largest front cover of the book, or on this cover for a wrap picture.
    // For an ebook cover alone, large enough for the store's pixel size.
    const printed = ebookMode
      ? ebookArea
      : slot === 'front'
        ? ((specs ? largestFrontPicture(specs, book) : null) ?? (g ? printedPictureSize('front', g) : null))
        : wrapArea;
    const rel = await pictures.choose({
      title: slot === 'front' ? 'Choose the front cover picture (PNG, JPEG or PDF)' : 'Choose the finished wrap picture (PNG, JPEG or PDF)',
      folder: 'cover/art', use: slot, printed, label: slot === 'front' ? 'the front cover picture' : 'the wrap picture',
    });
    if (!rel) return;
    change((d) => { d.art[slot] = rel; });
    setArtRun((n) => n + 1);
  };

  const openIsbn = () => { if (format) goTo({ view: 'book', tab: 'editions', field: `edition.${format.id}.isbn` }); };
  const focusSpine = () => { if (format) goTo({ view: 'cover', field: `edition.${format.id}.spineWidth` }); };
  const refuseSpine = () => {
    const name = platform ? nameOf(platform) : 'The platform';
    toast('warn', `The cover file is not made yet: ${name} gives the spine width in its cover template, and it is not entered. Type it under "${name} spine width" on the left.`, { action: { label: 'Enter the spine width', run: focusSpine } });
  };

  const build = async () => {
    if (!format || !platform || !kind || !design || ebookMode) return;
    // The file is refused while the spine width is missing or the ISBN is mistyped; the preview stays as it is.
    if (plan?.spineMissing) {
      refuseSpine();
      return;
    }
    const stop = own ? null : isbnMistakeStopsCover(format);
    if (stop) {
      toast('warn', stop, { sticky: true, action: { label: 'Correct the ISBN', run: openIsbn } });
      return;
    }
    setBuilding(true);
    try {
      if (!(await flush())) return;
      const ctx = await buildContext();
      const stamp = await sourceStamp(ctx.project).catch(() => null);
      const cover = await exportCover(ctx, { formatId: format.id, platform, kind });
      const checked = await preflightCoverFile(ctx, cover, { formatId: format.id, platform, kind });
      // A cover of a book the platform will not print is not ready to upload, however good the cover itself is.
      const inside = cover.ok ? insidePagesCheck(specs?.platforms[platform], format, cover.plan.pages) : null;
      const preflight = withInsidePages(checked, inside);
      // Export and Ready? show the file as built here, with the same checks as this screen, so all of them give the same verdict.
      void useExportRun.getState().keep(ctx.project, {
        ...coverRecord(ctx.project, cover, preflight), key: `cover:${format.id}:${platform}:${kind}`, builtAt: new Date().toISOString(), stamp: stamp ? stampFor('cover', stamp) : undefined,
      });
      setResult({ cover, preflight });
      const good = cover.ok && preflight.ready;
      const name = nameOf(platform);
      if (cover.own) {
        toast(good ? 'ok' : 'warn', good ? 'Your cover PDF is checked and copied into the exports folder.'
          : inside && checked.ready ? `Your cover PDF is copied into the exports folder, but ${name} will not print the inside pages yet. The list under the preview says why.`
          : cover.ok ? 'Your cover PDF was copied into the exports folder, but the checks found something to fix.' : 'Your cover PDF was not copied. The list under the preview says why.');
      } else {
        toast(good ? 'ok' : 'warn', good ? 'The cover file is ready.'
          : inside && checked.ready ? `The cover file is made, but ${name} will not print the inside pages yet. The list under the preview says why.`
          : cover.ok ? 'The cover was built, but the checks found something to fix.' : 'The cover file was not made. The list under the preview says why.');
      }
    } catch (e) {
      toastError('The cover file could not be built.', e, { action: { label: 'Try again', run: build } });
    } finally {
      setBuilding(false);
    }
  };

  const buildEbook = async () => {
    if (!design) return;
    const madeAt = changes;
    setBuilding(true);
    try {
      if (!(await flush())) return;
      const ctx = await buildContext();
      const list: (EbookCoverResult & { platform: PlatformId })[] = [];
      for (const p of ebookPlatforms) list.push(await exportEbookCover(ctx, { formatId: ebookFormat?.id, platform: p, design }));
      setEbook({ list, stamp: Date.now(), front: art.front && art.front.path === design.art.front ? art.front.px : null, changes: madeAt });
      const failed = list.find((r) => !r.ok);
      toast(failed ? 'warn' : 'ok', failed ? (failed.warnings[0]?.message ?? 'An ebook cover could not be made.') : list.length > 1 ? 'The ebook covers are in the exports folder.' : 'The ebook cover is in the exports folder.');
    } catch (e) {
      toastError('The ebook cover could not be made.', e, { action: { label: 'Try again', run: buildEbook } });
    } finally {
      setBuilding(false);
    }
  };

  const buildMockup = async () => {
    if (!format || !platform || !kind || !design) return;
    if (plan?.spineMissing) {
      refuseSpine();
      return;
    }
    const madeAt = changes;
    const target = targetKey;
    setBuilding(true);
    try {
      if (!(await flush())) return;
      const res = await exportMockup(await buildContext(), { formatId: format.id, platform, kind: kind === 'dust-jacket' ? 'dust-jacket' : kind });
      if (res.ok) {
        setMockup({ path: res.whitePath, stamp: Date.now(), changes: madeAt, target });
        toast('ok', 'The 3D pictures are in the exports folder (one see-through, one on white).');
      } else {
        toastError('The 3D picture could not be made.', res.warnings.find((w) => w.severity === 'fail')?.message ?? 'The cover could not be laid out.');
      }
    } catch (e) {
      toastError('The 3D picture could not be made.', e, { action: { label: 'Try again', run: buildMockup } });
    } finally {
      setBuilding(false);
    }
  };

  if (!design) {
    return (
      <>
        <div className="topbar"><BookTitle /><div className="grow" /><SaveSign /></div>
        <div className="page">
          {loadFailure
            ? <><FailNotice failure={loadFailure} small={false} /><button className="btn" style={{ marginTop: 10 }} onClick={() => setLoadRun((n) => n + 1)}>Try again</button></>
            : <div className="dim">Opening the cover design...</div>}
        </div>
      </>
    );
  }

  const fonts = FONT_CATALOG.map((f) => f.family);
  const jacket = kinds.includes('dust-jacket');
  const spec = platform ? specs?.platforms[platform] : null;
  const platformName = platform ? nameOf(platform) : '';
  // A book read from right to left has its front cover on the left of the spine (decided from the book's language).
  const rtl = (g?.direction ?? readingDirection(book.language)) === 'rtl';
  // Text boxes for the cover follow the language of what is typed in them, for a book read from right to left.
  const textDir = rtl ? 'auto' : undefined;
  // IngramSpark gives the spine width in a template for each book: its panel is on this screen and on Book, Formats.
  const printType = format && format.type !== 'ebook' ? format.type : null;
  const spineFromTemplate = Boolean(!ebookMode && printType && spec?.print?.formats[printType]?.spine.mode === 'template');
  const templateCautions = plan?.templateCautions ?? [];
  const cautions = (plan?.cautions ?? []).filter((c) => !templateCautions.includes(c));
  const showBarcodeBox = Boolean(!ebookMode && g && format && barcodePlan(design, g, format).mode !== 'none');
  const wrapHasText = Boolean(design.art.wrap && design.art.wrapHasText);
  const backEmpty = !ebookMode && !own && !wrapHasText && !design.back.blurb.trim();
  const ebookSizeText = ebookSize ? pixelText(ebookSize) : '';

  // What the pictures need, and what the chosen ones give.
  const frontNeed: PixelSize | null = ebookMode ? ebookSize : frontArea ? pixelsFor(frontArea, minDpi) : null;
  const frontNote = art.front && art.front.path === design.art.front
    ? (ebookMode ? (ebookSize ? ebookPictureNote(basename(art.front.path), art.front.px, ebookSize) : null) : frontArea ? printPictureNote(basename(art.front.path), art.front.px, frontArea, minDpi) : null)
    : null;
  const wrapNote = !ebookMode && art.wrap && art.wrap.path === design.art.wrap && wrapArea ? printPictureNote(basename(art.wrap.path), art.wrap.px, wrapArea, minDpi) : null;
  const frontHint = frontNeed
    ? `PNG, JPEG or PDF. ${ebookMode ? `For the ebook cover it needs at least ${pixelText(frontNeed)}.` : `For this cover it needs at least ${pixelText(frontNeed)}: 300 for each printed inch, including the part that runs off the edge.`} A page of a PDF is turned into a picture of that size.`
    : 'PNG, JPEG or PDF. At least 300 pixels for each printed inch, including the part that runs off the edge. A page of a PDF is turned into a picture of that size.';
  const wrapHint = `A complete cover from a designer: back, spine and front in one picture (PNG, JPEG or PDF), made for this exact size${wrapArea ? `, at least ${pixelText(pixelsFor(wrapArea, minDpi))}` : ''}. For a PDF that is the whole printed cover, use My own cover PDF above instead.`;

  // Where the back cover texts came from, when they were taken from the book.
  const blurbNote = design.back.blurbFrom === 'listing' && design.back.blurb.trim()
    ? 'Taken from the description on Publish, Listing. Change it here to use other words on the cover; the description stays as it is.'
    : null;
  const offerListing = Boolean(sources?.description && design.back.blurbFrom !== 'listing' && design.back.blurb.trim() !== sources.description);
  const bioSource = sources?.aboutPage ? { text: sources.aboutPage, from: 'about-page' as const, label: 'Use the About the Author page' }
    : sources?.listingBio ? { text: sources.listingBio, from: 'listing' as const, label: 'Use the author text of the listing' }
      : publisherBio ? { text: publisherBio, from: 'listing' as const, label: 'Use the author text of Settings' } : null;
  // The text came from Settings, Publisher (straight, or through a listing that took it from there).
  const bioFromSettings = design.back.bioFrom === 'listing' && Boolean(publisherBio) && design.back.bio.trim() === publisherBio && (!sources?.listingBio || sources.listingBio === publisherBio);
  const bioNote = design.back.bio.trim()
    ? design.back.bioFrom === 'about-page' ? 'Taken from your About the Author page. Change it here to use other words on the cover; the page stays as it is.'
      : bioFromSettings ? 'Taken from Settings, Publisher, About the author. Change it here to use other words on this cover.'
        : design.back.bioFrom === 'listing' ? 'Taken from "About the author" on Publish, Listing. Change it here to use other words on the cover.' : null
    : null;
  const offerBio = Boolean(bioSource && design.back.bioFrom !== bioSource.from && design.back.bio.trim() !== bioSource.text);
  const useListingText = () => { if (sources?.description) change((d) => { d.back.blurb = sources.description; d.back.blurbFrom = 'listing'; }); };
  const openListing = () => goTo({ view: 'publish', tab: 'listing', field: 'listing.description' });
  const focusBackText = () => goTo({ view: 'cover', field: 'cover.backText' });

  // The texts taken from the book when the screen was opened, while they are still as taken.
  const blurbTaken = Boolean(filled?.blurb && design.back.blurbFrom === 'listing');
  const bioTaken = Boolean(filled?.bio && (design.back.bioFrom === 'about-page' || design.back.bioFrom === 'listing'));
  const bioPlace = design.back.bioFrom === 'about-page' ? 'your About the Author page' : bioFromSettings ? 'Settings, Publisher' : 'the author text on Publish, Listing';
  const filledText = blurbTaken && bioTaken
    ? `The back cover text was taken from the description on Publish, Listing, and "About the author" from ${bioPlace}. Change them on the left, under Back cover and spine, to use other words on the cover.`
    : blurbTaken ? 'The back cover text was taken from the description on Publish, Listing. Change it on the left, under Back cover and spine, to use other words on the cover.'
      : bioTaken ? `"About the author" was taken from ${bioPlace}. Change it on the left, under Back cover and spine, to use other words on the cover.` : null;

  const ebookIntro = !ebookMode ? null
    : printFormats.length > 0
      ? `The ebook cover is the front cover alone, in the size ${nameOf(ebookPlatform)} asks for (${ebookSizeText}). It is made from the same design as the printed cover.`
      : idlePrint.length > 0
        ? `${idlePrint.map((f) => `The ${(f.label || f.type).toLowerCase()}`).join(' and ')} ${idlePrint.length > 1 ? 'have' : 'has'} no platform ticked, so only the ebook cover is shown here. To print ${idlePrint.length > 1 ? 'them' : 'it'}, tick Amazon KDP or IngramSpark on the Book screen, under Formats.`
        : `This book has no printed format, so only the front cover is needed. It is made in the size ${nameOf(ebookPlatform)} asks for: ${ebookSizeText}.`;

  return (
    <>
      <div className="topbar">
        <BookTitle />
        <div className="grow" />
        {choices.length > 1 && format && (
          <select className="select" style={{ width: 'auto' }} value={format.id} onChange={(e) => chooseFormat(e.target.value)} aria-label="Format">
            {choices.map((f) => <option key={f.id} value={f.id}>{f.type === 'ebook' ? `${f.label || 'Ebook'} (front cover only)` : `${f.label || f.type} (${f.trim.replace('x', ' x ')} in)`}</option>)}
          </select>
        )}
        {!ebookMode && platforms.length > 0 && platform && (
          <Seg label="Platform" value={platform} onChange={choosePlatform} options={platforms.map((p) => ({ value: p, label: nameOf(p) }))} />
        )}
        {!ebookMode && kinds.length > 1 && kind && <Seg label="Kind of cover" value={kind} onChange={chooseKind} options={kinds.map((k) => ({ value: k, label: COVER_KIND_LABEL[k] }))} />}
        {ebookMode && ebookPlatforms.length > 1 && <Seg label="Shop" value={ebookPlatform} onChange={chooseEbookPlatform} options={ebookPlatforms.map((p) => ({ value: p, label: nameOf(p) }))} />}
        {!ebookMode && <button className="btn" disabled={building || !platform} title="A picture of the printed book at an angle, for websites and social posts" onClick={() => void buildMockup()}><Box size={14} /> 3D picture</button>}
        {!ebookMode && <button className="btn" disabled={building} onClick={() => void buildEbook()}><Tablet size={14} /> Ebook cover</button>}
        {ebookMode
          ? <button className="btn primary" disabled={building} onClick={() => void buildEbook()}>{building ? <Loader2 size={14} className="spin" /> : <Play size={14} />} Build ebook cover</button>
          : <button className="btn primary" disabled={building || !platform} title={own ? 'Check your cover PDF and copy it into the exports folder, with a report' : undefined} onClick={() => void build()}>{building ? <Loader2 size={14} className="spin" /> : <Play size={14} />} {own ? 'Check and copy cover file' : 'Build cover file'}</button>}
        <SaveSign />
      </div>
      {pictures.dialog}
      <div className="design">
        <div className="design-controls">
          {!ebookMode && platform && kind && (
            <details className="group" open>
              <summary>Cover file</summary>
              <div className="group-body">
                <Seg label="Cover file" value={own ? 'own' : 'made'} onChange={(v) => setOwnUse(v === 'own')} options={[
                  { value: 'made', label: 'Made here', title: 'The cover file is built from the design below' },
                  { value: 'own', label: 'My own cover PDF', title: 'A finished cover from a designer: back cover, spine and front cover on one page' },
                ]} />
                {own ? (
                  <div style={{ marginTop: 10 }}>
                    <div className="row wrap">
                      <FileText size={14} /><b className="selectable"><FileName name={own.name || basename(own.file)} /></b>
                      <span className="small dim">{own.widthIn} x {own.heightIn} in, {own.pages === 1 ? '1 page' : `${own.pages} pages`}</span>
                      <div className="grow" />
                      <button className="btn small" disabled={ownBusy} onClick={() => void chooseOwn()}><FileUp size={13} /> Choose another file</button>
                    </div>
                    {g && <div className="small dim" style={{ marginTop: 6 }}>{`${platformName} needs ${g.widthIn} x ${g.heightIn} in for ${g.pages} pages, with a spine of ${g.spineWidthIn} in (${g.spineBasis}).`}</div>}
                    <div style={{ marginTop: 8 }}>
                      {(ownBusy || busy) && !ownCheck && <div className="small dim"><Loader2 size={13} className="spin" /> Checking the PDF...</div>}
                      {ownCheck && (
                        <>
                          <div className="row wrap">{ownBusy ? <Loader2 size={13} className="spin" /> : <PreflightVerdict report={ownCheck} />}</div>
                          <PreflightList report={ownCheck} />
                        </>
                      )}
                    </div>
                    <div className="notice small" style={{ marginTop: 8 }}><Info size={14} style={{ flexShrink: 0 }} /><span>The cover file for {platformName} is your PDF exactly as it is: the design below is not used for it. The ebook cover is still made from the design below, and the 3D picture shows your PDF.</span></div>
                  </div>
                ) : (
                  <div className="small dim" style={{ marginTop: 8 }}>
                    {ownRecord?.file
                      ? <>Your PDF &quot;<FileName name={ownRecord.name || basename(ownRecord.file)} />&quot; is kept in the book folder. Click &quot;My own cover PDF&quot; to use it again.</>
                      : 'Built from the design below. If a designer made the whole cover for you, click "My own cover PDF" and choose their file.'}
                  </div>
                )}
              </div>
            </details>
          )}

          {spineFromTemplate && format && (
            <details className="group" open>
              <summary>{platformName} spine width <span className={`small${plan?.spineMissing ? '' : ' dim'}`} style={plan?.spineMissing ? { color: 'var(--warn)' } : undefined}>{plan?.spineMissing ? '(not entered yet)' : g ? `(${g.spineWidthIn} in)` : ''}</span></summary>
              <div className="group-body">
                <IngramSpineFields format={format} heading={false} pages={plan && plan.pages > 0 ? { pages: plan.pages, from: `the interior for ${platformName} as last built` } : null} />
                {plan?.sheetNote && <div className="small dim" style={{ marginTop: 6 }}>{plan.sheetNote}</div>}
              </div>
            </details>
          )}

          <details className="group" open={!own}>
            <summary>{own ? 'Layout and colours (for the ebook cover)' : 'Layout and colours'}</summary>
            <div className="group-body">
              <div className="templates" data-field="cover.layout" role="group" aria-label="Layout">
                {COVER_LAYOUTS.map((l) => (
                  <button key={l} className={`template${design.layout === l ? ' on' : ''}`} aria-pressed={design.layout === l} onClick={() => change((d) => { d.layout = l; })}>
                    <b>{COVER_LAYOUT_INFO[l].label}</b><span>{(rtl && COVER_LAYOUT_INFO[l].hintRightToLeft) || COVER_LAYOUT_INFO[l].hint}</span>
                  </button>
                ))}
              </div>
              <div className="grid2" style={{ marginTop: 10 }} data-field="cover.colours">
                <Colour label="Background" value={design.colors.background} onChange={(v) => v && change((d) => { d.colors.background = v; })} />
                <Colour label="Text" value={design.colors.text} onChange={(v) => v && change((d) => { d.colors.text = v; })} />
                <Colour label="Accent (rules, small headings)" value={design.colors.accent} onChange={(v) => v && change((d) => { d.colors.accent = v; })} />
                {design.layout === 'band' && <Colour label="Band behind the title" optional value={design.colors.band} fallback={design.colors.background} onChange={(v) => change((d) => { d.colors.band = v; })} />}
                {!ebookMode && <Colour label="Back cover and spine" optional value={design.colors.backBackground} fallback={design.colors.background} onChange={(v) => change((d) => { d.colors.backBackground = v; })} />}
                {!ebookMode && <Colour label="Back cover text" optional value={design.colors.backText} fallback={design.colors.text} onChange={(v) => change((d) => { d.colors.backText = v; })} />}
              </div>
              <div className="grid2" style={{ marginTop: 10 }}>
                <Field label="Title typeface"><select className="select" value={design.fonts.title} onChange={(e) => change((d) => { d.fonts.title = e.target.value; })}>{fonts.map((f) => <option key={f}>{f}</option>)}</select></Field>
                <Field label="Text typeface"><select className="select" value={design.fonts.body} onChange={(e) => change((d) => { d.fonts.body = e.target.value; })}>{fonts.map((f) => <option key={f}>{f}</option>)}</select></Field>
                <Field label="Title letters"><select className="select" value={design.fonts.titleCase} onChange={(e) => change((d) => { d.fonts.titleCase = e.target.value as CoverDesign['fonts']['titleCase']; })}><option value="as-typed">As typed</option><option value="upper">Capitals</option><option value="small-caps">Small capitals</option></select></Field>
                <Field label="Title weight"><select className="select" value={design.fonts.titleWeight} onChange={(e) => change((d) => { d.fonts.titleWeight = e.target.value as CoverDesign['fonts']['titleWeight']; })}><option value="regular">Regular</option><option value="bold">Bold</option></select></Field>
              </div>
            </div>
          </details>

          <details className="group" open={!own}>
            <summary>Pictures</summary>
            <div className="group-body">
              <Field label="Front cover picture" name="cover.frontPicture" hint={frontHint}>
                <div className="row">
                  <button className="btn small" disabled={pictures.busy} onClick={() => void pickArt('front')}><ImagePlus size={13} /> Choose a picture</button>
                  {design.art.front && <><span className="small dim selectable">{basename(design.art.front)}</span><button className="btn ghost icon small" title="Remove the picture" aria-label="Remove the front cover picture" onClick={() => change((d) => { d.art.front = null; })}><Trash2 size={13} /></button></>}
                </div>
              </Field>
              <PictureNote note={frontNote} />
              {design.art.front && design.layout === 'classic' && (
                <div style={{ marginTop: 8 }}>
                  <Seg label="Where the picture goes" value={design.art.frontMode} onChange={(v) => change((d) => { d.art.frontMode = v; })} options={[{ value: 'full', label: 'Behind the whole front' }, { value: 'top', label: 'Upper part only' }]} />
                </div>
              )}
              {!ebookMode && (
                <>
                  <div style={{ height: 10 }} />
                  <Field label="Finished wrap picture" hint={wrapHint}>
                    <div className="row">
                      <button className="btn small" disabled={pictures.busy} onClick={() => void pickArt('wrap')}><ImagePlus size={13} /> Choose a picture</button>
                      {design.art.wrap && <><span className="small dim selectable">{basename(design.art.wrap)}</span><button className="btn ghost icon small" title="Remove the picture" aria-label="Remove the wrap picture" onClick={() => change((d) => { d.art.wrap = null; })}><Trash2 size={13} /></button></>}
                    </div>
                  </Field>
                  <PictureNote note={wrapNote} />
                  {design.art.wrap && (
                    <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={design.art.wrapHasText} onChange={(e) => change((d) => { d.art.wrapHasText = e.target.checked; })} /> The picture already contains all the text (only the barcode is added)</label>
                  )}
                </>
              )}
            </div>
          </details>

          <details className="group" open={ebookMode}>
            <summary>Front cover text</summary>
            <div className="group-body">
              <Field label="Title" name="cover.title" hint="Empty: the title of the book."><input className="input" dir={textDir} value={design.front.title} placeholder={book.title} onChange={(e) => change((d) => { d.front.title = e.target.value; })} /></Field>
              <Field label="Subtitle"><input className="input" dir={textDir} value={design.front.subtitle} placeholder={book.subtitle} onChange={(e) => change((d) => { d.front.subtitle = e.target.value; })} /></Field>
              <Field label="Author"><input className="input" dir={textDir} value={design.front.author} placeholder="As in the book details" onChange={(e) => change((d) => { d.front.author = e.target.value; })} /></Field>
              <Field label="Line at the top" hint='For example "A novel" or a short quote.'><input className="input" dir={textDir} value={design.front.tagline} onChange={(e) => change((d) => { d.front.tagline = e.target.value; })} /></Field>
              <label className="check"><input type="checkbox" checked={design.front.showSubtitle} onChange={(e) => change((d) => { d.front.showSubtitle = e.target.checked; })} /> Show the subtitle</label>
            </div>
          </details>

          {!ebookMode && (
            <details className="group" open={!own}>
              <summary>Back cover and spine</summary>
              <div className="group-body">
                <Field label="Headline"><input className="input" dir={textDir} value={design.back.headline} onChange={(e) => change((d) => { d.back.headline = e.target.value; })} /></Field>
                <Field label="Back cover text" name="cover.backText" hint={blurbNote ?? 'A blank line starts a new paragraph. *Italic* and **bold** work.'}>
                  <textarea className="textarea" rows={8} dir={textDir} value={design.back.blurb} onChange={(e) => { const v = e.target.value; change((d) => { d.back.blurb = v; d.back.blurbFrom = v.trim() ? 'typed' : 'none'; }); }} />
                </Field>
                {(offerListing || blurbNote) && (
                  <div className="row wrap" style={{ marginTop: -4, marginBottom: 8 }}>
                    {offerListing && <button className="btn small" onClick={useListingText}>Use the listing description</button>}
                    <button className="btn ghost small" onClick={openListing}>Open Listing</button>
                  </div>
                )}
                <Field label="About the author" name="cover.bio" hint={bioNote ?? undefined}>
                  <textarea className="textarea" rows={3} dir={textDir} value={design.back.bio} onChange={(e) => { const v = e.target.value; change((d) => { d.back.bio = v; d.back.bioFrom = v.trim() ? 'typed' : 'none'; }); }} />
                </Field>
                {offerBio && bioSource && (
                  <div className="row wrap" style={{ marginTop: -4, marginBottom: 8 }}>
                    <button className="btn small" onClick={() => change((d) => { d.back.bio = bioSource.text; d.back.bioFrom = bioSource.from; })}>{bioSource.label}</button>
                  </div>
                )}
                <div className="checks">
                  <label className="check"><input type="checkbox" checked={design.back.align === 'justify'} onChange={(e) => change((d) => { d.back.align = e.target.checked ? 'justify' : 'left'; })} /> Justify the back cover text</label>
                  <label className="check"><input type="checkbox" checked={design.back.showImprint} onChange={(e) => change((d) => { d.back.showImprint = e.target.checked; })} /> Imprint name on the back</label>
                  <label className="check"><input type="checkbox" checked={design.back.showWebsite} onChange={(e) => change((d) => { d.back.showWebsite = e.target.checked; })} /> Website on the back</label>
                  <label className="check"><input type="checkbox" checked={design.back.showLogo} onChange={(e) => change((d) => { d.back.showLogo = e.target.checked; })} /> Publisher logo on the back cover</label>
                  <label className="check"><input type="checkbox" checked={design.spine.showAuthor} onChange={(e) => change((d) => { d.spine.showAuthor = e.target.checked; })} /> Author on the spine</label>
                  <label className="check"><input type="checkbox" checked={design.spine.showTitle} onChange={(e) => change((d) => { d.spine.showTitle = e.target.checked; })} /> Title on the spine</label>
                  <label className="check"><input type="checkbox" checked={design.spine.showImprint} onChange={(e) => change((d) => { d.spine.showImprint = e.target.checked; })} /> Imprint on the spine</label>
                  <label className="check"><input type="checkbox" checked={design.spine.showLogo} onChange={(e) => change((d) => { d.spine.showLogo = e.target.checked; })} /> Publisher logo on the spine</label>
                </div>
                {rtl && (
                  <Field label="Spine text" hint="Top to bottom is the usual way: the line starts at the head of the spine, and the letters stand upright when the book lies with its front cover up. Neither KDP nor IngramSpark has a rule.">
                    <Seg value={design.spine.rightToLeftText} onChange={(v) => change((d) => { d.spine.rightToLeftText = v; })}
                      options={[{ value: 'top-down', label: 'Top to bottom' }, { value: 'bottom-up', label: 'Bottom to top' }]} />
                  </Field>
                )}
              </div>
            </details>
          )}

          {!ebookMode && jacket && (
            <details className="group">
              <summary>Dust jacket flaps</summary>
              <div className="group-body">
                <Field label="Front flap" hint="Usually the description of the book."><textarea className="textarea" rows={5} dir={textDir} value={design.flaps.front} onChange={(e) => change((d) => { d.flaps.front = e.target.value; })} /></Field>
                <Field label="Back flap" hint="Usually about the author."><textarea className="textarea" rows={4} dir={textDir} value={design.flaps.back} onChange={(e) => change((d) => { d.flaps.back = e.target.value; })} /></Field>
              </div>
            </details>
          )}

          {!ebookMode && (
            <details className="group">
              <summary>Barcode</summary>
              <div className="group-body" data-field="cover.barcode">
                <Seg label="Barcode" value={design.barcode.mode} onChange={(v) => change((d) => { d.barcode.mode = v; })} options={[
                  { value: 'own', label: 'Draw the barcode', title: 'The ISBN barcode is drawn on the back cover in pure black' },
                  { value: 'platform', label: 'Leave it to the platform', title: 'KDP prints its own barcode in the reserved area. Where a barcode is required (IngramSpark) it is still drawn.' },
                  { value: 'none', label: 'None' },
                ]} />
                {design.barcode.mode !== 'none' && (
                  <div className="grid2" style={{ marginTop: 10 }}>
                    <Field label="Price in the barcode">
                      <select className="select" value={design.barcode.addon} onChange={(e) => change((d) => { d.barcode.addon = e.target.value as CoverDesign['barcode']['addon']; })}>
                        <option value="no-price">No price (90000)</option><option value="price">A printed price</option><option value="none">No add-on at all</option>
                      </select>
                    </Field>
                    {design.barcode.addon === 'price' && (
                      <Field label="Price" hint="Only US and Canadian dollars have a code. An Australian dollar price cannot be put in a barcode.">
                        <div className="row">
                          <select className="select" style={{ width: 90 }} value={design.barcode.currency} onChange={(e) => change((d) => { d.barcode.currency = e.target.value as 'USD' | 'CAD'; })} aria-label="Currency"><option>USD</option><option>CAD</option></select>
                          <input className="input" type="number" min={0} step={0.01} value={design.barcode.price ?? ''} onChange={(e) => change((d) => { d.barcode.price = e.target.value ? Number(e.target.value) : null; })} aria-label="Price" />
                        </div>
                      </Field>
                    )}
                  </div>
                )}
                {spec && g && <div className="small dim" style={{ marginTop: 8 }}>{g.barcodeRequired ? `${spec.displayName} needs a barcode in the file.` : g.platformAddsBarcode ? `${spec.displayName} prints its own barcode when the file has none. If the file has one, tick "the cover has a barcode" when you upload.` : ''}</div>}
              </div>
            </details>
          )}
        </div>

        <div className="design-preview">
          <div className="preview cover-preview">
            <div className="preview-bar">
              <span className="small dim">
                {ebookMode ? `Ebook cover for ${nameOf(ebookPlatform)}: ${ebookSizeText}`
                  : !g ? (busy ? 'Laying out the cover...' : 'The cover cannot be laid out yet')
                    : own ? `Your PDF: ${own.widthIn} x ${own.heightIn} in. Needed: ${g.widthIn} x ${g.heightIn} in, spine ${g.spineWidthIn} in (${g.spineBasis})`
                      : `${g.widthIn} x ${g.heightIn} in, spine ${g.spineWidthIn} in (${g.spineBasis})`}
              </span>
              <div className="grow" />
              {busy && <Loader2 size={15} className="spin" aria-label="Drawing the preview" />}
              <label className="check small"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} /> Guides</label>
            </div>
            <div className="cover-notes">
              {drawFailure && <FailNotice failure={drawFailure} />}
              {problems.map((p, i) => <CoverNotice key={`p${i}`} kind="fail">{p}</CoverNotice>)}
              {isbnNote && <CoverNotice kind="warn" action={{ label: isbnNote.mistyped ? 'Correct the ISBN' : 'Add the ISBN', run: openIsbn }}>{isbnNote.text}</CoverNotice>}
              {plan?.spineMissing && g && (
                <CoverNotice kind="warn" action={{ label: 'Enter the spine width', run: focusSpine }}>
                  {`The spine is drawn ${g.spineWidthIn} in wide for now, an estimate from the page count. ${platformName} gives the exact width in its cover template: type it under "${platformName} spine width" on the left. The cover file is made once it is there.`}
                </CoverNotice>
              )}
              {ebookIntro && (
                <CoverNotice action={idlePrint.length > 0 && printFormats.length === 0 ? { label: 'Open Formats', run: () => goTo({ view: 'book', tab: 'editions', field: `edition.${idlePrint[0].id}.platforms` }) } : undefined}>{ebookIntro}</CoverNotice>
              )}
              {!ebookMode && !own && filledText && (
                <CoverNotice action={{ label: 'Show the texts', run: focusBackText }}>{filledText}</CoverNotice>
              )}
              {backEmpty && (
                <CoverNotice action={sources?.description ? { label: 'Use the listing description', run: useListingText } : { label: 'Type the back cover text', run: focusBackText }}>
                  {sources?.description
                    ? 'The back cover has no text. The description from Publish, Listing can be used, or type other words under "Back cover text" on the left.'
                    : 'The back cover has no text yet. Type it under "Back cover text" on the left, or write the description on Publish, Listing: it is used here while that box is empty.'}
                </CoverNotice>
              )}
              {!ebookMode && g?.direction === 'rtl' && <CoverNotice icon={<ArrowLeftRight size={14} />}>This book is read from right to left, so the front cover is on the left of the spine and the back cover on the right.</CoverNotice>}
              {!ebookMode && cautions.map((c, i) => <CoverNotice key={`c${i}`}>{c}</CoverNotice>)}
              {notes.map((n, i) => <CoverNotice key={`n${i}`}>{n}</CoverNotice>)}
            </div>
            <div className={`cover-stage${busy ? ' stale' : ''}`}>
              {preview
                ? <FileImage path={preview.path} version={preview.stamp} alt={ebookMode ? 'Ebook cover preview' : 'Cover preview'} className="cover-img" />
                : !busy && <div className="small dim cover-empty">{problems.length || drawFailure ? 'Nothing to show until the problem above is put right.' : 'The preview appears here.'}</div>}
            </div>
            {!ebookMode && own && g && <div className="preview-foot small dim">Your PDF is shown on grey, under the guides of the cover {platformName} needs. When the PDF is not the right size, the two are centred on each other: grey at the edges means the PDF is too small, guides inside the edges of the PDF mean it is too big.</div>}
            {guides && !ebookMode && g && (
              <div className="preview-foot small dim">
                <span className="legend"><i aria-hidden="true" style={{ borderTop: '3px solid #dc283c' }} />Red line</span>: trim or outer fold; everything outside it is {g.kind === 'case-laminate' ? 'wrapped around the board' : 'cut off'}.{' '}
                <span className="legend"><i aria-hidden="true" style={{ borderTop: '3px dashed #00965a' }} />Green dashes</span>: keep text inside. <span className="legend"><i aria-hidden="true" style={{ borderTop: '3px solid #0078dc' }} />Blue lines</span>: folds of the spine.{' '}
                {g.hinges.length > 0 && <><span className="legend"><i aria-hidden="true" style={{ borderTop: '3px solid #c87800' }} />Orange strips</span>: hinges, where the cover bends. </>}
                {showBarcodeBox && <><span className="legend"><i aria-hidden="true" style={{ borderTop: '3px solid #f07800' }} />Orange box</span> on the back: where the barcode goes. </>}
                {!g.spineTextAllowed && g.spineTextReason ? `No spine text: ${g.spineTextReason}` : ''}
              </div>
            )}
            {guides && ebookMode && preview && (
              <div className="preview-foot small dim"><span className="legend"><i aria-hidden="true" style={{ borderTop: '3px dashed #00965a' }} />Green dashes</span>: keep the title and the author&apos;s name inside, away from the edges. The guides are not in the ebook cover file.</div>
            )}
            {(result || showMockup || ebook.list.length > 0) && (
              <div className="cover-results" aria-label="Files made">
                {result && !ebookMode && (
                  <div className="cover-result">
                    <div className="row wrap">
                      <PreflightVerdict report={result.preflight} />
                      {result.cover.pdfStandard && <span className="badge">{result.cover.pdfStandard}</span>}
                      <div className="grow" />
                      {result.cover.pdfPath && (
                        <>
                          <button className="btn small" onClick={() => void host.ui?.openPath(result.cover.pdfPath)}><FileDown size={13} /> Open</button>
                          <button className="btn small" onClick={() => void host.ui?.revealPath(result.cover.pdfPath)}>Show in folder</button>
                        </>
                      )}
                    </div>
                    {result.cover.pdfPath && <div className="small faint selectable" style={{ marginTop: 4 }}><PathText path={result.cover.pdfPath} /></div>}
                    <PreflightList report={result.preflight} />
                  </div>
                )}
                {showMockup && mockup && (
                  <div className="cover-result">
                    <div className="row"><b>3D picture</b><div className="grow" /><button className="btn small" onClick={() => void host.ui?.revealPath(mockup.path)}>Show in folder</button></div>
                    {mockupState === 'before' && <BuiltBefore again="Make it again" busy={building} onAgain={() => void buildMockup()} />}
                    <FileImage path={mockup.path} version={mockup.stamp} alt="The book at an angle" className="cover-mockup" />
                  </div>
                )}
                {ebook.list.length > 0 && (
                  <div className="cover-result">
                    <b>{ebook.list.length > 1 ? 'Ebook covers' : 'Ebook cover'}</b>
                    {madePictureState({ changes: ebook.changes, target: '' }, { changes, target: '' }) === 'before' && <BuiltBefore again={ebook.list.length > 1 ? 'Make them again' : 'Make it again'} busy={building} onAgain={() => void buildEbook()} />}
                    <div className="ebook-covers">
                      {ebook.list.map((e) => {
                        const small = e.ok && ebook.front ? judgeEbookPicture(ebook.front, { widthPx: e.widthPx, heightPx: e.heightPx }) : null;
                        return (
                          <div key={e.platform} className="ebook-cover-card">
                            {e.ok && <FileImage path={e.jpgPath} version={ebook.stamp} alt={`Ebook cover for ${nameOf(e.platform)}`} className="ebook-thumb" />}
                            <div className="small">
                              {e.ok ? <span className="badge ok">{nameOf(e.platform)}</span> : <span className="badge fail"><AlertTriangle size={12} /> {nameOf(e.platform)}</span>}
                              <div className="dim" style={{ marginTop: 4 }}>{e.ok ? `${pixelText({ widthPx: e.widthPx, heightPx: e.heightPx })}, ${Math.round(e.sizeBytes / 1024)} KB` : e.warnings[0]?.message}</div>
                              {small && small.verdict !== 'enough' && <PictureNote note={{ verdict: small.verdict, text: `The front picture is too small for this size, so it looks ${small.verdict === 'poor' ? 'blurred' : 'slightly soft'}.` }} />}
                              {e.ok && <button className="btn small" style={{ marginTop: 6 }} onClick={() => void host.ui?.revealPath(e.jpgPath)}>Show in folder</button>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** A picture made before the last change on this screen, marked the way Export marks a file built before a change. */
function BuiltBefore(props: { again: string; busy: boolean; onAgain: () => void }) {
  return (
    <div className="row wrap small built-before">
      <span className="export-stale"><AlertTriangle size={13} /> Built before your last change.</span>
      <button type="button" className="btn small" disabled={props.busy} onClick={props.onAgain}>{props.again}</button>
    </div>
  );
}
