/**
 * Formats (the tab id is still 'editions'): one entry for each format the book is published in (ebook,
 * paperback, hardcover, large print). Each has its own ISBN, size, paper and
 * the platforms it goes to. The choices on offer come from the platform rules
 * (Settings, Platform rules).
 */
import { useEffect, useMemo, useState } from 'react';
import { BookCopy, CheckCircle2, CircleAlert, FileText, FileUp, Loader2, Plus, Tablet, Trash2 } from 'lucide-react';
import {
  PLATFORM_IDS, checkOwnInterior, chooseOwnInterior, languageProblem, ownInteriorInUse, trimAvailability, validateIsbn,
  type Book, type BookFormat, type PlatformId, type PreflightReport, type SpecSet,
} from '@borderless/core';
import { useStore } from '../../state/store';
import { saveBookNow, useBookEditor } from '../../ui/useBook';
import { Field, Seg } from '../../ui/kit';
import { PreflightList, PreflightVerdict } from '../../ui/PreflightList';
import { IngramSpineFields } from '../../ui/IngramSpine';
import { ISBN_EXPLAINED } from '../publish/isbnText';
import { FileName } from '../../ui/PathText';

interface TrimOption {
  id: string;
  widthIn: number;
  heightIn: number;
  platforms: PlatformId[];
}

function trimOptions(specs: SpecSet | null, type: 'paperback' | 'hardcover'): TrimOption[] {
  const map = new Map<string, TrimOption>();
  for (const p of PLATFORM_IDS) {
    for (const t of specs?.platforms[p]?.print?.formats[type]?.trimSizes ?? []) {
      const o = map.get(t.id) ?? { id: t.id, widthIn: t.widthIn, heightIn: t.heightIn, platforms: [] };
      o.platforms.push(p);
      map.set(t.id, o);
    }
  }
  return [...map.values()].sort((a, b) => a.widthIn - b.widthIn || a.heightIn - b.heightIn);
}

/** "A4" or "A5" for a page size that is one of them, as each platform rounds it its own way; else ''. */
const paperName = (t: { widthIn: number; heightIn: number }): string =>
  ([[5.83, 8.27, 'A5'], [8.27, 11.69, 'A4']] as const).find(([w, h]) => Math.abs(w - t.widthIn) < 0.02 && Math.abs(h - t.heightIn) < 0.02)?.[2] ?? '';

const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * The page sizes in groups by who prints them: first those printed by every
 * platform, then those of one platform only ("IngramSpark only"), with short
 * entries ("5.5 x 8.5 in") so nothing is cut off in the box.
 */
export function trimGroups(trims: TrimOption[], names: Partial<Record<PlatformId, string>>): { label: string; trims: TrimOption[] }[] {
  const groups = new Map<string, TrimOption[]>();
  for (const t of trims) {
    const key = [...t.platforms].sort().join('+');
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.entries()]
    .sort(([a, ta], [b, tb]) => b.split('+').length - a.split('+').length || tb.length - ta.length)
    .map(([key, list]) => {
      const who = key.split('+').map((p) => names[p as PlatformId] ?? p);
      const label = who.length === 1 ? `${who[0]} only` : who.length === 2 ? `Printed by both ${who[0]} and ${who[1]}` : `Printed by ${joinAnd(who)}`;
      return { label, trims: list };
    });
}

function uniqueId(book: Book, base: string): string {
  let id = base;
  let n = 2;
  while (book.formats.some((f) => f.id === id)) id = `${base}-${n++}`;
  return id;
}

export function EditionsTab() {
  const { book, update } = useBookEditor();
  const specs = useStore((s) => s.specs);
  const paperbackTrims = useMemo(() => trimOptions(specs, 'paperback'), [specs]);
  const hardcoverTrims = useMemo(() => trimOptions(specs, 'hardcover'), [specs]);

  const add = (type: BookFormat['type'], largePrint = false) => update((b) => {
    const model = b.formats.find((f) => f.type === (type === 'ebook' ? 'ebook' : 'paperback')) ?? b.formats[0];
    b.formats.push({
      id: uniqueId(b, largePrint ? 'large-print' : type), type, label: largePrint ? 'Large print' : type.charAt(0).toUpperCase() + type.slice(1),
      enabled: true, isbn: '', platforms: type === 'ebook' ? ['kdp', 'draft2digital'] : ['kdp', 'ingramspark'],
      trim: model?.trim ?? '6x9', paper: largePrint ? 'white' : (model?.paper ?? 'cream'), ink: 'bw', bleed: false, coverFinish: 'matte', binding: 'case-laminate',
      largePrint, designOverride: largePrint ? { fontSizePt: 16, lineHeight: 1.4, hyphenate: false, justify: false } : undefined,
      platformOptions: {}, ebook: { embedFonts: false, dropCaps: true, sceneBreakImage: false, inlineToc: true },
    });
  });

  return (
    <div className="page-narrow">
      <p className="dim small" style={{ marginTop: 0 }}>
        Each format needs its own ISBN. One manuscript and one design serve all of them: the pages are laid out again for every size.
      </p>
      {book.formats.map((f, i) => (
        <Edition key={f.id} format={f} index={i} trims={f.type === 'hardcover' ? hardcoverTrims : paperbackTrims} specs={specs} language={book.language} />
      ))}
      <div className="row wrap" style={{ marginTop: 6 }}>
        <span className="dim small">Add a format:</span>
        <button className="btn small" onClick={() => add('paperback')}><Plus size={13} /> Paperback</button>
        <button className="btn small" onClick={() => add('hardcover')}><Plus size={13} /> Hardcover</button>
        <button className="btn small" onClick={() => add('ebook')}><Plus size={13} /> Ebook</button>
        <button className="btn small" onClick={() => add('paperback', true)}><Plus size={13} /> Large print</button>
      </div>
    </div>
  );
}

function Edition(props: { format: BookFormat; index: number; trims: TrimOption[]; specs: SpecSet | null; language: string }) {
  const { update } = useBookEditor();
  const goTo = useStore((s) => s.goTo);
  const names: Partial<Record<PlatformId, string>> = Object.fromEntries(PLATFORM_IDS.map((p) => [p, props.specs?.platforms[p]?.displayName ?? p]));
  const untick = (p: PlatformId) => update((b) => { const x = b.formats[props.index]; x.platforms = x.platforms.filter((y) => y !== p); });
  const { format: f, index: i, specs } = props;
  const edit = (change: (f: BookFormat) => void) => update((b) => change(b.formats[i]));
  const isbn = f.isbn ? validateIsbn(f.isbn) : null;
  const print = f.type !== 'ebook';
  const type = f.type as 'paperback' | 'hardcover';
  const offered = (p: PlatformId): boolean => (print ? Boolean(specs?.platforms[p]?.print?.formats[type]) : Boolean(specs?.platforms[p]?.ebook));
  const override = f.designOverride ?? {};
  const setOverride = (patch: Record<string, unknown>) => edit((x) => {
    const next: Record<string, unknown> = { ...(x.designOverride ?? {}), ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === null || next[k] === '') delete next[k];
    x.designOverride = Object.keys(next).length ? next : undefined;
  });

  return (
    <div className={f.enabled ? 'card' : 'card off'}>
      <div className="row">
        {print ? <BookCopy size={18} className="dim" /> : <Tablet size={18} className="dim" />}
        <input className="input" style={{ maxWidth: 240, fontWeight: 600 }} value={f.label} placeholder={f.type} onChange={(e) => edit((x) => { x.label = e.target.value; })} aria-label="Name of the format" data-field={`edition.${f.id}.label`} />
        <span className="badge">{f.type}</span>
        {!f.enabled && <span className="badge">Not published</span>}
        <div className="grow" />
        <label className="check small" data-field={`edition.${f.id}.enabled`}><input type="checkbox" checked={f.enabled} onChange={(e) => edit((x) => { x.enabled = e.target.checked; })} /> Publish this format</label>
        <button className="btn ghost icon" title="Remove this format" onClick={() => { if (window.confirm(`Remove the format "${f.label || f.id}"? Its ISBN stays in your ISBNs.`)) update((b) => { b.formats.splice(i, 1); }); }}><Trash2 size={15} /></button>
      </div>

      <div className="grid3" style={{ marginTop: 12 }}>
        <Field label="ISBN" name={`edition.${f.id}.isbn`} help="isbn" hint={isbn && !isbn.valid ? undefined : f.isbn ? 'Digits only, or with hyphens.' : ISBN_EXPLAINED}>
          <div className="row" style={{ gap: 6 }}>
            <input className="input" value={f.isbn} placeholder="978..." onChange={(e) => edit((x) => { x.isbn = e.target.value.replace(/[^0-9Xx-]/g, ''); })} onBlur={() => edit((x) => { const v = validateIsbn(x.isbn); if (v.valid && v.isbn13) x.isbn = v.isbn13; })} />
            <button type="button" className="btn small" style={{ flex: 'none' }} title="Publish, ISBNs: the ISBNs you own, and which are still free" onClick={() => goTo({ view: 'publish', tab: 'isbn', field: `publish.isbn.${f.id}` })}>Choose from your ISBNs</button>
          </div>
          {isbn && (isbn.valid
            ? <div className="hint" style={{ color: 'var(--ok)' }}><CheckCircle2 size={11} style={{ verticalAlign: -1 }} /> The check digit is correct.</div>
            : <div className="hint" style={{ color: 'var(--fail)' }}><CircleAlert size={11} style={{ verticalAlign: -1 }} /> {isbn.problem}</div>)}
        </Field>
        <div style={{ gridColumn: 'span 2' }}>
          <Field label="Platforms" name={`edition.${f.id}.platforms`}>
            <div className="row wrap">
              {PLATFORM_IDS.map((p) => (
                <label key={p} className="check" title={offered(p) ? '' : `${specs?.platforms[p]?.displayName ?? p} does not make this kind of book (Settings, Platform rules)`}>
                  <input type="checkbox" disabled={!offered(p)} checked={f.platforms.includes(p)} onChange={(e) => edit((x) => { x.platforms = e.target.checked ? [...new Set([...x.platforms, p])] : x.platforms.filter((y) => y !== p); })} />
                  {specs?.platforms[p]?.displayName ?? p}
                </label>
              ))}
            </div>
          </Field>
        </div>
      </div>

      {print && (
        <>
          <div className="grid3" style={{ marginTop: 12 }}>
            <Field label="Page size" name={`edition.${f.id}.trim`} help="trim-size" hint="Width x height of the printed page in inches (printers call this the trim size).">
              <select className="select" value={f.trim} onChange={(e) => edit((x) => { x.trim = e.target.value; })}>
                {!props.trims.some((t) => t.id === f.trim) && <option value={f.trim}>{f.trim.replace('x', ' x ')} in (no platform prints it)</option>}
                {trimGroups(props.trims, names).map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.trims.map((t) => <option key={t.id} value={t.id}>{t.widthIn} x {t.heightIn} in{paperName(t) ? ` (${paperName(t)})` : ''}</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Paper" name={`edition.${f.id}.paper`}>
              <select className="select" value={f.paper} onChange={(e) => edit((x) => { x.paper = e.target.value as BookFormat['paper']; })}>
                <option value="cream">Cream</option><option value="white">White</option>
              </select>
            </Field>
            <Field label="Ink" name={`edition.${f.id}.ink`}>
              <select className="select" value={f.ink} onChange={(e) => edit((x) => { x.ink = e.target.value as BookFormat['ink']; })}>
                <option value="bw">Black and white</option><option value="standard-color">Standard colour</option><option value="premium-color">Premium colour</option>
              </select>
            </Field>
            <Field label="Cover finish" name={`edition.${f.id}.coverFinish`}>
              <select className="select" value={f.coverFinish} onChange={(e) => edit((x) => { x.coverFinish = e.target.value as BookFormat['coverFinish']; })}>
                <option value="matte">Matte</option><option value="gloss">Gloss</option>
              </select>
            </Field>
            {f.type === 'hardcover' && (
              <Field label="Binding" name={`edition.${f.id}.binding`}>
                <select className="select" value={f.binding} onChange={(e) => edit((x) => { x.binding = e.target.value as BookFormat['binding']; })}>
                  <option value="case-laminate">Printed case (case laminate)</option><option value="dust-jacket">Case with dust jacket</option>
                </select>
              </Field>
            )}
            <div className="col" style={{ justifyContent: 'flex-end' }}>
              <label className="check" data-field={`edition.${f.id}.bleed`} title="Needed when pictures run to the edge of the page. The file is then slightly larger than the trim size.">
                <input type="checkbox" checked={f.bleed} onChange={(e) => edit((x) => { x.bleed = e.target.checked; })} /> Pictures run to the page edge (bleed)
              </label>
              <label className="check" data-field={`edition.${f.id}.largePrint`}><input type="checkbox" checked={f.largePrint} onChange={(e) => edit((x) => { x.largePrint = e.target.checked; })} /> Large print</label>
            </div>
          </div>

          {!ownInteriorInUse(f) && <div className="grid3" style={{ marginTop: 12 }}>
            <Field label="Type size for this format (pt)" name={`edition.${f.id}.fontSize`} hint="Empty: the size of the book design.">
              <input className="input" type="number" min={6} max={30} step={0.5} value={override.fontSizePt ?? ''} onChange={(e) => setOverride({ fontSizePt: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
            <Field label="Line height for this format" name={`edition.${f.id}.lineHeight`} hint="Empty: as in the book design.">
              <input className="input" type="number" min={1} max={2.2} step={0.02} value={override.lineHeight ?? ''} onChange={(e) => setOverride({ lineHeight: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          </div>}

          {f.platforms.map((p) => {
            const spec = specs?.platforms[p];
            if (!spec?.print?.formats[type]) return null;
            const avail = trimAvailability(spec, f);
            const lang = languageProblem(spec, f.type, props.language);
            return (
              <div key={p} className="small" style={{ marginTop: 8 }}>
                {avail.problem
                  ? <div className="notice fail small"><CircleAlert size={14} /> {avail.problem}</div>
                  : <span className="dim"><CheckCircle2 size={12} color="var(--ok)" style={{ verticalAlign: -2 }} /> {spec.displayName} prints this size, paper and ink{avail.pages ? ` from ${avail.pages.min} to ${avail.pages.max} pages` : ''}.</span>}
                {lang && <LanguageRefused text={lang} name={spec.displayName} onUntick={() => untick(p)} />}
              </div>
            );
          })}

          <InteriorSource format={f} index={i} specs={specs} />

          {f.platforms.includes('ingramspark') && specs?.platforms.ingramspark?.print?.formats[type]?.spine.mode === 'template' && (
            <div className="notice small" style={{ marginTop: 12, display: 'block' }}>
              <IngramSpineFields format={f} />
            </div>
          )}
        </>
      )}

      {!print && (
        <>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <label className="check" data-field={`edition.${f.id}.inlineToc`}><input type="checkbox" checked={f.ebook.inlineToc} onChange={(e) => edit((x) => { x.ebook.inlineToc = e.target.checked; })} /> Contents page inside the book</label>
            <label className="check" data-field={`edition.${f.id}.dropCaps`}><input type="checkbox" checked={f.ebook.dropCaps} onChange={(e) => edit((x) => { x.ebook.dropCaps = e.target.checked; })} /> Drop capitals</label>
            <label className="check" data-field={`edition.${f.id}.embedFonts`} title="Reading apps normally use the reader's own font choice. Embedding makes the file larger."><input type="checkbox" checked={f.ebook.embedFonts} onChange={(e) => edit((x) => { x.ebook.embedFonts = e.target.checked; })} /> Embed the book's typeface</label>
          </div>
          {f.platforms.map((p) => {
            const spec = specs?.platforms[p];
            const lang = spec ? languageProblem(spec, 'ebook', props.language) : null;
            return lang ? <LanguageRefused key={p} text={lang} name={spec!.displayName} onUntick={() => untick(p)} /> : null;
          })}
        </>
      )}
    </div>
  );
}

/** A platform that does not take this kind of book in the book's language: the reason, and one click to untick it. */
function LanguageRefused(props: { text: string; name: string; onUntick: () => void }) {
  return (
    <div className="notice fail small" style={{ marginTop: 6 }}>
      <CircleAlert size={14} />
      <div className="grow selectable">{props.text}</div>
      <button type="button" className="btn small" style={{ flex: 'none' }} onClick={props.onUntick}>Untick {props.name}</button>
    </div>
  );
}

/**
 * Where the pages of a print edition come from: typeset here from the
 * manuscript, or a finished interior PDF of the publisher's own (from a
 * typesetter). A PDF of their own is checked for each platform of the edition
 * as soon as it is chosen, and again when the size, paper or platforms change.
 */
function InteriorSource(props: { format: BookFormat; index: number; specs: SpecSet | null }) {
  const { update } = useBookEditor();
  const host = useStore((s) => s.host);
  const toastError = useStore((s) => s.toastError);
  const buildContext = useStore((s) => s.buildContext);
  const { format: f, index: i, specs } = props;
  const own = ownInteriorInUse(f);
  const record = f.ownInterior;
  const type = f.type as 'paperback' | 'hardcover';
  const platforms = f.platforms.filter((p) => specs?.platforms[p]?.print?.formats[type]);
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Partial<Record<PlatformId, PreflightReport>>>({});
  const [again, setAgain] = useState(0);
  // Check again when anything the check depends on changes.
  const key = own ? [own.file, own.pages, f.trim, f.paper, f.ink, f.bleed, f.type, platforms.join(',')].join('|') : '';

  useEffect(() => {
    // Results for another file, size or platform would mislead while the new check runs.
    setChecks({});
    if (!key) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        setBusy(true);
        try {
          const ctx = await buildContext();
          const next: Partial<Record<PlatformId, PreflightReport>> = {};
          for (const p of platforms) {
            next[p] = (await checkOwnInterior(ctx, f.id, p)).report;
            if (!alive) return;
          }
          setChecks(next);
        } catch (e) {
          if (alive) toastError('Your interior PDF could not be checked.', e, { todo: 'Press Check again. If it happens again, choose the file again with Choose another file.' });
        } finally {
          if (alive) setBusy(false);
        }
      })();
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, again]);

  const choose = async () => {
    const file = await host.ui?.pickFile(`Choose the finished interior PDF for the ${f.label || f.type} (every page of the book, in order)`, [{ name: 'PDF', extensions: ['pdf'] }]);
    if (!file) return;
    setBusy(true);
    try {
      saveBookNow();
      const res = await chooseOwnInterior(await buildContext(), f.id, file);
      if (!res.ok) {
        toastError('This PDF cannot be used as the interior.', new Error(res.problem ?? 'The PDF could not be read.'), { todo: 'Choose the finished interior PDF: every page of the book, in order, at the page size of this format.' });
        return;
      }
      // Show the change on every screen and save the book settings once more.
      update(() => undefined);
      setAgain((n) => n + 1);
    } catch (e) {
      toastError('The PDF could not be taken in as the interior.', e, { todo: 'Check that the file opens on your computer, then choose it again.' });
    } finally {
      setBusy(false);
    }
  };
  /** One click between typesetting and the publisher's own PDF; the PDF is kept when switching back. */
  const setUse = (on: boolean) => {
    if (on && !record?.file) {
      void choose();
      return;
    }
    update((b) => { const x = b.formats[i].ownInterior; if (x) x.use = on; });
  };

  const [tw, th] = f.trim.split('x').map(Number);
  const bleed = platforms.map((p) => specs?.platforms[p]?.print?.bleed.amountIn ?? 0).find((n) => n > 0) ?? 0.125;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const sizeText = tw && th ? `Pages must be ${tw} x ${th} in, or ${r3(tw + bleed)} x ${r3(th + 2 * bleed)} in with bleed (when pictures run to the edge of the page).` : '';

  return (
    <div style={{ marginTop: 12 }}>
      <Field label="Interior (the pages of the book)" name={`edition.${props.format.id}.interior`}>
        <Seg value={own ? 'own' : 'typeset'} onChange={(v) => setUse(v === 'own')} options={[
          { value: 'typeset', label: 'Typeset from the manuscript', title: 'The pages are laid out here from the manuscript and the book design' },
          { value: 'own', label: 'My own interior PDF', title: 'A finished interior from a typesetter: every page of the book in one PDF' },
        ]} />
      </Field>
      {own ? (
        <div className="notice small" style={{ display: 'block', marginTop: 8 }}>
          <div className="row wrap">
            <FileText size={14} /><b className="selectable"><FileName name={own.name} /></b>
            <span className="dim">{own.pages} pages of {own.widthIn} x {own.heightIn} in</span>
            <div className="grow" />
            {busy && <Loader2 size={13} className="spin" />}
            <button className="btn small" disabled={busy} onClick={() => setAgain((n) => n + 1)}>Check again</button>
            <button className="btn small" disabled={busy} onClick={() => void choose()}><FileUp size={13} /> Choose another file</button>
          </div>
          <div className="dim" style={{ marginTop: 6 }}>
            {sizeText} The spine of the cover is worked out from the {own.pages} pages of this PDF. The ebook is still made from the manuscript, and so are samples and advance reader copies. The book design and the type size do not change your PDF; Book, Interior design shows its pages.
          </div>
          {busy && Object.keys(checks).length === 0 && <div className="dim" style={{ marginTop: 8 }}><Loader2 size={13} className="spin" /> Checking the PDF for {platforms.map((p) => specs?.platforms[p]?.displayName ?? p).join(' and ')}...</div>}
          {platforms.map((p) => {
            const report = checks[p];
            if (!report) return null;
            return (
              <div key={p} style={{ marginTop: 10 }}>
                <div className="row wrap"><b>{specs?.platforms[p]?.displayName ?? p}</b><PreflightVerdict report={report} /></div>
                <PreflightList report={report} />
              </div>
            );
          })}
        </div>
      ) : record?.file ? (
        <div className="small dim" style={{ marginTop: 6 }}>Your PDF &quot;<FileName name={record.name} />&quot; is kept in the book folder. Click &quot;My own interior PDF&quot; to use it again.</div>
      ) : null}
    </div>
  );
}
