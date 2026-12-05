"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deskPost } from "./deskFetch";
import { useDeskToast } from "./DeskToast";

// Rebuild Wave 7 (C6). Pause or resume one source, with Undo.
export function SourceToggle({ sourceKey, label, paused }: { sourceKey: string; label: string; paused: boolean }) {
  const router = useRouter();
  const toast = useDeskToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`desk-btn${paused ? " primary" : ""}`}
      disabled={busy}
      aria-label={`${paused ? "Resume" : "Pause"} ${label}`}
      onClick={async () => {
        setBusy(true);
        const res = await deskPost("/api/admin/desk/source", { key: sourceKey, status: paused ? "active" : "paused" });
        setBusy(false);
        toast(res);
        if (res.ok) router.refresh();
      }}
    >
      {paused ? "Resume" : "Pause"}
    </button>
  );
}
