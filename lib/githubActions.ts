// The nightly-ingest workflow on GitHub Actions, started from the server.
//
// Rebuild Wave 4, task R1 (spec section 3, item 17): Vercel cron starts the
// nightly run and the Wednesday edition draft through GitHub's
// workflow_dispatch, so they begin on time; GitHub's own schedule stays as a
// backup. The cockpit's restock Run-now uses the same call. The token
// (GITHUB_DISPATCH_TOKEN, a fine-grained token with Actions: read and write on
// this one repository) is read here, server-only, and never reaches a browser.

export type DispatchResult = { ok: true } | { ok: false; error: string };

function repo(): string {
  return process.env.GITHUB_REPO || "JWest1212/sb-daymaker";
}
function workflowFile(): string {
  return process.env.GITHUB_WORKFLOW_FILE || "ingest.yml";
}

// QW8, the ingest workflow's Actions runs page. Shared by the restock POST
// (fresh Run-now dispatch) and the restock list GET (rail's existing rows),
// so "view runs" is available for a directive regardless of when it queued.
export function workflowRunsUrl(): string {
  return `https://github.com/${repo()}/actions/workflows/${workflowFile()}`;
}

/** Start the workflow on `main` with the given inputs. GitHub answers 204 with
 *  no body when the run is queued. */
export async function dispatchWorkflow(
  inputs: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<DispatchResult> {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return { ok: false, error: "GITHUB_DISPATCH_TOKEN is not configured on the server" };
  // Always main. (Not GITHUB_WORKFLOW_REF: GitHub Actions sets that name itself
  // to the running workflow's own ref, which would leak into tests in CI.)
  const ref = "main";
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${repo()}/actions/workflows/${workflowFile()}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "sb-daymaker",
      },
      body: JSON.stringify({ ref, inputs }),
    });
    if (res.status === 204) return { ok: true };
    const body = await res.text().catch(() => "");
    return { ok: false, error: `GitHub dispatch ${res.status}: ${body.slice(0, 180)}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The two jobs Vercel cron starts. The workflow's `timer` input names them;
 *  its guard skips a timer or scheduled run when the same kind already started
 *  in the last 12 hours, so the GitHub schedule never runs a second copy. */
export type TimerKind = "nightly" | "edition";
