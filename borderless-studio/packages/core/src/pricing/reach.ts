/**
 * The "Reach First" price plan: for every edition, platform and marketplace,
 * the lowest list price the platform accepts, so that the book costs readers
 * as little as possible, optionally plus a fixed amount per copy. All rates, costs, thresholds and taxes are read from the spec
 * files; nothing here is a platform number.
 */
import type { Book, BookFormat, PlatformId } from '../model/book';
import { findTrim, inkPaperFor, trimAvailability, type SpecSet } from '../specs';
import { leftOutLines, leftOutPlatforms } from '../metadata/platforms';
import type { EbookMarket, PlatformSpec, PrintMarket } from '../specs/schema';
import { bestKdpPlan, kdpEbookRoyalty, kdpLowestPrice, type KdpPlan } from './ebook';
import { applyEnding, ceilMoney, convert, roundMoney } from './money';
import { placeName } from '../util/text';
import { authorShareOf, totalMargin, type PricingSettings } from './model';
import { minimumListPrice, printCost, printEarnings, shelfPrice, type PrintTerms } from './print';

export interface PriceRow {
  /** "edition/platform/marketplace": the key for overrides. */
  key: string;
  kind: 'print' | 'ebook';
  formatId: string;
  formatLabel: string;
  platform: PlatformId;
  platformName: string;
  marketId: string;
  marketLabel: string;
  currency: string;
  decimals: number;
  pages: number | null;
  /** The page count is an estimate (typed in, or worked out from the word count), not from a built interior. */
  pagesEstimated: boolean;
  /** Printing cost of one copy; null for ebooks or when unknown. */
  cost: number | null;
  costBasis: string;
  /** The lowest list price the platform accepts. */
  minimum: number | null;
  /** The list price to enter: the minimum plus the margin, rounded up to the chosen ending, or the price fixed by hand. */
  price: number | null;
  overridden: boolean;
  /** What the publisher receives per copy at that price, in the marketplace currency and in the base currency. */
  earnings: number | null;
  earningsBase: number | null;
  /** The author's and the publisher's parts of the earnings, in the marketplace currency. */
  authorEarnings: number | null;
  publisherEarnings: number | null;
  /** The same in the base currency. */
  authorEarningsBase: number | null;
  publisherEarningsBase: number | null;
  /** Share of the list price the publisher keeps before printing cost (0.6 = 60%). */
  rate: number | null;
  /** How the platform works out its share, in words, for the hover text of the rate. */
  rateNote: string;
  /** What the reader pays, tax included, in the marketplace currency and in the base currency. */
  shelf: number | null;
  shelfBase: number | null;
  /** The tax beside the list price: "plus 7% tax at the checkout" or "includes 10% tax". */
  taxNote: string;
  /** The tax beside what the reader pays, which always includes it: "includes 7% tax added at the checkout". */
  shelfTaxNote: string;
  /** KDP ebooks: the royalty plan the price falls under. */
  plan?: KdpPlan;
  notes: string[];
  problems: string[];
}

/** A table that cannot be priced, with the one sentence the screen shows instead of its rows. */
export interface BlockedTable {
  formatId: string;
  platform: PlatformId;
  /** 'no-pages': the page count is not known yet. 'pages': the printer does not print this many pages. 'not-offered': not at this size, paper and ink. */
  reason: 'no-pages' | 'pages' | 'not-offered';
  text: string;
}

export interface ReachPlan {
  rows: PriceRow[];
  /** Tables that cannot be priced, each with one sentence that says why and what to do. */
  blocked: BlockedTable[];
  /** Platforms left out because they do not accept the book's language: one line each. */
  leftOut: string[];
  /** Things to know, shown above the table. */
  notes: string[];
  warnings: string[];
  baseCurrency: string;
  ratesDate: string | null;
}

export interface ReachInput {
  book: Book;
  specs: SpecSet;
  settings: PricingSettings;
  /** Page counts from the latest interior builds: pages[editionId][platform]. */
  pages?: Record<string, Partial<Record<PlatformId, number>>>;
  /** Size of the latest EPUB in megabytes. */
  ebookFileSizeMB?: number | null;
  baseCurrency?: string;
}

const taxNote = (m: { listPriceIncludesTax: boolean; taxPercent: number | null }): string => {
  if (!m.taxPercent) return '';
  return m.listPriceIncludesTax ? `includes ${m.taxPercent}% tax` : `plus ${m.taxPercent}% tax at the checkout`;
};

/** The reader's price always includes the tax: say when the shop adds it. */
const shelfTaxNote = (m: { listPriceIncludesTax: boolean; taxPercent: number | null }): string => {
  if (!m.taxPercent) return '';
  return m.listPriceIncludesTax ? `includes ${m.taxPercent}% tax` : `includes ${m.taxPercent}% tax added at the checkout`;
};

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

/** How a platform's share of a printed book is worked out, in words. */
function printRateNote(name: string, terms: PrintTerms, currency: string, decimals: number, lowestDiscount = false): string {
  if (terms.model === 'tiered' && terms.tiers?.length) {
    const parts = terms.tiers.map((t, i) => {
      if (t.below !== undefined) return `${pct(t.rate)} of the list price below ${currency} ${t.below.toFixed(decimals)}`;
      const prev = terms.tiers![i - 1]?.below;
      return prev !== undefined ? `${pct(t.rate)} from ${currency} ${prev.toFixed(decimals)}` : `${pct(t.rate)} of the list price`;
    });
    return `${name} pays ${parts.join(' and ')}; printing is then taken off.`;
  }
  if (terms.model === 'fixed') return `${name} pays ${pct(terms.fixedRate ?? 0)} of the list price; printing is then taken off.`;
  const discount = lowestDiscount ? `the ${pct(terms.discount ?? 0)} wholesale discount (the lowest ${name} allows here)` : `your ${pct(terms.discount ?? 0)} wholesale discount`;
  return `${name} pays the list price less ${discount} and its ${pct(terms.fee ?? 0)} fee; printing is then taken off.`;
}

/** "Amazon KDP cannot print this paperback: ..." The sentence a table shows instead of its rows. */
function blockedText(input: ReachInput, format: BookFormat, platform: PlatformId, spec: PlatformSpec, pages: number | null, estimated: boolean): BlockedTable | null {
  const type = format.type as 'paperback' | 'hardcover';
  const name = spec.displayName;
  const label = (format.label || format.id).toLowerCase();
  const avail = trimAvailability(spec, format);
  if (!avail.trim || !avail.option || !avail.pages) {
    const why = avail.problem ?? `${name} does not offer this page size, paper and ink.`;
    return { formatId: format.id, platform, reason: 'not-offered', text: `${name} cannot print this ${type}. ${why} Choose another page size, paper or ink under Book, Formats, or untick ${name} for this format.` };
  }
  if (pages === null) {
    return { formatId: format.id, platform, reason: 'no-pages', text: `The price depends on the number of pages. Build the ${label} on Export, or type an estimate of its pages.` };
  }
  const { min, max } = avail.pages;
  if (pages < min || pages > max) {
    const has = estimated ? `it will have about ${pages} pages` : `it has ${pages} pages`;
    const what = pages < min ? 'Add pages' : 'Choose a larger page size or a smaller type size';
    return { formatId: format.id, platform, reason: 'pages', text: `${name} cannot print this ${type}: ${has} and ${name} prints ${min} to ${max} pages at this size and paper. ${what}, or untick ${name} for this format.` };
  }
  return null;
}

function printRows(input: ReachInput, format: BookFormat, platform: PlatformId, spec: PlatformSpec, plan: ReachPlan): void {
  const pricing = spec.pricing.print;
  const type = format.type as 'paperback' | 'hardcover';
  if (!pricing || !spec.print?.formats[type]) return;
  const { settings, specs } = input;
  const base = plan.baseCurrency;
  const option = inkPaperFor(spec, format);
  const trim = findTrim(spec, type, format.trim);
  const pages = input.pages?.[format.id]?.[platform] ?? settings.pagesEstimate[format.id] ?? null;
  const pagesKnown = Boolean(input.pages?.[format.id]?.[platform]);
  const blocked = blockedText(input, format, platform, spec, pages, !pagesKnown);
  if (blocked) plan.blocked.push(blocked);
  let skipped = 0;
  for (const market of pricing.marketplaces) {
    const key = `${format.id}/${platform}/${market.id}`;
    if (settings.hidden.includes(`${platform}/${market.id}`)) continue;
    // Not every format is sold in every marketplace (KDP hardcovers are not sold on Amazon.com.au, for example).
    if (pricing.rateModel === 'tiered' && !market.royaltyTiers?.[type]) { skipped++; continue; }
    const row: PriceRow = {
      key, kind: 'print', formatId: format.id, formatLabel: format.label || format.id, platform, platformName: spec.displayName,
      marketId: market.id, marketLabel: market.label, currency: market.currency, decimals: market.decimals, pages, pagesEstimated: pages !== null && !pagesKnown,
      cost: null, costBasis: '', minimum: null, price: null, overridden: false, earnings: null, earningsBase: null, rate: null, rateNote: '',
      authorEarnings: null, publisherEarnings: null, authorEarningsBase: null, publisherEarningsBase: null,
      shelf: null, shelfBase: null, taxNote: taxNote(market), shelfTaxNote: shelfTaxNote(market), notes: [], problems: [],
    };
    plan.rows.push(row);
    if (!option || !trim) {
      row.problems.push(`${spec.displayName} does not offer this trim size, paper and ink.`);
      continue;
    }
    if (pages === null) {
      row.problems.push('Build the interior on Export, or type an estimate of the page count, to know the printing cost.');
      continue;
    }
    if (!pagesKnown) row.notes.push(`Uses an estimate of ${pages} pages. Build the interior on Export for the exact number.`);
    // Printing cost: from the cost table, or typed in by hand where the platform publishes none.
    const typed = format.platformOptions[platform]?.printCost?.[market.currency];
    const group = type === 'hardcover' && format.binding === 'dust-jacket' && market.costs[type]?.[`${option.costGroup}@dust-jacket`] ? `${option.costGroup}@dust-jacket` : option.costGroup;
    const cost = typed !== undefined ? { cost: typed, basis: 'typed in from the platform calculator' } : printCost(market, type, group, trim.costClass ?? 'regular', pages);
    if (cost.cost === null) {
      row.problems.push(('problem' in cost && cost.problem) || 'The printing cost is not known.');
      continue;
    }
    row.cost = cost.cost;
    row.costBasis = cost.basis;

    const terms: PrintTerms = { model: pricing.rateModel };
    let lowestDiscount = false;
    if (pricing.rateModel === 'tiered') terms.tiers = market.royaltyTiers![type]!;
    else if (pricing.rateModel === 'fixed') terms.fixedRate = market.fixedRate ?? 0;
    else {
      // No discount typed in: each market uses the lowest one the platform publishes for it.
      const chosen = settings.ingramDiscountPercent;
      const percent = chosen ?? market.discount?.min ?? null;
      if (percent === null) {
        row.problems.push(`The platform rules give no lowest wholesale discount for ${placeName(market.label)}. Type the discount your ${spec.displayName} account uses under Publish, Prices.`);
        continue;
      }
      lowestDiscount = chosen === null;
      terms.discount = percent / 100;
      terms.fee = market.feePercentOfList / 100;
      if (chosen !== null && market.discount && chosen < market.discount.min) {
        const published: PrintTerms = { ...terms, discount: market.discount.min / 100 };
        const alt = applyEnding(minimumListPrice(cost.cost, published, 0, market.decimals), settings.ending, market.decimals);
        row.notes.push(`Your ${chosen}% discount is below the published minimum of ${market.discount.min}% for ${placeName(market.label)}. If your account does not allow it, the lowest price becomes ${alt.toFixed(market.decimals)}.`);
      }
      if (chosen !== null && market.discount && chosen > market.discount.max) row.problems.push(`The discount cannot be above ${market.discount.max}% in ${placeName(market.label)}.`);
    }
    const margin = marginIn(settings, market.currency, specs);
    row.minimum = minimumListPrice(cost.cost, terms, 0, market.decimals);
    let price = applyEnding(minimumListPrice(cost.cost, terms, margin, market.decimals), settings.ending, market.decimals);
    const max = market.maxListPrice[type];
    if (max !== undefined && price > max) {
      row.problems.push(`The price would be above the highest list price ${spec.displayName} accepts here (${max}).`);
      price = max;
    }
    const fixed = settings.overrides[key];
    if (fixed !== undefined) {
      row.overridden = true;
      price = fixed;
      if (fixed < row.minimum - 1e-9) row.problems.push(`${fixed.toFixed(market.decimals)} is below the lowest price ${spec.displayName} accepts here (${row.minimum.toFixed(market.decimals)}).`);
    }
    row.price = price;
    const earned = printEarnings(price, cost.cost, terms, market.decimals);
    row.earnings = earned.earnings;
    row.rate = earned.rate;
    row.rateNote = printRateNote(spec.displayName, terms, market.currency, market.decimals, lowestDiscount);
    row.shelf = shelfPrice(price, market);
    const eb = convert(earned.earnings, market.currency, base, specs.currencies);
    const sb = convert(row.shelf, market.currency, base, specs.currencies);
    row.earningsBase = eb === null ? null : roundMoney(eb, 2);
    row.shelfBase = sb === null ? null : roundMoney(sb, 2);
    splitEarnings(row, settings);
    if (pricing.rateModel === 'tiered') {
      const tiers = terms.tiers!;
      const threshold = tiers.find((t) => t.below !== undefined)?.below;
      if (threshold !== undefined) row.notes.push(`${Math.round(earned.rate * 100)}% royalty rate: ${price < threshold ? 'below' : 'at or above'} the ${threshold.toFixed(market.decimals)} threshold.`);
    }
  }
  if (skipped > 0) {
    const names = pricing.marketplaces.filter((m) => pricing.rateModel === 'tiered' && !m.royaltyTiers?.[type]).map((m) => m.label);
    plan.notes.push(`${spec.displayName} does not sell ${type} books in: ${names.join(', ')}.`);
  }
}

/** The two margins together, in a marketplace currency. */
function marginIn(settings: PricingSettings, currency: string, specs: SpecSet): number {
  const total = totalMargin(settings);
  return total > 0 ? (convert(total, settings.marginCurrency, currency, specs.currencies) ?? 0) : 0;
}

/** Split what a copy earns between the author and the publisher, in the proportion of their margins. */
function splitEarnings(row: PriceRow, settings: PricingSettings): void {
  const share = authorShareOf(settings);
  const part = (v: number | null, decimals: number) => {
    if (v === null) return [null, null] as const;
    const author = roundMoney(v * share, decimals);
    return [author, roundMoney(v - author, decimals)] as const;
  };
  [row.authorEarnings, row.publisherEarnings] = part(row.earnings, row.decimals);
  [row.authorEarningsBase, row.publisherEarningsBase] = part(row.earningsBase, 2);
}

function kdpEbookPrice(market: EbookMarket, sizeMB: number, select: boolean, margin: number): { price: number; plan: KdpPlan } | null {
  const lowest = kdpLowestPrice(market, sizeMB, select);
  if (!lowest) return null;
  if (margin <= 0) return lowest;
  // The lowest price whose royalty reaches the margin, on whichever plan gets there first.
  const tax = market.listPriceIncludesTax && market.taxPercent ? 1 + market.taxPercent / 100 : 1;
  let best: { price: number; plan: KdpPlan } | null = null;
  for (const plan of ['35', '70'] as KdpPlan[]) {
    const p = market.plans[plan];
    if (!p || (p.requiresExclusive && !select)) continue;
    const floor = kdpEbookRoyalty(market, plan, 0, sizeMB, select).min;
    const needed = ceilMoney((margin / p.rate + p.deliveryPerMB * sizeMB) * tax, market.decimals);
    const price = Math.max(floor, needed);
    if (price > p.max) continue;
    if (!best || price < best.price) best = { price, plan };
  }
  return best ?? lowest;
}

function ebookRows(input: ReachInput, format: BookFormat, platform: PlatformId, spec: PlatformSpec, plan: ReachPlan): void {
  const pricing = spec.pricing.ebook;
  if (!pricing) return;
  const { settings, specs } = input;
  const base = plan.baseCurrency;
  const sizeMB = settings.ebookFileSizeMB ?? input.ebookFileSizeMB ?? 1;
  const blank = (marketId: string, label: string, currency: string, decimals: number): PriceRow => ({
    key: `${format.id}/${platform}/${marketId}`, kind: 'ebook', formatId: format.id, formatLabel: format.label || format.id, platform, platformName: spec.displayName,
    marketId, marketLabel: label, currency, decimals, pages: null, pagesEstimated: false, cost: null, costBasis: '', minimum: null, price: null, overridden: false,
    earnings: null, earningsBase: null, rate: null, rateNote: '', shelf: null, shelfBase: null, taxNote: '', shelfTaxNote: '', notes: [], problems: [],
    authorEarnings: null, publisherEarnings: null, authorEarningsBase: null, publisherEarningsBase: null,
  });
  const finish = (row: PriceRow) => {
    if (row.earnings !== null) {
      const eb = convert(row.earnings, row.currency, base, specs.currencies);
      row.earningsBase = eb === null ? null : roundMoney(eb, 2);
    }
    if (row.shelf !== null) {
      const sb = convert(row.shelf, row.currency, base, specs.currencies);
      row.shelfBase = sb === null ? null : roundMoney(sb, 2);
    }
    splitEarnings(row, settings);
    plan.rows.push(row);
  };

  if (pricing.model === 'kdp') {
    for (const market of pricing.marketplaces) {
      if (settings.hidden.includes(`${platform}/${market.id}`)) continue;
      const row = blank(market.id, market.label, market.currency, market.decimals);
      row.taxNote = taxNote(market);
      row.shelfTaxNote = shelfTaxNote(market);
      const margin = marginIn(settings, market.currency, specs);
      const lowest = kdpLowestPrice(market, sizeMB, settings.kdpSelect);
      const target = kdpEbookPrice(market, sizeMB, settings.kdpSelect, margin);
      if (!lowest || !target) {
        row.problems.push(`The platform rules of ${spec.displayName} have no price limits for this marketplace. Check them under Settings, Platform rules.`);
        finish(row);
        continue;
      }
      row.minimum = lowest.price;
      // Ebook price lists move in familiar steps; the ending is only applied when a margin lifts the price off the floor.
      let price = margin > 0 ? Math.max(target.price, applyEnding(target.price, settings.ending, market.decimals)) : target.price;
      const fixed = settings.overrides[row.key];
      if (fixed !== undefined) { row.overridden = true; price = fixed; }
      const result = bestKdpPlan(market, price, sizeMB, settings.kdpSelect);
      if (!result) {
        const why = kdpEbookRoyalty(market, '35', price, sizeMB, settings.kdpSelect);
        row.problems.push(why.reason ?? 'This price is outside the limits of every royalty plan.');
        row.price = price;
        finish(row);
        continue;
      }
      row.price = price;
      row.plan = result.plan;
      row.rate = market.plans[result.plan].rate;
      row.rateNote = `${spec.displayName} pays ${pct(row.rate)} of the list price on the ${result.plan}% royalty plan${result.plan === '70' ? ', less a delivery cost for the size of the file' : ''}.`;
      row.earnings = result.royalty;
      row.shelf = price;
      if (result.deliveryCost > 0) row.notes.push(`Delivery cost of ${result.deliveryCost.toFixed(market.decimals)} for a ${sizeMB.toFixed(1)} MB file is taken off before the 70% is worked out.`);
      if (market.note) row.notes.push(market.note);
      finish(row);
    }
    if (!pricing.freeAllowed && pricing.freeNote) plan.notes.push(pricing.freeNote);
    if (pricing.priceMatchNote) plan.notes.push(pricing.priceMatchNote);
    return;
  }

  // One price, the author receives a share of it.
  const currency = pricing.currency ?? 'USD';
  const row = blank('ALL', 'All stores', currency, 2);
  const share = pricing.authorShare ?? null;
  const margin = marginIn(settings, currency, specs);
  const floor = pricing.minPrice ?? 0;
  let price: number;
  if (settings.freeEbook && pricing.freeAllowed) {
    price = 0;
    row.minimum = 0;
  } else {
    row.minimum = pricing.freeAllowed ? 0 : floor;
    price = share ? Math.max(floor, applyEnding(ceilMoney(margin / share, 2), settings.ending, 2)) : floor;
  }
  const fixed = settings.overrides[row.key];
  if (fixed !== undefined) {
    row.overridden = true;
    price = fixed;
    if (fixed > 0 && fixed < floor - 1e-9) row.problems.push(`Prices between 0.01 and ${(floor - 0.01).toFixed(2)} are not accepted.`);
  }
  if (pricing.maxPrice !== undefined && price > pricing.maxPrice) row.problems.push(`The highest price accepted is ${pricing.maxPrice}.`);
  row.price = price;
  row.shelf = price;
  row.rate = share;
  if (share !== null) row.rateNote = `${spec.displayName} pays you ${pct(share)} of the price.`;
  row.earnings = share !== null ? roundMoney(price * share, 2) : null;
  if (pricing.freeNote) row.notes.push(pricing.freeNote);
  if (pricing.priceMatchNote) row.notes.push(pricing.priceMatchNote);
  if (share !== null && spec.platform === 'ingramspark') row.notes.push('The share is of the net amount IngramSpark receives from each retailer, so the real figure is lower than shown.');
  finish(row);
}

export function buildReachPlan(input: ReachInput): ReachPlan {
  const { book, specs, settings } = input;
  const plan: ReachPlan = {
    rows: [], blocked: [], leftOut: [], notes: [], warnings: [], baseCurrency: input.baseCurrency ?? specs.currencies?.base ?? 'AUD', ratesDate: specs.currencies?.date ?? null,
  };
  // A platform that refuses the book's language is left out, with one line.
  const left = leftOutPlatforms(book, specs.platforms);
  plan.leftOut = leftOutLines(left);
  for (const format of book.formats) {
    if (!format.enabled) continue;
    for (const platform of format.platforms) {
      const spec = specs.platforms[platform];
      if (!spec) continue;
      if (left.some((l) => l.formatId === format.id && l.platform === platform)) continue;
      if (format.type === 'ebook') ebookRows(input, format, platform, spec, plan);
      else printRows(input, format, platform, spec, plan);
    }
  }
  plan.notes = [...new Set(plan.notes)];
  // Things that undermine a low price or break a platform rule.
  const printOnKdp = book.formats.some((f) => f.enabled && f.type !== 'ebook' && f.platforms.includes('kdp'));
  const printOnIngram = book.formats.some((f) => f.enabled && f.type !== 'ebook' && f.platforms.includes('ingramspark'));
  if (printOnKdp && printOnIngram) plan.notes.push('The same book is on KDP and IngramSpark: keep KDP Expanded Distribution switched off, as both platforms require.');
  const ingram = specs.platforms.ingramspark?.pricing.print;
  if (printOnIngram && ingram) {
    const lowestMin = Math.min(...ingram.marketplaces.map((m) => m.discount?.min ?? 100));
    if (settings.ingramDiscountPercent !== null && settings.ingramDiscountPercent < lowestMin) {
      plan.warnings.push(`A wholesale discount of ${settings.ingramDiscountPercent}% is below every minimum IngramSpark publishes (${[...new Set(ingram.marketplaces.map((m) => `${m.discount?.min}% in ${placeName(m.label)}`))].join(', ')}). Check on the title setup page what your account allows before relying on these prices.`);
    }
  }
  if (!specs.currencies) plan.warnings.push('No currency table was found, so amounts cannot be shown in your own currency.');
  if (totalMargin(settings) === 0) {
    plan.notes.unshift('Lowest prices: neither the publisher nor the author takes anything extra, so every price is the lowest the platform accepts. The few cents a copy may still earn go to the author.');
  } else if (settings.publisherMargin === 0) {
    plan.notes.unshift('The publisher takes nothing: everything a copy earns goes to the author.');
  } else if (settings.authorMargin === 0) {
    plan.notes.unshift('The author has chosen to take nothing: what a copy earns stays with the publisher to cover publishing costs.');
  }
  if (settings.freeEbook) plan.notes.push('Free ebook: the price is 0 wherever a store allows it. Amazon does not allow a free price; there the lowest price is used.');
  return plan;
}
