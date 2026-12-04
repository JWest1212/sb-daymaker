// ingest/run.ts
//
// The nightly worker entrypoint (Doc 11 §10), run by GitHub Actions as
// `npx tsx ingest/run.ts`. Rebuild Wave 1 (T9) split it into named steps, one
// file each under ingest/steps/, and this file only runs them in order:
//
//   fetch     read every active source, one source_runs row per source
//   check     verification drops, the strict gate, the recurring-registry
//             check and the publish rule (Rebuild Wave 2: no review queue)
//   dedupe    drop repeats, give survivors their event identity
//   describe  voice and tags (Rebuild Wave 4: no pictures are fetched; every
//             picture is S06 art chosen at render time by lib/art/pick.ts)
//   publish   land as published, then the catalog passes (confidence, the
//             leftover pass, tiers, slugs, archiving past events, ...)
//   report    source health, the summary, the weekly backup, the nightly email
//
// Isolation is the rule throughout: one bad source, or one failed pass, logs a
// line and the run carries on. If landing itself fails, the run still reports
// and then exits with a failure status, so the workflow and the heartbeat see it.
//
// DRY_RUN=1 prints the per-source tallies and what it WOULD land, writing nothing.
// DIRECTIVE_ID=<id> (restock Run-now) lands a full fresh pass, finalizes only
// that directive, and skips the nightly passes and the email.
// The one-off modes (ENRICH_BACKFILL=1 and the rest) live in ingest/modes.ts.

import { getDb } from './db';
import { loadRegistryCache } from './adapters/recurringRegistry';
import { finalizeRunNowDirective } from './restock';
import { pickMode } from './modes';
import { loadSourceConfig, fetchSources } from './steps/fetch';
import { compareShadows, shadowReportLines } from './steps/shadow';
import { loadGateVenues, checkCandidates } from './steps/check';
import { dedupeCandidates, attributeDedupe } from './steps/dedupe';
import { describeCandidates } from './steps/describe';
import { isolated, landNight, runNightlyUpkeep, revalidatePublicSurfaces } from './steps/publish';
import { updateSourceBaselines, printSummary, printDryRunPreview, sendNightlyReport } from './steps/report';
import { runWeeklyBackup, formatBackupLine } from './steps/backup';

const WINDOW_DAYS = 45;
const DRY = process.env.DRY_RUN === '1';
const DIRECTIVE_ID = process.env.DIRECTIVE_ID || null; // C2b restock Run-now: finalize only this directive

function window() {
  const from = new Date();
  const to = new Date(from.getTime() + WINDOW_DAYS * 86_400_000);
  return { fromISO: from.toISOString(), toISO: to.toISOString() };
}

async function main() {
  const mode = pickMode(process.env);
  if (mode) return mode();

  const win = window();
  const sb = DRY ? null : getDb();
  console.log(`\n[ingest] window ${win.fromISO.slice(0, 10)} .. ${win.toISO.slice(0, 10)}${DRY ? '  (DRY RUN, no writes)' : ''}\n`);

  const sources = await loadSourceConfig(sb);
  // The curated recurring-rhythm registry, read once: the recurringRegistry
  // adapter and the check step's registry test both use it.
  await loadRegistryCache();

  // ---- FETCH, CHECK, DEDUPE, DESCRIBE ----
  const fetchedAll = await fetchSources(sb, win, sources);
  const runs = fetchedAll.runs;
  // Rebuild Wave 2 (task 7): side-by-side AI reads are compared with their
  // hand-built readers and held back, so they never reach the check step.
  const shadow = await compareShadows(sb, fetchedAll.fetched, sources, win);
  const fetched = shadow.kept;
  const venues = await loadGateVenues(sb);
  const checked = await checkCandidates(sb, fetched, venues, sources.laneByKey);
  const deduped = await dedupeCandidates(sb, checked.gated, win, sources.authorityByKey, { dry: DRY });
  const described = await describeCandidates(sb, deduped.kept, { dry: DRY });

  // Charge dedupe drops and kept candidates back to each source's run.
  const { dropsBySource, landedBySource } = attributeDedupe(checked.gated, deduped.drops, described.keep);
  for (const run of runs) {
    run.dropped += dropsBySource.get(run.source)?.length ?? 0;
    run.landed += landedBySource.get(run.source) ?? 0;
  }

  // ---- PUBLISH (land) + source health ----
  let landed = 0;
  let landError: string | undefined;
  let silentSources: Awaited<ReturnType<typeof updateSourceBaselines>> = [];
  if (sb) {
    ({ landed, error: landError } = await landNight(sb, described.toLand, checked.gated, deduped.drops, dropsBySource, runs));
    silentSources = await isolated('[sources] baselines', () => updateSourceBaselines(sb, runs, sources.labelByKey), []);
  }

  printSummary({
    totalFetched: checked.totalFetched, kept: described.keep.length,
    gateDropped: checked.totalGateDropped, dedupeDropped: deduped.drops.length, landed: sb ? landed : null,
  });
  if (!sb) return printDryRunPreview(described.keep);

  // ---- RUN-NOW (C2b): dispatched for a single restock directive ----
  // The full fresh pass above already landed everything; finalize just this
  // directive and skip the nightly passes and the email (those belong to the
  // scheduled run).
  if (DIRECTIVE_ID) {
    const n = await isolated('restock run-now', () => finalizeRunNowDirective(sb, DIRECTIVE_ID, described.toLand), null);
    if (n != null) console.log(`  restock run-now      directive ${DIRECTIVE_ID} → ${n} matching candidate(s); ${landed} landed total`);
  } else {
    // ---- PUBLISH (catalog passes), BACKUP, REPORT ----
    const upkeep = await runNightlyUpkeep(sb, described.toLand);
    const backup = await isolated('backup', async () => formatBackupLine(await runWeeklyBackup(sb)), null);
    console.log(`  backup               ${backup ?? 'FAILED, see the line above'}`);
    await sendNightlyReport(sb, {
      landed,
      gateDropped: checked.totalGateDropped,
      dedupeDropped: deduped.drops.length,
      runs,
      closed: upkeep.closed,
      silentSources,
      backup: backup ?? 'failed tonight, see the run log',
      shadowLines: shadowReportLines(shadow.summary),
    });
    await revalidatePublicSurfaces();
  }

  if (landError) {
    console.error(`[ingest] landing failed tonight: ${landError}`);
    process.exitCode = 1;
  }
}

// Guarded so importing this module never re-triggers the nightly pipeline as a
// side effect. Only runs when this file is the actual CLI entrypoint
// (`tsx ingest/run.ts` / `npm run ingest`).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('[ingest] fatal:', err);
    process.exit(1);
  });
}
