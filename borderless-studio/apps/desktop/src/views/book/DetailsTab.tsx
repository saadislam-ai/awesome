/** Book details: title, people, publisher, copyright and the house style for text. */
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import {
  HOUSE_IMPRINT, LANGUAGES, basename, bookWebsite, changeBookLanguage, languageInfo, resolveImprintLogo, runningHeadFit, titleLengthNote,
  type Book, type ImprintLogoSource, type PublisherPageChoice, type RunningHeadFit,
} from '@borderless/core';
import { LanguageNotes, LanguageSelect } from '../../ui/language';
import { useBookEditor } from '../../ui/useBook';
import { Field, Seg } from '../../ui/kit';
import { usePictureChooser } from '../../ui/PdfPicture';
import { useStore } from '../../state/store';

/** Spelling dictionaries: the three English ones, the ones bundled for other languages, and Bangla (added to the library). */
const SPELLING: [string, string][] = [
  ['en-AU', 'Australian English'], ['en-GB', 'British English'], ['en-US', 'American English'],
  ...LANGUAGES.filter((l) => l.dictionary && l.code !== 'en').map((l) => [l.dictionary!, l.name] as [string, string]),
  ['bn', 'Bangla'],
];
const ROLES = ['author', 'editor', 'illustrator', 'translator', 'foreword', 'introduction', 'contributor'];
const ROLE_WORD: Record<string, string> = { foreword: 'writer of the foreword', introduction: 'writer of the introduction' };

/** The first print format whose running heads cannot hold the title (or the short title) on one line. */
function headProblem(book: Book, text?: string): RunningHeadFit | null {
  for (const f of book.formats) {
    if (!f.enabled || f.type === 'ebook') continue;
    const fit = runningHeadFit(book, f, text);
    if (fit.shown && !fit.fits) return fit;
  }
  return null;
}

export function DetailsTab() {
  const { book, update } = useBookEditor();
  const specs = useStore((s) => s.specs);
  const toast = useStore((s) => s.toast);
  const publisherSite = useStore((s) => s.publisher)?.website;
  // The website this book carries while its own box is empty: the publisher's from Settings, or the house website.
  const usualSite = bookWebsite({ imprint: book.imprint, publisherWebsite: '' }, publisherSite);
  const lang = languageInfo(book.language);
  const logo = book.imprintLogo;
  const hasLogo = resolveImprintLogo(book).kind !== 'none';
  const pictures = usePictureChooser();

  const pickLogo = async () => {
    // The page layout and the ebook take PNG or JPEG; a page of a PDF logo is turned into a PNG (with its clear background kept).
    const rel = await pictures.choose({ title: 'Choose the logo picture (PNG, JPEG or PDF)', folder: 'images', prefix: 'publisher-logo-', use: 'logo', label: 'the publisher logo' });
    if (rel) update((b) => { b.imprintLogo.source = 'file'; b.imprintLogo.file = rel; });
  };
  // The 200 character rule of the strictest platform, as soon as it applies.
  const tooLong = titleLengthNote(book, specs?.platforms ?? {});
  // The title at the tops of pages: always one line in the book, cut at a whole word when it does not fit.
  const fullHead = headProblem(book, book.title);
  const shortHead = book.runningTitle.trim() ? headProblem(book) : null;
  const showShort = Boolean(fullHead) || book.runningTitle.trim() !== '';
  /** Remove a person, with a way back. */
  const removePerson = (i: number) => {
    const person = book.contributors[i];
    update((b) => { b.contributors.splice(i, 1); });
    const role = ROLE_WORD[person.role] ?? person.role;
    toast('ok', person.name.trim() ? `Removed ${person.name.trim()}, the ${role}.` : `Removed the ${role}.`, {
      action: { label: 'Undo', run: () => update((b) => { b.contributors.splice(Math.min(i, b.contributors.length), 0, person); }) },
    });
  };
  return (
    <div className="page-narrow">
      {pictures.dialog}
      <div className="card">
        <h2>Title</h2>
        <div className="grid2">
          <Field label="Title" name="book.title" error={tooLong}><input dir="auto" className="input" value={book.title} onChange={(e) => update((b) => { b.title = e.target.value; })} /></Field>
          <Field label="Subtitle" name="book.subtitle"><input dir="auto" className="input" value={book.subtitle} onChange={(e) => update((b) => { b.subtitle = e.target.value; })} /></Field>
          {showShort && (
            <div style={{ gridColumn: '1 / -1' }}>
              <Field
                label="Short title for the tops of pages" name="book.runningTitle" help="running-head"
                hint={book.runningTitle.trim() ? 'Printed at the tops of pages instead of the full title. Empty: the full title is used.' : fullHead ? 'The full title is too long for the top of a page. Type the words to print there instead.' : 'Printed at the tops of pages instead of the full title. Empty: the full title is used.'}
                error={shortHead ? `Still too long for one line at the top of a page: it will be cut to "${shortHead.cut}". Use fewer words.` : null}
              >
                <input dir="auto" className="input" value={book.runningTitle} placeholder={fullHead?.cut.replace(/\u2026$/, '') ?? ''} onChange={(e) => update((b) => { b.runningTitle = e.target.value; })} />
              </Field>
              {fullHead && !book.runningTitle.trim() && (
                <div className="notice warn small running-warning">
                  The title is too long for one line at the top of a page, so it will be cut to &quot;{fullHead.cut}&quot;. Type a short title above to choose the words yourself.
                </div>
              )}
            </div>
          )}
          <Field label="Series" name="book.series" hint="Leave empty for a standalone book.">
            <input dir="auto" className="input" value={book.series?.name ?? ''} onChange={(e) => update((b) => { b.series = e.target.value ? { id: b.series?.id ?? '', name: e.target.value, number: b.series?.number ?? null } : null; })} />
          </Field>
          <Field label="Number in the series" name="book.seriesNumber">
            <input className="input" type="number" min={1} disabled={!book.series} value={book.series?.number ?? ''} onChange={(e) => update((b) => { if (b.series) b.series.number = e.target.value ? Number(e.target.value) : null; })} />
          </Field>
          <Field label="Language of the text" name="book.language">
            <LanguageSelect value={book.language} onChange={(tag) => update((b) => { changeBookLanguage(b, tag); })} />
          </Field>
          <Field label="Planned publication date" name="book.publicationDate"><input className="input" type="date" value={book.publicationDate} onChange={(e) => update((b) => { b.publicationDate = e.target.value; })} /></Field>
        </div>
        <LanguageNotes language={book.language} platforms={[...new Set(book.formats.filter((f) => f.enabled).flatMap((f) => f.platforms))]} />
      </div>

      <div className="card">
        <div className="row"><h2 className="grow" style={{ margin: 0 }}>People</h2>
          <button className="btn small" onClick={() => update((b) => { b.contributors.push({ role: 'author', name: '', sortName: '', bio: '', website: '' }); })}><Plus size={13} /> Add a person</button>
        </div>
        {book.contributors.map((c, i) => (
          <div className="row" key={i} style={{ marginTop: 8, alignItems: 'flex-end' }}>
            <div style={{ width: 150 }}>
              <Field label={i === 0 ? 'Role' : ''} name={`book.people.${i}.role`}>
                <select className="select" value={c.role} onChange={(e) => update((b) => { b.contributors[i].role = e.target.value as typeof c.role; })}>
                  {ROLES.map((r) => <option key={r} value={r}>{r.charAt(0).toUpperCase() + r.slice(1)}</option>)}
                </select>
              </Field>
            </div>
            <div className="grow"><Field label={i === 0 ? 'Name as printed' : ''} name={i === 0 ? 'book.author' : `book.people.${i}.name`}><input dir="auto" className="input" aria-label={i === 0 ? undefined : `Name as printed, person ${i + 1}`} value={c.name} onChange={(e) => update((b) => { b.contributors[i].name = e.target.value; })} /></Field></div>
            <div className="grow"><Field label={i === 0 ? 'Name for sorting (Surname, Given)' : ''} name={`book.people.${i}.sortName`}><input className="input" aria-label={i === 0 ? undefined : `Name for sorting, person ${i + 1}`} value={c.sortName} onChange={(e) => update((b) => { b.contributors[i].sortName = e.target.value; })} /></Field></div>
            <button className="btn ghost icon" title="Remove this person" aria-label={`Remove ${c.name.trim() || `person ${i + 1}`}`} disabled={book.contributors.length <= 1} onClick={() => removePerson(i)}><Trash2 size={15} /></button>
          </div>
        ))}
        {!book.contributors.some((c) => c.name.trim()) && (
          <div className="small" role="status" style={{ color: 'var(--warn)', marginTop: 8 }}>The book has no author name yet. The title page, the cover and the shops need one.</div>
        )}
      </div>

      <div className="card">
        <h2>Publisher and copyright</h2>
        <div className="grid3">
          <Field label="Imprint" name="book.imprint"><input dir="auto" className="input" value={book.imprint} onChange={(e) => update((b) => { b.imprint = e.target.value; })} /></Field>
          <Field label="Publisher logo" name="book.logo">
            <select className="select" aria-label="Publisher logo" value={logo.source} onChange={(e) => update((b) => { b.imprintLogo.source = e.target.value as ImprintLogoSource; })}>
              <option value="auto">Automatic</option>
              <option value="built-in">{`${HOUSE_IMPRINT} mark`}</option>
              <option value="file">My own picture</option>
              <option value="none">No logo</option>
            </select>
          </Field>
          <div className="checks" style={{ justifyContent: 'flex-end', paddingBottom: 2 }}>
            <label className="check" data-field="book.logoTitlePage"><input type="checkbox" disabled={!hasLogo} checked={logo.titlePage} onChange={(e) => update((b) => { b.imprintLogo.titlePage = e.target.checked; })} /> On the title page</label>
            <label className="check" data-field="book.logoEbook"><input type="checkbox" disabled={!hasLogo} checked={logo.ebook} onChange={(e) => update((b) => { b.imprintLogo.ebook = e.target.checked; })} /> In the ebook</label>
          </div>
        </div>
        {logo.source === 'file' && (
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn small" title="PNG, JPEG or PDF: a page of a PDF is turned into a PNG picture" onClick={() => void pickLogo()}><ImagePlus size={13} /> Choose a picture</button>
            {logo.file
              ? <span className="small dim selectable">{basename(logo.file)}</span>
              : <span className="small dim">No picture chosen yet, so the book has no logo.</span>}
          </div>
        )}
        <div className="small dim" style={{ marginTop: 6 }}>
          On the title page, spine, back cover and in the ebook. Automatic: the {HOUSE_IMPRINT} mark for that imprint, no logo for others.
        </div>
        <div className="grid3" style={{ marginTop: 12 }}>
          <Field label="City" name="book.publisherCity"><input className="input" value={book.publisherCity} onChange={(e) => update((b) => { b.publisherCity = e.target.value; })} /></Field>
          <Field label="Country" name="book.publisherCountry"><input className="input" value={book.publisherCountry} onChange={(e) => update((b) => { b.publisherCountry = e.target.value; })} /></Field>
          <Field
            label="Website" name="book.publisherWebsite"
            hint={book.publisherWebsite.trim()
              ? 'Printed on the copyright page and the back cover, and on the last page of the ebook.'
              : usualSite
                ? `Empty: ${usualSite} is used. It goes on the copyright page and the back cover, and on the last page of the ebook.`
                : 'Printed on the copyright page and the back cover, and on the last page of the ebook. Empty: no website is printed.'}
          >
            <input className="input" dir="ltr" placeholder={usualSite} value={book.publisherWebsite} onChange={(e) => update((b) => { b.publisherWebsite = e.target.value; })} />
          </Field>
          <Field
            label="Publisher's page at the end" name="book.publisherPage"
            hint={book.publisherPage === 'all'
              ? "A last page with the publisher's name and website. This adds a page to the printed book."
              : book.publisherPage === 'ebook'
                ? "A last page with the publisher's name and website, which readers of the ebook can press. The printed book gets no extra page."
                : 'No last page. The website still goes on the copyright page and the back cover.'}
          >
            <select className="select" value={book.publisherPage} onChange={(e) => update((b) => { b.publisherPage = e.target.value as PublisherPageChoice; })}>
              <option value="ebook">In the ebook only</option>
              <option value="all">In the ebook and the printed book</option>
              <option value="none">No last page</option>
            </select>
          </Field>
          <Field label="Copyright year" name="book.copyrightYear"><input className="input" type="number" value={book.copyright.year} onChange={(e) => update((b) => { b.copyright.year = Number(e.target.value) || b.copyright.year; })} /></Field>
          <Field label="Copyright holder" name="book.copyrightHolder"><input dir="auto" className="input" value={book.copyright.holder} onChange={(e) => update((b) => { b.copyright.holder = e.target.value; })} /></Field>
          <Field label="Edition number" name="book.editionNumber"><input className="input" type="number" min={1} value={book.editionNumber} onChange={(e) => update((b) => { b.editionNumber = Math.max(1, Number(e.target.value) || 1); })} /></Field>
          <Field label="Edition statement" name="book.editionStatement" hint='Printed on the copyright page, for example "First edition".'><input dir="auto" className="input" value={book.editionStatement} onChange={(e) => update((b) => { b.editionStatement = e.target.value; })} /></Field>
        </div>
      </div>

      <div className="card">
        <h2>House style for the text</h2>
        <p className="dim small">These rules are applied when the book is exported. Your manuscript files are not changed by them.</p>
        <div className="grid3">
          <Field label="Spelling" name="book.spelling">
            <select className="select" value={book.style.spelling} onChange={(e) => update((b) => { b.style.spelling = e.target.value; })}>
              {!SPELLING.some(([v]) => v === book.style.spelling) && <option value={book.style.spelling}>{languageInfo(book.style.spelling).name} (dictionary added to the library)</option>}
              {SPELLING.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </Field>
          {lang.nativeDigits && (
            <Field label="Numbers" name="book.digits" hint="Page numbers, chapter numbers and the year.">
              <select className="select" value={book.style.digits} onChange={(e) => update((b) => { b.style.digits = e.target.value as typeof b.style.digits; })}>
                <option value="auto">As usual in {lang.name}</option><option value="native">{lang.name} digits</option><option value="latin">0 to 9</option>
              </select>
            </Field>
          )}
          <Field label="Quotation marks" name="book.quoteStyle">
            <Seg value={book.style.quoteStyle} onChange={(v) => update((b) => { b.style.quoteStyle = v; })} options={[{ value: 'double', label: '\u201CDouble\u201D' }, { value: 'single', label: '\u2018Single\u2019' }]} />
            {lang.code !== 'en' && <div className="small dim" style={{ marginTop: 4 }}>{lang.name} books print {lang.quotes.open}{lang.name}{lang.quotes.close} marks; type ordinary quotes and they are converted on export.</div>}
          </Field>
          <Field label="Ellipsis" name="book.ellipsis">
            <select className="select" value={book.style.ellipsis} onChange={(e) => update((b) => { b.style.ellipsis = e.target.value as typeof b.style.ellipsis; })}>
              <option value="character">One character</option><option value="spaced-dots">Three spaced dots</option><option value="leave">Leave as typed</option>
            </select>
          </Field>
        </div>
        <label className="check" data-field="book.smartQuotes" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={book.style.smartQuotes} onChange={(e) => update((b) => { b.style.smartQuotes = e.target.checked; })} /> Turn straight quotes into curly quotes
        </label>
        <h3 style={{ marginTop: 16 }}>Long dashes</h3>
        <div data-field="book.dashes">
        <Seg
          value={book.style.dashPolicy.mode}
          onChange={(v) => update((b) => { b.style.dashPolicy.mode = v; })}
          options={[
            { value: 'flag', label: 'Flag them', title: 'Every long dash is listed on the Review tab in Write and in the checks on Export, so you can rewrite the sentence' },
            { value: 'replace', label: 'Replace them', title: 'Long dashes are replaced automatically when the book is exported' },
            { value: 'allow', label: 'Allow them', title: 'Dashes are left alone' },
          ]}
        />
        </div>
        {book.style.dashPolicy.mode === 'replace' && (
          <div className="grid2" style={{ marginTop: 10 }}>
            <Field label="A long dash in a sentence becomes" name="book.emDashReplacement">
              <select className="select" value={book.style.dashPolicy.emDashReplacement} onChange={(e) => update((b) => { b.style.dashPolicy.emDashReplacement = e.target.value as typeof b.style.dashPolicy.emDashReplacement; })}>
                <option value="comma">a comma</option><option value="spaced-hyphen">a hyphen with spaces</option><option value="colon">a colon</option><option value="ellipsis">an ellipsis</option>
              </select>
            </Field>
            <Field label="A dash between numbers (1990 to 1995) becomes" name="book.enDashReplacement">
              <select className="select" value={book.style.dashPolicy.enDashRangeReplacement} onChange={(e) => update((b) => { b.style.dashPolicy.enDashRangeReplacement = e.target.value as typeof b.style.dashPolicy.enDashRangeReplacement; })}>
                <option value="hyphen">a hyphen</option><option value="to">the word "to"</option>
              </select>
            </Field>
          </div>
        )}
        {book.style.dashPolicy.mode !== 'allow' && (
          <label className="check" data-field="book.typedHyphens" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={book.style.dashPolicy.includeTypedHyphens} onChange={(e) => update((b) => { b.style.dashPolicy.includeTypedHyphens = e.target.checked; })} /> Treat two or three hyphens typed in a row the same way
          </label>
        )}
      </div>
    </div>
  );
}
