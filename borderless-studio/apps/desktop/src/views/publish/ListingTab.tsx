/**
 * Retail listing: description, keywords and categories, checked against each
 * platform's limits, with a sheet of every form field ready to copy.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CircleAlert, ClipboardCopy, FileDown, Info, Plus, Search, Trash2 } from 'lucide-react';
import {
  checkListing, descriptionHtml, exportListingFiles, fillListingBio, joinPath, leftOutLines, leftOutPlatforms, loadCoverDesign, loadListing, loadPricing, parseThema,
  reachPlan, readBackCoverSources, saveListing, searchThema, sheetFor, themaPath, usablePlatforms,
  type Listing, type ListingIssue, type ListingSheet, type PlatformId, type ReachPlan, type ThemaEntry,
} from '@borderless/core';
import { useStore } from '../../state/store';
import { Field, Seg, fmtNumber } from '../../ui/kit';
import { markPending, trackSave } from '../../state/saving';
import { HelpLink } from '../../help/HelpLink';
import { SendOutChecks, sendOutProblems } from './SendOutChecks';

type ToastOk = (kind: 'ok', text: string) => void;
type ToastFail = (what: string, e: unknown, opts?: { todo?: string }) => void;

function copy(text: string, toast: ToastOk, toastError: ToastFail, what: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast('ok', `${what} copied.`),
    (e) => toastError('The text could not be copied.', e, { todo: 'Select it and copy it by hand.' }),
  );
}

export function ListingTab() {
  const project = useStore((s) => s.project)!;
  const specs = useStore((s) => s.specs);
  const host = useStore((s) => s.host);
  const buildContext = useStore((s) => s.buildContext);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const rememberForBook = useStore((s) => s.rememberForBook);
  const recallForBook = useStore((s) => s.recallForBook);
  const publisher = useStore((s) => s.publisher);
  const [listing, setListing] = useState<Listing | null>(null);
  // The first paragraph of the book's About the Author page, when it has one.
  const [aboutPage, setAboutPage] = useState('');
  const [thema, setThema] = useState<ThemaEntry[]>([]);
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<ListingSheet | null>(null);
  // The sheet chosen last time for this book ("listingSheet": "<format id>|<platform>") comes back.
  const [target, setTarget] = useState<{ formatId: string; platform: PlatformId } | null>(() => {
    const [formatId, platform] = recallForBook<string>('listingSheet', '').split('|');
    return formatId && platform ? { formatId, platform: platform as PlatformId } : null;
  });
  const autoShown = useRef(false);
  // After Add or Remove on the BISAC rows: the row whose code box gets the keyboard, or -1 for the Add button.
  const bisacFocus = useRef<number | null>(null);
  const bisacAdd = useRef<HTMLButtonElement | null>(null);
  const focusBisacRow = (i: number) => (el: HTMLInputElement | null) => {
    if (el && bisacFocus.current === i) {
      bisacFocus.current = null;
      el.focus();
    }
  };
  useEffect(() => {
    if (bisacFocus.current === -1) {
      bisacFocus.current = null;
      bisacAdd.current?.focus();
    }
  });
  const timer = useRef<number | null>(null);
  const book = project.book;
  const rev = useStore((s) => s.rev);
  // The back cover text, offered for an empty description.
  const [blurb, setBlurb] = useState('');
  // The book checks and the prices, for the box above the sheet buttons.
  const [checked, setChecked] = useState<{ plan: ReachPlan | null; register: Awaited<ReturnType<typeof buildContext>>['isbnRegister'] } | null>(null);

  useEffect(() => {
    void (async () => {
      const loaded = await loadListing(project);
      // An empty "About the author" is filled from the About the Author page, or else from Settings, Publisher (as the Cover screen does).
      const sources = await readBackCoverSources(project).catch(() => null);
      const page = sources?.aboutPage ?? '';
      setAboutPage(page);
      const filled = fillListingBio(loaded, page || (useStore.getState().publisher?.authorBio ?? '').trim());
      if (filled) {
        setListing(filled);
        void trackSave('listing', saveListing(project, filled), { what: 'The listing could not be saved.' });
      } else setListing(loaded);
      setBlurb((await loadCoverDesign(project).catch(() => null))?.back.blurb.trim() ?? '');
    })();
  }, [project]);
  useEffect(() => {
    void (async () => {
      try {
        const ctx = await buildContext();
        const settings = await loadPricing(project);
        setChecked({ plan: await reachPlan(ctx, settings), register: ctx.isbnRegister ?? null });
      } catch {
        // The checks are a help: without them the tab still works.
        setChecked({ plan: null, register: null });
      }
    })();
  }, [project, rev, buildContext]);
  useEffect(() => {
    void host.paths().then(async (p) => {
      try {
        setThema(parseThema(JSON.parse(await host.readText(joinPath(p.resources, 'lookups', 'thema-v1.7-en.json')))));
      } catch {
        setThema([]);
      }
    });
  }, [host]);

  const change = (fn: (l: Listing) => void) => {
    if (!listing) return;
    const next = structuredClone(listing);
    fn(next);
    setListing(next);
    // Shown by the saved sign in the top bar.
    markPending('listing');
    if (timer.current !== null) window.clearTimeout(timer.current);
    const save = () => void trackSave('listing', saveListing(project, next), { what: 'The listing could not be saved.', retry: save });
    timer.current = window.setTimeout(save, 500);
  };

  // Platforms that refuse the book's language are left out, with one line that says so.
  const targets = useMemo(() => book.formats.filter((f) => f.enabled).flatMap((f) => usablePlatforms(book, f, specs?.platforms ?? {}).map((p) => ({ formatId: f.id, platform: p, label: `${specs!.platforms[p]!.displayName}: ${f.label || f.id}` }))), [book, book.formats, specs]);
  const leftOut = leftOutLines(leftOutPlatforms(book, specs?.platforms ?? {}));
  const remembered = target ? targets.find((t) => t.formatId === target.formatId && t.platform === target.platform) ?? null : null;
  const current = remembered ?? targets[0] ?? null;

  const showSheet = async (t: { formatId: string; platform: PlatformId }) => {
    if (!listing) return;
    try {
      setTarget(t);
      rememberForBook('listingSheet', `${t.formatId}|${t.platform}`);
      const ctx = await buildContext();
      const settings = await loadPricing(project);
      setSheet(await sheetFor(ctx, t.formatId, t.platform, listing, await reachPlan(ctx, settings), settings));
    } catch (e) {
      toastError('The listing sheet could not be made.', e);
    }
  };

  // A sheet that was open last time is shown again once the listing is read.
  useEffect(() => {
    if (autoShown.current || !listing || !remembered) return;
    autoShown.current = true;
    void showSheet(remembered);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing, remembered]);

  const exportAll = async () => {
    if (!listing) return;
    try {
      await saveListing(project, listing);
      const settings = await loadPricing(project);
      const res = await exportListingFiles(await buildContext(), listing, settings);
      toast('ok', `${res.files.length} files written to the exports folder: a listing sheet for each format and platform, and one ONIX file.`);
      void host.ui?.revealPath(res.onixPath);
    } catch (e) {
      toastError('The listing sheets and the ONIX file were not written.', e);
    }
  };

  if (!listing) return <div className="dim">Opening the listing...</div>;
  const kdp = specs?.platforms.kdp ?? null;
  const html = descriptionHtml(listing.description, book, kdp);
  const slots = kdp?.listing?.keywordSlots ?? 7;
  const hits = searchThema(thema, query, 12);
  // The same remark from several platforms is shown once, with the platforms it concerns.
  const issues: { platform: string; issue: ListingIssue }[] = [];
  for (const p of new Set(book.formats.filter((f) => f.enabled).flatMap((f) => usablePlatforms(book, f, specs?.platforms ?? {})))) {
    const spec = specs?.platforms[p];
    if (!spec) continue;
    for (const issue of checkListing(listing, book, spec)) {
      const same = issues.find((x) => x.issue.message === issue.message);
      if (same) same.platform += `, ${spec.displayName}`;
      else issues.push({ platform: spec.displayName, issue });
    }
  }
  const order = { fail: 0, warn: 1, info: 2 } as const;
  issues.sort((a, b) => order[a.issue.severity] - order[b.issue.severity]);
  const problems = checked ? sendOutProblems(book, specs?.platforms ?? {}, checked.register ?? null, checked.plan) : [];
  const bioFromPage = listing.authorBioFrom === 'about-page' && listing.authorBio.trim() !== '';
  // A book without an About the Author page takes the text of Settings, Publisher.
  const bioFromSettings = bioFromPage && !aboutPage && Boolean(publisher);

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto' }}>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div>
          <div className="card">
            <div className="row">
              <h2 className="grow" style={{ margin: 0 }}>Description</h2>
              <span className={`badge ${html.tooLong ? 'fail' : ''}`} title="KDP counts the formatting codes it adds for italic, bold and paragraphs">{fmtNumber(html.length)} of {fmtNumber(html.limit ?? 4000)} characters (KDP counts its formatting codes)</span>
            </div>
            <p className="dim small">A blank line starts a new paragraph. *Italic*, **bold**, lists with a hyphen and headings with ## work. The app turns this into what each store accepts.</p>
            <textarea dir="auto" className="textarea" rows={14} aria-label="Description" data-field="listing.description" value={listing.description} onChange={(e) => change((l) => { l.description = e.target.value; })} />
            {!listing.description.trim() && blurb && (
              <div className="row small" style={{ marginTop: 6 }}>
                <span className="dim grow">The back cover already has a text.</span>
                <button className="btn small" onClick={() => change((l) => { l.description = blurb; })}>Use the back cover text</button>
              </div>
            )}
            <div style={{ height: 10 }} />
            <Field label="Short description" name="listing.shortDescription" hint="One or two sentences, for IngramSpark and places that show little text.">
              <textarea dir="auto" className="textarea" rows={2} value={listing.shortDescription} onChange={(e) => change((l) => { l.shortDescription = e.target.value; })} />
            </Field>
            <div style={{ height: 10 }} />
            <Field
              label="About the author" name="listing.authorBio"
              hint={bioFromSettings ? 'Taken from Settings, Publisher, About the author. Edit it here to use different words for this book.'
                : bioFromPage ? 'Taken from your About the Author page. Edit it here to use different words.' : "For IngramSpark's contributor biography and for ONIX."}
            >
              <textarea dir="auto" className="textarea" rows={3} value={listing.authorBio} onChange={(e) => change((l) => { l.authorBio = e.target.value; l.authorBioFrom = e.target.value.trim() ? '' : 'none'; })} />
            </Field>
          </div>

          <div className="card">
            <h2>Keywords</h2>
            <p className="dim small">KDP has {slots} keyword fields. Use phrases readers type, and do not repeat words from the title. <HelpLink topic="keywords" /></p>
            <div className="grid2" data-field="listing.keywords">
              {Array.from({ length: Math.max(slots, listing.keywords.length) }, (_, i) => (
                <input dir="auto" key={i} className="input" placeholder={`Keyword ${i + 1}`} aria-label={`Keyword ${i + 1}`} value={listing.keywords[i] ?? ''} onChange={(e) => change((l) => { const k = [...l.keywords]; while (k.length <= i) k.push(''); k[i] = e.target.value; l.keywords = k; })} onBlur={() => change((l) => { while (l.keywords.length && !l.keywords[l.keywords.length - 1].trim()) l.keywords.pop(); })} />
              ))}
            </div>
          </div>

          <div className="card">
            <h2>Categories</h2>
            <Field label="KDP categories" name="listing.kdpCategories" hint="As you pick them in the KDP form, up to three, for your own record.">
              <div className="col">
                {[0, 1, 2].map((i) => <input key={i} className="input" placeholder={`Category ${i + 1}, for example Fiction > Literary`} aria-label={`KDP category ${i + 1}`} value={listing.kdpCategories[i] ?? ''} onChange={(e) => change((l) => { const c = [...l.kdpCategories]; while (c.length <= i) c.push(''); c[i] = e.target.value; l.kdpCategories = c; })} />)}
              </div>
            </Field>
            <div style={{ height: 12 }} />
            <div data-field="listing.bisac">
            <div className="row"><span className="label">BISAC subjects (IngramSpark, Draft2Digital)</span><HelpLink topic="bisac" /><span className="grow" /><button ref={bisacAdd} className="btn small" onClick={() => { bisacFocus.current = listing.bisac.length; change((l) => { l.bisac.push({ code: '', heading: '' }); }); }}><Plus size={13} /> Add</button></div>
            <div className="small faint" style={{ margin: '2px 0 6px' }}>The full BISAC list is licensed and cannot be bundled. Look the code up at bisg.org and type it here.</div>
            {listing.bisac.map((b, i) => (
              <div className="row" key={i} style={{ marginTop: 6 }}>
                <input ref={focusBisacRow(i)} className="input" style={{ width: 130 }} placeholder="FIC019000" aria-label={`BISAC code ${i + 1}`} value={b.code} onChange={(e) => change((l) => { l.bisac[i].code = e.target.value.toUpperCase(); })} />
                <input className="input" placeholder="FICTION / Literary" aria-label={`BISAC heading ${i + 1}`} value={b.heading} onChange={(e) => change((l) => { l.bisac[i].heading = e.target.value; })} />
                <button aria-label="Remove this subject category" className="btn ghost icon" title="Remove" onClick={() => { bisacFocus.current = listing.bisac.length > 1 ? Math.min(i, listing.bisac.length - 2) : -1; change((l) => { l.bisac.splice(i, 1); }); }}><Trash2 size={14} /></button>
              </div>
            ))}
            </div>
            <div style={{ height: 12 }} />
            <div className="row"><span className="label">Thema subjects (used worldwide, and in ONIX)</span><HelpLink topic="thema" /></div>
            {listing.thema.map((code) => (
              <div className="row small" key={code} style={{ marginTop: 4 }}>
                <span className="badge accent">{code}</span><span className="grow">{themaPath(thema, code) || 'Unknown code'}</span>
                <button aria-label={`Remove the Thema code ${code}`} className="btn ghost icon small" title="Remove" onClick={() => change((l) => { l.thema = l.thema.filter((c) => c !== code); })}><Trash2 size={13} /></button>
              </div>
            ))}
            <div className="row" style={{ marginTop: 8 }} data-field="listing.thema">
              <Search size={14} className="dim" />
              <input className="input" placeholder="Search Thema: historical fiction, memoir, FB..." aria-label="Search Thema subjects" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {hits.map((h) => (
              <button key={h.code} className="thema-hit" disabled={listing.thema.includes(h.code)} onClick={() => change((l) => { l.thema.push(h.code); })}>
                <span className="badge">{h.code}</span> {themaPath(thema, h.code)}
              </button>
            ))}
          </div>

          <div className="card">
            <h2>Audience and declarations</h2>
            <div className="grid3">
              <Field label="Written for" name="listing.audience">
                <select className="select" value={listing.audience.kind} onChange={(e) => change((l) => { l.audience.kind = e.target.value as Listing['audience']['kind']; })}>
                  <option value="general">Adults (general)</option><option value="young-adult">Young adults</option><option value="children">Children</option>
                </select>
              </Field>
              <Field label="Reading age from" name="listing.ageMin"><input className="input" type="number" min={0} max={18} value={listing.audience.ageMin ?? ''} onChange={(e) => change((l) => { l.audience.ageMin = e.target.value ? Number(e.target.value) : null; })} /></Field>
              <Field label="Reading age to" name="listing.ageMax"><input className="input" type="number" min={0} max={18} value={listing.audience.ageMax ?? ''} onChange={(e) => change((l) => { l.audience.ageMax = e.target.value ? Number(e.target.value) : null; })} /></Field>
            </div>
            <div className="checks" style={{ marginTop: 10 }}>
              <label className="check" data-field="listing.adult"><input type="checkbox" checked={listing.audience.adult} onChange={(e) => change((l) => { l.audience.adult = e.target.checked; })} /> Contains explicit content unsuitable for readers under 18</label>
              <label className="check" data-field="listing.ownRights"><input type="checkbox" checked={listing.ownRights} onChange={(e) => change((l) => { l.ownRights = e.target.checked; })} /> I hold the publishing rights (not a public domain work)</label>
            </div>
            <div style={{ marginTop: 10 }}>
              <Field label="Content made with AI tools (KDP asks at upload)" name="listing.aiContent">
                <Seg value={listing.aiContent} onChange={(v) => change((l) => { l.aiContent = v; })} options={[
                  { value: 'none', label: 'None' },
                  { value: 'assisted', label: 'AI assisted', title: 'You wrote it; tools helped to edit, check or brainstorm. KDP does not ask you to declare this.' },
                  { value: 'generated', label: 'AI generated', title: 'Text, pictures or translation created by an AI tool, even if you edited it afterwards. KDP asks you to declare this.' },
                ]} />
              </Field>
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <h2>Checks</h2>
            {issues.length === 0 && <div className="small dim">Nothing to fix.</div>}
            <div className="issues" style={{ marginTop: 0 }}>
              {issues.map(({ platform, issue }, i) => (
                <div key={i} className={`issue ${issue.severity}`}>
                  {issue.severity === 'fail' ? <CircleAlert size={15} color="var(--fail)" /> : issue.severity === 'warn' ? <AlertTriangle size={15} color="var(--warn)" /> : <Info size={15} className="dim" />}
                  <div className="selectable">{issue.message} <span className="faint small">({platform})</span></div>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="row">
              <h2 className="grow" style={{ margin: 0 }}>Description as KDP will show it</h2>
              <button className="btn small" onClick={() => copy(html.text, toast, toastError, 'The KDP description')}><ClipboardCopy size={13} /> Copy HTML</button>
            </div>
            <div className="kdp-preview selectable" dangerouslySetInnerHTML={{ __html: html.text || '<p><i>The description is empty.</i></p>' }} />
          </div>

          <div className="card">
            <div className="row">
              <h2 className="grow" style={{ margin: 0 }}>Listing sheet</h2>
              <button className="btn small primary" onClick={() => void exportAll()}><FileDown size={13} /> Write all sheets and ONIX</button>
            </div>
            <p className="dim small">Every field of the platform's form, in order, filled in from this book. Copy field by field while you set up the title.</p>
            <SendOutChecks problems={problems} />
            {leftOut.map((line) => <div key={line} className="small dim" style={{ marginBottom: 6 }}>{line}</div>)}
            <select className="select" aria-label="Listing sheet for" data-field="listing.sheet" value={current ? `${current.formatId}|${current.platform}` : ''} onChange={(e) => { const [formatId, platform] = e.target.value.split('|'); void showSheet({ formatId, platform: platform as PlatformId }); }}>
              {targets.map((t) => <option key={`${t.formatId}|${t.platform}`} value={`${t.formatId}|${t.platform}`}>{t.label}</option>)}
            </select>
            {!sheet && current && <button className="btn small" style={{ marginTop: 8 }} onClick={() => void showSheet(current)}>Show the sheet</button>}
            {sheet && (
              <div className="sheet">
                {sheet.fields.map((f, i) => (
                  <div key={i} className={`sheet-row${f.problem ? ' bad' : ''}`}>
                    <div className="sheet-label">{f.label}{f.value && <button aria-label={`Copy ${f.label}`} className="btn ghost icon small" title="Copy" onClick={() => copy(f.value, toast, toastError, f.label)}><ClipboardCopy size={12} /></button>}</div>
                    <div className={`sheet-value selectable${f.long ? ' long' : ''}`}>{f.value || <span className="faint">(empty)</span>}</div>
                    {f.problem && <div className="small sheet-problem" role="alert"><CircleAlert size={12} /> {f.problem}</div>}
                    {f.note && <div className="small faint">{f.note}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
