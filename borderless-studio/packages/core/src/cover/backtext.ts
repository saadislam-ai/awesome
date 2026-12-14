/**
 * Texts for the back cover that the book already has elsewhere. An empty
 * "Back cover text" is filled from the description of the listing (Publish,
 * Listing), and an empty "About the author" from the About the Author page of
 * the book (or else the author text of the listing), so the same words are
 * not typed twice. The design remembers where a text came from: a copy that
 * was not changed by hand follows its source when the source changes, a text
 * typed on the Cover screen is never replaced, and a box emptied on purpose
 * stays empty.
 */
import { inlineText } from '../markdown/ir';
import { parseMarkdown } from '../markdown/parse';
import { ListingSchema } from '../metadata/listing';
import { walkBinder, type Binder } from '../model/book';
import { LAYOUT } from '../project/layout';
import type { Project } from '../project/store';
import type { CoverDesign } from './model';

export interface BackCoverSources {
  /** The description of the listing, as typed there. */
  description: string;
  /** The first paragraph of the About the Author page. */
  aboutPage: string;
  /** "About the author" of the listing. */
  listingBio: string;
}

/**
 * The first paragraph of a page of the manuscript, as the book prints it: each line is a paragraph, and a line
 * break inside a paragraph becomes a space. Headings, pictures, notes and comments are left out.
 */
export function firstParagraph(markdown: string): string {
  for (const block of parseMarkdown(markdown).blocks) {
    if (block.t !== 'p') continue;
    const text = inlineText(block.c).replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return '';
}

/** The first About the Author page of the book that is part of the exported text. */
export function aboutPageNode(binder: Binder): string | null {
  let found: string | null = null;
  walkBinder(binder.roots, (node) => {
    if (found) return false;
    // A page left out of the book is not used, nor is anything inside a part or chapter left out.
    if (node.include === false) return false;
    if (node.kind === 'about-author' && node.file) found = node.id;
  });
  return found;
}

/** Read the texts the back cover can be filled from. A missing page or listing gives empty texts. */
export async function readBackCoverSources(project: Project): Promise<BackCoverSources> {
  const listing = ListingSchema.safeParse(await project.readData<unknown>(LAYOUT.listing, {}).catch(() => ({})));
  const id = aboutPageNode(project.binder);
  const about = id ? await project.readDoc(id).catch(() => '') : '';
  return {
    description: listing.success ? listing.data.description.trim() : '',
    aboutPage: firstParagraph(about),
    listingBio: listing.success ? listing.data.authorBio.trim() : '',
  };
}

/**
 * Fill the empty back cover texts of a design from the sources, and keep a
 * copy that was not changed by hand in step with its source. Returns the
 * design unchanged (the same object) when nothing changes.
 */
export function fillBackCover(design: CoverDesign, sources: BackCoverSources): CoverDesign {
  const back = { ...design.back };
  let changed = false;
  const blurbSource = sources.description;
  if (blurbSource && ((!back.blurb.trim() && back.blurbFrom !== 'none') || (back.blurbFrom === 'listing' && back.blurb !== blurbSource))) {
    back.blurb = blurbSource;
    back.blurbFrom = 'listing';
    changed = true;
  }
  const bioSource: { text: string; from: 'about-page' | 'listing' } | null = sources.aboutPage
    ? { text: sources.aboutPage, from: 'about-page' }
    : sources.listingBio ? { text: sources.listingBio, from: 'listing' } : null;
  const bioFollows = back.bioFrom === 'about-page' || back.bioFrom === 'listing';
  if (bioSource && ((!back.bio.trim() && back.bioFrom !== 'none') || (bioFollows && (back.bio !== bioSource.text || back.bioFrom !== bioSource.from)))) {
    back.bio = bioSource.text;
    back.bioFrom = bioSource.from;
    changed = true;
  }
  return changed ? { ...design, back } : design;
}
