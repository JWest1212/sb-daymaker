import { NextResponse } from "next/server";
import { renderEditionHtml } from "@/lib/edition/render";
import { siteUrlFromEnv } from "@/lib/edition/build";
import type { EditionContent } from "@/lib/edition/content";
import type { EditionChecks } from "@/lib/edition/checks";
import { deskClient } from "../../guard";

export const dynamic = "force-dynamic";

// GET ?id= -> the next edition exactly as the list would get it, with the
// check results on top (Rebuild Wave 7, C7). Shown in a frame on the cockpit's
// email page. Admin only, so a held edition can be seen.
export async function GET(req: Request) {
  const g = await deskClient();
  if ("res" in g) return new NextResponse("unauthorized", { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const { data: ed } = await g.sb.from("editions").select("content, checks").eq("id", id).maybeSingle();
  const content = (ed?.content as EditionContent | null) ?? null;
  if (!content) {
    return new NextResponse(
      '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><p style="font-family:system-ui,sans-serif;padding:16px;color:#0E2238">Nothing to preview yet. The edition is built on Wednesday.</p>',
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
    );
  }
  const html = renderEditionHtml(content, {
    mode: "preview",
    siteUrl: siteUrlFromEnv(),
    checks: (ed?.checks as EditionChecks | null) ?? null,
    unsubscribeUrl: null,
  });
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
