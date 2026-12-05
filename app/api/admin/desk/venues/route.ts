import { NextResponse } from "next/server";
import { findVenues } from "@/lib/desk/search";
import { deskClient } from "../guard";

export const dynamic = "force-dynamic";

// GET ?q= -> venues on file by name, for the editor's venue picker.
export async function GET(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  return NextResponse.json({ ok: true, venues: await findVenues(g.sb, new URL(req.url).searchParams.get("q") ?? "") });
}
