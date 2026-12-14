/**
 * Restoring from a backup, from the Library: every backup in the backup
 * folder by book and date, or the backups of one book. A backup is always
 * restored as a separate book (a restored copy, which says so in its title),
 * so nothing is written over. For a book whose settings file is damaged, the
 * settings file alone can be put back from a backup: the chapters in its
 * folder are newer than any backup and stay as they are.
 */
import { useEffect, useMemo, useState } from 'react';
import { Archive, FileUp, Loader2, RotateCcw, Wrench } from 'lucide-react';
import {
  backupSlugForFolder, backupTime, listBackups, restoreBackupAsCopy, restoreBookFile,
  type BackupInfo, type BookSummary,
} from '@borderless/core';
import { useStore } from '../state/store';
import { Modal, fmtNumber } from '../ui/kit';
import { PathText } from '../ui/PathText';

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${fmtNumber(Math.max(1, Math.round(bytes / 1024)))} KB`);
/** "Backup of 14 Dec 2026, 09:12 (automatic)". */
export const backupLine = (b: BackupInfo) => `Backup of ${backupTime(new Date(b.createdAt))} (${b.automatic ? 'automatic' : b.label ? `note: ${b.label}` : 'made by hand'})`;

/** The two ways to restore, with their messages, shared by the Library and the Backups tab of a book. */
export function useRestore() {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const refreshBooks = useStore((s) => s.refreshBooks);
  const openBook = useStore((s) => s.openBook);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);

  /** Unpack a backup as a separate book in the library. Resolves to true when it was restored. */
  const asCopy = async (zipPath: string): Promise<boolean> => {
    if (!library) return false;
    try {
      const copy = await restoreBackupAsCopy(host, zipPath, library.booksDir);
      await library.addBook(copy.dir);
      await refreshBooks();
      const name = copy.title || copy.dir.split('/').pop();
      toast('ok', `The backup of ${backupTime(copy.backupDate)} is now a separate book, "${name}". Your book was not changed.`, {
        action: { label: 'Open it', run: () => openBook(copy.dir) },
      });
      return true;
    } catch (e) {
      toastError('The backup was not restored. Your books were not changed.', e, { todo: 'Choose another backup, or check that the backup file is complete.' });
      return false;
    }
  };

  /** Put back the settings file of a damaged book from a backup. */
  const settingsFile = async (zipPath: string, book: BookSummary): Promise<boolean> => {
    try {
      const res = await restoreBookFile(host, zipPath, book.path);
      await refreshBooks();
      toast('ok', `"${res.title}" can open again. Its settings were put back from the backup of ${backupTime(res.backupDate)}; your chapters were not changed.${res.keptAs ? ` The damaged file is kept in the book's folder as ${res.keptAs}.` : ''}`, {
        action: { label: 'Open it', run: () => openBook(book.path) },
      });
      return true;
    } catch (e) {
      toastError('The settings file was not put back. Nothing in the book was changed.', e, { todo: 'Choose an older backup, or restore the whole backup as a separate book.' });
      return false;
    }
  };

  const pickFile = async (start?: string): Promise<string | null> =>
    (await host.ui?.pickFile('Choose a backup (a .zip file made by Borderless Studio)', [{ name: 'Backups', extensions: ['zip'] }], start)) ?? null;

  return { asCopy, settingsFile, pickFile };
}

/**
 * The Restore from a backup window. With `book`, the backups of that book;
 * for a book that cannot open, putting back its settings file comes first.
 */
export function RestoreDialog(props: { book?: BookSummary; onClose: () => void }) {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const settings = useStore((s) => s.settings);
  const books = useStore((s) => s.books);
  const { asCopy, settingsFile, pickFile } = useRestore();
  const dir = settings.backup.dir || library?.backupsDir || '';
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState('');
  const broken = props.book?.problemKind === 'damaged' || props.book?.problemKind === 'unreadable';

  useEffect(() => {
    let live = true;
    void listBackups(host, dir, props.book ? backupSlugForFolder(props.book.path) : undefined).then((list) => live && setBackups(list), () => live && setBackups([]));
    return () => { live = false; };
  }, [host, dir, props.book]);

  // Without a book: the backups in groups by book, the book with the newest backup first.
  const groups = useMemo(() => {
    const names = new Map(books.map((b) => [backupSlugForFolder(b.path), b.title]));
    const map = new Map<string, BackupInfo[]>();
    for (const b of backups ?? []) {
      const slug = /^(.+)_\d{4}-\d{2}-\d{2}_/.exec(b.name)?.[1] ?? '';
      map.set(slug, [...(map.get(slug) ?? []), b]);
    }
    const out = [...map].map(([slug, list]) => ({ slug, title: names.get(slug) ?? slug.replace(/-/g, ' '), list }));
    // Two books with the same title are told apart by their folder.
    const seen = new Map<string, number>();
    for (const g of out) seen.set(g.title, (seen.get(g.title) ?? 0) + 1);
    return out.map((g) => ((seen.get(g.title) ?? 0) > 1 ? { ...g, title: `${g.title}, in the folder "${g.slug}"` } : g));
  }, [backups, books]);

  const run = async (key: string, job: () => Promise<boolean>) => {
    setBusy(key);
    const ok = await job();
    setBusy('');
    if (ok) props.onClose();
  };
  const fromFile = async () => {
    const file = await pickFile(dir);
    if (!file) return;
    await run('file', () => (broken && props.book ? settingsFile(file, props.book) : asCopy(file)));
  };

  const row = (b: BackupInfo) => (
    <div className="restore-row" key={b.path}>
      <div className="grow">
        <div>{backupLine(b)}</div>
        <div className="small faint">{sizeText(b.sizeBytes)}</div>
      </div>
      {broken && props.book ? (
        <>
          <button className="btn small primary" disabled={busy !== ''} onClick={() => void run(`file:${b.path}`, () => settingsFile(b.path, props.book!))}>
            {busy === `file:${b.path}` ? <Loader2 size={13} className="spin" /> : <Wrench size={13} />} Put back the settings
          </button>
          <button className="btn small" disabled={busy !== ''} onClick={() => void run(`copy:${b.path}`, () => asCopy(b.path))}>Restore as a copy</button>
        </>
      ) : (
        <button className="btn small" disabled={busy !== ''} onClick={() => void run(`copy:${b.path}`, () => asCopy(b.path))}>
          {busy === `copy:${b.path}` ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />} Restore as a copy
        </button>
      )}
    </div>
  );

  return (
    <Modal
      title={props.book ? `Restore "${props.book.title}" from a backup` : 'Restore from a backup'}
      onClose={props.onClose}
      footer={<>
        <button className="btn" disabled={busy !== ''} onClick={() => void fromFile()}><FileUp size={15} /> Choose a backup file...</button>
        <div className="grow" />
        <button className="btn" onClick={props.onClose}>Close</button>
      </>}
    >
      {broken ? (
        <p className="dim" style={{ marginTop: 0 }}>
          This book's settings file is damaged, so the book cannot open. Your chapters are safe in its folder.
          {' '}<b>Put back the settings</b> takes only the settings file (title, formats, design and prices) from a backup: your chapters stay exactly as they are now.
          {' '}<b>Restore as a copy</b> makes a separate book from the whole backup instead.
        </p>
      ) : (
        <p className="dim" style={{ marginTop: 0 }}>
          A backup is restored as a separate book, with "restored copy" and the date of the backup in its title. Your books are not changed.
        </p>
      )}
      <div className="small faint" style={{ marginBottom: 8 }}>Backup folder: <PathText className="selectable" path={dir} /></div>
      {backups === null ? (
        <div className="row small dim" role="status"><Loader2 size={14} className="spin" /> Looking for backups...</div>
      ) : backups.length === 0 ? (
        <div className="notice small"><Archive size={15} /><span>
          {props.book ? 'No backups of this book were found in the backup folder.' : 'There are no backups in the backup folder yet.'}
          {' '}If you keep backups somewhere else, press Choose a backup file.
        </span></div>
      ) : props.book ? (
        <div className="restore-list">{backups.map(row)}</div>
      ) : (
        <div className="restore-list">
          {groups.map((g) => (
            <section key={g.slug} aria-label={g.title}>
              <h3 className="restore-book">{g.title}</h3>
              {g.list.map(row)}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
