// lib/edition/render.ts
//
// Rebuild Wave 5, tasks 3, 6 and 9 (E1, E6, E7, E12, E9 C). One renderer for
// the Thursday email, its preview for Jim (with the check results on top) and
// the public edition page (/edition/[date], /digest/sample).
//
// The look is the site's (Soft terracotta tokens) with email-safe fallbacks: the
// colors written out, Figtree first then the system faces, tables for layout,
// every style inline, and one column that fits a 375 pixel phone with no
// sideways scroll (images scale, nothing has a fixed width wider than the
// screen). Pure: it reads only the content object.

import type { EditionContent, EditionPick } from "./content";
import { checkLines, type EditionChecks } from "./checks";
import { cleanText } from "../text/stripEmDash";

/** The Soft terracotta tokens (app/sbdaymaker_tokens.css), written out because
 *  mail apps do not read CSS variables. Times are roof red, as on the site. */
export const EMAIL = {
  ground: "#FAF5EC",
  surface: "#FFFFFF",
  ink: "#403A36",
  muted: "#686360",
  rule: "#E6E5E5",
  accent: "#377196",
  accentSoft: "#E8F1F6",
  roofText: "#99553A",
  warm: "#E8BC6E",
  warmSoft: "#FBF4E8",
  danger: "#B42318",
} as const;
const C = EMAIL;
// Single quotes only: this sits inside style="..." attributes.
const FONT = `Figtree, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

/** The mailing address in the footer (E12): unchanged. */
export const MAILING_ADDRESS = "SB Daymaker · 78 Brandon Drive, Goleta, CA 93117";
/** The one cadence line (also lib/strings.ts). */
export const EDITION_CADENCE = "The weekend in Santa Barbara, every Thursday morning";

/** Rows cut at this many characters so a line stays one line on most phones. */
const ROW_TITLE_MAX = 64;

export type RenderMode = "email" | "preview" | "web";

export interface RenderOpts {
  mode: RenderMode;
  siteUrl: string;
  /** The recipient's one-tap unsubscribe link (email and preview). */
  unsubscribeUrl?: string | null;
  /** The check results, shown on the preview only. */
  checks?: EditionChecks | null;
}

function esc(s: string | null | undefined): string {
  return (cleanText(s ?? "") ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:.]$/, "")}...`;
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function keyParts(key: string): { m: number; d: number; dow: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { m, d, dow: new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() };
}

/** "Thursday, Dec 10" */
export function editionDateLabel(key: string): string {
  const { m, d, dow } = keyParts(key);
  return `${WEEKDAY[dow]}, ${MONTH[m - 1]} ${d}`;
}

/** "Friday to Sunday, Dec 11 to 13" (or "Dec 31 to Jan 2"). */
export function windowLabel(days: string[]): string {
  if (!days.length) return "";
  const a = keyParts(days[0]);
  const b = keyParts(days[days.length - 1]);
  const range = a.m === b.m ? `${MONTH[a.m - 1]} ${a.d} to ${b.d}` : `${MONTH[a.m - 1]} ${a.d} to ${MONTH[b.m - 1]} ${b.d}`;
  return `${WEEKDAY[a.dow]} to ${WEEKDAY[b.dow]}, ${range}`;
}

/** "Sat 8 PM · Lobero Theatre · $25" */
export function factsOf(p: Pick<EditionPick, "when" | "where" | "price">): string {
  return [p.when, p.where, p.price].filter(Boolean).join(" · ");
}

function thingsWord(n: number): string {
  return n === 1 ? "thing" : "things";
}

// ---- pieces -------------------------------------------------------------------

function checksBox(checks: EditionChecks): string {
  const tone = checks.verdict === "hold" ? C.danger : checks.verdict === "short" ? C.warm : C.accent;
  const lines = checkLines(checks)
    .map((l, i) => `<p style="margin:0 0 6px;font-size:14px;line-height:1.45;color:${i === 0 ? tone : C.ink};${i === 0 ? "font-weight:800;" : ""}">${esc(l)}</p>`)
    .join("");
  return `<tr><td style="padding:0 0 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.surface};border:2px solid ${tone};border-radius:12px;">
    <tr><td style="padding:14px 16px;font-family:${FONT};">
      <p style="margin:0 0 8px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${C.muted};">Preview for Jim only, not sent to the list</p>
      ${lines}
    </td></tr>
  </table>
</td></tr>`;
}

function header(c: EditionContent, siteUrl: string): string {
  return `<tr><td style="padding:4px 4px 18px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="vertical-align:middle;width:36px;"><a href="${esc(siteUrl)}/"><img src="${esc(siteUrl)}/icon-192.png" width="28" height="28" alt="" style="display:block;width:28px;height:28px;border:0;border-radius:7px;"></a></td>
    <td style="vertical-align:middle;font-family:${FONT};font-size:20px;font-weight:800;color:${C.ink};"><a href="${esc(siteUrl)}/" style="color:${C.ink};text-decoration:none;">Daymaker</a></td>
    <td align="right" style="vertical-align:middle;font-family:${FONT};font-size:14px;color:${C.muted};">${esc(editionDateLabel(c.editionDate))}</td>
  </tr></table>
</td></tr>`;
}

function countBlock(c: EditionContent): string {
  return `<tr><td style="padding:0 4px 18px;font-family:${FONT};">
  <h1 style="margin:0 0 6px;font-size:26px;line-height:1.2;font-weight:800;color:${C.ink};">${esc(c.countLine)}</h1>
  <p style="margin:0;font-size:15px;line-height:1.45;color:${C.muted};">${esc(windowLabel(c.windowDays))}</p>
</td></tr>`;
}

function leadCard(p: EditionPick): string {
  return `<tr><td style="padding:0 0 14px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.surface};border-radius:18px;border:1px solid ${C.rule};">
    <tr><td style="padding:0;"><a href="${esc(p.href)}"><img src="${esc(p.image)}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:17px 17px 0 0;"></a></td></tr>
    <tr><td style="padding:16px 18px 18px;font-family:${FONT};">
      <p style="margin:0 0 6px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${C.accent};">The pick</p>
      <h2 style="margin:0 0 6px;font-size:22px;line-height:1.25;font-weight:800;"><a href="${esc(p.href)}" style="color:${C.ink};text-decoration:none;">${esc(p.title)}</a></h2>
      <p style="margin:0;font-size:15px;line-height:1.45;color:${C.roofText};font-weight:600;">${esc(factsOf(p))}</p>
      ${p.sentence ? `<p style="margin:8px 0 0;font-size:16px;line-height:1.5;color:${C.ink};">${esc(p.sentence)}</p>` : ""}
    </td></tr>
  </table>
</td></tr>`;
}

function otherRow(p: EditionPick, last: boolean): string {
  return `<tr><td style="padding:14px 16px;${last ? "" : `border-bottom:1px solid ${C.rule};`}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="width:88px;vertical-align:top;padding-right:12px;"><a href="${esc(p.href)}"><img src="${esc(p.image)}" width="88" height="88" alt="" style="display:block;width:88px;height:88px;border:0;border-radius:12px;"></a></td>
    <td style="vertical-align:top;font-family:${FONT};">
      <p style="margin:0 0 4px;font-size:17px;line-height:1.3;font-weight:700;"><a href="${esc(p.href)}" style="color:${C.ink};text-decoration:none;">${esc(p.title)}</a></p>
      <p style="margin:0;font-size:14px;line-height:1.4;color:${C.roofText};font-weight:600;">${esc(factsOf(p))}</p>
      ${p.sentence ? `<p style="margin:6px 0 0;font-size:15px;line-height:1.45;color:${C.ink};">${esc(p.sentence)}</p>` : ""}
    </td>
  </tr></table>
</td></tr>`;
}

function othersCard(others: EditionPick[]): string {
  if (!others.length) return "";
  return `<tr><td style="padding:0 0 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.surface};border-radius:18px;border:1px solid ${C.rule};">
    ${others.map((p, i) => otherRow(p, i === others.length - 1)).join("")}
  </table>
</td></tr>`;
}

function dayBlock(d: EditionContent["days"][number]): string {
  const rows = d.rows
    .map(
      (r) => `<tr>
      <td style="width:64px;vertical-align:top;padding:9px 8px 9px 0;border-top:1px solid ${C.rule};font-family:${FONT};font-size:14px;line-height:1.4;color:${C.roofText};white-space:nowrap;">${esc(r.clock)}</td>
      <td style="vertical-align:top;padding:9px 0;border-top:1px solid ${C.rule};font-family:${FONT};font-size:15px;line-height:1.4;"><a href="${esc(r.href)}" style="color:${C.ink};text-decoration:none;font-weight:600;">${esc(clip(r.title, ROW_TITLE_MAX))}</a>${r.where ? `<span style="color:${C.muted};"> · ${esc(r.where)}</span>` : ""}</td>
    </tr>`,
    )
    .join("");
  const seeAll = d.count > 0
    ? `<p style="margin:10px 0 0;font-family:${FONT};font-size:15px;font-weight:700;"><a href="${esc(d.seeAll)}" style="color:${C.accent};text-decoration:none;">See all ${d.count} on ${esc(d.name)} &rarr;</a></p>`
    : `<p style="margin:6px 0 0;font-family:${FONT};font-size:15px;color:${C.muted};">Nothing listed yet.</p>`;
  return `<tr><td style="padding:0 0 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.surface};border-radius:18px;border:1px solid ${C.rule};">
    <tr><td style="padding:14px 16px 14px;">
      <h3 id="${esc(d.name.toLowerCase())}" style="margin:0 0 8px;font-family:${FONT};font-size:18px;line-height:1.3;font-weight:800;color:${C.ink};">${esc(d.heading)} <span style="font-weight:600;color:${C.muted};">· ${d.count} ${thingsWord(d.count)}</span></h3>
      ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>` : ""}
      ${seeAll}
    </td></tr>
  </table>
</td></tr>`;
}

function shareBlock(c: EditionContent, mode: RenderMode): string {
  const subscribe = mode === "web"
    ? `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;color:${C.ink};">Get the weekend in your inbox every Thursday morning.</p>
       <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:12px;background-color:${C.accent};"><a href="${esc(c.links.subscribe)}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:16px;font-weight:700;color:${C.surface};text-decoration:none;border-radius:12px;">Subscribe, it's free</a></td></tr></table>`
    : `<p style="margin:0;font-size:16px;line-height:1.5;color:${C.ink};">Know someone who'd use this? <a href="${esc(c.links.edition)}" style="color:${C.accent};font-weight:700;">Share this</a> edition with them.</p>`;
  return `<tr><td style="padding:0 0 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.accentSoft};border-radius:18px;">
    <tr><td id="subscribe" style="padding:16px 18px;font-family:${FONT};">${subscribe}</td></tr>
  </table>
</td></tr>`;
}

function footer(c: EditionContent, o: RenderOpts): string {
  const why = o.mode === "web"
    ? `<a href="${esc(c.links.weekend)}" style="color:${C.accent};">See this weekend's full list</a>.`
    : `You're getting this because you signed up at SB Daymaker.${o.unsubscribeUrl ? ` <a href="${esc(o.unsubscribeUrl)}" style="color:${C.accent};">Unsubscribe</a> in one tap.` : ""}`;
  return `<tr><td style="padding:4px 4px 8px;font-family:${FONT};">
  <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:${C.muted};">${esc(EDITION_CADENCE)}. ${why}</p>
  <p style="margin:0;font-size:13px;line-height:1.5;color:${C.muted};">${esc(MAILING_ADDRESS)}</p>
</td></tr>`;
}

// ---- the whole page -------------------------------------------------------------

export function renderEditionHtml(c: EditionContent, o: RenderOpts): string {
  const site = o.siteUrl.replace(/\/+$/, "");
  const title = o.mode === "web" ? `This weekend in Santa Barbara · ${editionDateLabel(c.editionDate)}` : c.subject;
  const preheader = o.mode === "web" ? "" : `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.ground};">${esc(c.preheader)}${"&#8199;&#847;".repeat(40)}</div>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(title)}</title>
${o.mode === "web" ? `<meta name="description" content="${esc(c.countLine)}. ${esc(c.preheader)}.">
<link rel="icon" href="${esc(site)}/icon-192.png">` : ""}
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700;800&amp;display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  img { border:0; outline:none; text-decoration:none; }
  a { color:${C.accent}; }
  table { border-collapse:collapse; }
  @media (max-width: 620px) { .sbd-outer { padding:12px 10px !important; } }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.ground};">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.ground};">
<tr><td align="center" class="sbd-outer" style="padding:20px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
${o.mode === "preview" && o.checks ? checksBox(o.checks) : ""}
${header(c, site)}
${countBlock(c)}
${leadCard(c.lead)}
${othersCard(c.others)}
${c.days.map(dayBlock).join("\n")}
${shareBlock(c, o.mode)}
${footer(c, o)}
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function renderEditionText(c: EditionContent, o: RenderOpts): string {
  const out: string[] = [];
  const push = (s = "") => out.push(cleanText(s) ?? s);
  if (o.mode === "preview" && o.checks) {
    push("PREVIEW FOR JIM ONLY, NOT SENT TO THE LIST");
    for (const l of checkLines(o.checks)) push(l);
    push();
  }
  push(`DAYMAKER · ${editionDateLabel(c.editionDate)}`);
  push();
  push(c.countLine);
  push(windowLabel(c.windowDays));
  push();
  push("THE PICK");
  push(c.lead.title);
  push(factsOf(c.lead));
  if (c.lead.sentence) push(c.lead.sentence);
  push(c.lead.href);
  for (const p of c.others) {
    push();
    push(p.title);
    push(factsOf(p));
    if (p.sentence) push(p.sentence);
    push(p.href);
  }
  for (const d of c.days) {
    push();
    push(`${d.heading.toUpperCase()} · ${d.count} ${thingsWord(d.count)}`);
    for (const r of d.rows) push(`${r.clock}  ${clip(r.title, ROW_TITLE_MAX)}${r.where ? ` · ${r.where}` : ""}`);
    if (d.count > 0) push(`See all ${d.count} on ${d.name}: ${d.seeAll}`);
  }
  push();
  push(`Share this: ${c.links.edition}`);
  push();
  push(`${EDITION_CADENCE}.`);
  if (o.unsubscribeUrl) push(`Unsubscribe in one tap: ${o.unsubscribeUrl}`);
  push(MAILING_ADDRESS.replace(" · ", ", "));
  return out.join("\n");
}
