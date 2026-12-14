/**
 * Page counts estimated from the word count, for print formats that have not
 * been built yet, so prices can be shown before the first build. Prices and
 * Ready? use the same numbers. The estimates are used on screen only and are
 * never saved; a number the publisher typed in wins over them.
 */
import { countSections, estimateFormatPages, type PricingSettings, type Project } from '@borderless/core';

export interface AutoPages {
  words: number;
  /** Format id to estimated pages. */
  pages: Record<string, number>;
}

export async function autoPageEstimates(project: Project): Promise<AutoPages> {
  const words = await project.manuscriptWords().catch(() => 0);
  const sections = countSections(project.binder);
  const pages: Record<string, number> = {};
  if (words > 0) {
    for (const f of project.book.formats) {
      if (!f.enabled || f.type === 'ebook') continue;
      const n = estimateFormatPages(project.book, f.id, words, sections);
      if (n) pages[f.id] = n;
    }
  }
  return { words, pages };
}

/** The pricing settings with the estimates filled in where no number was typed. */
export function withAutoEstimates(settings: PricingSettings, auto: AutoPages | null): PricingSettings {
  return { ...settings, pagesEstimate: { ...(auto?.pages ?? {}), ...settings.pagesEstimate } };
}
