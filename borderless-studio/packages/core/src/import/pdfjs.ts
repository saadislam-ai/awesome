/**
 * Loading PDF.js (pdfjs-dist 5.5.207, Apache 2.0 licence) the same way in
 * Node and in the app's web view. Nothing of PDF.js is loaded until the first
 * PDF is opened: it is a large library and most sessions never need it.
 *
 * - The "legacy" build is the one used everywhere. The modern build of
 *   5.5.207 stops in Node 22 (it calls Promise.try, which Node 22 lacks) and
 *   assumes a newer browser engine than the oldest macOS web view the app
 *   supports.
 * - Node (command line tool, tests): PDF.js runs its worker code in the same
 *   thread by importing pdf.worker.mjs next to pdf.mjs. The optional native
 *   package @napi-rs/canvas is not needed to read text; without it PDF.js only
 *   needs a stand-in for DOMMatrix while it loads.
 * - Web view: the app says once, at start up, where the worker file is
 *   (configurePdfJs({ workerSrc })), so that reading a PDF happens in a
 *   separate thread and the screen stays responsive.
 */

export type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

/** What the app tells PDF.js once at start up. Nothing is required in Node. */
export interface PdfJsSetup {
  /** URL of PDF.js's worker file (pdfjs-dist/legacy/build/pdf.worker.min.mjs). Needed in the web view. */
  workerSrc?: string;
  /**
   * Reads one of PDF.js's character maps by name ("UniJIS-UCS2-H" for the
   * file UniJIS-UCS2-H.bcmap), or resolves to null when it is not there. Only
   * PDFs from older East Asian software need them; without them the text of
   * such a PDF cannot be read.
   */
  cMap?: (name: string) => Promise<Uint8Array | null>;
}

let setup: PdfJsSetup = {};
let loading: Promise<PdfJs> | null = null;

/** Tell the PDF reader where its files are. Can be called again; later values replace earlier ones. */
export function configurePdfJs(next: PdfJsSetup): void {
  setup = { ...setup, ...next };
  if (next.workerSrc && loading) void loading.then((pdfjs) => { pdfjs.GlobalWorkerOptions.workerSrc = next.workerSrc!; });
}

export function pdfJsSetup(): Readonly<PdfJsSetup> {
  return setup;
}

/** True in Node (no DOM, a Node process object), false in the web view. Written without Node's types: core has none. */
function runsInNode(): boolean {
  const g = globalThis as { process?: { versions?: { node?: string } }; document?: unknown };
  return typeof g.process?.versions?.node === 'string' && typeof g.document === 'undefined';
}

export function loadPdfJs(): Promise<PdfJs> {
  loading ??= (async () => {
    const g = globalThis as Record<string, unknown>;
    const node = runsInNode();
    const saved: { warn?: typeof console.warn; log?: typeof console.log } = {};
    if (node) {
      // PDF.js 5 creates one DOMMatrix while it loads (for drawing patterns on a canvas). Reading text never uses it.
      if (!g.DOMMatrix) g.DOMMatrix = class DOMMatrix {};
      // Without the canvas package PDF.js prints "Cannot polyfill" warnings while it loads; they are not for the user.
      saved.warn = console.warn;
      saved.log = console.log;
      const quiet = (orig: (...a: unknown[]) => void) => (...a: unknown[]) => {
        if (typeof a[0] === 'string' && /^Warning: Cannot (load "@napi-rs\/canvas"|polyfill)/.test(a[0])) return;
        orig(...a);
      };
      console.warn = quiet(saved.warn);
      console.log = quiet(saved.log);
    }
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      if (!node && setup.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = setup.workerSrc;
      return pdfjs;
    } finally {
      if (saved.warn) console.warn = saved.warn;
      if (saved.log) console.log = saved.log;
    }
  })();
  // A failed load (a missing file in a broken installation) is not remembered, so a second try can work.
  loading.catch(() => { loading = null; });
  return loading;
}

/**
 * A character map reader in the shape PDF.js expects, which asks the app's
 * own reader (configurePdfJs({ cMap })) instead of fetching from a URL. It
 * runs in the main thread; PDF.js passes the data on to its worker.
 */
export function cMapReaderClass(read: (name: string) => Promise<Uint8Array | null>): new (opts: { baseUrl?: string | null; isCompressed?: boolean }) => { fetch(req: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean }> } {
  return class AppCMapReader {
    constructor(_opts: { baseUrl?: string | null; isCompressed?: boolean }) { /* the app's reader knows where the files are */ }
    async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean }> {
      const data = await read(name);
      if (!data) throw new Error(`Some East Asian text in this PDF cannot be read, because a file the app needs for it (${name}) is missing. Install the app again, then bring the PDF in again.`);
      return { cMapData: data, isCompressed: true };
    }
  };
}
