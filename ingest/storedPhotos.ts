// ingest/storedPhotos.ts
//
// Rebuild Wave 4, section 6.4, step 4: delete the stored photo files.
// Supabase refuses SQL deletes on storage.objects (its protect_delete
// trigger), so the files go through the Storage API here, and the database
// rows go through docs/rebuild-dec-2026/ddl/wave-4-google-images-delete.sql.
//
// What goes: every file under edition-media/things-1200, things and sources
// (copied Google photos, and the photos the old email pipeline copied from
// Google, Pexels and Wikimedia; Jim said yes to the last two on December 5,
// knowing pictures in emails sent before Wave 5 go blank), and the 4 unused
// email JPEGs at the top of edition-media/art/ that Jim said yes to. Nothing under edition-media/art/s06/ is touched: that is
// where the edition email keeps its own S06 art (lib/edition/art.ts).
//
// Run by hand from GitHub Actions: nightly-ingest, Run workflow, "stored
// photos" set to dry-run (counts only) or delete. A second delete run
// reports 0 files.

import type { SupabaseClient } from '@supabase/supabase-js';

export const PHOTO_BUCKET = 'edition-media';
export const PHOTO_FOLDERS = ['things-1200', 'things', 'sources'] as const;
export const UNUSED_EMAIL_JPEGS = [
  'art/acoustic-1-night-wide.jpg',
  'art/dance-1-night-square.jpg',
  'art/festival-parade-1-day-square.jpg',
  'art/holiday-1-night-square.jpg',
] as const;

export type StoredPhotosMode = 'dry-run' | 'delete';

export function storedPhotosMode(v: string | undefined): StoredPhotosMode | null {
  return v === 'dry-run' || v === 'delete' ? v : null;
}

/** Only the four named JPEGs at the top of art/, never a file in art/s06/. */
export function unusedEmailJpegsPresent(artNames: string[]): string[] {
  const present = new Set(artNames.map((n) => `art/${n}`));
  return UNUSED_EMAIL_JPEGS.filter((p) => present.has(p));
}

async function listFolder(sb: SupabaseClient, folder: string): Promise<string[]> {
  const names: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(PHOTO_BUCKET).list(folder, { limit: 1000, offset });
    if (error) throw new Error(`list ${folder}: ${error.message}`);
    // A folder entry has no id; only files are kept.
    for (const o of data ?? []) if (o.id) names.push(o.name);
    if ((data ?? []).length < 1000) break;
  }
  return names;
}

export async function deleteStoredPhotos(
  sb: SupabaseClient,
  mode: StoredPhotosMode,
): Promise<{ photos: number; emailJpegs: number; deleted: number }> {
  const photos: string[] = [];
  for (const folder of PHOTO_FOLDERS) {
    const names = (await listFolder(sb, folder)).map((n) => `${folder}/${n}`);
    console.log(`[stored-photos] ${PHOTO_BUCKET}/${folder}: ${names.length} file(s)`);
    photos.push(...names);
  }
  const jpegs = unusedEmailJpegsPresent(await listFolder(sb, 'art'));
  console.log(`[stored-photos] unused email JPEGs in ${PHOTO_BUCKET}/art: ${jpegs.length} (${jpegs.join(', ') || 'none'})`);
  if (mode === 'dry-run') return { photos: photos.length, emailJpegs: jpegs.length, deleted: 0 };

  const all = [...photos, ...jpegs];
  let deleted = 0;
  for (let i = 0; i < all.length; i += 100) {
    const batch = all.slice(i, i + 100);
    const { data, error } = await sb.storage.from(PHOTO_BUCKET).remove(batch);
    if (error) throw new Error(`remove: ${error.message}`);
    deleted += (data ?? []).length;
  }
  let left = unusedEmailJpegsPresent(await listFolder(sb, 'art')).length;
  for (const folder of PHOTO_FOLDERS) left += (await listFolder(sb, folder)).length;
  console.log(`[stored-photos] deleted ${deleted} file(s); ${left} left`);
  return { photos: photos.length, emailJpegs: jpegs.length, deleted };
}
