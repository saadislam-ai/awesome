/** When the app asks for a backup folder on another drive. */
import { describe, expect, it } from 'vitest';
import { backupsBesideBooks, shouldAskBackupPlace } from '../src/state/backupPlace';

const beside = { auto: true, askedWhere: false, backupDir: '/Users/me/Books/Backups', libraryDir: '/Users/me/Books', automaticMade: true };

describe('the backup folder question', () => {
  it('knows a backup folder inside the library folder is on the same drive', () => {
    expect(backupsBesideBooks('/Users/me/Books/Backups', '/Users/me/Books')).toBe(true);
    expect(backupsBesideBooks('C:\\Books\\Backups', 'c:/books')).toBe(true);
    expect(backupsBesideBooks('/Users/me/Books', '/Users/me/Books')).toBe(true);
    expect(backupsBesideBooks('/Volumes/Spare/Backups', '/Users/me/Books')).toBe(false);
    expect(backupsBesideBooks('/Users/me/Books Old', '/Users/me/Books')).toBe(false);
  });

  it('asks once, only after an automatic backup was made beside the books', () => {
    expect(shouldAskBackupPlace(beside)).toBe(true);
    // Not when a book has just been opened for the first time and no automatic backup exists yet.
    expect(shouldAskBackupPlace({ ...beside, automaticMade: false })).toBe(false);
    expect(shouldAskBackupPlace({ ...beside, askedWhere: true })).toBe(false);
    expect(shouldAskBackupPlace({ ...beside, auto: false })).toBe(false);
    expect(shouldAskBackupPlace({ ...beside, backupDir: '/Volumes/Spare/Backups' })).toBe(false);
  });
});
