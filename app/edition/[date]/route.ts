// Rebuild Wave 5, task 9 (E9 C). Each edition's public page, linked from the
// email as "Share this": the same renderer as the email, in its web form (a
// subscribe button, no unsubscribe link), from the content stored when it was
// sent, so the page shows exactly what went out. Sent editions only (the
// public_read_editions policy), read with the public client. An edition from
// before this wave has no stored content: its address goes to /weekend.

import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { renderEditionHtml } from "@/lib/edition/render";
import { siteUrlFromEnv } from "@/lib/edition/build";
import type { EditionContent } from "@/lib/edition/content";

export const revalidate = 600;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request, { params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!DATE_RE.test(date)) return new NextResponse("Not found", { status: 404 });
  const sb = getSupabase();
  if (!sb) return new NextResponse("Not configured", { status: 500 });

  const { data } = await sb
    .from("editions")
    .select("content, status")
    .eq("edition_date", date)
    .eq("status", "sent")
    .maybeSingle();
  if (!data) return new NextResponse("Not found", { status: 404 });
  const content = data.content as EditionContent | null;
  if (!content) return NextResponse.redirect(new URL("/weekend", req.url), 307);

  const html = renderEditionHtml(content, { mode: "web", siteUrl: siteUrlFromEnv() });
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
