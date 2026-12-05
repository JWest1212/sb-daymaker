import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { holdEdition, releaseEdition, setEditionSending } from "@/lib/desk/ops";
import { deskClient, readJson } from "../guard";

export const dynamic = "force-dynamic";

// POST { op: "hold" | "release", date } -> the one Hold button (Rebuild Wave 7,
// C7). Holding raises nothing. Releasing after the send time sends at once,
// after the checks run again.
// POST { op: "sending", enabled } -> the Gate D switch (task 5). The switch
// sends nothing itself; the next edition goes out at its normal time.
export async function POST(req: Request) {
  const g = await deskClient();
  if ("res" in g) return g.res;
  const body = await readJson(req);
  const date = typeof body?.date === "string" ? body.date : "";
  const result =
    body?.op === "hold" ? await holdEdition(g.sb, date)
      : body?.op === "release" ? await releaseEdition(g.sb, date)
        : body?.op === "sending" && typeof body.enabled === "boolean" ? await setEditionSending(g.sb, body.enabled)
          : { ok: false, error: "Hold, release or the sending switch only." };
  if (result.ok) revalidatePath("/admin/edition");
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
