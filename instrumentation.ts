import type { Instrumentation } from "next";

// Rebuild Wave 1, task 12 (R12, T2). Next.js calls onRequestError for every
// error it captures on the server (page renders, route handlers, server actions
// and the proxy). Redirects and not-found are not errors and never arrive here.
// Each one is stored in error_log through lib/errorLog, which also sends the
// hourly alert past the threshold and never throws.
//
// Node runtime only: lib/errorLog uses the service-role Supabase client, and
// this app runs no Edge routes. The import is dynamic so the Edge build of this
// file never pulls it in.
export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const e = (err ?? {}) as { message?: unknown; digest?: unknown; stack?: unknown };
    const { logError } = await import("./lib/errorLog");
    await logError({
      kind: "server",
      path: request.path,
      method: request.method,
      message: typeof e.message === "string" ? e.message : String(err),
      digest: typeof e.digest === "string" ? e.digest : null,
      stack: typeof e.stack === "string" ? e.stack : null,
    });
  } catch (e) {
    console.error("[instrumentation] onRequestError could not log", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
};
