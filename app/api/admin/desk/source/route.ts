import { NextResponse } from "next/server";
import { setSourceStatus } from "@/lib/desk/ops";
import { deskClient, readJson } from "../guard";

export const dynamic = "force-dynamic";

// POST { key, status: "active" | "paused" } -> pause or resume one source
// (Rebuild Wave 7, C6). The next nightly run reads the new status.
export async function POST(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const body = await readJson(req);
  const key = typeof body?.key === "string" ? body.key : "";
  const status = body?.status === "paused" ? "paused" : body?.status === "active" ? "active" : null;
  if (!key || !status) return NextResponse.json({ ok: false, error: "Pause or resume one source." }, { status: 400 });
  const result = await setSourceStatus(g.sb, key, status);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
