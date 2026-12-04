import type { Metadata } from "next";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { loadDeskSources, type DeskSource } from "@/lib/desk/sources";
import { SourcesView } from "../ui/SourcesView";

// Rebuild Wave 7 (C6, task 4). The sources list.

export const metadata: Metadata = { title: "Sources · Cockpit · SB Daymaker", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const sb = getAdminSupabase();
  let rows: DeskSource[] | null = null;
  try {
    // eslint-disable-next-line react-hooks/purity -- a dynamic server page
    rows = sb ? await loadDeskSources(sb, Date.now()) : null;
  } catch (e) {
    console.error("[desk] sources read failed", (e as Error).message);
  }
  return <SourcesView rows={rows} />;
}
