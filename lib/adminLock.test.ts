import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Rebuild Wave 1 acceptance check: "A second Supabase user who is not in
// ADMIN_EMAILS gets 401 from /admin/today and from one admin API route."
// Drives the real proxy and a real admin route with Supabase's auth answers
// faked, so the only thing under test is our own gate.

vi.mock("server-only", () => ({}));

let fakeUser: { email: string; factors?: { status: string }[] } | null = null;
let fakeLevel = "aal1";
const fakeAuth = {
  getUser: async () => ({ data: { user: fakeUser }, error: null }),
  mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: fakeLevel }, error: null }) },
};

// The proxy builds its own client with @supabase/ssr.
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: fakeAuth }) }));
// The API routes go through lib/supabaseServer.
vi.mock("@/lib/supabaseServer", () => ({ getServerSupabase: async () => ({ auth: fakeAuth }) }));
vi.mock("./supabaseServer", () => ({ getServerSupabase: async () => ({ auth: fakeAuth }) }));
// The route's own data read is not under test.
vi.mock("@/lib/todayServer", () => ({ loadShellCounts: async () => ({}) }));

const env = { ...process.env };
beforeEach(() => {
  process.env.ADMIN_EMAILS = "jim@example.com";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  fakeLevel = "aal1";
});
afterEach(() => {
  process.env = { ...env };
  fakeUser = null;
});

async function proxyStatus(path: string): Promise<{ status: number; location: string | null }> {
  const { proxy } = await import("../proxy");
  const res = await proxy(new NextRequest(`https://www.sbdaymaker.com${path}`));
  return { status: res.status, location: res.headers.get("location") };
}

async function apiStatus(): Promise<number> {
  const { GET } = await import("../app/api/admin/cockpit-counts/route");
  return (await GET()).status;
}

describe("admin lock, end to end through the proxy and an admin API route", () => {
  it("a signed-in user not in ADMIN_EMAILS gets 401 from /admin/today and from the API", async () => {
    fakeUser = { email: "second@example.com" };
    expect((await proxyStatus("/admin/today")).status).toBe(401);
    expect(await apiStatus()).toBe(401);
  });

  it("the same second user still gets 401 with a verified second factor of their own", async () => {
    fakeUser = { email: "second@example.com", factors: [{ status: "verified" }] };
    fakeLevel = "aal2";
    expect((await proxyStatus("/admin/today")).status).toBe(401);
    expect(await apiStatus()).toBe(401);
  });

  it("the admin gets through (no factor yet, grace)", async () => {
    fakeUser = { email: "jim@example.com" };
    expect((await proxyStatus("/admin/today")).status).toBe(200);
    expect(await apiStatus()).toBe(200);
  });

  it("the admin with an enrolled factor is sent to the code screen until he uses it", async () => {
    fakeUser = { email: "jim@example.com", factors: [{ status: "verified" }] };
    const r = await proxyStatus("/admin/today");
    expect(r.status).toBe(307);
    expect(r.location).toMatch(/\/admin\/mfa$/);
    expect(await apiStatus()).toBe(401);
    fakeLevel = "aal2";
    expect((await proxyStatus("/admin/today")).status).toBe(200);
    expect(await apiStatus()).toBe(200);
  });

  it("nobody signed in is sent to the login page, and the API answers 401", async () => {
    fakeUser = null;
    const r = await proxyStatus("/admin/today");
    expect(r.status).toBe(307);
    expect(r.location).toMatch(/\/admin\/login$/);
    expect(await apiStatus()).toBe(401);
  });
});
