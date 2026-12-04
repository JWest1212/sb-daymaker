import Link from "next/link";
import { MarkGlyph } from "@/components/brand/Mark";
import { signOutOfCockpit } from "../../(console)/actions";
import { DeskToastProvider } from "./DeskToast";
import "../desk.css";

// Rebuild Wave 7 (C1, C4). The cockpit's frame: a small brand bar and one
// column. The admin gate is in the layout that uses it.
export function DeskFrame({ grace, children }: { grace: boolean; children: React.ReactNode }) {
  return (
    <div className="sbd-desk">
      <header className="desk-bar">
        <div className="desk-bar-inner">
          <Link href="/admin" className="desk-brand">
            <MarkGlyph size={28} />
            <span>Daymaker <small>cockpit</small></span>
          </Link>
          <form action={signOutOfCockpit}>
            <button type="submit" className="desk-btn">Sign out</button>
          </form>
        </div>
      </header>
      <DeskToastProvider>
        <main id="main" className="desk-main">
          {grace ? (
            <p className="desk-banner" role="status">
              Two-step sign-in is not set up yet. <a href="/admin/mfa">Set it up now</a>, about two minutes with an
              authenticator app on your phone.
            </p>
          ) : null}
          {children}
        </main>
      </DeskToastProvider>
    </div>
  );
}
