// lib/desk/rules.ts
//
// Rebuild Wave 7 (C1, C2, C5). The one-screen cockpit, decided in one place.
//
// Pure: the server loader (lib/desk/server.ts) reads the facts, and this file
// turns them into one status, the "Needs you" items and six health lines. The
// tests (lib/desk/rules.test.ts) feed it facts directly.
//
// Rules that must hold:
//   - Only the C2 conditions make an item: the intake missed a night or its
//     volume collapsed; the site is erroring; an edition was held by its
//     checks or went out short; a visitor flag; a guide stop that looks closed.
//     A new subscriber is an alert only (lib/desk/subscriberAlert.ts).
//   - The status is red when an urgent item is open, amber when any item is
//     open, green ("All clear") otherwise.
//   - It is never green when the last successful run is older than 36 hours,
//     or when the run log cannot be read: either is an urgent item that
//     cannot be dismissed.

import { STALE_HOURS, hoursSince, type SourceCounts, type VolumeCheck } from "../health";

export type Dot = "green" | "amber" | "red";

export interface DeskAction {
  label: string;
  /** link: a cockpit page. external: a page outside the cockpit (GitHub, the
   *  public site). post: a one-tap change through /api/admin/desk/item. */
  kind: "link" | "external" | "post";
  href?: string;
  op?: "dismiss" | "resolve_flag";
  arg?: string;
}

export interface NeedItem {
  key: string;
  urgent: boolean;
  title: string;
  sentence: string;
  actions: DeskAction[];
}

export type LineKey = "intake" | "live" | "sources" | "email" | "site" | "guides";

export interface HealthLine {
  key: LineKey;
  label: string;
  dot: Dot;
  number: string;
  unit: string;
  sentence: string;
  href: string | null;
}

export interface DeskStatus {
  level: Dot;
  headline: string;
  sub: string;
}

export interface DeskView {
  status: DeskStatus;
  items: NeedItem[];
  lines: HealthLine[];
}

export interface FlagFact {
  id: string;
  reason: string;
  reasonLabel: string;
  detail: string | null;
  createdAt: string;
  thingId: string | null;
  thingTitle: string | null;
  guideTitle: string | null;
  guideSlug: string | null;
}

export interface ClosedStopFact {
  stopId: string;
  guideTitle: string;
  guideSlug: string | null;
  stopLabel: string;
  why: string;
}

export interface EditionFact {
  date: string;
  /** The checks' verdict when the edition was held or went out short. */
  kind: "held" | "short";
  detail: string;
}

export interface DeskFacts {
  now: number;
  intake: {
    lastRunAt: string | null;
    stale: boolean;
    counts: SourceCounts;
    silent: { key: string; label: string }[];
    volume: VolumeCheck;
    workingLatestNight: number;
  } | null;
  /** Published public events starting in the next 7 days; null when unread. */
  live7: number | null;
  /** Errors in the last 24 hours, newest first. */
  errors24h: { at: string; message: string }[] | null;
  errors7d: number | null;
  email: {
    sendingOn: boolean;
    /** RESEND_WEBHOOK_SECRET is set, so opens and clicks are counted. */
    webhookReady: boolean;
    lastSent: { date: string; sentCount: number; opened: number } | null;
    next: { date: string; state: string } | null;
    events: EditionFact[];
  } | null;
  flags: FlagFact[];
  guides: { linked: number; live: number; closed: ClosedStopFact[] } | null;
  /** Item keys Jim dismissed (cockpit_dismissals). */
  dismissed: Set<string>;
}

/** D8 weekly target (lib/healthServer.ts WEEKLY_TARGET, restated to keep this pure). */
export const LIVE_TARGET = { min: 150, max: 250 } as const;
/** More than this many errors in one hour is "erroring" (the Wave 1 alarm line). */
export const ERRORS_PER_HOUR_ALARM = 5;
/** An erroring hour this recent makes the site line red and the item urgent. */
export const SITE_URGENT_HOURS = 2;

export const NIGHTLY_JOB_URL = "https://github.com/JWest1212/sb-daymaker/actions/workflows/ingest.yml";

const PACIFIC = "America/Los_Angeles";
const WHEN_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: PACIFIC, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const DAY_FMT = new Intl.DateTimeFormat("en-US", { timeZone: PACIFIC, weekday: "short", month: "short", day: "numeric" });
const HOUR_KEY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: PACIFIC, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const HOUR_FMT = new Intl.DateTimeFormat("en-US", { timeZone: PACIFIC, hour: "numeric" });

/** "Fri, Dec 4 at 11:31 PM" in Santa Barbara time. */
export function whenLabel(iso: string): string {
  const parts = WHEN_FMT.formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")}, ${get("month")} ${get("day")} at ${get("hour")}:${get("minute")} ${get("dayPeriod")}`;
}

/** "Thu, Dec 10" for a YYYY-MM-DD key. */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return DAY_FMT.format(new Date(Date.UTC(y, m - 1, d, 20)));
}

/** "2026-12-04T15": the Pacific clock hour an error belongs to. */
export function hourKey(iso: string): string {
  const parts = HOUR_KEY_FMT.formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function ago(hours: number): string {
  if (!Number.isFinite(hours)) return "never";
  if (hours < 1) return "under an hour ago";
  if (hours < 48) return `${plural(Math.round(hours), "hour")} ago`;
  return `${plural(Math.round(hours / 24), "day")} ago`;
}

/** The hours in the last 24 that logged more than the alarm line, newest first. */
export function erroringHours(errors: { at: string; message: string }[]): { key: string; at: string; count: number; top: string }[] {
  const byHour = new Map<string, { at: string; count: number; messages: Map<string, number> }>();
  for (const e of errors) {
    const k = hourKey(e.at);
    const cell = byHour.get(k) ?? byHour.set(k, { at: e.at, count: 0, messages: new Map() }).get(k)!;
    cell.count++;
    if (e.at > cell.at) cell.at = e.at;
    const msg = (e.message || "unknown error").slice(0, 140);
    cell.messages.set(msg, (cell.messages.get(msg) ?? 0) + 1);
  }
  return [...byHour.entries()]
    .filter(([, c]) => c.count > ERRORS_PER_HOUR_ALARM)
    .map(([key, c]) => ({
      key,
      at: c.at,
      count: c.count,
      top: [...c.messages.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
    }))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

function hourSpan(iso: string): string {
  const start = new Date(iso);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 3_600_000);
  return `between ${HOUR_FMT.format(start)} and ${HOUR_FMT.format(end)} on ${DAY_FMT.format(start)}`;
}

// ---- Needs you ---------------------------------------------------------------

/** Stale by the loader's flag or by the clock: either one is enough, so a
 *  wrong flag can never turn the screen green. */
export function intakeIsStale(f: DeskFacts): boolean {
  if (!f.intake) return true;
  return f.intake.stale || hoursSince(f.intake.lastRunAt, new Date(f.now)) > STALE_HOURS;
}

export function needItems(f: DeskFacts): NeedItem[] {
  const items: NeedItem[] = [];
  const open = (key: string) => !f.dismissed.has(key);

  // 1. The intake missed a night. Urgent and not dismissible: it stays until a
  //    run succeeds, so the status can never read green while it is stale.
  if (!f.intake) {
    // The run log could not be read: treated as down, never green.
    items.push({
      key: "intake_unread",
      urgent: true,
      title: "Could not read the nightly run log",
      sentence: "The cockpit cannot tell whether the intake ran, so it is treated as down until it can.",
      actions: [{ label: "See sources", kind: "link", href: "/admin/sources" }],
    });
  } else if (intakeIsStale(f)) {
    const h = hoursSince(f.intake.lastRunAt, new Date(f.now));
    items.push({
      key: "intake_stale",
      urgent: true,
      title: "The nightly intake has not run",
      sentence: f.intake.lastRunAt
        ? `No successful run since ${whenLabel(f.intake.lastRunAt)}, ${ago(h)}. Nothing new reaches the site until it runs.`
        : `No successful run is recorded. Nothing new reaches the site until it runs.`,
      actions: [
        { label: "Open the nightly job", kind: "external", href: NIGHTLY_JOB_URL },
        { label: "See sources", kind: "link", href: "/admin/sources" },
      ],
    });
  } else if (f.intake?.volume.collapsed && f.intake.volume.night) {
    const key = `volume_collapse@${f.intake.volume.night}`;
    if (open(key)) {
      items.push({
        key,
        urgent: false,
        title: "Last night brought in far less than usual",
        sentence: `${plural(f.intake.volume.latest, "listing")} on ${dayLabel(f.intake.volume.night)}, against a usual ${Math.round(f.intake.volume.median)}. A source probably changed its page.`,
        actions: [
          { label: "See sources", kind: "link", href: "/admin/sources" },
          { label: "Dismiss", kind: "post", op: "dismiss", arg: key },
        ],
      });
    }
  }

  // 2. The site is erroring: more than 5 errors in one hour, in the last day.
  for (const h of erroringHours(f.errors24h ?? [])) {
    const key = `site_errors@${h.key}`;
    if (!open(key)) continue;
    items.push({
      key,
      urgent: f.now - Date.parse(h.at) <= SITE_URGENT_HOURS * 3_600_000,
      title: "The site is showing errors",
      sentence: `${plural(h.count, "error")} ${hourSpan(h.at)}. Most were: ${h.top}`,
      actions: [{ label: "Dismiss", kind: "post", op: "dismiss", arg: key }],
    });
  }

  // 3. An edition held by its checks, or sent short.
  for (const e of f.email?.events ?? []) {
    const key = `edition_${e.kind}@${e.date}`;
    if (!open(key)) continue;
    items.push({
      key,
      urgent: false,
      title: e.kind === "held" ? `The ${dayLabel(e.date)} email was held` : `The ${dayLabel(e.date)} email went out short`,
      sentence: e.detail,
      actions: [
        { label: "Open the email", kind: "link", href: "/admin/edition" },
        { label: "Dismiss", kind: "post", op: "dismiss", arg: key },
      ],
    });
  }

  // 4. Visitor flags. "Done" closes the flag itself (content_flags).
  for (const fl of f.flags) {
    const where = fl.thingTitle ? `On ${fl.thingTitle}.` : fl.guideTitle ? `In the guide "${fl.guideTitle}".` : "On a listing that is gone.";
    const fix: DeskAction | null = fl.thingId
      ? { label: fl.reason === "wrong_time" ? "Fix the time" : "Open the event", kind: "link", href: `/admin/thing/${fl.thingId}` }
      : fl.guideSlug
        ? { label: "Open the guide", kind: "external", href: `/discover/${fl.guideSlug}` }
        : null;
    items.push({
      key: `flag@${fl.id}`,
      urgent: false,
      title: `A visitor says "${fl.reasonLabel}"`,
      sentence: `${where}${fl.detail ? ` They wrote: ${fl.detail}` : ""}`,
      actions: [...(fix ? [fix] : []), { label: "Done", kind: "post", op: "resolve_flag", arg: fl.id }],
    });
  }

  // 5. A guide stop that looks closed.
  for (const s of f.guides?.closed ?? []) {
    const key = `guide_stop@${s.stopId}`;
    if (!open(key)) continue;
    items.push({
      key,
      urgent: false,
      title: `A stop in "${s.guideTitle}" looks closed`,
      sentence: `${s.stopLabel}: ${s.why}`,
      actions: [
        ...(s.guideSlug ? [{ label: "Open the guide", kind: "external" as const, href: `/discover/${s.guideSlug}` }] : []),
        { label: "Dismiss", kind: "post", op: "dismiss", arg: key },
      ],
    });
  }

  // Urgent first; otherwise the order above.
  return items.map((it, i) => ({ it, i })).sort((a, b) => Number(b.it.urgent) - Number(a.it.urgent) || a.i - b.i).map((x) => x.it);
}

// ---- Health lines -------------------------------------------------------------

export function healthLines(f: DeskFacts): HealthLine[] {
  const lines: HealthLine[] = [];
  const now = new Date(f.now);

  // Nightly intake: date, time, sources.
  if (!f.intake) {
    lines.push({ key: "intake", label: "Nightly intake", dot: "red", number: "?", unit: "unread", sentence: "Could not read the run log, so the intake is treated as down.", href: "/admin/sources" });
  } else {
    const it = f.intake;
    const stale = intakeIsStale(f);
    const h = hoursSince(it.lastRunAt, now);
    lines.push({
      key: "intake",
      label: "Nightly intake",
      dot: stale ? "red" : it.volume.collapsed || it.counts.silent > 0 ? "amber" : "green",
      number: Number.isFinite(h) ? (h < 1 ? "<1" : String(Math.round(h))) : "never",
      unit: Number.isFinite(h) ? "hours ago" : "",
      sentence: it.lastRunAt
        ? stale
          ? `Has not run since ${whenLabel(it.lastRunAt)}, more than ${STALE_HOURS} hours ago.`
          : `Last ran ${whenLabel(it.lastRunAt)}. ${it.workingLatestNight} of ${it.counts.active} active sources brought events.`
        : "No successful run is recorded.",
      href: "/admin/sources",
    });
  }

  // What is live: next 7 days against the target.
  if (f.live7 == null) {
    lines.push({ key: "live", label: "Live on the site", dot: "amber", number: "?", unit: "unread", sentence: "Could not count the events in the next 7 days.", href: null });
  } else {
    const n = f.live7;
    lines.push({
      key: "live",
      label: "Live on the site",
      dot: n >= LIVE_TARGET.min ? "green" : "amber",
      number: String(n),
      unit: "next 7 days",
      sentence:
        n < LIVE_TARGET.min
          ? `Below the target of ${LIVE_TARGET.min} to ${LIVE_TARGET.max} events a week.`
          : n > LIVE_TARGET.max
            ? `Above the target of ${LIVE_TARGET.min} to ${LIVE_TARGET.max}, which is fine.`
            : `Inside the target of ${LIVE_TARGET.min} to ${LIVE_TARGET.max} events a week.`,
      href: null,
    });
  }

  // Sources: working, paused, silent.
  if (f.intake) {
    const c = f.intake.counts;
    const names = f.intake.silent.slice(0, 3).map((s) => s.label);
    lines.push({
      key: "sources",
      label: "Sources",
      dot: c.silent > 0 ? "amber" : "green",
      number: String(f.intake.workingLatestNight),
      unit: "working",
      sentence:
        `${c.paused} paused, ${c.silent} silent.` +
        (names.length ? ` Silent: ${names.join(", ")}${f.intake.silent.length > names.length ? ` and ${f.intake.silent.length - names.length} more` : ""}.` : ""),
      href: "/admin/sources",
    });
  } else {
    lines.push({ key: "sources", label: "Sources", dot: "amber", number: "?", unit: "unread", sentence: "Could not read the sources.", href: "/admin/sources" });
  }

  // The Thursday email: last sent, opened.
  if (!f.email) {
    lines.push({ key: "email", label: "Thursday email", dot: "amber", number: "?", unit: "unread", sentence: "Could not read the editions.", href: "/admin/edition" });
  } else {
    const e = f.email;
    const parts: string[] = [];
    if (e.lastSent) parts.push(`Last sent ${dayLabel(e.lastSent.date)} to ${plural(e.lastSent.sentCount, "reader")}.`);
    else parts.push("Nothing sent yet.");
    if (e.next) parts.push(`Next: ${dayLabel(e.next.date)}, ${e.next.state}.`);
    if (!e.sendingOn) parts.push("Sending is off until you approve Gate D.");
    if (!e.webhookReady) parts.push("Opens are not counted yet: the Resend webhook secret is missing in Vercel.");
    lines.push({
      key: "email",
      label: "Thursday email",
      dot: e.events.length > 0 || !e.sendingOn || !e.webhookReady ? "amber" : "green",
      number: e.lastSent && e.webhookReady ? String(e.lastSent.opened) : "0",
      unit: e.lastSent && e.webhookReady ? "opened" : "counted",
      sentence: parts.join(" "),
      href: "/admin/edition",
    });
  }

  // The site: errors, uptime.
  if (f.errors24h == null) {
    lines.push({ key: "site", label: "The site", dot: "amber", number: "?", unit: "unread", sentence: "Up now. Could not read the error log.", href: null });
  } else {
    const hot = erroringHours(f.errors24h);
    const urgent = hot.some((h) => f.now - Date.parse(h.at) <= SITE_URGENT_HOURS * 3_600_000);
    lines.push({
      key: "site",
      label: "The site",
      dot: urgent ? "red" : f.errors24h.length > 0 ? "amber" : "green",
      number: String(f.errors24h.length),
      unit: "errors, 24 hours",
      sentence: `Up now. ${plural(f.errors24h.length, "error")} in the last 24 hours${f.errors7d != null ? `, ${f.errors7d} in the last 7 days` : ""}.`,
      href: null,
    });
  }

  // Guides: stops checked.
  if (!f.guides) {
    lines.push({ key: "guides", label: "Guides", dot: "amber", number: "?", unit: "unread", sentence: "Could not read the guide stops.", href: null });
  } else {
    const g = f.guides;
    lines.push({
      key: "guides",
      label: "Guides",
      dot: g.closed.length > 0 ? "amber" : "green",
      number: `${g.live}/${g.linked}`,
      unit: "stops live",
      sentence:
        g.closed.length > 0
          ? `${plural(g.closed.length, "stop")} ${g.closed.length === 1 ? "looks" : "look"} closed. Checked just now.`
          : "Every linked stop points at a live listing. Checked just now.",
      href: null,
    });
  }

  return lines;
}

// ---- Status -------------------------------------------------------------------

export function deskStatus(items: NeedItem[]): DeskStatus {
  const urgent = items.filter((i) => i.urgent);
  if (urgent.length) {
    return {
      level: "red",
      headline: urgent[0].title,
      sub: items.length === 1 ? "1 thing needs you." : `${items.length} things need you. Start with the first.`,
    };
  }
  if (items.length) {
    return { level: "amber", headline: items.length === 1 ? "1 thing needs you" : `${items.length} things need you`, sub: "Each one takes a tap or two." };
  }
  return { level: "green", headline: "All clear", sub: "Nothing needs you. The lines below say why." };
}

export function buildDesk(f: DeskFacts): DeskView {
  const items = needItems(f);
  return { status: deskStatus(items), items, lines: healthLines(f) };
}
