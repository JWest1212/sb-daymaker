"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DeskAction } from "@/lib/desk/rules";
import { deskPost } from "./deskFetch";
import { useDeskToast } from "./DeskToast";

// Rebuild Wave 7 (C2). A "Needs you" item's one or two buttons. A link opens
// the screen that fixes it; a post changes it in one tap, with Undo.
export function ItemActions({ actions }: { actions: DeskAction[] }) {
  const router = useRouter();
  const toast = useDeskToast();
  const [busy, setBusy] = useState(false);

  const run = async (a: DeskAction) => {
    setBusy(true);
    const res = await deskPost("/api/admin/desk/item", { op: a.op, arg: a.arg });
    setBusy(false);
    toast(res);
    if (res.ok) router.refresh();
  };

  return (
    <div className="desk-row">
      {actions.map((a, i) =>
        a.kind === "post" ? (
          <button key={i} type="button" className={`desk-btn${i === 0 ? " primary" : ""}`} disabled={busy} onClick={() => run(a)}>
            {a.label}
          </button>
        ) : a.kind === "external" ? (
          <a key={i} className={`desk-btn${i === 0 ? " primary" : ""}`} href={a.href} target="_blank" rel="noopener noreferrer">
            {a.label}
          </a>
        ) : (
          <Link key={i} className={`desk-btn${i === 0 ? " primary" : ""}`} href={a.href ?? "/admin"}>
            {a.label}
          </Link>
        ),
      )}
    </div>
  );
}
