import Link from "next/link";
import type { EditionView } from "@/lib/desk/editionView";
import { EditionHold } from "./EditionHold";
import { SendingSwitch } from "./SendingSwitch";

// Rebuild Wave 7 (C7, task 5). The Thursday email: a preview, when it sends,
// which checks passed, and one Hold button. Above it, the sending switch in
// plain words with one button (task 5): turning it on is Gate D.

export function EditionPanel({ v }: { v: EditionView | null }) {
  if (!v) {
    return (
      <>
        <Link className="desk-back" href="/admin">Back to the cockpit</Link>
        <section className="desk-card"><h1 className="desk-h1">Thursday email</h1><p className="desk-muted">Could not read the editions.</p></section>
      </>
    );
  }

  const when =
    v.state === "sent"
      ? `Sent ${v.dayLabel}${v.sentCount != null ? ` to ${v.sentCount} reader${v.sentCount === 1 ? "" : "s"}` : ""}.`
      : v.sendPassed
        ? `Its send time, ${v.sendsAt}, has passed.`
        : `Sends ${v.sendsAt}.`;

  return (
    <>
      <Link className="desk-back" href="/admin">Back to the cockpit</Link>
      <section className="desk-card desk-field" aria-labelledby="ed-h">
        <span className="desk-status-word">Thursday email</span>
        <h1 className="desk-h1" id="ed-h">{v.dayLabel}: {v.stateWords}</h1>
        <p className="desk-muted">{when}</p>
        {v.button ? <EditionHold date={v.date} mode={v.button} sendPassed={v.sendPassed} sendingOn={v.sendingOn} /> : null}
        {v.button === "hold" ? <p className="desk-muted">Holding sends nothing and tells no one. Release it any time.</p> : null}
      </section>

      <SendingSwitch on={v.sendingOn} confirmed={v.confirmed} />

      <section className="desk-card" aria-labelledby="ed-checks-h">
        <h2 className="desk-h2" id="ed-checks-h">Checks</h2>
        {v.checks ? (
          <>
            <ul className="desk-checks">
              {v.checks.results.map((r) => (
                <li key={r.key} className={r.ok ? "pass" : "fail"}>
                  <b>{r.ok ? "Pass" : "Fail"}</b>
                  <span>{r.label}. {r.detail}</span>
                </li>
              ))}
            </ul>
            <p className="desk-muted">
              {v.checks.verdict === "send" ? "All passed." : v.checks.verdict === "short" ? "Only the count is short: it sends as the short edition." : "A check failed, so it will not send."} They run again just before it sends.
            </p>
          </>
        ) : (
          <p className="desk-muted">The checks run when the edition is built on Wednesday, and again just before it sends.</p>
        )}
      </section>

      <section className="desk-card" aria-labelledby="ed-prev-h">
        <h2 className="desk-h2" id="ed-prev-h">Preview</h2>
        {v.id ? (
          <iframe className="desk-frame" title={`The ${v.dayLabel} email`} src={`/api/admin/desk/edition/preview?id=${encodeURIComponent(v.id)}`} />
        ) : (
          <p className="desk-muted">Nothing to preview yet. The edition is built on Wednesday.</p>
        )}
      </section>
    </>
  );
}
