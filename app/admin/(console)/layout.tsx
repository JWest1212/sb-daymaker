import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/reviewServer";
import { loadShellCounts } from "@/lib/todayServer";
import { CockpitTabs } from "./CockpitTabs";
import "./review/cockpit.css";

// The cockpit shell: one auth gate + the shared topbar/tab strip for every
// admin route (Today · Queue · Coverage · Live catalog · Hero plan · Edition
// draft · Venues). Individual pages nest inside it and render only their own view.
//
// Rebuild Wave 1 task 5 (R05). The proxy already answers 401 to accounts that
// are not in ADMIN_EMAILS; this is the second line of the same rule
// (lib/adminAccess.ts). While no second factor is enrolled, the admin is let in
// and a banner asks him to set one up.
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { decision } = await getAdminAccess();
  if (decision === "anonymous") redirect("/admin/login");
  if (decision === "needs_mfa") redirect("/admin/mfa");
  if (decision === "forbidden") redirect("/admin/login");
  const counts = await loadShellCounts();
  return (
    <div className="sbd-cockpit">
      {decision === "ok_grace" ? (
        <p className="mfa-nudge" role="status">
          Two-step sign-in is not set up yet. <a href="/admin/mfa">Set it up now</a> (about two minutes with an
          authenticator app on your phone).
        </p>
      ) : null}
      <CockpitTabs counts={counts} />
      {children}
    </div>
  );
}
