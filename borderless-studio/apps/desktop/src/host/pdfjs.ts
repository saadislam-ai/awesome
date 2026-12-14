/**
 * Where the PDF reader (PDF.js, used to import manuscripts sent as PDFs)
 * finds its files in the web view. Vite copies them into the built app, so
 * everything works offline; nothing is fetched until the first PDF is opened.
 *
 * - The worker file: PDF.js reads the PDF in a separate thread, so the
 *   screen stays responsive while a long book is read. The app's content
 *   security policy allows workers from the app itself (worker-src 'self').
 * - The character maps (1.2 MB in 168 small files): only PDFs made by older
 *   East Asian software need them, but without them such a PDF has no
 *   readable text at all. Each is copied as a separate file (never inlined
 *   into the app's code) and read only when a PDF asks for it by name.
 * - The standard fonts and the picture decoders of PDF.js are not bundled:
 *   the import reads text, it never draws a page.
 */
import { configurePdfJs } from '@borderless/core';
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

const CMAP_DIR = '../../../../node_modules/pdfjs-dist/cmaps/';
const cMapUrls = import.meta.glob('../../../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url&no-inline', import: 'default', eager: true }) as Record<string, string>;

configurePdfJs({
  workerSrc,
  cMap: async (name) => {
    const url = cMapUrls[`${CMAP_DIR}${name}.bcmap`];
    if (!url) return null;
    try {
      const res = await fetch(url);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    } catch {
      return null;
    }
  },
});
