import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchWorkflow } from "@/lib/githubActions";
import { startTimerRun } from "./startRun";
import { startedInWindow } from "./nightlyStarted";

afterEach(() => vi.unstubAllEnvs());

describe("dispatchWorkflow (R1)", () => {
  it("refuses without a token and never calls GitHub", async () => {
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "");
    const f = vi.fn();
    const out = await dispatchWorkflow({ timer: "nightly" }, f as unknown as typeof fetch);
    expect(out.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("posts the inputs to the ingest workflow on main and reads 204 as started", async () => {
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "t");
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    const out = await dispatchWorkflow({ timer: "nightly" }, f as unknown as typeof fetch);
    expect(out.ok).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/JWest1212/sb-daymaker/actions/workflows/ingest.yml/dispatches");
    expect(JSON.parse(String(init.body))).toEqual({ ref: "main", inputs: { timer: "nightly" } });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t");
  });

  it("reports GitHub's refusal", async () => {
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "t");
    const f = vi.fn(async () => new Response("Bad credentials", { status: 401 }));
    const out = await dispatchWorkflow({ timer: "edition" }, f as unknown as typeof fetch);
    expect(out).toEqual({ ok: false, error: "GitHub dispatch 401: Bad credentials" });
  });
});

describe("startTimerRun (R1)", () => {
  it("sends the timer kind as the only input", async () => {
    const dispatch = vi.fn(async () => ({ ok: true as const }));
    const out = await startTimerRun("edition", { dispatch, sb: null });
    expect(out.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({ timer: "edition" });
  });

  it("returns the error when GitHub refuses (no database: no alert attempted)", async () => {
    const dispatch = vi.fn(async () => ({ ok: false as const, error: "GitHub dispatch 401: Bad credentials" }));
    const out = await startTimerRun("nightly", { dispatch, sb: null });
    expect(out).toMatchObject({ ok: false, kind: "nightly", error: "GitHub dispatch 401: Bad credentials" });
  });
});

describe("startedInWindow (R1 early alarm)", () => {
  const nine = new Date("2026-12-05T09:00:00Z");
  it("counts a start at 07:20 the same morning", () => {
    expect(startedInWindow("2026-12-05T07:20:00Z", nine)).toBe(true);
  });
  it("counts an evening run the guard would have let stand in for the night", () => {
    expect(startedInWindow("2026-12-04T19:30:00Z", nine)).toBe(true);
  });
  it("alarms when the last start was the morning before", () => {
    expect(startedInWindow("2026-12-04T07:20:00Z", nine)).toBe(false);
    expect(startedInWindow(null, nine)).toBe(false);
  });
});
