import Link from "next/link";
import type { ReactNode } from "react";
import { BannerImage } from "@/components/brand/Banner";

/**
 * R1 W7.3 (SHR-002). The frame every recipient page sits in: /s, /p, /r and
 * their not-found branches.
 *
 * A friend opening a shared link used to land on a page that never said what
 * SB Daymaker is: no mark, no header, one line reading "Someone shared these
 * with you". This puts the same banner the app wears at the top, one line
 * saying what the site is, and a way in that is always there, with the four
 * landmarks (header, main, nav, footer) a screen reader expects on every page.
 */
export const PUBLIC_EXPLAINER = "A friend's picks from SB Daymaker, what's worth doing in Santa Barbara.";

export function PublicFrame({
  explainer = PUBLIC_EXPLAINER,
  children,
  wayIn = { href: "/", label: "Open SB Daymaker" },
}: {
  /** The one line under the mark. Defaults to the shared-picks line. */
  explainer?: string;
  children: ReactNode;
  /** The persistent link at the foot of the page. */
  wayIn?: { href: string; label: string };
}) {
  return (
    <div className="sbd-public">
      <a href="#main" className="sbd-skip">Skip to content</a>
      <header className="sbd-public__hd">
        <div className="sbd-public__banner">
          <Link href="/" className="sbd-bar__home" aria-label="Santa Barbara Daymaker, home">
            <BannerImage />
          </Link>
        </div>
        <div className="sbd-public__inner">
          <p className="sbd-public__explainer">{explainer}</p>
        </div>
      </header>
      <main id="main" className="sbd-public__inner sbd-public__main">
        {children}
      </main>
      <footer className="sbd-public__ft">
        <nav className="sbd-public__inner" aria-label="SB Daymaker">
          <Link href={wayIn.href} className="sbd-public__wayin">
            {wayIn.label}
          </Link>
        </nav>
      </footer>
    </div>
  );
}
