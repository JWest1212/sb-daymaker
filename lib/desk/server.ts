// lib/desk/server.ts
//
// Rebuild Wave 7 (C1, C2, C5). Reads the facts the one-screen cockpit judges
// (lib/desk/rules.ts). Server only, service-role client. Each read fails on
// its own: a line it feeds says "unread" rather than the whole screen going
// blank, and the intake is treated as down when its log cannot be read.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadIntakeHealth, countLiveNext7Days } from "../healthServer";
import { cleanText } from "../text/stripEmDash";
import { FLAG_REASON_LABEL, type FlagReason } from "../flags";
import { sendingEnabled } from "../edition/build";
import type { EditionChecks } from "../edition/checks";
import { buildDesk, dayLabel, type ClosedStopFact, type DeskFacts, type DeskView, type EditionFact, type FlagFact } from "./rules";
import { editionState, editionStateWords, editionTarget, type EditionRowLite } from "./edition";

async function safe<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[desk] ${label} read failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function loadErrors(sb: SupabaseClient, now: number) {
  const since24 = new Date(now - 86_400_000).toISOString();
  const since7 = new Date(now - 7 * 86_400_000).toISOString();
  const [rows, week] = await Promise.all([
    sb.from("error_log").select("created_at, message").gte("created_at", since24).order("created_at", { ascending: false }).limit(1000),
    sb.from("error_log").select("id", { count: "exact", head: true }).gte("created_at", since7),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  return {
    errors24h: (rows.data ?? []).map((r) => ({ at: r.created_at as string, message: (r.message as string) ?? "" })),
    errors7d: week.error ? null : week.count ?? 0,
  };
}

function checkDetail(checks: EditionChecks | null, fallback: string): string {
  const failed = (checks?.results ?? []).filter((r) => !r.ok);
  if (!failed.length) return fallback;
  return failed.map((r) => `${r.label}: ${r.detail}`).join(" ");
}

async function loadEmail(sb: SupabaseClient, now: number): Promise<NonNullable<DeskFacts["email"]>> {
  const since = new Date(now - 10 * 86_400_000).toISOString().slice(0, 10);
  const [sendingOn, lastRes, recentRes] = await Promise.all([
    sendingEnabled(sb),
    sb.from("editions").select("id, edition_date, sent_count, open_count").eq("status", "sent").order("edition_date", { ascending: false }).limit(1).maybeSingle(),
    sb.from("editions").select("id, edition_date, status, skip_reason, checks, content").gte("edition_date", since).order("edition_date", { ascending: true }),
  ]);
  if (recentRes.error) throw new Error(recentRes.error.message);

  let lastSent: NonNullable<DeskFacts["email"]>["lastSent"] = null;
  if (lastRes.data) {
    // People who opened (one row per reader, a one-way hash), falling back to
    // the edition's own open counter.
    const { count } = await sb
      .from("edition_reader_events")
      .select("reader", { count: "exact", head: true })
      .eq("edition_id", lastRes.data.id)
      .eq("kind", "opened");
    lastSent = {
      date: lastRes.data.edition_date as string,
      sentCount: (lastRes.data.sent_count as number) ?? 0,
      opened: count ?? (lastRes.data.open_count as number) ?? 0,
    };
  }

  const rows = (recentRes.data ?? []) as (EditionRowLite & { checks: EditionChecks | null; content: unknown })[];
  const events: EditionFact[] = [];
  for (const r of rows) {
    const verdict = r.checks?.verdict;
    if (r.status === "skipped" && verdict === "hold") {
      events.push({ kind: "held", date: r.edition_date, detail: checkDetail(r.checks, "Its checks did not pass, so nothing went to the list.") });
    } else if (r.status === "sent" && verdict === "short") {
      events.push({ kind: "short", date: r.edition_date, detail: "A quiet weekend: it went out as the short edition. Nothing to fix unless the count looks wrong." });
    }
  }

  const target = editionTarget(now, rows);
  const targetRow = rows.find((r) => r.edition_date === target) ?? null;
  const next = { date: target, state: editionStateWords(editionState(targetRow, !!targetRow?.content)) };

  return { sendingOn, webhookReady: !!process.env.RESEND_WEBHOOK_SECRET?.trim(), lastSent, next, events };
}

async function loadFlags(sb: SupabaseClient): Promise<FlagFact[]> {
  const { data, error } = await sb
    .from("content_flags")
    .select("id, thing_id, guide_id, reason, detail, created_at")
    .in("status", ["new", "reviewing"])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; thing_id: string | null; guide_id: string | null; reason: string; detail: string | null; created_at: string }[];
  const thingIds = [...new Set(rows.map((r) => r.thing_id).filter(Boolean))] as string[];
  const guideIds = [...new Set(rows.map((r) => r.guide_id).filter(Boolean))] as string[];
  const [things, guides] = await Promise.all([
    thingIds.length ? sb.from("things").select("id, title").in("id", thingIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    guideIds.length ? sb.from("guides").select("id, title, slug").in("id", guideIds) : Promise.resolve({ data: [] as { id: string; title: string; slug: string | null }[] }),
  ]);
  const tMap = new Map(((things.data ?? []) as { id: string; title: string }[]).map((t) => [t.id, t]));
  const gMap = new Map(((guides.data ?? []) as { id: string; title: string; slug: string | null }[]).map((g) => [g.id, g]));
  return rows.map((r) => {
    const t = r.thing_id ? tMap.get(r.thing_id) : undefined;
    const g = r.guide_id ? gMap.get(r.guide_id) : undefined;
    return {
      id: r.id,
      reason: r.reason,
      reasonLabel: FLAG_REASON_LABEL[r.reason as FlagReason] ?? r.reason,
      detail: cleanText(r.detail),
      createdAt: r.created_at,
      thingId: t ? t.id : null,
      thingTitle: t ? cleanText(t.title) : null,
      guideTitle: g ? cleanText(g.title) : null,
      guideSlug: g?.slug ?? null,
    };
  });
}

/** Guide stops whose listing is no longer live. Wave 8 adds the weekly check
 *  of each place's own website; this reads what the catalog already knows. */
async function loadGuides(sb: SupabaseClient): Promise<NonNullable<DeskFacts["guides"]>> {
  const { data: guides, error } = await sb.from("guides").select("id, title, slug").eq("status", "published");
  if (error) throw new Error(error.message);
  const gs = (guides ?? []) as { id: string; title: string; slug: string | null }[];
  if (!gs.length) return { linked: 0, live: 0, closed: [] };
  const { data: stops, error: sErr } = await sb
    .from("guide_stops")
    .select("id, guide_id, label, thing_id")
    .in("guide_id", gs.map((g) => g.id));
  if (sErr) throw new Error(sErr.message);
  const linkedStops = ((stops ?? []) as { id: string; guide_id: string; label: string | null; thing_id: string | null }[]).filter((s) => s.thing_id);
  const ids = [...new Set(linkedStops.map((s) => s.thing_id!))];
  const { data: things } = ids.length
    ? await sb.from("things").select("id, title, status, hidden_at").in("id", ids)
    : { data: [] as { id: string; title: string; status: string; hidden_at: string | null }[] };
  const tMap = new Map(((things ?? []) as { id: string; title: string; status: string; hidden_at: string | null }[]).map((t) => [t.id, t]));
  const gMap = new Map(gs.map((g) => [g.id, g]));
  const closed: ClosedStopFact[] = [];
  for (const s of linkedStops) {
    const t = tMap.get(s.thing_id!);
    if (t && t.status === "published") continue;
    const g = gMap.get(s.guide_id)!;
    closed.push({
      stopId: s.id,
      guideTitle: cleanText(g.title) ?? "a guide",
      guideSlug: g.slug,
      stopLabel: cleanText(s.label ?? t?.title ?? "A stop") ?? "A stop",
      why: !t
        ? "its listing is gone from the catalog."
        : t.hidden_at
          ? "you hid its listing."
          : t.status === "archived"
            ? "its listing was archived."
            : "its listing is not published.",
    });
  }
  return { linked: linkedStops.length, live: linkedStops.length - closed.length, closed };
}

async function loadDismissed(sb: SupabaseClient): Promise<Set<string>> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await sb.from("cockpit_dismissals").select("key").gte("dismissed_at", since);
  if (error) return new Set();
  return new Set((data ?? []).map((r) => r.key as string));
}

export interface DeskData extends DeskView {
  generatedAt: string;
  configured: boolean;
}

export async function loadDesk(sb: SupabaseClient | null, now: number = Date.now()): Promise<DeskData> {
  const generatedAt = new Date(now).toISOString();
  if (!sb) {
    const view = buildDesk({ now, intake: null, live7: null, errors24h: null, errors7d: null, email: null, flags: [], guides: null, dismissed: new Set() });
    return { ...view, generatedAt, configured: false };
  }
  const [intake, live7, errors, email, flags, guides, dismissed] = await Promise.all([
    safe("intake", () => loadIntakeHealth(sb, new Date(now))),
    safe("live", () => countLiveNext7Days(sb, new Date(now))),
    safe("errors", () => loadErrors(sb, now)),
    safe("email", () => loadEmail(sb, now)),
    safe("flags", () => loadFlags(sb)),
    safe("guides", () => loadGuides(sb)),
    loadDismissed(sb),
  ]);
  const facts: DeskFacts = {
    now,
    intake: intake
      ? { lastRunAt: intake.lastRunAt, stale: intake.stale, counts: intake.counts, silent: intake.silent, volume: intake.volume, workingLatestNight: intake.workingLatestNight }
      : null,
    live7,
    errors24h: errors?.errors24h ?? null,
    errors7d: errors?.errors7d ?? null,
    email,
    flags: flags ?? [],
    guides,
    dismissed,
  };
  // An unreadable run log is an urgent item (lib/desk/rules.ts), never green.
  const view = buildDesk(facts);
  return { ...view, generatedAt, configured: true };
}

export { dayLabel };
