import type { Metadata } from "next";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { loadEditionView, type EditionView } from "@/lib/desk/editionView";
import { EditionPanel } from "../ui/EditionPanel";

// Rebuild Wave 7 (C7, task 5). The Thursday email: a preview, when it sends,
// which checks passed, and one Hold button. Holding raises nothing. Releasing
// after the send time sends it at once, after the checks run again.

export const metadata: Metadata = { title: "Thursday email · Cockpit · SB Daymaker", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditionPage() {
  const sb = getAdminSupabase();
  let v: EditionView | null = null;
  try {
    // eslint-disable-next-line react-hooks/purity -- a dynamic server page; the clock picks the edition
    v = sb ? await loadEditionView(sb, Date.now()) : null;
  } catch (e) {
    console.error("[desk] edition read failed", (e as Error).message);
  }
  return <EditionPanel v={v} />;
}
