#!/usr/bin/env node
// The S06 Mission fresco full set from Nano Banana Pro, through Google's
// OpenAI-compatible images route (text only; the session proxy injects the key).
//
// Reads docs/rebuild-dec-2026/s06-full-set/image-prompts.json (written by
// build_prompts.py): one prompt per picture still to make, 167 in all.
// Raw tries go to --raw (default: the session scratchpad, not the repo) as
// <id>.try<n>.<ext>. Every call goes in ledger.jsonl. A run stops before its
// spend passes the budget, and at once on a daily-quota refusal.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/s06-full-set/generate.mjs --raw DIR
//     [--only id,id] [--redo id,id] [--limit N] [--concurrency 3] [--dry]
// Without --only, it makes every picture that has no try yet.

import { readFile, writeFile, mkdir, appendFile, access, readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = "docs/rebuild-dec-2026/s06-full-set";
const LEDGER = join(ROOT, "ledger.jsonl");
const PRICE = 0.134; // Nano Banana Pro, one 1K image, Google pricing, Dec 2026
const BUDGET = 28.5; // Jim stocked $30 on Dec 3; the rest covers the vision checks

const arg = (n, f) => (process.argv.indexOf(`--${n}`) > -1 ? process.argv[process.argv.indexOf(`--${n}`) + 1] : f);
const list = (n) => (arg(n, "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const exists = (p) => access(p).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const extOf = (b) => (b[0] === 0x89 ? "png" : b[0] === 0xff ? "jpg" : b[0] === 0x52 ? "webp" : "bin");

const RAW = arg("raw");
if (!RAW) throw new Error("--raw DIR is required");
const all = JSON.parse(await readFile(join(ROOT, "image-prompts.json"), "utf8"));
const byId = Object.fromEntries(all.map((j) => [j.id, j]));

const ledger = (await exists(LEDGER))
  ? (await readFile(LEDGER, "utf8")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
  : [];
const spent = () => ledger.filter((l) => l.billable).length * PRICE;
const tries = (id) => ledger.filter((l) => l.id === id && l.ok).length;

const only = list("only"), redo = list("redo");
for (const id of [...only, ...redo]) if (!byId[id]) throw new Error(`unknown picture ${id}`);
let jobs = only.length || redo.length ? [...only, ...redo].map((id) => byId[id]) : all;
jobs = jobs.filter((j) => redo.includes(j.id) || tries(j.id) === 0);
const limit = Number(arg("limit", "0"));
if (limit) jobs = jobs.slice(0, limit);

if (process.argv.includes("--dry")) {
  console.log(jobs[0]?.prompt);
  console.log(`\n${jobs.length} picture(s), about $${(jobs.length * PRICE).toFixed(2)}. Spent so far $${spent().toFixed(2)} of $${BUDGET}.`);
  process.exit(0);
}

await mkdir(RAW, { recursive: true });
console.log(`${jobs.length} picture(s). Spent so far $${spent().toFixed(2)} of $${BUDGET}.`);
let next = 0, inflight = 0, stop = "";

async function worker() {
  while (next < jobs.length && !stop) {
    if (spent() + (inflight + 1) * PRICE > BUDGET) { stop = `budget: the next picture would pass $${BUDGET}`; break; }
    const job = jobs[next++];
    inflight++;
    const t = Date.now();
    const r = await generate(job.prompt);
    inflight--;
    const n = tries(job.id) + 1;
    let file;
    if (r.ok) {
      file = join(RAW, `${job.id}.try${n}.${extOf(r.buf)}`);
      await writeFile(file, r.buf);
    }
    const line = { at: new Date().toISOString(), id: job.id, try: r.ok ? n : null, model: r.model, ok: r.ok,
      billable: r.ok || r.maybeBilled || false, file, bytes: r.buf?.length, error: r.error, ms: Date.now() - t, prompt: job.prompt };
    ledger.push(line);
    await appendFile(LEDGER, JSON.stringify(line) + "\n");
    console.log(`${r.ok ? "ok  " : "FAIL"} ${job.id} ${r.ok ? `try ${n}, ${((Date.now() - t) / 1000).toFixed(0)}s` : r.error.slice(0, 200)}  [$${spent().toFixed(2)}]`);
    if (r.daily) stop = "Google's daily quota for this model is used up";
  }
}
await Promise.all(Array.from({ length: Math.min(Number(arg("concurrency", "3")), jobs.length) }, worker));
console.log(`Done. Spent so far $${spent().toFixed(2)}.${stop ? ` Stopped early: ${stop}.` : ""}`);

async function post(url, body) {
  let last = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 240_000);
    try {
      const res = await fetch(url, { method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GEMINI_API_KEY || "proxy-injected"}` },
        body: JSON.stringify(body) });
      const text = await res.text();
      if (res.status === 429 && text.includes("per_day")) return { ok: false, daily: true, error: `HTTP 429 daily quota: ${text.slice(0, 2000)}` };
      if (res.status === 429 || res.status === 503) { last = `HTTP ${res.status}: ${text.slice(0, 200)}`; await sleep(45_000 * attempt); continue; }
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 300)}` };
      return { ok: true, data: JSON.parse(text) };
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
      if (attempt >= 2) return { ok: false, error: last, maybeBilled: true };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: last };
}

async function generate(prompt) {
  const model = "gemini-3-pro-image-preview";
  const r = await post("https://generativelanguage.googleapis.com/v1beta/openai/images/generations",
    { model, prompt, n: 1, size: "1024x1024", response_format: "b64_json" });
  if (!r.ok) return { ...r, model };
  const b64 = r.data?.data?.[0]?.b64_json;
  if (!b64) return { ok: false, model, maybeBilled: true, error: `No image: ${JSON.stringify(r.data).slice(0, 300)}` };
  return { ok: true, model, buf: Buffer.from(b64, "base64") };
}
