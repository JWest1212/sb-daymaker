import { type NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, logError, parseClientReport } from "@/lib/errorLog";

export const dynamic = "force-dynamic";

// Rebuild Wave 1, task 12 (R12, T2). The error screens (app/(app)/error.tsx and
// app/global-error.tsx) post here once per error so page errors land in
// error_log next to server errors.
//
// Public and unauthenticated, so it is kept small and quiet:
//   - same-origin browser requests only;
//   - bodies over 4 KB are dropped unread;
//   - lib/errorLog stores nothing once the last hour already holds more than
//     200 rows (flood guard);
//   - the answer is always 204 with no body, whatever happened, so the route
//     tells a caller nothing.

const MAX_BODY_BYTES = 4096;

function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

/** The body as text, or null once it passes `max` bytes (reading stops there). */
async function readCapped(req: NextRequest, max: number): Promise<string | null> {
  const stream = req.body;
  if (!stream) return "";
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function POST(req: NextRequest) {
  try {
    if (!isSameOriginRequest(req.headers, req.nextUrl.origin)) return noContent();
    const declared = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return noContent();

    const raw = await readCapped(req, MAX_BODY_BYTES);
    if (!raw) return noContent();
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return noContent();
    }
    const report = parseClientReport(body);
    if (!report) return noContent();

    await logError({ kind: "client", ...report });
  } catch (e) {
    console.error("[client-error] could not handle report", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  return noContent();
}
