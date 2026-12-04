import { NextResponse } from "next/server";
import { revalidatePublic } from "@/lib/reviewServer";
import { applyThingOp, type ThingOp } from "@/lib/desk/thingOps";
import { deskClient, readJson } from "../../guard";

export const dynamic = "force-dynamic";

const OPS = new Set(["hide", "show", "title", "time", "venue", "art", "pin", "unpin"]);

// POST { op, ...fields } -> one change to an event or place from the cockpit
// editor (Rebuild Wave 7, C6). Answers the audit id the screen's Undo uses.
// Every change refreshes the public pages at once.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const { id } = await params;
  const body = await readJson(req);
  if (!body || typeof body.op !== "string" || !OPS.has(body.op)) {
    return NextResponse.json({ ok: false, error: "Unknown change." }, { status: 400 });
  }
  const result = await applyThingOp(g.sb, id, body as unknown as ThingOp);
  if (result.ok) revalidatePublic();
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
