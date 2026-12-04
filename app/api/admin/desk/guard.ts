// app/api/admin/desk/guard.ts
//
// Rebuild Wave 7. One admin check for every new cockpit route: the same rule
// as the rest of /api/admin (lib/adminAccess.ts), answered with 401.

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminUser } from "@/lib/reviewServer";
import { getAdminSupabase } from "@/lib/supabaseAdmin";

export async function deskClient(): Promise<{ sb: SupabaseClient } | { res: NextResponse }> {
  const user = await getAdminUser();
  if (!user) return { res: NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 }) };
  const sb = getAdminSupabase();
  if (!sb) return { res: NextResponse.json({ ok: false, error: "not configured" }, { status: 500 }) };
  return { sb };
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
