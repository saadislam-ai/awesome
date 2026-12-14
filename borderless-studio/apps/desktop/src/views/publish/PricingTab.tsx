/**
 * Reach First prices: for every format, platform and marketplace, the
 * lowest list price the platform accepts, what the reader pays and what is
 * left per copy. Every rate comes from the platform rules (specs/*.json).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CircleAlert, ExternalLink, Info, RotateCcw } from 'lucide-react';
import {
  MARGIN_PRESETS, PRICE_ENDINGS, PRICE_ENDING_LABEL, isStale, loadPricing, reachPlan, savePricing, totalMargin,
  type BlockedTable, type PlatformId, type PriceRow, type PricingSettings, type ReachPlan,
} from '@borderless/core';
import { useStore } from '../../state/store';
import { Field, fmtNumber } from '../../ui/kit';
import { saveBookNow } from '../../ui/useBook';
import { markPending, trackSave } from '../../state/saving';
import { saveBeforeClose } from '../../editor/closeGuard';
import { HelpLink } from '../../help/HelpLink';
import { autoPageEstimates, withAutoEstimates, type AutoPages } from './pageEstimates';

type Plan = ReachPlan & { pages: Record<string, Partial<Record<PlatformId, number>>>; ebookFileSizeMB: number | null };

const money = (v: number | null, r: PriceRow): string => (v === null ? '' : `${r.currency} ${v.toFixed(r.decimals)}`);

/** Hover texts of the column headings. */
const HEADS = {
  printing: 'What the printer charges for one copy. It is taken from your earnings.',
  lowest: 'The lowest list price the shop accepts for this book.',
  yours: 'The list price to enter in the platform\'s form. Type a price to fix it; clear the box to use the lowest price again.',
  earned: 'What you receive for one copy after the shop\'s share and the printing.',
  reader: 'The price on the shop page, with the sales tax the shop adds.',
};


export function PricingTab() {
  const project = useStore((s) => s.project)!;
  const specs = useStore((s) => s.specs);
  const publisher = useStore((s) => s.publisher);
  const host = useStore((s) => s.host);
  const buildContext = useStore((s) => s.buildContext);
  const toastError = useStore((s) => s.toastError);
  const rev = useStore((s) => s.rev);
  const goTo = useStore((s) => s.goTo);
  const [settings, setSettings] = useState<PricingSettings | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [auto, setAuto] = useState<AutoPages | null>(null);
  const [editEstimates, setEditEstimates] = useState(false);
  const timer = useRef<number | null>(null);
  // The price change waiting in its short pause: written at once when the tab is left or the window is closed.
  const waiting = useRef<(() => Promise<boolean>) | null>(null);
  useEffect(() => {
    const now = (): Promise<boolean> => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      const save = waiting.current;
      waiting.current = null;
      return save ? save() : Promise.resolve(true);
    };
    const unguard = saveBeforeClose(now);
    return () => {
      unguard();
      void now();
    };
  }, []);
  const autoRef = useRef<AutoPages | null>(null);

  const compute = useCallback(async (s: PricingSettings) => {
    try {
      saveBookNow();
      // Before the first build, the page count is estimated from the word count, so the prices can be shown at once.
      // A number typed in wins over the estimate. The estimate is used here only, never saved.
      setPlan(await reachPlan(await buildContext(), withAutoEstimates(s, autoRef.current)));
    } catch (e) {
      toastError('The prices could not be worked out.', e, { todo: 'Check the formats on the Book screen, then open this tab again. If it happens again, press Show details, then Copy details, and send the text to whoever helps you with the app.' });
    }
  }, [buildContext, toastError]);

  useEffect(() => {
    void (async () => {
      autoRef.current = await autoPageEstimates(project);
      setAuto(autoRef.current);
      const s = await loadPricing(project, { marginCurrency: publisher?.baseCurrency ?? 'AUD' });
      setSettings(s);
      void compute(s);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, rev]);

  const change = (fn: (s: PricingSettings) => void) => {
    if (!settings) return;
    const next = structuredClone(settings);
    fn(next);
    setSettings(next);
    void compute(next);
    // Shown by the saved sign in the top bar.
    markPending('pricing');
    if (timer.current !== null) window.clearTimeout(timer.current);
    const save = (): Promise<boolean> => trackSave('pricing', savePricing(project, next), { what: 'The price settings could not be saved.', retry: () => void save() });
    waiting.current = save;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      waiting.current = null;
      void save();
    }, 500);
  };

  if (!settings) return <div className="dim">Opening the prices...</div>;
  const base = plan?.baseCurrency ?? 'AUD';
  const groups = new Map<string, PriceRow[]>();
  for (const r of plan?.rows ?? []) {
    const key = `${r.formatLabel}  ·  ${r.platformName}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const staleSpecs = Object.values(specs?.platforms ?? {}).filter((s) => s && isStale(s)).map((s) => s!.displayName);
  const printFormats = project.book.formats.filter((f) => f.enabled && f.type !== 'ebook');
  // Print formats with no built interior: their printing costs come from an estimate.
  const unbuilt = printFormats.filter((f) => !f.platforms.some((p) => plan?.pages[f.id]?.[p]));
  const estimated = unbuilt.filter((f) => settings.pagesEstimate[f.id] || auto?.pages[f.id]);
  const estimateLine = estimated.length > 0 && auto
    ? `Printing costs are estimated${estimated.some((f) => !settings.pagesEstimate[f.id]) ? ` from ${fmtNumber(auto.words)} words` : ''} (about ${estimated.map((f) => `${settings.pagesEstimate[f.id] ?? auto.pages[f.id]} pages for the ${(f.label || f.id).toLowerCase()}`).join(', ')}). Build the interior on Export for exact figures.`
    : '';
  const blockedOf = (r: PriceRow): BlockedTable | undefined => plan?.blocked.find((b) => b.formatId === r.formatId && b.platform === r.platform);
  // Rounding up and a higher royalty above a price can make a copy earn more than asked: say so, with the largest.
  const margin = totalMargin(settings);
  const most = (plan?.rows ?? []).filter((r) => r.earningsBase !== null && !blockedOf(r)).sort((a, b) => (b.earningsBase ?? 0) - (a.earningsBase ?? 0))[0];
  const moreThanAsked = margin > 0 && most && most.earningsBase !== null && most.earningsBase > margin * 1.25 ? most : null;
  const estimateInput = (formatId: string, label: string) => (
    <label key={formatId} className="row small" style={{ gap: 6 }}>
      <span className="dim">Pages in the {label.toLowerCase()}:</span>
      <input
        className="input" style={{ width: 90 }} type="number" min={1} aria-label={`Estimated pages for the ${label.toLowerCase()}`}
        value={settings.pagesEstimate[formatId] ?? ''} placeholder={auto?.pages[formatId] ? String(auto.pages[formatId]) : ''}
        onChange={(e) => change((s) => { if (e.target.value) s.pagesEstimate[formatId] = Number(e.target.value); else delete s.pagesEstimate[formatId]; })}
      />
    </label>
  );

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto' }}>
      <div className="card">
        <h2>Earnings per copy</h2>
        <p className="dim small" style={{ marginTop: 0 }}>
          Prices start at the lowest amount each platform accepts. The publisher and the author each choose what they want from a copy, and either can choose nothing.
          With both at 0 every book is sold at the lowest possible price.
        </p>
        <div className="grid2">
          <MarginField name="pricing.publisherMargin" label={`Publisher keeps per copy (${settings.marginCurrency})`} value={settings.publisherMargin} onChange={(v) => change((s) => { s.publisherMargin = v; })} />
          <MarginField name="pricing.authorMargin" label={`Author receives per copy (${settings.marginCurrency})`} value={settings.authorMargin} onChange={(v) => change((s) => { s.authorMargin = v; })} />
        </div>
        <div className="small dim" style={{ margin: '8px 0 14px' }}>
          {totalMargin(settings) === 0
            ? 'Lowest prices: nobody takes anything extra. Whatever a copy still earns at the lowest price goes to the author.'
            : `Each copy is priced to earn about ${settings.marginCurrency} ${totalMargin(settings).toFixed(2)} on top of the lowest price; the earnings are split ${Math.round((settings.authorMargin / totalMargin(settings)) * 100)}% to the author and ${Math.round((settings.publisherMargin / totalMargin(settings)) * 100)}% to the publisher.`}
          {moreThanAsked && (
            <div style={{ marginTop: 4 }}>
              Rounding prices up and higher royalty rates above some prices make some copies earn more than you asked, up to {plan!.baseCurrency} {moreThanAsked.earningsBase!.toFixed(2)} at {moreThanAsked.marketLabel} ({moreThanAsked.platformName}).
            </div>
          )}
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <Field label="Round prices up to" name="pricing.ending">
            <select className="select" value={settings.ending} onChange={(e) => change((s) => { s.ending = e.target.value as PricingSettings['ending']; })}>
              {PRICE_ENDINGS.map((x) => <option key={x} value={x}>{PRICE_ENDING_LABEL[x]}</option>)}
            </select>
          </Field>
          <Field
            label="IngramSpark wholesale discount (%)"
            name="pricing.ingramDiscount"
            help="wholesale-discount"
            hint={(
              <>
                The share of the list price that shops keep. The lowest IngramSpark allows is used for each market unless you change it.
                {settings.ingramDiscountPercent !== null && <> <button className="link-button" onClick={() => change((s) => { s.ingramDiscountPercent = null; })}>Use the lowest again</button></>}
              </>
            )}
          >
            <input
              className="input"
              type="number"
              min={0}
              max={55}
              step={1}
              value={settings.ingramDiscountPercent ?? ''}
              placeholder="Lowest allowed"
              onChange={(e) => change((s) => { s.ingramDiscountPercent = e.target.value.trim() === '' ? null : Math.max(0, Math.min(80, Number(e.target.value) || 0)); })}
            />
          </Field>
          <Field label="Ebook file size (MB)" name="pricing.ebookFileSize" hint={plan?.ebookFileSizeMB ? `Last export: ${plan.ebookFileSizeMB.toFixed(2)} MB.` : 'Build the ebook to measure it.'}>
            <input className="input" type="number" min={0} step={0.1} value={settings.ebookFileSizeMB ?? ''} placeholder={plan?.ebookFileSizeMB ? plan.ebookFileSizeMB.toFixed(2) : '1'} onChange={(e) => change((s) => { s.ebookFileSizeMB = e.target.value ? Number(e.target.value) : null; })} />
          </Field>
        </div>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <label className="check" data-field="pricing.kdpSelect" title="Enrolling makes the ebook exclusive to Amazon, which rules out Draft2Digital and other stores">
            <input type="checkbox" checked={settings.kdpSelect} onChange={(e) => change((s) => { s.kdpSelect = e.target.checked; })} /> The ebook is enrolled in KDP Select
          </label>
          <label className="check" data-field="pricing.freeEbook" title="Stores that allow a free price list the ebook at 0. Amazon does not allow it and keeps its lowest price.">
            <input type="checkbox" checked={settings.freeEbook} onChange={(e) => change((s) => { s.freeEbook = e.target.checked; })} /> Give the ebook away free where the store allows it
          </label>
        </div>
        {unbuilt.length > 0 && (
          <div className="estimate-line small" data-field="pricing.pagesEstimate" style={{ marginTop: 12 }}>
            <Info size={14} className="dim" />
            <div className="grow">
              {estimateLine || 'The printing cost depends on the number of pages. Build the interior on Export, or type an estimate of the pages.'}{' '}
              {!editEstimates && estimateLine && <button className="link-button" onClick={() => setEditEstimates(true)}>Change the estimate</button>}
              {(editEstimates || !estimateLine) && <div className="row wrap" style={{ gap: 14, marginTop: 6 }}>{unbuilt.map((f) => estimateInput(f.id, f.label || f.id))}</div>}
            </div>
          </div>
        )}
      </div>

      {plan?.leftOut.map((line) => <div key={line} className="small dim" style={{ marginTop: 10 }}>{line}</div>)}

      {plan?.warnings.map((w, i) => <div key={i} className="notice warn" style={{ marginTop: 10 }}><AlertTriangle size={16} /> <span className="selectable">{w}</span></div>)}
      {staleSpecs.length > 0 && <div className="notice warn" style={{ marginTop: 10 }}><AlertTriangle size={16} /> The rules for {staleSpecs.join(' and ')} were last verified more than six months ago. Printing costs and royalty rates may have changed.</div>}

      {[...groups.entries()].map(([title, rows]) => {
        const first = rows[0];
        const spec = specs?.platforms[first.platform];
        const calc = first.kind === 'print' ? spec?.pricing.print?.calculatorUrl : undefined;
        const blocked = blockedOf(first);
        if (blocked) {
          // One sentence instead of rows of empty boxes: why no price can be worked out, and what to do.
          return (
            <div className="card" key={title} style={{ marginTop: 12 }}>
              <h2 style={{ margin: 0 }}>{title}</h2>
              <div className={`notice ${blocked.reason === 'no-pages' ? '' : 'warn'} small`} style={{ marginTop: 8 }}>
                {blocked.reason === 'no-pages' ? <Info size={14} /> : <AlertTriangle size={14} />}
                <div className="grow">
                  <div className="selectable">{blocked.text}</div>
                  {blocked.reason === 'no-pages' && <div style={{ marginTop: 6 }}>{estimateInput(first.formatId, first.formatLabel)}</div>}
                </div>
                {blocked.reason !== 'no-pages' && (
                  <button className="btn small where" onClick={() => goTo({ view: 'book', tab: 'editions', field: `edition.${first.formatId}.${blocked.reason === 'pages' ? 'platforms' : 'trim'}` })}>Open Book, Formats</button>
                )}
              </div>
            </div>
          );
        }
        // A price typed below the lowest is said under its own box.
        const tableProblems = [...new Set(rows.flatMap((r) => r.problems))].filter((p) => !/is below the lowest price/.test(p));
        return (
          <div className="card" key={title} style={{ marginTop: 12 }}>
            <div className="row">
              <h2 className="grow" style={{ margin: 0 }}>{title}</h2>
              {first.pages !== null && <span className="badge" title={first.pagesEstimated ? 'An estimate: build the interior on Export for the exact number' : 'From the last build'}>{first.pagesEstimated ? 'about ' : ''}{first.pages} pages</span>}
              {calc && <button className="btn small" title="Compare one price with the platform's own calculator" onClick={() => void host.ui?.openExternal(calc)}><ExternalLink size={12} /> Official calculator</button>}
            </div>
            {/* Each problem once, above the rows. */}
            {tableProblems.map((p, i) => <div key={i} className="notice fail small" style={{ marginTop: 6 }}><CircleAlert size={14} /> <span className="selectable">{p}</span></div>)}
            <table className="table prices">
              <thead>
                <tr>
                  <th>Marketplace</th>
                  {first.kind === 'print' && <th className="right" title={HEADS.printing}>Printing</th>}
                  <th className="right" title={HEADS.lowest}>Lowest price</th>
                  <th className="right" title={HEADS.yours}>Your price</th>
                  <th className="right" title={HEADS.earned}>Earned per copy <HelpLink topic="royalty" label="" /></th>
                  <th className="right" title={HEADS.reader}>Reader pays</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td><b>{r.marketLabel}</b> <span className="faint">{r.currency}</span></td>
                    {r.kind === 'print' && <td className="right" title={r.costBasis}>{r.cost === null ? '' : r.cost.toFixed(r.decimals)}</td>}
                    <td className="right">{r.minimum === null ? '' : r.minimum.toFixed(r.decimals)}</td>
                    <td className="right">
                      <span className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <input
                          className={`input price${r.problems.length ? ' invalid' : ''}`} type="number" min={0} step={r.decimals ? 0.01 : 1}
                          value={r.overridden ? settings.overrides[r.key] : ''} placeholder={r.price === null ? '' : r.price.toFixed(r.decimals)}
                          title="Type a price to fix it; clear the field to follow the lowest price again"
                          aria-label={`Your price in ${r.marketLabel} (${r.currency})${r.price === null ? '' : `, ${r.overridden ? 'now' : 'suggested'} ${r.price.toFixed(r.decimals)}`}`}
                          onChange={(e) => change((s) => { if (e.target.value === '') delete s.overrides[r.key]; else s.overrides[r.key] = Math.max(0, Number(e.target.value)); })}
                        />
                        {r.overridden && <button aria-label="Back to the suggested price" className="btn ghost icon small" title="Back to the suggested price" onClick={() => change((s) => { delete s.overrides[r.key]; })}><RotateCcw size={12} /></button>}
                      </span>
                      {r.overridden && r.price !== null && r.minimum !== null && r.price < r.minimum - 1e-9 && (
                        <div className="small price-low" role="alert">Too low. {r.platformName}&apos;s lowest price here is {r.minimum.toFixed(r.decimals)}.</div>
                      )}
                    </td>
                    <td className="right">
                      {r.earnings === null ? '' : <span style={{ color: r.earnings < 0 ? 'var(--fail)' : undefined }}>{r.earnings.toFixed(r.decimals)}</span>}
                      {/* IngramSpark pays no royalty: what is left is the list price less the discount, its fee and the printing. */}
                      {r.rate !== null && <span className="faint small" title={r.rateNote || undefined}> {Math.round(r.rate * 100)}% {r.platform === 'ingramspark' ? 'share' : `royalty${r.plan ? ' plan' : ''}`}</span>}
                      {r.earningsBase !== null && r.currency !== base && <div className="faint small">{base} {r.earningsBase.toFixed(2)}</div>}
                      {r.authorEarnings !== null && r.publisherEarnings !== null && r.earnings !== null && r.earnings > 0 && (
                        <div className="faint small" title="How the earnings of a copy are split, in the proportion of the two margins">
                          author {r.authorEarnings.toFixed(r.decimals)} · publisher {r.publisherEarnings.toFixed(r.decimals)}
                        </div>
                      )}
                    </td>
                    <td className="right">
                      {r.price === 0 ? <span className="badge ok">Free</span> : money(r.shelf, r)}
                      {r.shelfBase !== null && r.currency !== base && r.price !== 0 && <div className="faint small">{base} {r.shelfBase.toFixed(2)}</div>}
                      {r.shelfTaxNote && r.price !== 0 && <div className="faint small">{r.shelfTaxNote}</div>}
                    </td>
                    <td style={{ width: 26 }}>
                      {r.problems.length > 0
                        ? <span title={r.problems.join('\n')}><CircleAlert size={15} color="var(--fail)" /></span>
                        : r.notes.length > 0 ? <span title={r.notes.join('\n')}><Info size={15} className="dim" /></span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {first.platform === 'ingramspark' && <div className="small dim" style={{ marginTop: 6 }}>{first.kind === 'print' ? 'Your share of a copy: the list price less the wholesale discount, IngramSpark\'s fee and the printing. IngramSpark pays no royalty.' : 'Your share of a copy: the part of the list price IngramSpark passes on to you. IngramSpark pays no royalty.'}</div>}
            {[...new Set(rows.filter((r) => r.platform === 'ingramspark').flatMap((r) => r.notes))].slice(0, 4).map((n, i) => <div key={i} className="small dim" style={{ marginTop: 6 }}>{n}</div>)}
          </div>
        );
      })}

      {plan && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Good to know</h2>
          <div className="row wrap small" style={{ gap: '4px 14px', marginBottom: 8 }}>
            <span className="dim">Words on this page:</span>
            <HelpLink topic="list-price" label="List price" />
            <HelpLink topic="printing-cost" label="Printing cost" />
            <HelpLink topic="royalty" label="Royalty" />
            <HelpLink topic="wholesale-discount" label="Wholesale discount" />
            <HelpLink topic="expanded-distribution" label="Expanded Distribution" />
          </div>
          <ul className="selectable small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
            {plan.notes.map((n, i) => <li key={i}>{n}</li>)}
            <li>Amounts in {base} use the exchange rates of {plan.ratesDate ?? 'an unknown date'} from the currency table (Settings, Platform rules). Platforms pay in their own currencies and use their own rates.</li>
            <li>Printing costs and royalty rates are read from the platform rules (Settings, Platform rules). Compare one price of each format with the platform's own calculator before you publish.</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** An amount per copy: a number field with ready-made amounts underneath. 0 is always allowed. */
function MarginField({ label, value, name, onChange }: { label: string; value: number; name: string; onChange: (v: number) => void }) {
  return (
    <Field label={label} name={name}>
      <input className="input" type="number" min={0} step={0.1} value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} />
      <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
        {MARGIN_PRESETS.map((p) => (
          <button key={p} className={`btn small${Math.abs(value - p) < 0.001 ? ' primary' : ''}`} onClick={() => onChange(p)}>
            {p === 0 ? 'Nothing' : p.toFixed(2)}
          </button>
        ))}
      </div>
    </Field>
  );
}
