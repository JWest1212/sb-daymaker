import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("./alerts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./alerts")>()),
  sendAlertOnce: vi.fn(async () => "sent"),
}));

import { pacificDate, pacificHour, sendAlertOnce } from "./alerts";
import {
  ALERT_THRESHOLD,
  FLOOD_LIMIT,
  MESSAGE_MAX,
  STACK_MAX,
  cleanPath,
  isSameOriginRequest,
  logError,
  parseClientReport,
  toErrorRow,
} from "./errorLog";

/** A stand-in for the service-role client: counts recent rows, records inserts. */
function fakeSb(opts: { recent?: number; countError?: string; insertError?: string; throws?: boolean } = {}) {
  const inserts: unknown[] = [];
  const gteCalls: string[] = [];
  const sb = {
    from(table: string) {
      if (opts.throws) throw new Error("network down");
      expect(table).toBe("error_log");
      return {
        select: () => ({
          gte: async (_col: string, since: string) => {
            gteCalls.push(since);
            return opts.countError
              ? { count: null, error: { message: opts.countError } }
              : { count: opts.recent ?? 0, error: null };
          },
        }),
        insert: async (row: unknown) => {
          if (opts.insertError) return { error: { message: opts.insertError } };
          inserts.push(row);
          return { error: null };
        },
      };
    },
  };
  return { sb: sb as unknown as SupabaseClient, inserts, gteCalls };
}

const NOW = new Date("2026-12-02T23:15:00Z"); // 3:15 PM Pacific

beforeEach(() => {
  vi.mocked(sendAlertOnce).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("toErrorRow", () => {
  it("keeps the path only, without query string, hash or link token", () => {
    expect(cleanPath("/explore?q=tacos&email=a@b.com#top")).toBe("/explore");
    expect(cleanPath("https://www.sbdaymaker.com/thing/some-slug?x=1")).toBe("/thing/some-slug");
    expect(cleanPath("/r/0123456789abcdef0123456789abcdef")).toBe("/r/[token]");
    expect(cleanPath("/s/abc/extra")).toBe("/s/[token]/extra");
    expect(cleanPath("/p/abc?x=1")).toBe("/p/[token]");
    expect(cleanPath("/saved")).toBe("/saved");
    expect(cleanPath("")).toBeNull();
    expect(cleanPath(42)).toBeNull();
  });

  it("masks emails, IPs and tokens in the message and stack", () => {
    const row = toErrorRow({
      kind: "server",
      message: "failed for jim@example.com from 203.0.113.9 and 2001:db8::1 with Bearer abc.def",
      stack: "Error: x\n    at f (/app/a.js:12:34)\n    from 198.51.100.7",
    });
    expect(row.message).toBe("failed for [email] from [ip] and [ip] with Bearer [token]");
    expect(row.stack).toContain("/app/a.js:12:34");
    expect(row.stack).toContain("from [ip]");
    expect(row.message).not.toContain("example.com");
  });

  it("truncates the message to 500 and the stack to 2000 characters", () => {
    const row = toErrorRow({ kind: "client", message: "m".repeat(900), stack: "s".repeat(5000) });
    expect(row.message).toHaveLength(MESSAGE_MAX);
    expect(row.stack).toHaveLength(STACK_MAX);
  });

  it("normalizes method, digest and kind, and never invents fields", () => {
    const row = toErrorRow({ kind: "server", method: "post", message: "x", digest: "123<script>" });
    expect(row).toEqual({ kind: "server", path: null, method: "POST", message: "x", digest: "123script", stack: null });
    expect(toErrorRow({ kind: "server", method: "NOT A METHOD", message: "" }).method).toBeNull();
    expect(toErrorRow({ kind: "server", message: "" }).message).toBe("(no message)");
  });
});

describe("logError", () => {
  it("stores the row and sends no alert at 5 errors in the hour", async () => {
    const { sb, inserts, gteCalls } = fakeSb({ recent: ALERT_THRESHOLD - 1 });
    const out = await logError({ kind: "server", path: "/x?y=1", method: "GET", message: "boom" }, { sb, now: NOW });
    expect(out).toBe("logged");
    expect(inserts).toEqual([{ kind: "server", path: "/x", method: "GET", message: "boom", digest: null, stack: null }]);
    expect(gteCalls).toEqual([new Date(NOW.getTime() - 3600_000).toISOString()]);
    expect(sendAlertOnce).not.toHaveBeenCalled();
  });

  it("sends the hourly alert once the hour holds more than 5", async () => {
    const { sb, inserts } = fakeSb({ recent: ALERT_THRESHOLD });
    await logError({ kind: "client", path: "/saved", message: "render failed" }, { sb, now: NOW });
    expect(inserts).toHaveLength(1);
    expect(sendAlertOnce).toHaveBeenCalledTimes(1);
    const [, opts] = vi.mocked(sendAlertOnce).mock.calls[0];
    expect(opts.condition).toBe(`site_errors@${pacificHour(NOW)}`);
    expect(opts.condition).toBe("site_errors@15");
    expect(opts.day).toBe(pacificDate(NOW));
    expect(opts.subject).toBe("site errors");
    expect(opts.lines[0]).toContain("6 errors");
    expect(opts.lines.join(" ")).toContain("/saved");
  });

  it("stores nothing more once the hour holds more than 200 (flood guard)", async () => {
    const { sb, inserts } = fakeSb({ recent: FLOOD_LIMIT + 1 });
    const out = await logError({ kind: "client", message: "spam" }, { sb, now: NOW });
    expect(out).toBe("flood");
    expect(inserts).toHaveLength(0);
  });

  it("still stores at exactly 200", async () => {
    const { sb, inserts } = fakeSb({ recent: FLOOD_LIMIT });
    expect(await logError({ kind: "client", message: "x" }, { sb, now: NOW })).toBe("logged");
    expect(inserts).toHaveLength(1);
  });

  it("fails open when the table is missing, the insert fails, the client throws or is unconfigured", async () => {
    const missing = fakeSb({ countError: 'relation "public.error_log" does not exist' });
    await expect(logError({ kind: "server", message: "x" }, { sb: missing.sb })).resolves.toBe("failed");
    expect(missing.inserts).toHaveLength(0);

    const badInsert = fakeSb({ insertError: "permission denied" });
    await expect(logError({ kind: "server", message: "x" }, { sb: badInsert.sb })).resolves.toBe("failed");

    const throws = fakeSb({ throws: true });
    await expect(logError({ kind: "server", message: "x" }, { sb: throws.sb })).resolves.toBe("failed");

    await expect(logError({ kind: "server", message: "x" }, { sb: null })).resolves.toBe("unconfigured");
    expect(sendAlertOnce).not.toHaveBeenCalled();
  });
});

describe("isSameOriginRequest", () => {
  const site = "https://www.sbdaymaker.com";
  it("accepts a same-origin browser request", () => {
    expect(isSameOriginRequest(new Headers({ origin: site, "sec-fetch-site": "same-origin" }), site)).toBe(true);
    expect(isSameOriginRequest(new Headers({ origin: site }), site)).toBe(true);
    expect(isSameOriginRequest(new Headers({ "sec-fetch-site": "same-origin" }), site)).toBe(true);
  });
  it("matches the Host header when the request URL differs (behind a proxy)", () => {
    const h = new Headers({ origin: site, host: "www.sbdaymaker.com" });
    expect(isSameOriginRequest(h, "http://localhost:3000")).toBe(true);
  });
  it("refuses cross-site and origin-less requests", () => {
    expect(isSameOriginRequest(new Headers({ origin: "https://evil.example" }), site)).toBe(false);
    expect(isSameOriginRequest(new Headers({ origin: site, "sec-fetch-site": "cross-site" }), site)).toBe(false);
    expect(isSameOriginRequest(new Headers({ "sec-fetch-site": "same-site" }), site)).toBe(false);
    expect(isSameOriginRequest(new Headers(), site)).toBe(false);
    expect(isSameOriginRequest(new Headers({ origin: "null" }), site)).toBe(false);
  });
});

describe("parseClientReport", () => {
  it("keeps only the four known string fields", () => {
    expect(parseClientReport({ message: "m", path: "/a", digest: "1", stack: "s", email: "x@y.z", kind: "server" })).toEqual({
      message: "m",
      path: "/a",
      digest: "1",
      stack: "s",
    });
    expect(parseClientReport({ message: "m", path: 5 })).toEqual({ message: "m", path: null, digest: null, stack: null });
  });
  it("refuses anything without a message", () => {
    expect(parseClientReport(null)).toBeNull();
    expect(parseClientReport([])).toBeNull();
    expect(parseClientReport({ message: "  " })).toBeNull();
    expect(parseClientReport("boom")).toBeNull();
  });
});
