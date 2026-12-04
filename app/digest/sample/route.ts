// Rebuild Wave 5, task 13 (N04, R09). The sample the signup block links to:
// the latest sent edition's public page, with what has already started left
// out, so it never shows a past event. When no edition went out in the last
// six days (or everything in it is over), the same edition is built live from
// this weekend's list by the same code, with the quality score choosing the
// four. Same renderer as the email, web form, one column that fits a phone.

import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { weekendKeys } from "@/lib/explore";
import { renderEditionHtml } from "@/lib/edition/render";
import { sampleEdition, siteUrlFromEnv } from "@/lib/edition/build";
import { futureOnly, type EditionContent } from "@/lib/edition/content";
import { WELCOME_WINDOW_DAYS } from "@/lib/edition/deliver";

export const revalidate = 600;

export async function GET() {
  const now = Date.now();
  const siteUrl = siteUrlFromEnv();
  let content: EditionContent | null = null;

  const sb = getSupabase();
  if (sb) {
    const { data } = await sb
      .from("editions")
      .select("content")
      .eq("status", "sent")
      .not("content", "is", null)
      .gte("sent_at", new Date(now - WELCOME_WINDOW_DAYS * 86_400_000).toISOString())
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.content) content = futureOnly(data.content as EditionContent, now);
  }
  if (!content) {
    const [things, venues] = await Promise.all([getPublishedThingsCached(), getVenueIndex()]);
    content = await sampleEdition(things, venues, now, weekendKeys(now).fri, siteUrl);
  }
  if (!content) return new NextResponse("Nothing listed this weekend yet.", { status: 404 });

  const html = renderEditionHtml(content, { mode: "web", siteUrl });
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
