"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSaves } from "@/components/saves/SavesProvider";

// Rebuild Wave 3 (X9, V13). Line icons in currentColor, so each takes the
// tab's color: muted, or the accent when it is the page you are on.
const ICON_PROPS = {
  className: "sbd-nav__ico",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};
const ICONS: Record<string, React.ReactNode> = {
  // A calendar page: what is happening, by day.
  happening: (
    <svg {...ICON_PROPS}>
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </svg>
  ),
  saved: (
    <svg {...ICON_PROPS}>
      <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z" />
    </svg>
  ),
  guides: (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <path d="M15 9 L11 11 L9 15 L13 13 Z" />
    </svg>
  ),
};

const TABS = [
  { href: "/", key: "happening", label: "Happening" },
  { href: "/saved", key: "saved", label: "Saved" },
  { href: "/discover", key: "guides", label: "Guides" },
] as const;

/** Bottom navigation: Happening · Saved · Guides (X9), each an icon and label. */
export function BottomNav() {
  const pathname = usePathname();
  const { counts } = useSaves();

  return (
    <nav className="sbd-nav" aria-label="Main">
      {TABS.map((tab) => {
        const active =
          tab.href === "/"
            ? pathname === "/" || pathname === "/weekend" || pathname.startsWith("/thing") || pathname.startsWith("/venue")
            : pathname.startsWith(tab.href) || (tab.href === "/saved" && pathname.startsWith("/day"));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className="sbd-nav__btn"
            aria-current={active ? "page" : undefined}
          >
            <span className="sbd-nav__icon" aria-hidden="true">
              {ICONS[tab.key]}
              {/* Rebuild Wave 3 (X7). Saving is one heart, so the badge counts
                  every save, the same number the Saved list shows. */}
              {tab.href === "/saved" && counts.total > 0 ? (
                <span className="sbd-nav__badge">{counts.total}</span>
              ) : null}
            </span>
            <span className="sbd-nav__label">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
