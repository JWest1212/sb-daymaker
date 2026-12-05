"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deskPost } from "./deskFetch";
import { useDeskToast } from "./DeskToast";

// Rebuild Wave 7 (C7, task 5). The state of app_settings.edition_sending in
// plain words, with one button to change it. Turning sending on is Gate D, so
// it asks once before it goes; the switch itself sends nothing, the next
// edition goes out at its normal Thursday time. Turning it off needs no
// warning. Both answer with the 10-second Undo.
export function SendingSwitch({ on, confirmed }: { on: boolean; confirmed: number | null }) {
  const router = useRouter();
  const toast = useDeskToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const readers = confirmed == null ? "everyone on the list" : `${confirmed} confirmed reader${confirmed === 1 ? "" : "s"}`;

  const go = async (enabled: boolean) => {
    setBusy(true);
    const res = await deskPost("/api/admin/desk/edition", { op: "sending", enabled });
    setBusy(false);
    setConfirming(false);
    toast(res);
    if (res.ok) router.refresh();
  };

  return (
    <section className="desk-card desk-field" aria-labelledby="ed-send-h">
      <h2 className="desk-h2" id="ed-send-h">{on ? "Sending is on" : "Sending is off until you approve"}</h2>
      <p className="desk-muted">
        {on
          ? `Each Thursday edition goes to ${readers} after its checks pass.`
          : "Each edition is still built and checked on Wednesday, and only you get the preview. Nothing goes to the list."}
      </p>
      {on ? (
        <button type="button" className="desk-btn block danger" disabled={busy} onClick={() => go(false)}>
          {busy ? "Turning off" : "Turn sending off"}
        </button>
      ) : confirming ? (
        <>
          <p className="desk-banner" role="alert">
            This approves Gate D. From the next Thursday, the edition goes to {readers} at its normal time. Nothing is sent right now.
          </p>
          <div className="desk-grid2">
            <button type="button" className="desk-btn" disabled={busy} onClick={() => setConfirming(false)}>Not yet</button>
            <button type="button" className="desk-btn primary" disabled={busy} onClick={() => go(true)}>{busy ? "Turning on" : "Turn it on"}</button>
          </div>
        </>
      ) : (
        <button type="button" className="desk-btn block primary" disabled={busy} onClick={() => setConfirming(true)}>
          Turn sending on
        </button>
      )}
    </section>
  );
}
