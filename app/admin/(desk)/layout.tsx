import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/reviewServer";
import { DeskFrame } from "./ui/DeskFrame";

// Rebuild Wave 7 (C1, C4). The one-screen cockpit's frame: the same admin gate
// as the old tabs (lib/adminAccess.ts; the proxy answers 401 first), a small
// brand bar, one column. The old tabs stay reachable by address until Gate E.
export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const { decision } = await getAdminAccess();
  if (decision === "anonymous") redirect("/admin/login");
  if (decision === "needs_mfa") redirect("/admin/mfa");
  if (decision === "forbidden") redirect("/admin/login");
  return <DeskFrame grace={decision === "ok_grace"}>{children}</DeskFrame>;
}
