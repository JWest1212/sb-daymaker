import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/reviewServer";
import { getAdminSupabase } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const user = await getAdminUser();
  return user ? getAdminSupabase() : null;
}

interface PatchBody {
  position?: number;
}

// PATCH, move a pick (the edition desk's reorder). The send orders picks by
// position, so this reaches the email. Rebuild Wave 4: the per-pick text and
// photo overrides are gone; the send never read them.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; pickId: string }> },
) {
  const sb = await requireAdmin();
  if (!sb) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, pickId } = await params;

  const { data: edition, error: edErr } = await sb.from("editions").select("status").eq("id", id).maybeSingle();
  if (edErr || !edition) return NextResponse.json({ error: "edition not found" }, { status: 404 });
  if (!["draft", "approved", "skipped"].includes(edition.status)) {
    return NextResponse.json({ error: `edition is ${edition.status}, no longer editable` }, { status: 400 });
  }

  const body = (await req.json()) as PatchBody;
  if (typeof body.position !== "number") return NextResponse.json({ error: "position required" }, { status: 400 });
  const update = { is_manual: true, position: body.position };

  const { error } = await sb.from("edition_picks").update(update).eq("id", pickId).eq("edition_id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
