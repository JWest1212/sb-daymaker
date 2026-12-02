import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Rebuild Wave 1 acceptance check: "With ALERT_TO unset in a test environment
// the heartbeat returns an error, not ok."

vi.mock("server-only", () => ({}));
const getAdminSupabase = vi.fn();
vi.mock("@/lib/supabaseAdmin", () => ({ getAdminSupabase: () => getAdminSupabase() }));
const sendEmail = vi.fn(async () => true);
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...(a as [])) }));

function req(): NextRequest {
  return new NextRequest("https://www.sbdaymaker.com/api/cron/heartbeat", {
    headers: { authorization: "Bearer test-secret" },
  });
}

/** A tiny fake of the supabase-js query builder, enough for the health read. */
function fakeDb(opts: { lastRunHoursAgo: number }) {
  const started = new Date(Date.now() - opts.lastRunHoursAgo * 3_600_000).toISOString();
  const runs = [{ source: "soho", started_at: started, finished_at: started, fetched: 30, qualified: 30, ok: true }];
  const alerts: { condition: string; day: string }[] = [];
  const builder = (table: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    for (const m of ["select", "gte", "order", "eq", "not", "or", "lt", "limit", "delete"]) q[m] = chain;
    q.range = async () => ({ data: table === "source_runs" ? runs : [], error: null });
    q.maybeSingle = async () => ({ data: runs[0], error: null });
    q.then = (resolve: (v: unknown) => void) =>
      resolve({ data: table === "sources" ? [{ key: "soho", label: "SOhO", status: "active" }] : [], error: null });
    q.upsert = (row: { condition: string; day: string }) => {
      const dup = alerts.some((a) => a.condition === row.condition && a.day === row.day);
      if (!dup) alerts.push(row);
      return { select: async () => ({ data: dup ? [] : [row], error: null }) };
    };
    return q;
  };
  return { from: builder, alerts };
}

describe("GET /api/cron/heartbeat", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.CRON_SECRET = "test-secret";
    process.env.RESEND_API_KEY = "re_test";
    sendEmail.mockClear();
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it("returns an error, not ok, when ALERT_TO is unset", async () => {
    delete process.env.ALERT_TO;
    getAdminSupabase.mockReturnValue(fakeDb({ lastRunHoursAgo: 2 }));
    const { GET } = await import("./route");
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toMatch(/ALERT_TO/);
  });

  it("rejects a request without the cron secret", async () => {
    process.env.ALERT_TO = "alerts@example.com";
    const { GET } = await import("./route");
    const res = await GET(new NextRequest("https://www.sbdaymaker.com/api/cron/heartbeat"));
    expect(res.status).toBe(401);
  });

  it("is ok and sends nothing when the last run is recent", async () => {
    process.env.ALERT_TO = "alerts@example.com";
    getAdminSupabase.mockReturnValue(fakeDb({ lastRunHoursAgo: 5 }));
    const { GET } = await import("./route");
    const res = await GET(req());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, stale: false, level: "green" });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends one alert when the last run is older than 36 hours, and not a second one the same day", async () => {
    process.env.ALERT_TO = "alerts@example.com";
    const db = fakeDb({ lastRunHoursAgo: 40 });
    getAdminSupabase.mockReturnValue(db);
    const { GET } = await import("./route");
    const first = await (await GET(req())).json();
    expect(first.alerts.nightly_missed).toBe("sent");
    expect(first.level).toBe("red");
    const second = await (await GET(req())).json();
    expect(second.alerts.nightly_missed).toBe("already_sent");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
