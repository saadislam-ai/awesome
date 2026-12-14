/**
 * Reading a cover template PDF from a platform (IngramSpark sends one for a
 * given ISBN, page count and paper). Only the document size is read here: it
 * is the size the finished cover file must have. The spine width is printed
 * on the template as text and is typed in by the user, so that no number is
 * ever guessed from a file layout that the platform may change.
 */
import { PDFDocument } from 'pdf-lib';
import { ownInteriorInUse, type BookFormat } from '../model/book';
import { blankPagesNeeded } from '../pdf/own';
import { interiorRules } from '../specs';
import type { PlatformSpec } from '../specs/schema';

export interface TemplateInfo {
  widthIn: number;
  heightIn: number;
  pages: number;
}

export async function readCoverTemplate(bytes: Uint8Array): Promise<TemplateInfo> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    throw new Error('This file could not be read as a PDF. Choose the template PDF the platform sent you.');
  }
  if (doc.getPageCount() === 0) throw new Error('The template PDF has no pages.');
  const { width, height } = doc.getPage(0).getSize();
  const round = (pt: number) => Math.round((pt / 72) * 1000) / 1000;
  return { widthIn: round(width), heightIn: round(height), pages: doc.getPageCount() };
}

/**
 * The page count to ask a platform's cover template generator for, when the
 * format uses an interior PDF of the publisher's own: the pages of that PDF
 * with the blank pages the platform needs at the end. Null when the format is
 * typeset from the manuscript (its page count is known once it is built).
 */
export function ownInteriorPages(spec: PlatformSpec, format: Pick<BookFormat, 'type' | 'ownInterior'>): { pages: number; blanks: number; name: string } | null {
  const own = ownInteriorInUse(format);
  if (!own || own.pages <= 0 || format.type === 'ebook' || !spec.print?.formats[format.type]) return null;
  const blanks = blankPagesNeeded(own.pages, own.lastPageBlank, interiorRules(spec, format.type));
  return { pages: own.pages + blanks, blanks, name: own.name || own.file.split('/').pop() || '' };
}
