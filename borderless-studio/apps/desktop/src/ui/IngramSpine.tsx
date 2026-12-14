/**
 * The spine width and template size that IngramSpark gives for a book. It
 * publishes no formula: its cover template generator gives the numbers for
 * the exact page count, size and paper. The same fields are on the Book
 * screen (Editions) and on the Cover screen when IngramSpark is chosen, so
 * the owner can enter them where he meets the need.
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileUp } from 'lucide-react';
import { joinPath, ownInteriorPages, readCoverTemplate, type BookFormat } from '@borderless/core';
import { useStore } from '../state/store';
import { useBookEditor } from './useBook';
import { Field } from './kit';
import { checkNumber, fmtNum, type NumberRule } from './numberRange';

/**
 * A number that may be left empty (not entered yet). A value outside the
 * range is never applied: the last good value stays until it is corrected.
 */
function OptionalNumber(props: { label: string; value: number | null; onChange: (v: number | null) => void; rule: NumberRule; name?: string; hint?: string }) {
  const [text, setText] = useState(props.value === null ? '' : fmtNum(props.value));
  const [error, setError] = useState<string | null>(null);
  const applied = useRef(props.value);
  // A change made elsewhere (the other screen, the template PDF) replaces what was typed.
  useEffect(() => {
    if (props.value !== applied.current) {
      applied.current = props.value;
      setText(props.value === null ? '' : fmtNum(props.value));
      setError(null);
    }
  }, [props.value]);
  const change = (t: string) => {
    setText(t);
    if (!t.trim()) {
      setError(null);
      applied.current = null;
      props.onChange(null);
      return;
    }
    const r = checkNumber(t, props.rule);
    if (!r.ok) {
      setError(`${r.error} ${props.value === null ? 'Nothing is kept until then.' : `The book keeps ${fmtNum(props.value)} ${props.rule.unit ?? ''} until then.`}`.replace(/\s+\./, '.'));
      return;
    }
    setError(null);
    applied.current = r.value;
    props.onChange(r.value);
  };
  return (
    <Field label={props.label} error={error} name={props.name} hint={props.hint}>
      <input className={`input${error ? ' invalid' : ''}`} type="text" inputMode="decimal" value={text} placeholder="not entered" onChange={(e) => change(e.target.value)} onBlur={() => { if (!error && props.value !== null) setText(fmtNum(props.value)); }} />
    </Field>
  );
}

const SPINE_RULE: NumberRule = { what: 'The spine width', unit: 'in', min: 0.01, max: 5 };
const WIDTH_RULE: NumberRule = { what: 'The template width', unit: 'in', min: 1, max: 60 };
const HEIGHT_RULE: NumberRule = { what: 'The template height', unit: 'in', min: 1, max: 30 };

/** Where the page count to ask for came from, in words. */
export interface PageSource {
  pages: number;
  /** "the interior last built for IngramSpark" */
  from: string;
}

/**
 * The IngramSpark spine panel. `pages` is the page count known on the Cover
 * screen (from the last interior built); with an interior PDF of the
 * publisher's own its page count is used, and the panel says so.
 */
export function IngramSpineFields(props: { format: BookFormat; pages?: PageSource | null; heading?: boolean }) {
  const { update, project } = useBookEditor();
  const specs = useStore((s) => s.specs);
  const host = useStore((s) => s.host);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const f = props.format;
  const type = f.type === 'hardcover' ? 'hardcover' : 'paperback';
  const spec = specs?.platforms.ingramspark ?? null;
  const url = spec?.print?.formats[type]?.spine.templateUrl ?? null;
  const ingram = f.platformOptions.ingramspark ?? {};

  const setIngram = (patch: Record<string, number | string | null>) => update((b) => {
    const x = b.formats.find((g) => g.id === f.id);
    if (x) x.platformOptions = { ...x.platformOptions, ingramspark: { ...(x.platformOptions.ingramspark ?? {}), ...patch } };
  });

  /** Read the document size from the template PDF and keep a copy of the template in the book folder. */
  const importTemplate = async () => {
    const file = await host.ui?.pickFile('Choose the cover template PDF from IngramSpark', [{ name: 'PDF', extensions: ['pdf'] }]);
    if (!file) return;
    try {
      const info = await readCoverTemplate(await host.readBinary(file));
      const rel = `cover/templates/ingramspark-${f.id}.pdf`;
      await host.mkdirp(joinPath(project.dir, 'cover/templates'));
      await host.copy(file, joinPath(project.dir, rel));
      setIngram({ templateWidthIn: info.widthIn, templateHeightIn: info.heightIn, templateFile: rel });
      toast('ok', `Template size ${info.widthIn} x ${info.heightIn} in read. Now type the spine width printed on the template.`);
    } catch (e) {
      toastError('The template PDF could not be read.', e);
    }
  };

  // The page count to ask for: the pages of the publisher's own interior PDF, or the interior last built.
  const own = spec ? ownInteriorPages(spec, f) : null;
  const pages: PageSource | null = own
    ? { pages: own.pages, from: `the ${own.pages - own.blanks} pages of your own interior PDF "${own.name}"${own.blanks ? `, with the ${own.blanks} blank ${own.blanks === 1 ? 'page' : 'pages'} IngramSpark needs at the end` : ''}` }
    : (props.pages ?? null);
  const size = `${f.trim.replace('x', ' x ')} in`;
  const paper = f.ink === 'bw' ? `${f.paper} paper` : `${f.ink === 'premium-color' ? 'premium colour' : 'standard colour'} on white paper`;
  const binding = f.type === 'hardcover' ? (f.binding === 'dust-jacket' ? ', hardcover with a dust jacket' : ', hardcover with a printed case') : '';
  const ask = pages ? `${pages.pages} pages, ${size}, ${paper}${binding}` : `the exact page count, ${size}, ${paper}${binding}`;

  return (
    <div className="ingram-spine">
      {props.heading !== false && <b>IngramSpark spine width</b>}
      <p className="small" style={{ margin: '4px 0 6px' }}>IngramSpark does not publish a formula for the spine. It gives the width for each book in a cover template:</p>
      <ol className="small ingram-steps">
        <li>Open their cover template generator and ask for a template for {ask}.</li>
        <li>Choose the template PDF they send you: the app reads its size.</li>
        <li>Type the spine width printed on the template.</li>
      </ol>
      {pages && <p className="small dim" style={{ margin: '0 0 8px' }}>{pages.pages} pages: {pages.from}.</p>}
      {!pages && <p className="small dim" style={{ margin: '0 0 8px' }}>The page count is known once the interior for IngramSpark is built on the Export screen.</p>}
      <div className="row wrap" style={{ marginBottom: 10 }}>
        {url && <button type="button" className="btn small" onClick={() => void host.ui?.openExternal(url)}><ExternalLink size={12} /> Open the cover template generator</button>}
        <button type="button" className="btn small" onClick={() => void importTemplate()}><FileUp size={12} /> Read the size from the template PDF</button>
      </div>
      <div className="grid3">
        <OptionalNumber label="Spine width (in)" name={`edition.${f.id}.spineWidth`} rule={SPINE_RULE} value={ingram.spineWidthIn ?? null} onChange={(v) => setIngram({ spineWidthIn: v })} />
        <OptionalNumber label="Template width (in)" name={`edition.${f.id}.templateWidth`} rule={WIDTH_RULE} value={ingram.templateWidthIn ?? null} onChange={(v) => setIngram({ templateWidthIn: v })} />
        <OptionalNumber label="Template height (in)" name={`edition.${f.id}.templateHeight`} rule={HEIGHT_RULE} value={ingram.templateHeightIn ?? null} onChange={(v) => setIngram({ templateHeightIn: v })} />
      </div>
      {typeof ingram.templateFile === 'string' && ingram.templateFile && <div className="small dim selectable" style={{ marginTop: 6 }}>Template kept in the book folder: {ingram.templateFile}</div>}
      <p className="small dim" style={{ margin: '8px 0 0' }}>The template size is printed at its bottom left. With it, the cover file is made in exactly that size. Ask for a new template whenever the page count or the paper changes.</p>
    </div>
  );
}
