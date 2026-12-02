import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/reviewServer";
import { MfaForm } from "./MfaForm";

export const metadata: Metadata = {
  title: "Cockpit, two-step sign-in",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

// Rebuild Wave 1 task 5 (R05). The one screen for the cockpit's second factor.
// No factor yet: a QR code to scan with an authenticator app, then its code.
// Factor enrolled: just the six-digit code.
export default async function AdminMfaPage() {
  const { decision } = await getAdminAccess();
  if (decision === "anonymous") redirect("/admin/login");
  if (decision === "ok") redirect("/admin/today");
  if (decision === "forbidden") {
    return (
      <div className="loginstage">
        <main className="logincard">
          <h1>Not allowed</h1>
          <p className="sub">This account cannot use the cockpit.</p>
        </main>
      </div>
    );
  }
  return (
    <div className="loginstage">
      <MfaForm mode={decision === "needs_mfa" ? "verify" : "enroll"} />
    </div>
  );
}
