import { NextResponse } from "next/server";
import { dismissItem, resolveFlag } from "@/lib/desk/ops";
import { deskClient, readJson } from "../guard";

export const dynamic = "force-dynamic";

// POST { op: "dismiss" | "resolve_flag", arg } -> a "Needs you" item's one
// tap (Rebuild Wave 7, C2). Answers the audit id for Undo.
export async function POST(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const body = await readJson(req);
  const arg = typeof body?.arg === "string" ? body.arg : "";
  const result =
    body?.op === "dismiss" ? await dismissItem(g.sb, arg)
      : body?.op === "resolve_flag" ? await resolveFlag(g.sb, arg)
        : { ok: false, error: "Unknown action." };
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
