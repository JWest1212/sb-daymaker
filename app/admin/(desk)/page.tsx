import type { Metadata } from "next";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { loadDesk } from "@/lib/desk/server";
import { DeskHome } from "./ui/DeskHome";

// Rebuild Wave 7 (C1, C2, C5). The cockpit is one screen: one status, the
// "Needs you" items, a search box, then six health lines. It is never green
// while the last successful nightly run is older than 36 hours.

export const metadata: Metadata = { title: "Cockpit · SB Daymaker", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function DeskPage({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const { venue } = await searchParams;
  // eslint-disable-next-line react-hooks/purity -- a dynamic server page; the clock decides what is stale
  const desk = await loadDesk(getAdminSupabase(), Date.now());
  return <DeskHome desk={desk} venue={venue ?? null} />;
}
