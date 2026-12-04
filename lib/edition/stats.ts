// lib/edition/stats.ts
//
// Rebuild Wave 5, task 12 (E11). The four email numbers for the Monday note:
// readers (how many it went to), opened and clicked (people, not events, from
// the Resend webhook) and the most-clicked event. One line.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { EditionContent } from "./content";

export interface EditionStats {
  editionDate: string;
  readers: number;
  opened: number;
  clicked: number;
  top: { label: string; clicks: number } | null;
}

function norm(u: string): string {
  return u.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
}

/** What a clicked link was, in words: the event's title, or the page. */
export function labelForLink(link: string, content: EditionContent | null): string {
  const n = norm(link);
  if (content) {
    for (const p of [content.lead, ...content.others]) if (norm(p.href) === n) return p.title;
    for (const d of content.days) for (const r of d.rows) if (norm(r.href) === n) return r.title;
    const day = link.match(/\/weekend#(\w+)/);
    if (day) return `the weekend page (${day[1][0].toUpperCase()}${day[1].slice(1)})`;
    if (norm(content.links.edition) === n) return "the share page";
  }
  if (/\/weekend/.test(link)) return "the weekend page";
  if (/unsubscribe/.test(link)) return "unsubscribe";
  return link.replace(/^https?:\/\/(www\.)?/, "");
}

/** The latest edition sent in the last seven days, or null. */
export async function loadEditionStats(sb: SupabaseClient, now: Date = new Date()): Promise<EditionStats | null> {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const { data: ed } = await sb
    .from("editions")
    .select("id, edition_date, sent_count, content")
    .eq("status", "sent")
    .gte("sent_at", since)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ed) return null;
  const [opened, clicked, links] = await Promise.all([
    sb.from("edition_reader_events").select("reader", { count: "exact", head: true }).eq("edition_id", ed.id).eq("kind", "opened"),
    sb.from("edition_reader_events").select("reader", { count: "exact", head: true }).eq("edition_id", ed.id).eq("kind", "clicked"),
    sb
      .from("edition_link_clicks")
      .select("link, clicks")
      .eq("edition_id", ed.id)
      .order("clicks", { ascending: false })
      .limit(10),
  ]);
  const content = (ed.content as EditionContent | null) ?? null;
  const best = (links.data ?? []).find((l) => !/unsubscribe/.test(l.link as string));
  return {
    editionDate: ed.edition_date as string,
    readers: (ed.sent_count as number | null) ?? 0,
    opened: opened.count ?? 0,
    clicked: clicked.count ?? 0,
    top: best ? { label: labelForLink(best.link as string, content), clicks: best.clicks as number } : null,
  };
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Email (Dec 10): 412 readers, 198 opened, 61 clicked. Most clicked: Rent (14)." */
export function statsLine(s: EditionStats | null): string {
  if (!s) return "Email: no edition went out this week.";
  const [, m, d] = s.editionDate.split("-").map(Number);
  const top = s.top ? ` Most clicked: ${s.top.label} (${s.top.clicks}).` : " Most clicked: nothing yet.";
  return `Email (${MONTH[m - 1]} ${d}): ${s.readers} readers, ${s.opened} opened, ${s.clicked} clicked.${top}`;
}
