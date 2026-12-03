"use client";

import Link from "next/link";
import { useEffect } from "react";
// This screen replaces the root layout, so it loads the same styles itself, in
// the same cascade order as app/layout.tsx. Fonts: next/font cannot be loaded
// from this client component (it fails `next build` under Turbopack), so the
// font token falls back to the system sans it already names.
import "./sbdaymaker_tokens.css";
import "./globals.css";
import "./components.css";
import "./daymaker.css";
import { Wordmark } from "@/components/brand/Mark";

/**
 * Rebuild Wave 1, task 12 (R12, T2). The last-resort error screen, shown when
 * the root layout itself fails. It renders its own html and body and depends on
 * nothing the root layout provides (no saves, tour or search), so it can show
 * whatever broke. Same words and look as app/(app)/error.tsx, and the error is
 * reported once to /api/client-error.
 */


type PageError = Error & { digest?: string };

const reported = new WeakSet<object>();
let reportsThisPage = 0;
const MAX_REPORTS_PER_PAGE = 5;

function reportOnce(error: PageError): void {
  try {
    if (typeof error !== "object" || error === null) return;
    // An error with a digest was thrown on the server, where onRequestError
    // (instrumentation.ts) has already logged it. Reporting it again here
    // would count it twice toward the "more than 5 an hour" alarm.
    if (typeof error.digest === "string" && error.digest) return;
    if (reported.has(error) || reportsThisPage >= MAX_REPORTS_PER_PAGE) return;
    reported.add(error);
    reportsThisPage += 1;
    const body = JSON.stringify({
      message: String(error.message ?? "").slice(0, 500),
      digest: typeof error.digest === "string" ? error.digest : undefined,
      stack: typeof error.stack === "string" ? error.stack.slice(0, 2000) : undefined,
      path: window.location.pathname,
    });
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* reporting must never break the error screen */
  }
}

export default function GlobalError({
  error,
  reset,
  unstable_retry,
}: {
  error: PageError;
  reset: () => void;
  unstable_retry?: () => void;
}) {
  useEffect(() => {
    reportOnce(error);
  }, [error]);

  const tryAgain = () => (unstable_retry ?? reset)();

  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">
        <title>Something went wrong · SB Daymaker</title>
        <meta name="robots" content="noindex" />
        <div className="sbd-shell">
          <a href="#main" className="sbd-skip">
            Skip to content
          </a>
          <header className="sbd-bar">
            <div className="sbd-bar__row">
              <Link href="/" className="sbd-bar__home" aria-label="Daymaker, home">
                <Wordmark />
              </Link>
            </div>
          </header>
          <main id="main" className="sbd-shell__main">
            <div className="sbd-notfound">
              <h1 className="sbd-notfound__title">Something went wrong on this page</h1>
              <p className="sbd-notfound__msg">
                Sorry about that. It may be a short hiccup, so try again. If it keeps happening,
                head back to what&rsquo;s happening.
              </p>
              <div className="sbd-notfound__ways">
                <button type="button" className="sbd-notfound__go" onClick={tryAgain}>
                  Try again
                </button>
                <Link href="/" className="sbd-notfound__alt">
                  See what&rsquo;s happening
                </Link>
              </div>
            </div>
          </main>
          <footer className="sbd-pagefoot">
            <p className="sbd-foot__trust">No accounts, no login wall. Saves live on your device.</p>
          </footer>
        </div>
      </body>
    </html>
  );
}
