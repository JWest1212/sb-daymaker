// ingest/steps/backup.ts
//
// Rebuild Wave 1, task 18 (spec section 3 item 16). The weekly backup.
//
// The project is on Supabase's Free plan, which keeps no backups of its own.
// Once a week, from the nightly job, this writes the main tables as one gzipped
// JSON file to the private `backups` storage bucket and keeps the newest 8, so
// there are always about two months of weekly copies.
//
// What is in a file: things, venues, sources, guides, guide_stops, editions and
// recurring_schedules, every row (paged past PostgREST's 1,000-row ceiling).
// What is never in a file: subscribers, shared_states, submissions, or any
// column holding an email address. Those tables are simply never read here, and
// any column whose name mentions email is dropped as a second guard, so no
// visitor's address can leave the database through a backup.
//
// "Once a week" is decided from the bucket itself: the step runs when the
// newest backup file is more than 6 days old (or there is none). A missed or
// failed week is therefore retried the next night, with no schedule to keep.
//
// Isolated by the caller like every other nightly step: a failure logs one line
// in the nightly report and never sinks the run.

import { gzipSync } from 'node:zlib';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sbDateKey } from '../tz';

export const BACKUP_BUCKET = 'backups';
export const BACKUP_TABLES = [
  'things', 'venues', 'sources', 'guides', 'guide_stops', 'editions', 'recurring_schedules',
] as const;
/** Never read by this step. Listed so a test can pin that none of them is a backup table. */
export const NEVER_BACKED_UP = ['subscribers', 'shared_states', 'submissions'] as const;
export const KEEP_BACKUPS = 8;
export const BACKUP_MAX_AGE_DAYS = 6;
const PAGE = 1000;

const FILE_RE = /^sbd-backup-(\d{4}-\d{2}-\d{2})\.json\.gz$/;

/** `sbd-backup-YYYY-MM-DD.json.gz`, dated in Santa Barbara time. */
export function backupFileName(now: Date): string {
  return `sbd-backup-${sbDateKey(now.toISOString())}.json.gz`;
}

/** The date in a backup file's name, or null for any other file. */
export function backupDate(name: string): string | null {
  return name.match(FILE_RE)?.[1] ?? null;
}

/** The newest backup's date among a bucket listing, or null when there is none. */
export function latestBackupDate(names: string[]): string | null {
  const dates = names.map(backupDate).filter((d): d is string => d != null).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}

/** Run when there is no backup yet, or the newest is more than BACKUP_MAX_AGE_DAYS old. */
export function shouldRunBackup(names: string[], now: Date, maxAgeDays = BACKUP_MAX_AGE_DAYS): boolean {
  const latest = latestBackupDate(names);
  if (!latest) return true;
  return daysBetween(latest, sbDateKey(now.toISOString())) > maxAgeDays;
}

/** Backup files beyond the newest `keep`, oldest last in the list. Other files are never touched. */
export function backupsToPrune(names: string[], keep = KEEP_BACKUPS): string[] {
  return names
    .filter((n) => backupDate(n) != null)
    .sort((a, b) => (backupDate(b)! < backupDate(a)! ? -1 : backupDate(b)! > backupDate(a)! ? 1 : 0))
    .slice(keep);
}

/** Drop any column whose name mentions email (a second guard, see the file comment). */
export function stripEmailColumns(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !/email/i.test(k))));
}

export interface BackupFile {
  created_at: string;
  tables: Record<string, Record<string, unknown>[]>;
}

/** Every row of one table, paged with .range() against count: 'exact'. */
async function readAll(sb: SupabaseClient, table: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let total: number | null = null;
  for (let from = 0; total == null || from < total; from += PAGE) {
    const { data, error, count } = await sb
      .from(table)
      .select('*', { count: 'exact' })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`backup read ${table}: ${error.message}`);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    // count is exact; should it ever be missing, keep paging while pages are full.
    total = count ?? (page.length === PAGE ? Infinity : 0);
    if (!page.length) break;
  }
  return rows;
}

async function listBackups(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb.storage.from(BACKUP_BUCKET).list('', { limit: 1000 });
  if (error) throw new Error(`backup list: ${error.message}`);
  return (data ?? []).map((f) => f.name);
}

/** The DDL in docs/rebuild-dec-2026/ddl/wave-1.sql creates the bucket; this
 *  creates it (private) too, so the step works before that file is applied. */
async function ensureBucket(sb: SupabaseClient): Promise<void> {
  const { data } = await sb.storage.getBucket(BACKUP_BUCKET);
  if (data) return;
  const { error } = await sb.storage.createBucket(BACKUP_BUCKET, { public: false });
  if (error && !/exist/i.test(error.message)) throw new Error(`backup bucket: ${error.message}`);
}

export interface BackupResult {
  ran: boolean;
  /** The file written tonight, when the step ran. */
  file?: string;
  /** Date of the newest backup in the bucket after this step. */
  latest: string | null;
  rows?: Record<string, number>;
  bytes?: number;
  pruned?: string[];
}

export async function runWeeklyBackup(sb: SupabaseClient, now: Date = new Date()): Promise<BackupResult> {
  await ensureBucket(sb);
  const before = await listBackups(sb);
  if (!shouldRunBackup(before, now)) return { ran: false, latest: latestBackupDate(before) };

  const tables: BackupFile['tables'] = {};
  const rows: Record<string, number> = {};
  for (const t of BACKUP_TABLES) {
    tables[t] = stripEmailColumns(await readAll(sb, t));
    rows[t] = tables[t].length;
  }
  const file: BackupFile = { created_at: now.toISOString(), tables };
  const body = gzipSync(Buffer.from(JSON.stringify(file), 'utf8'));
  const name = backupFileName(now);
  const { error: upErr } = await sb.storage
    .from(BACKUP_BUCKET)
    .upload(name, body, { contentType: 'application/gzip', upsert: true });
  if (upErr) throw new Error(`backup upload: ${upErr.message}`);

  const after = await listBackups(sb);
  const prune = backupsToPrune(after.includes(name) ? after : [...after, name]);
  if (prune.length) {
    const { error: rmErr } = await sb.storage.from(BACKUP_BUCKET).remove(prune);
    if (rmErr) console.log(`  backup               prune failed: ${rmErr.message}`);
  }
  return { ran: true, file: name, latest: backupDate(name), rows, bytes: body.length, pruned: prune };
}

/** One line for the nightly log and the digest. */
export function formatBackupLine(r: BackupResult): string {
  if (!r.ran) return r.latest ? `not due, latest ${r.latest}` : 'not due';
  const total = Object.values(r.rows ?? {}).reduce((a, b) => a + b, 0);
  const kb = Math.round((r.bytes ?? 0) / 1024);
  return `wrote ${r.file} (${total} rows, ${kb} KB)${r.pruned?.length ? `, removed ${r.pruned.length} old` : ''}`;
}
