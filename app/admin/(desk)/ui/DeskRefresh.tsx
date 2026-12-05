"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Rebuild Wave 7 (C2). While the cockpit is open and on screen it reads the
// facts again every minute and whenever it comes back into view, so a new
// visitor flag shows as an item within a minute.
const EVERY_MS = 60_000;

export function DeskRefresh() {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [router]);
  return null;
}
