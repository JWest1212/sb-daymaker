"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deskPost } from "./deskFetch";
import { useDeskToast } from "./DeskToast";

// Rebuild Wave 7 (C7). The one button on the email page. Hold raises nothing.
// Release before the send time puts it back on schedule (with Undo); after the
// send time it re-runs the checks and sends at once (no Undo, it is sent).
export function EditionHold({ date, mode, sendPassed, sendingOn }: { date: string; mode: "hold" | "release"; sendPassed: boolean; sendingOn: boolean }) {
  const router = useRouter();
  const toast = useDeskToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // With sending off (Gate D) a release sends nothing, so it needs no warning.
  const sendsNow = mode === "release" && sendPassed && sendingOn;

  const go = async () => {
    setBusy(true);
    const res = await deskPost("/api/admin/desk/edition", { op: mode, date });
    setBusy(false);
    setConfirming(false);
    toast(res);
    if (res.ok) router.refresh();
  };

  if (sendsNow && !confirming) {
    return (
      <button type="button" className="desk-btn primary block" disabled={busy} onClick={() => setConfirming(true)}>
        Release and send now
      </button>
    );
  }
  if (sendsNow && confirming) {
    return (
      <div className="desk-field">
        <p className="desk-banner" role="alert">Its send time has passed, so it goes to the list right after the checks run again. A send cannot be undone.</p>
        <div className="desk-grid2">
          <button type="button" className="desk-btn" disabled={busy} onClick={() => setConfirming(false)}>Not yet</button>
          <button type="button" className="desk-btn primary" disabled={busy} onClick={go}>{busy ? "Sending" : "Send it"}</button>
        </div>
      </div>
    );
  }
  return (
    <button type="button" className={`desk-btn block${mode === "release" ? " primary" : " danger"}`} disabled={busy} onClick={go}>
      {mode === "hold" ? "Hold this edition" : sendingOn ? "Release it to send on time" : "Release the hold"}
    </button>
  );
}
