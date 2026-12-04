// ingest/draftEdition.ts
//
// Rebuild Wave 5, task 1 (E2). The Wednesday draft of the Thursday edition,
// run by the GitHub schedule (.github/workflows/ingest.yml) so it finishes by
// 17:00 Pacific. Builds, checks and stores the edition (lib/edition/draft.ts);
// while sending is switched off (Gate D) it also emails Jim the preview.
//
// Usage:
//   npx tsx ingest/draftEdition.ts     on a Wednesday (Santa Barbara time), drafts
//                                      tomorrow's edition; any other day, nothing.
//   EDITION_RUN="<mode> [YYYY-MM-DD]"  the manual run (the workflow's "edition"
//                                      input). Modes:
//     draft          draft the next Thursday (or the date given) now
//     preview        the same, and email Jim the preview with the check results
//     dry-run        build and check only; write nothing, send nothing
//     dry-run-stale  a dry run that pretends the intake is stale (Wave 5 check)

import { getDb } from './db';
import { draftEdition } from '../lib/edition/draft';
import { draftTargetFor, isThursday, nextEditionDate } from '../lib/edition/window';
import { editorClientFromEnv, EDITOR_MODEL } from '../lib/edition/editor';
import { artFromDisk } from '../lib/edition/art';
import { checkLines } from '../lib/edition/checks';
import { siteUrlFromEnv } from '../lib/edition/build';

async function main() {
  const run = (process.env.EDITION_RUN ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const mode = run[0] ?? '';
  const explicit = run.find((w) => /^\d{4}-\d{2}-\d{2}$/.test(w));
  const manual = mode !== '';
  if (manual && !['draft', 'preview', 'dry-run', 'dry-run-stale'].includes(mode)) {
    throw new Error(`draftEdition: unknown edition run "${mode}" (draft, preview, dry-run or dry-run-stale)`);
  }
  const target = explicit || (manual ? nextEditionDate(Date.now()) : draftTargetFor(Date.now()));
  if (!target) {
    console.log('[edition] not Wednesday in Santa Barbara, nothing to draft');
    return;
  }
  if (!isThursday(target)) throw new Error(`draftEdition: ${target} is not a Thursday`);

  const dryRun = mode.startsWith('dry-run');
  const stale = mode === 'dry-run-stale';
  const editor = editorClientFromEnv();
  console.log(`\n[edition] drafting the ${target} edition${dryRun ? ' (dry run)' : ''}; editor: ${editor ? EDITOR_MODEL : 'none (quality score)'}\n`);

  const sb = getDb();
  const result = await draftEdition(sb, target, {
    siteUrl: siteUrlFromEnv(),
    artSource: artFromDisk(process.cwd()),
    editor,
    force: manual,
    preview: mode === 'preview' ? true : undefined,
    dryRun,
    ...(stale ? { lastIntakeAt: new Date(Date.now() - 40 * 3_600_000).toISOString() } : {}),
  });

  console.log(`[edition] ${result.editionDate}: ${result.status}${result.reason ? `, ${result.reason}` : ''}`);
  if (result.content) {
    const c = result.content;
    console.log(`[edition] subject: ${c.subject}`);
    console.log(`[edition] preheader: ${c.preheader}`);
    console.log(`[edition] first line: ${c.countLine}`);
    console.log(`[edition] the four: ${[c.lead, ...c.others].map((p) => p.title).join(' | ')}`);
  }
  if (result.checks) for (const l of checkLines(result.checks)) console.log(`[edition]   ${l}`);
  if (result.preview) console.log(`[edition] preview to Jim: ${result.preview}`);
  if (result.alert) console.log(`[edition] hold alert: ${result.alert}`);
  // A hold is not a failed run: the checks did their job and Jim was alerted.
}

main().catch((err) => {
  console.error('[edition] fatal:', err);
  process.exit(1);
});
