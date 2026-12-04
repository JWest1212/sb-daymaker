import { NextResponse } from "next/server";
import { eventsAtVenue, searchDesk } from "@/lib/desk/search";
import { deskClient } from "../guard";

export const dynamic = "force-dynamic";

// GET ?q= -> events, places and venues by name; ?venue=<id> -> the events at
// one venue (Rebuild Wave 7, C6).
export async function GET(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const sp = new URL(req.url).searchParams;
  const venue = sp.get("venue");
  if (venue) return NextResponse.json({ ok: true, ...(await eventsAtVenue(g.sb, venue)) });
  return NextResponse.json({ ok: true, results: await searchDesk(g.sb, sp.get("q") ?? "") });
}
