import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/reviewServer";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { renderEditionHtml } from "@/lib/edition/render";
import { siteUrlFromEnv } from "@/lib/edition/build";
import type { EditionContent } from "@/lib/edition/content";
import type { EditionChecks } from "@/lib/edition/checks";

export const dynamic = "force-dynamic";

// GET -> the cockpit's preview of one edition: the email as the list would get
// it, with the check results on top (Rebuild Wave 5, the same preview Jim is
// emailed). Admin only, so a draft or held edition can be seen. An edition
// built before Wave 5 has no stored content and shows a plain note.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return new NextResponse("unauthorized", { status: 401 });
  const sb = getAdminSupabase();
  if (!sb) return new NextResponse("not configured", { status: 500 });

  const { id } = await params;
  const { data: ed } = await sb.from("editions").select("content, checks").eq("id", id).maybeSingle();
  if (!ed) return new NextResponse("not found", { status: 404 });
  const content = ed.content as EditionContent | null;
  if (!content) {
    return new NextResponse(
      "<!DOCTYPE html><p style=\"font-family:sans-serif;padding:16px\">This edition was built before the December 2026 rebuild, so there is no preview to show.</p>",
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  const html = renderEditionHtml(content, {
    mode: "preview",
    siteUrl: siteUrlFromEnv(),
    checks: (ed.checks as EditionChecks | null) ?? null,
    unsubscribeUrl: null,
  });
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
