import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabaseServer";

// Rebuild Wave 1 task 5. Lets an account the cockpit refuses (401) sign out,
// since it can never reach the cockpit's own sign-out button. POST only.
export async function POST(req: NextRequest) {
  const sb = await getServerSupabase();
  await sb.auth.signOut();
  return NextResponse.redirect(new URL("/admin/login", req.url), 303);
}
