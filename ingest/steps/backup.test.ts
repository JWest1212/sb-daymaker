import { describe, it, expect } from 'vitest';
import {
  backupFileName, backupDate, latestBackupDate, shouldRunBackup, backupsToPrune, stripEmailColumns,
  formatBackupLine, BACKUP_TABLES, NEVER_BACKED_UP,
} from './backup';

describe('weekly backup helpers (Rebuild Wave 1, task 18)', () => {
  it('names the file by the Santa Barbara date', () => {
    // 06:30 UTC on Dec 3 is still Dec 2 in Santa Barbara.
    expect(backupFileName(new Date('2026-12-03T06:30:00Z'))).toBe('sbd-backup-2026-12-02.json.gz');
    expect(backupFileName(new Date('2026-12-03T09:00:00Z'))).toBe('sbd-backup-2026-12-03.json.gz');
  });

  it('reads dates only from backup files', () => {
    expect(backupDate('sbd-backup-2026-11-30.json.gz')).toBe('2026-11-30');
    expect(backupDate('notes.txt')).toBeNull();
    expect(backupDate('sbd-backup-2026-11-30.json')).toBeNull();
    expect(latestBackupDate(['sbd-backup-2026-11-01.json.gz', 'x', 'sbd-backup-2026-11-22.json.gz'])).toBe('2026-11-22');
    expect(latestBackupDate([])).toBeNull();
  });

  it('runs when there is no backup, or the newest is more than 6 days old', () => {
    const now = new Date('2026-12-02T20:00:00Z'); // Dec 2 in Santa Barbara
    expect(shouldRunBackup([], now)).toBe(true);
    expect(shouldRunBackup(['sbd-backup-2026-11-25.json.gz'], now)).toBe(true); // 7 days
    expect(shouldRunBackup(['sbd-backup-2026-11-26.json.gz'], now)).toBe(false); // 6 days
    expect(shouldRunBackup(['sbd-backup-2026-11-01.json.gz', 'sbd-backup-2026-12-01.json.gz'], now)).toBe(false);
  });

  it('keeps the newest 8 backups and never touches other files', () => {
    const names = Array.from({ length: 10 }, (_, i) => `sbd-backup-2026-10-${String(i + 1).padStart(2, '0')}.json.gz`);
    const prune = backupsToPrune(['README.txt', ...names]);
    expect(prune).toEqual(['sbd-backup-2026-10-02.json.gz', 'sbd-backup-2026-10-01.json.gz']);
    expect(backupsToPrune(names.slice(0, 8))).toEqual([]);
  });

  it('drops any email column as a second guard', () => {
    expect(stripEmailColumns([{ id: 1, contact_email: 'a@b.c', Email: 'x', title: 't' }])).toEqual([{ id: 1, title: 't' }]);
  });

  it('never backs up subscriber or visitor tables', () => {
    for (const t of NEVER_BACKED_UP) expect(BACKUP_TABLES as readonly string[]).not.toContain(t);
    expect([...BACKUP_TABLES]).toEqual(['things', 'venues', 'sources', 'guides', 'guide_stops', 'editions', 'recurring_schedules']);
  });

  it('formats one line for the nightly report', () => {
    expect(formatBackupLine({ ran: false, latest: '2026-11-30' })).toBe('not due, latest 2026-11-30');
    expect(formatBackupLine({
      ran: true, file: 'sbd-backup-2026-12-02.json.gz', latest: '2026-12-02',
      rows: { things: 3000, venues: 40 }, bytes: 2048, pruned: ['old'],
    })).toBe('wrote sbd-backup-2026-12-02.json.gz (3040 rows, 2 KB), removed 1 old');
  });
});
