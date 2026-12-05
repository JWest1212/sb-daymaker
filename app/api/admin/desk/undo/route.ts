import { NextResponse } from "next/server";
import { revalidatePublic } from "@/lib/reviewServer";
import { undoChange } from "@/lib/desk/audit";
import { deskClient, readJson } from "../guard";

export const dynamic = "force-dynamic";

// POST { auditId } -> put a cockpit change back (Rebuild Wave 7, C6). The
// screen offers it for 10 seconds; the server takes it for a minute.
export async function POST(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const body = await readJson(req);
  const auditId = typeof body?.auditId === "string" ? body.auditId : "";
  if (!auditId) return NextResponse.json({ ok: false, error: "Nothing to undo." }, { status: 400 });
  const result = await undoChange(g.sb, auditId);
  if (result.ok && (result.entityType === "thing" || result.entityType === "hero_pin")) revalidatePublic();
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
