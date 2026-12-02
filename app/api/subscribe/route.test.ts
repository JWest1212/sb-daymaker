import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The hourly counter, faked to behave like email_rate_limit_hit.
const counts = new Map<string, number>();
const adminRpc = vi.fn(async (_fn: string, a: { p_kind: string; p_key_hash: string; p_limit: number }) => {
  const key = `${a.p_kind}:${a.p_key_hash}`;
  const n = (counts.get(key) ?? 0) + 1;
  counts.set(key, n);
  return { data: n <= a.p_limit, error: null };
});
vi.mock("@/lib/supabaseAdmin", () => ({ getAdminSupabase: () => ({ rpc: adminRpc }) }));

const subscribeRpc = vi.fn(async () => ({
  data: { status: "pending", confirm_token: "c-token", unsubscribe_token: "u-token" },
  error: null,
}));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc: subscribeRpc }) }));

vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => true) }));

import { sendEmail } from "@/lib/email";
import { POST } from "./route";

function subscribe(email: string, ip: string) {
  return new NextRequest("https://www.sbdaymaker.com/api/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email }),
  });
}

beforeEach(() => {
  counts.clear();
  adminRpc.mockClear();
  subscribeRpc.mockClear();
  vi.mocked(sendEmail).mockClear();
});

describe("POST /api/subscribe rate limit (T5)", () => {
  it("sends no email on the 4th request for one address within an hour, and answers as a success", async () => {
    const answers = [];
    for (let i = 0; i < 4; i++) {
      // A different visitor each time, so the address limit is what stops it.
      const res = await POST(subscribe("jim@example.com", `203.0.113.${i}`));
      answers.push({ status: res.status, body: await res.json() });
    }
    expect(sendEmail).toHaveBeenCalledTimes(3);
    expect(subscribeRpc).toHaveBeenCalledTimes(3);
    expect(answers[3]).toEqual(answers[0]);
    expect(answers[3]).toEqual({ status: 200, body: { ok: true, status: "pending" } });
  });

  it("sends no email on the 6th request from one visitor within an hour", async () => {
    for (let i = 0; i < 6; i++) {
      const res = await POST(subscribe(`person${i}@example.com`, "203.0.113.9"));
      expect(await res.json()).toEqual({ ok: true, status: "pending" });
    }
    expect(sendEmail).toHaveBeenCalledTimes(5);
  });

  it("still rejects an invalid address before counting it", async () => {
    const res = await POST(subscribe("not-an-email", "203.0.113.9"));
    expect(res.status).toBe(400);
    expect(adminRpc).not.toHaveBeenCalled();
  });
});
