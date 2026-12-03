// Probe candidate AI-reader pages the way the nightly job reads them.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/probe-source.mts <url> [<url> ...]
// Prints one JSON line per URL: HTTP outcome (robots included), reduced text
// length, and how many upcoming-looking dates the text holds.
import { fetchHtmlPolite } from '../ingest/adapters/_shared/fetchHtml';
import * as cheerio from 'cheerio';

function reduce(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, form, nav, header, footer').remove();
  return ($('body').text() || $.root().text()).replace(/[ \t]+/g, ' ').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

const MONTHS = /(Dec(ember)?|Jan(uary)?|Feb(ruary)?)\.?\s+\d{1,2}\b|\b(12|1|2)\/\d{1,2}(\/\d{2,4})?\b|2026-12-\d\d|2027-0[12]-\d\d/gi;
const TIMES = /\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)/gi;

for (const url of process.argv.slice(2)) {
  const started = Date.now();
  try {
    const html = await fetchHtmlPolite(url, new URL(url).hostname);
    const text = reduce(html);
    const dates = text.match(MONTHS) ?? [];
    const times = text.match(TIMES) ?? [];
    console.log(JSON.stringify({
      url, ok: true, htmlBytes: html.length, textChars: text.length,
      upcomingDateMentions: dates.length, timeMentions: times.length,
      sample: dates.slice(0, 4), ms: Date.now() - started,
    }));
  } catch (e) {
    console.log(JSON.stringify({ url, ok: false, error: e instanceof Error ? e.message.slice(0, 160) : String(e), ms: Date.now() - started }));
  }
}
