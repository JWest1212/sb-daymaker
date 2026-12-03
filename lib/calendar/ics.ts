// lib/calendar/ics.ts
//
// Rebuild Wave 3, task 6 (X14). "Add to calendar" on the event page: one
// standard calendar file (RFC 5545) for one event. No feeds, no accounts. Pure,
// so the test can check the exact text.
//
//   Timed event   DTSTART and DTEND in UTC. With no stated end, the file gives
//                 the event two hours, so it shows as a block in the visitor's
//                 calendar rather than a zero-length line.
//   All day       DTSTART and DTEND as dates, DTEND the day after the last day.

import { allDayDateBounds } from "@/lib/format/eventTime";

export interface IcsEvent {
  id: string;
  title: string;
  starts_at: string | null;
  ends_at: string | null;
  all_day: boolean | null;
  /** Venue name and address, as one line. */
  location: string | null;
  description: string | null;
  url: string;
}

/** A timed event with no stated end gets this long in the file. */
export const DEFAULT_LENGTH_MS = 2 * 3_600_000;

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function dateStamp(dayKey: string): string {
  return dayKey.replace(/-/g, "");
}

function nextDay(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Text values escape backslash, semicolon, comma and line breaks. */
export function icsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets continue on the next line after a space. */
export function foldLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (curBytes + n > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** The calendar file for one event, or null when it has no date. */
export function buildIcs(e: IcsEvent, nowMs: number): string | null {
  if (!e.starts_at) return null;
  const start = new Date(e.starts_at).getTime();
  if (Number.isNaN(start)) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SB Daymaker//Event//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@sbdaymaker.com`,
    `DTSTAMP:${utcStamp(nowMs)}`,
  ];
  const days = allDayDateBounds({ starts_at: e.starts_at, ends_at: e.ends_at, all_day: !!e.all_day });
  if (days) {
    lines.push(`DTSTART;VALUE=DATE:${dateStamp(days.start)}`);
    lines.push(`DTEND;VALUE=DATE:${dateStamp(nextDay(days.end))}`);
  } else {
    const endMs = e.ends_at ? new Date(e.ends_at).getTime() : NaN;
    const end = Number.isNaN(endMs) || endMs <= start ? start + DEFAULT_LENGTH_MS : endMs;
    lines.push(`DTSTART:${utcStamp(start)}`);
    lines.push(`DTEND:${utcStamp(end)}`);
  }
  lines.push(`SUMMARY:${icsText(e.title)}`);
  if (e.location) lines.push(`LOCATION:${icsText(e.location)}`);
  const desc = [e.description?.trim(), e.url].filter(Boolean).join("\n\n");
  lines.push(`DESCRIPTION:${icsText(desc)}`);
  lines.push(`URL:${e.url}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** A safe file name: the slug, else "event". */
export function icsFileName(slug: string | null | undefined): string {
  const base = (slug ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "event"}.ics`;
}
