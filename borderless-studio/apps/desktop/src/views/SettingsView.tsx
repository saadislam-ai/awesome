/**
 * Settings: appearance, editor, publisher details, the optional assistant,
 * the programs the app uses (each with its location, which can be chosen),
 * and the platform rules.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, FolderOpen } from 'lucide-react';
import { type PublisherProfile, type ToolId, type ToolInfo } from '@borderless/core';
import { useStore } from '../state/store';
import { Field, Seg } from '../ui/kit';
import { AssistantSettings } from './AssistantSettings';
import { FontOptions } from '../editor/FontOptions';
import { SpecFilesCard } from './SpecFiles';
import { locationText, programFromChoice } from './toolLocation';
import { PathText } from '../ui/PathText';

const TOOLS: { id: ToolId; name: string; purpose: string; needed: boolean }[] = [
  { id: 'typst', name: 'Typst', purpose: 'Typesets print interiors, covers and graphics', needed: true },
  { id: 'epubcheck', name: 'EPUBCheck', purpose: 'Validates ebooks before upload', needed: true },
  { id: 'java', name: 'Java', purpose: 'Runs EPUBCheck', needed: true },
  { id: 'kindle-previewer', name: 'Kindle Previewer', purpose: 'Optional: preview exactly as Kindle shows the book', needed: false },
  { id: 'git', name: 'Git', purpose: 'Optional: version history of a book folder', needed: false },
];

export function SettingsView() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const toastError = useStore((s) => s.toastError);
  const chooseLibraryFolder = useStore((s) => s.chooseLibraryFolder);
  const toast = useStore((s) => s.toast);
  const [tools, setTools] = useState<Record<string, ToolInfo>>({});
  const [publisher, setPublisher] = useState<PublisherProfile | null>(useStore.getState().publisher);

  const checkTools = () => Promise.all(TOOLS.map((t) => host.toolInfo(t.id))).then((list) => setTools(Object.fromEntries(list.map((i) => [i.id, i]))));
  useEffect(() => {
    void checkTools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host]);

  /** Choose where a program is. The choice is kept in the settings and used from now on. */
  const chooseTool = async (t: (typeof TOOLS)[number]) => {
    try {
      const picked = await host.ui?.pickFile(t.id === 'epubcheck' ? 'Choose the EPUBCheck file (epubcheck.jar)' : `Choose the ${t.name} program`);
      if (!picked) return;
      const choice = programFromChoice(t.id, picked, t.name);
      if (!choice.path) {
        toast('warn', `${t.name} was not changed. ${choice.problem ?? ''}`.trim());
        return;
      }
      await update({ toolPaths: { ...settings.toolPaths, [t.id]: choice.path } });
      const info = await host.toolInfo(t.id);
      setTools((all) => ({ ...all, [t.id]: info }));
      if (info.found && info.path === choice.path) toast('ok', `${t.name}: the app now uses the program you chose.`);
      else toast('warn', `${t.name}: the file you chose could not be used, so the app still uses ${info.found && info.path ? info.path : 'nothing'}. Check that you chose the program itself, then choose it again.`);
    } catch (e) {
      toastError(`The location of ${t.name} could not be changed.`, e, { todo: 'Choose the program again.' });
    }
  };

  const resetTool = async (t: (typeof TOOLS)[number]) => {
    try {
      const next = { ...settings.toolPaths };
      delete next[t.id];
      await update({ toolPaths: next });
      const info = await host.toolInfo(t.id);
      setTools((all) => ({ ...all, [t.id]: info }));
      toast('ok', `${t.name}: the app looks for it in the usual places again.`);
    } catch (e) {
      toastError(`The location of ${t.name} could not be changed.`, e, { todo: 'Press "Use the usual one" again.' });
    }
  };

  const savePublisher = async (patch: Partial<PublisherProfile>) => {
    if (!publisher || !library) return;
    const next = { ...publisher, ...patch };
    setPublisher(next);
    try {
      await library.savePublisher(next);
      useStore.setState({ publisher: next });
    } catch (e) {
      toastError('The publisher details could not be saved.', e, { action: { label: 'Try again', run: () => savePublisher(patch) } });
    }
  };

  return (
    <>
      <div className="topbar"><span className="title">Settings</span></div>
      <div className="page">
        <div className="page-narrow">
          <div className="card">
            <h2>Appearance and editor</h2>
            <div className="grid3">
              <Field label="Theme" name="settings.theme">
                <Seg value={settings.theme} onChange={(theme) => void update({ theme })} options={[{ value: 'light', label: 'Light' }, { value: 'sepia', label: 'Sepia' }, { value: 'dark', label: 'Dark' }]} />
              </Field>
              <Field label="Editor typeface" name="settings.editorFont">
                <select className="select" value={settings.editorFont} onChange={(e) => void update({ editorFont: e.target.value })}>
                  <FontOptions installed value={settings.editorFont} />
                </select>
              </Field>
              <Field label="Editor type size" name="settings.editorFontSize">
                <input className="input" type="number" min={13} max={30} value={settings.editorFontSizePx} onChange={(e) => void update({ editorFontSizePx: Number(e.target.value) || 19 })} />
              </Field>
              <Field label="Line width (characters, about)" name="settings.editorWidth">
                <input className="input" type="number" min={24} max={60} value={settings.editorWidthEm} onChange={(e) => void update({ editorWidthEm: Number(e.target.value) || 34 })} />
              </Field>
              <Field label="Save after a pause of (seconds)" name="settings.autosave">
                <input className="input" type="number" min={0.5} max={10} step={0.5} value={settings.autosaveSeconds} onChange={(e) => void update({ autosaveSeconds: Number(e.target.value) || 1.5 })} />
              </Field>
              <div className="col" style={{ justifyContent: 'flex-end' }}>
                <label className="check"><input type="checkbox" checked={settings.typewriterScrolling} onChange={(e) => void update({ typewriterScrolling: e.target.checked })} /> Typewriter scrolling</label>
                <label className="check"><input type="checkbox" checked={settings.focusMode} onChange={(e) => void update({ focusMode: e.target.checked })} /> Focus on the current paragraph</label>
              </div>
            </div>
          </div>

          {publisher && (
            <div className="card">
              <h2>Publisher</h2>
              <div className="grid3">
                <Field label="Imprint" name="publisher.imprint"><input className="input" defaultValue={publisher.imprint} onBlur={(e) => void savePublisher({ imprint: e.target.value })} /></Field>
                <Field label="City" name="publisher.city"><input className="input" defaultValue={publisher.city} onBlur={(e) => void savePublisher({ city: e.target.value })} /></Field>
                <Field label="Country" name="publisher.country"><input className="input" defaultValue={publisher.country} onBlur={(e) => void savePublisher({ country: e.target.value })} /></Field>
                <Field label="Default author name" name="publisher.defaultAuthor"><input className="input" defaultValue={publisher.defaultAuthor} onBlur={(e) => void savePublisher({ defaultAuthor: e.target.value })} /></Field>
                <Field label="Website" name="publisher.website" hint="Goes into every book that has no website of its own: copyright page, back cover and the last page of the ebook."><input className="input" dir="ltr" defaultValue={publisher.website} onBlur={(e) => void savePublisher({ website: e.target.value })} /></Field>
                <Field label="Base currency" name="publisher.baseCurrency"><input className="input" defaultValue={publisher.baseCurrency} onBlur={(e) => void savePublisher({ baseCurrency: e.target.value.toUpperCase().slice(0, 3) })} /></Field>
              </div>
              <div style={{ height: 12 }} />
              <Field
                label="About the author" name="publisher.authorBio"
                hint="Used for every book until you write one for that book on its About the Author page: on the back cover, in the listing and in the marketing kit."
              >
                <textarea className="textarea" rows={3} defaultValue={publisher.authorBio} onBlur={(e) => { if (e.target.value !== publisher.authorBio) void savePublisher({ authorBio: e.target.value }); }} />
              </Field>
              <div className="small faint" style={{ marginTop: 10 }}>
                <FolderOpen size={12} style={{ verticalAlign: -2 }} /> Library folder: <PathText className="selectable" path={library?.dir ?? ''} />{' '}
                <a href="#" onClick={(e) => { e.preventDefault(); void host.ui?.openPath(library!.dir); }}>Open</a>{' '}
                <button type="button" className="link-button" data-field="settings.libraryFolder" title="Use the library in another folder, for example after moving it" onClick={() => void chooseLibraryFolder()}>Change...</button>
              </div>
            </div>
          )}

          <AssistantSettings />

          <div className="card" data-field="settings.tools" tabIndex={-1}>
            <h2>Tools</h2>
            <p className="dim small">Everything here runs on this computer. The app never needs the internet to write or export. When a program is installed somewhere the app does not look, press &quot;Choose...&quot; beside it and pick the program.</p>
            <table className="table">
              <thead><tr><th>Program</th><th>Status</th><th>Used for</th></tr></thead>
              <tbody>
                {TOOLS.flatMap((t) => {
                  const info = tools[t.id];
                  const chosen = settings.toolPaths?.[t.id];
                  return [
                    <tr key={t.id} className="tool-row">
                      <td><b>{t.name}</b></td>
                      <td>
                        {!info ? <span className="faint">checking...</span> : info.found ? (
                          <>
                            <span className="badge ok"><CheckCircle2 size={12} /> {info.source === 'bundled' ? 'Bundled' : 'Found'}</span>
                            <div className="small dim selectable" style={{ marginTop: 2 }}>{info.version}</div>
                          </>
                        ) : (
                          <>
                            <span className={`badge ${t.needed ? 'fail' : ''}`}>{t.needed ? <CircleAlert size={12} /> : null} Not found</span>
                            <div className="small dim" style={{ marginTop: 2 }}>{info.hint}</div>
                          </>
                        )}
                      </td>
                      <td className="dim">{t.purpose}</td>
                    </tr>,
                    <tr key={`${t.id}-location`} className="tool-location-row">
                      <td colSpan={3}>
                        <Field label="Location" name={`settings.tools.${t.id}`}>
                          <div className="tool-location">
                            <input className="input small" readOnly aria-label={`Location of ${t.name}`} value={info ? locationText(info.found, info.path, info.source) : 'Checking...'} title={info?.path ?? ''} />
                            <button type="button" className="btn small" aria-label={`Choose where ${t.name} is`} onClick={() => void chooseTool(t)}>Choose...</button>
                            {chosen ? <button type="button" className="btn small ghost" title={`Forget ${chosen} and look for ${t.name} in the usual places`} onClick={() => void resetTool(t)}>Use the usual one</button> : <span />}
                          </div>
                        </Field>
                      </td>
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          </div>

          <SpecFilesCard />
        </div>
      </div>
    </>
  );
}
