"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Rebuild Wave 1, task 12 (R12, T2). The error screen for the public pages.
 *
 * It renders inside the (app) layout, so the brand header, the footer and the
 * bottom nav stay, and this supplies the page's one h1. It borrows the
 * not-found page's classes, the current look; Wave 3 restyles both.
 *
 * Each error is reported once to /api/client-error, which stores it in
 * error_log. The report carries the message, React's digest, a short stack and
 * the page path, nothing about the visitor.
 */

type PageError = Error & { digest?: string };

const reported = new WeakSet<object>();
let reportsThisPage = 0;
const MAX_REPORTS_PER_PAGE = 5;

function reportOnce(error: PageError): void {
  try {
    if (typeof error !== "object" || error === null) return;
    // React runs effects twice in development; a retry that fails again brings
    // a new error object and is reported again, up to a small cap per page.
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

export default function AppError({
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

  // unstable_retry (Next 16.2) fetches the page again before re-rendering, which
  // is what clears a server error; reset only re-renders. Use it when present.
  const tryAgain = () => (unstable_retry ?? reset)();

  return (
    <div className="sbd-notfound">
      <h1 className="sbd-notfound__title">Something went wrong on this page</h1>
      <p className="sbd-notfound__msg">
        Sorry about that. It may be a short hiccup, so try again. If it keeps happening, head back
        to Explore.
      </p>
      <div className="sbd-notfound__ways">
        <button type="button" className="sbd-notfound__go" onClick={tryAgain}>
          Try again
        </button>
        <Link href="/" className="sbd-notfound__alt">
          Back to Explore
        </Link>
      </div>
    </div>
  );
}
