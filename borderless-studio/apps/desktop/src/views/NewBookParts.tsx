/**
 * The parts of a new book that the New book dialog and the import of a
 * manuscript both ask for: the kind of book, where it is published, the page
 * size of the paperback and the paper. Platforms that do not accept the
 * book's language are unticked for the formats that refuse it, with a
 * sentence that says where the book goes instead. Without a print platform
 * the book is an ebook only, and no page size or paper is asked for.
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import {
  GENRES, GENRE_TEMPLATES, newBookFormats, pageSizeProblem, paperbackSizeGroups, planPlatforms, platformsRefusingLanguage,
  type BookFormat, type Genre, type PlatformId,
} from '@borderless/core';
import { useStore } from '../state/store';
import { Field } from '../ui/kit';
import { languageNotes } from '../ui/language';

const ALL: PlatformId[] = ['kdp', 'ingramspark', 'draft2digital'];
const inOrder = (list: PlatformId[]) => ALL.filter((p) => list.includes(p));

export interface BookSetup {
  genre: Genre;
  trim: string;
  paper: 'white' | 'cream';
  /** The ticked platforms. */
  platforms: PlatformId[];
  /** The formats to create, with their platforms (see newBookFormats). */
  formats: Partial<BookFormat>[];
}

/** The state of the setup fields, kept by the dialog that shows them. */
export function useBookSetup(language: string) {
  const specs = useStore((s) => s.specs);
  const platformSpecs = specs?.platforms ?? {};
  const [genre, setGenre] = useState<Genre>('novel');
  const [trim, setTrim] = useState(GENRE_TEMPLATES.novel.trim);
  const [paper, setPaper] = useState<'white' | 'cream'>(GENRE_TEMPLATES.novel.paper);
  // Platforms that refuse the language start unticked; they come back when another language is chosen.
  const [state, setState] = useState(() => {
    const refusing = platformsRefusingLanguage(platformSpecs, language);
    return { lang: language, ticked: ALL.filter((p) => !refusing.includes(p)), autoOff: refusing, anyway: [] as PlatformId[] };
  });
  let current = state;
  if (state.lang !== language) {
    const refusing = platformsRefusingLanguage(platformSpecs, language);
    const back = state.autoOff.filter((p) => !refusing.includes(p));
    const all = [...state.ticked, ...back];
    current = {
      lang: language,
      ticked: inOrder(all.filter((p) => !refusing.includes(p))),
      autoOff: inOrder([...state.autoOff, ...all].filter((p) => refusing.includes(p))),
      anyway: [],
    };
    setState(current);
  }

  const toggle = (p: PlatformId) => {
    const refusing = platformsRefusingLanguage(platformSpecs, language);
    const on = current.ticked.includes(p);
    setState({
      ...current,
      ticked: inOrder(on ? current.ticked.filter((x) => x !== p) : [...current.ticked, p]),
      autoOff: current.autoOff.filter((x) => x !== p),
      anyway: on ? current.anyway.filter((x) => x !== p) : refusing.includes(p) ? [...current.anyway, p] : current.anyway,
    });
  };
  const pickGenre = (g: Genre) => {
    setGenre(g);
    setTrim(GENRE_TEMPLATES[g].trim);
    setPaper(GENRE_TEMPLATES[g].paper);
  };
  const plan = useMemo(() => planPlatforms(platformSpecs, language, current.ticked, current.anyway), [platformSpecs, language, current.ticked, current.anyway]);
  const setup: BookSetup = { genre, trim, paper, platforms: current.ticked, formats: newBookFormats(plan) };
  return { setup, plan, ticked: current.ticked, toggle, pickGenre, setTrim, setPaper };
}

export type BookSetupState = ReturnType<typeof useBookSetup>;

/** The kind of book, as cards. */
export function KindOfBook(props: { value: Genre; onChange: (g: Genre) => void }) {
  return (
    <Field label="Kind of book">
      <div className="kind-cards">
        {GENRES.map((g) => (
          <button key={g} type="button" className={`card kind-card${props.value === g ? ' on' : ''}`} aria-pressed={props.value === g} onClick={() => props.onChange(g)}>
            <span className="kind-name">{GENRE_TEMPLATES[g].label}</span>
            <span className="small dim">{GENRE_TEMPLATES[g].description}</span>
          </button>
        ))}
      </div>
    </Field>
  );
}

/** Where the book is published, the paperback's page size and paper, and what the language means for the platforms. */
export function BookSetupFields(props: { state: BookSetupState; language: string }) {
  const specs = useStore((s) => s.specs);
  const { setup, plan, ticked, toggle, setTrim, setPaper } = props.state;
  const groups = useMemo(() => paperbackSizeGroups(specs?.platforms ?? {}), [specs]);
  const sizeProblem = plan.print ? pageSizeProblem(specs?.platforms ?? {}, setup.trim, plan.paperback) : null;
  const otherNotes = languageNotes(specs?.platforms, props.language, []);
  return (
    <>
      <KindOfBook value={setup.genre} onChange={props.state.pickGenre} />
      <div className="grid3 book-setup">
        <Field label="Publish through" hint={ticked.length === 0 ? 'Nothing is ticked yet. You can choose later under Book, Editions.' : undefined}>
          <div className="col" style={{ gap: 3 }}>
            {ALL.map((p) => (
              <label className="check" key={p}>
                <input type="checkbox" checked={ticked.includes(p)} onChange={() => toggle(p)} />
                {specs?.platforms[p]?.displayName ?? p}
              </label>
            ))}
          </div>
        </Field>
        {plan.print ? (
          <>
            <Field label="Page size of the paperback" help="trim-size" error={sizeProblem}
              hint="Width x height of the printed page in inches (printers call this the trim size). You can change it later under Book.">
              <select className="select" value={setup.trim} onChange={(e) => setTrim(e.target.value)}>
                {!groups.some((g) => g.sizes.some((s) => s.id === setup.trim)) && <option value={setup.trim}>{setup.trim.replace('x', ' x ')} in</option>}
                {groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Paper">
              <select className="select" value={setup.paper} onChange={(e) => setPaper(e.target.value as 'white' | 'cream')}>
                <option value="cream">Cream (fiction, memoir)</option>
                <option value="white">White (nonfiction, pictures)</option>
              </select>
            </Field>
          </>
        ) : (
          <div className="notice small ebook-only">
            <Info size={15} />
            <span>Ebook only for now: no paperback is made, so no page size or paper is needed. You can add a paperback later under Book, Editions.</span>
          </div>
        )}
      </div>
      {plan.notes.length > 0 && (
        <div className="notice warn" role="status">
          <AlertTriangle size={15} />
          <span>{plan.notes.join(' ')}</span>
        </div>
      )}
      {otherNotes.map((w) => <div className={`notice${w.warn ? ' warn' : ''}`} key={w.text}>{w.warn ? <AlertTriangle size={15} /> : <Info size={15} />}<span>{w.text}</span></div>)}
    </>
  );
}
