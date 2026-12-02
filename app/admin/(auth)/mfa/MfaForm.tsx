"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabaseBrowser";

// Rebuild Wave 1 task 5 (R05). Phone-friendly, one screen.
//   enroll: show a QR code for an authenticator app, then take its 6-digit code.
//   verify: take the 6-digit code from the already-enrolled app.
// Both finish with challengeAndVerify, which lifts the session to aal2.

type Mode = "enroll" | "verify";

interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
}

export function MfaForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // A ref, not state: React runs effects twice in development, and a second
    // enroll call would create a second pending factor.
    if (started.current) return;
    started.current = true;
    const supabase = getBrowserSupabase();
    (async () => {
      const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) {
        console.error("[admin mfa] listFactors failed:", listErr.message);
        setError("Could not load your sign-in settings. Reload the page to try again.");
        return;
      }
      if (mode === "verify") {
        const totp = factors?.totp?.[0];
        if (!totp) {
          setError("No authenticator app is set up for this account.");
          return;
        }
        setFactorId(totp.id);
        return;
      }
      // Clear any half-finished enrollment left by an earlier visit.
      for (const f of factors?.all ?? []) {
        if (f.factor_type === "totp" && f.status !== "verified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "SB Daymaker cockpit",
      });
      if (enrollErr || !data) {
        console.error("[admin mfa] enroll failed:", enrollErr?.message);
        setError("Could not start the setup. Reload the page to try again.");
        return;
      }
      setFactorId(data.id);
      setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [mode]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError(null);
    const supabase = getBrowserSupabase();
    const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (verifyErr) {
      console.error("[admin mfa] verify failed:", verifyErr.message);
      setError("That code didn't work. Codes change every 30 seconds, so try the newest one.");
      return;
    }
    router.replace("/admin/today");
    router.refresh();
  };

  return (
    <main className="logincard">
      <div className="eyebrow">SB Daymaker &middot; Admin</div>
      <h1>{mode === "enroll" ? "Set up two-step sign-in" : "Enter your code"}</h1>
      {mode === "enroll" ? (
        <>
          <p className="sub">
            Open an authenticator app on your phone (Google Authenticator, 1Password or Authy), add an account, and
            scan this code. Then type the six-digit code the app shows.
          </p>
          {enrollment ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- an SVG data URL from Supabase, not an asset next/image can optimize */}
              <img className="mfa-qr" src={enrollment.qr} alt="QR code that adds SB Daymaker to your authenticator app" width={200} height={200} />
              <p className="mfa-secret">
                Can&apos;t scan it? Enter this key in the app instead: <code>{enrollment.secret}</code>
              </p>
            </>
          ) : !error ? (
            <p className="sub" role="status">Preparing your code&hellip;</p>
          ) : null}
        </>
      ) : (
        <p className="sub">Open your authenticator app and type the six-digit code it shows for SB Daymaker.</p>
      )}
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="admin-mfa-code">Six-digit code</label>
          <input
            id="admin-mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        {error ? <p className="login-error" role="alert">{error}</p> : null}
        <button className="btn" type="submit" disabled={busy || !factorId || code.length !== 6}>
          {busy ? "Checking…" : mode === "enroll" ? "Turn on two-step sign-in" : "Continue"}
        </button>
      </form>
      {mode === "enroll" ? (
        <p className="foot">
          Not now? <a href="/admin/today">Go to the cockpit</a>. You will be asked again next time.
        </p>
      ) : null}
    </main>
  );
}
