import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADDRESS_LIMIT,
  VISITOR_LIMIT,
  type RateLimitClient,
  checkEmailRateLimit,
  hashKey,
  normalizeEmail,
  rateLimitSalt,
  visitorIp,
} from "./rateLimit";

/** Behaves like email_rate_limit_hit within one hour: count, then compare. */
function fakeCounter() {
  const counts = new Map<string, number>();
  const calls: Record<string, unknown>[] = [];
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    expect(fn).toBe("email_rate_limit_hit");
    calls.push(args);
    const key = `${args.p_kind}:${args.p_key_hash}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return { data: n <= (args.p_limit as number), error: null };
  });
  return { sb: { rpc } as unknown as RateLimitClient, rpc, calls };
}

const headersFor = (ip?: string) => new Headers(ip ? { "x-forwarded-for": `${ip}, 10.0.0.1` } : {});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("keys", () => {
  it("normalizes the address before hashing", () => {
    expect(normalizeEmail("  Jim@Example.COM ")).toBe("jim@example.com");
    expect(hashKey(normalizeEmail(" A@B.co"), "s")).toBe(hashKey("a@b.co", "s"));
  });

  it("stores a salted SHA-256 hash, never the value", () => {
    const h = hashKey("a@b.co", "salt-1");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("a@b.co");
    expect(hashKey("a@b.co", "salt-2")).not.toBe(h);
  });

  it("takes the salt from RATE_LIMIT_SALT, then CRON_SECRET, then a constant", () => {
    vi.stubEnv("RATE_LIMIT_SALT", "rls");
    vi.stubEnv("CRON_SECRET", "cron");
    expect(rateLimitSalt()).toBe("rls");
    vi.stubEnv("RATE_LIMIT_SALT", "");
    expect(rateLimitSalt()).toBe("cron");
    vi.stubEnv("CRON_SECRET", "");
    expect(rateLimitSalt()).toBeTruthy();
  });

  it("reads the visitor IP from the first x-forwarded-for value, else x-real-ip", () => {
    expect(visitorIp(new Headers({ "x-forwarded-for": " 203.0.113.9 , 10.0.0.1" }))).toBe("203.0.113.9");
    expect(visitorIp(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(visitorIp(new Headers())).toBeNull();
  });
});

describe("checkEmailRateLimit", () => {
  it("allows 3 emails per address per hour and refuses the 4th, whoever asks", async () => {
    const { sb } = fakeCounter();
    const results = [];
    for (let i = 0; i < ADDRESS_LIMIT + 1; i++) {
      // A different visitor each time, so only the address limit can bite.
      const r = await checkEmailRateLimit({ email: i % 2 ? "JIM@example.com " : "jim@example.com", headers: headersFor(`203.0.113.${i}`), sb });
      results.push(r.allowed);
    }
    expect(results).toEqual([true, true, true, false]);
  });

  it("allows 5 emails per visitor per hour and refuses the 6th", async () => {
    const { sb } = fakeCounter();
    const results = [];
    for (let i = 0; i < VISITOR_LIMIT + 1; i++) {
      const r = await checkEmailRateLimit({ email: `person${i}@example.com`, headers: headersFor("203.0.113.9"), sb });
      results.push(r.allowed);
    }
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it("sends only hashes, the kind and the limit to the database", async () => {
    const { sb, calls } = fakeCounter();
    await checkEmailRateLimit({ email: "jim@example.com", headers: headersFor("203.0.113.9"), sb });
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => [c.p_kind, c.p_limit])).toEqual([
      ["address", ADDRESS_LIMIT],
      ["visitor", VISITOR_LIMIT],
    ]);
    const text = JSON.stringify(calls);
    expect(text).not.toContain("jim@example.com");
    expect(text).not.toContain("203.0.113.9");
  });

  it("checks the address only when there is no visitor IP", async () => {
    const { sb, rpc } = fakeCounter();
    const r = await checkEmailRateLimit({ email: "a@b.co", headers: headersFor(), sb });
    expect(r).toEqual({ allowed: true, address: true, visitor: null });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("refuses when either counter says no", async () => {
    const answers: Record<string, boolean> = { address: true, visitor: false };
    const sb = {
      rpc: vi.fn(async (_fn: string, a: { p_kind: string }) => ({ data: answers[a.p_kind], error: null })),
    } as unknown as RateLimitClient;
    expect((await checkEmailRateLimit({ email: "a@b.co", headers: headersFor("1.2.3.4"), sb })).allowed).toBe(false);
    answers.address = false;
    answers.visitor = true;
    expect((await checkEmailRateLimit({ email: "a@b.co", headers: headersFor("1.2.3.4"), sb })).allowed).toBe(false);
  });

  it("fails open when the function errors, throws or the client is unconfigured", async () => {
    const erroring = {
      rpc: vi.fn(async () => ({ data: null, error: { message: "function email_rate_limit_hit does not exist" } })),
    } as unknown as RateLimitClient;
    expect(await checkEmailRateLimit({ email: "a@b.co", headers: headersFor("1.2.3.4"), sb: erroring })).toEqual({
      allowed: true,
      address: null,
      visitor: null,
    });

    const throwing = { rpc: vi.fn(async () => { throw new Error("offline"); }) } as unknown as RateLimitClient;
    expect((await checkEmailRateLimit({ email: "a@b.co", headers: headersFor("1.2.3.4"), sb: throwing })).allowed).toBe(true);

    expect((await checkEmailRateLimit({ email: "a@b.co", headers: headersFor("1.2.3.4"), sb: null })).allowed).toBe(true);
    expect(console.error).toHaveBeenCalled();
  });
});
