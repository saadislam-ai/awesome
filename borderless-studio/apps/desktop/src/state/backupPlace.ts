/**
 * Where the backups are kept, and when to ask about it. The question is asked
 * once, on the Library, after the first automatic backup has been made, and
 * only when the backups are inside the library folder (so on the same drive
 * as the books). It is never asked at the moment a book is opened. Pure, and
 * tested in apps/desktop/test/backupPlace.test.ts.
 */
import { normPath } from '@borderless/core';

/** True when the backup folder is inside the library folder, so on the same drive as the books. */
export const backupsBesideBooks = (backupDir: string, libraryDir: string): boolean => {
  const b = normPath(backupDir).toLowerCase();
  const l = normPath(libraryDir).toLowerCase();
  return b === l || b.startsWith(`${l}/`);
};

export interface BackupPlaceState {
  /** Automatic backups are on. */
  auto: boolean;
  /** The question was asked before (it is asked only once). */
  askedWhere: boolean;
  backupDir: string;
  libraryDir: string;
  /** At least one automatic backup has been made. */
  automaticMade: boolean;
}

/** True when the Library should ask, once, for a backup folder on another drive. */
export function shouldAskBackupPlace(s: BackupPlaceState): boolean {
  return s.auto && !s.askedWhere && s.automaticMade && backupsBesideBooks(s.backupDir, s.libraryDir);
}

export const BACKUP_PLACE_QUESTION =
  'Your books are backed up automatically, but the backups are on the same drive as the books: if this computer is lost, both are lost. Choose a folder on another drive, or in iCloud Drive, OneDrive or Dropbox, for the backups.';
