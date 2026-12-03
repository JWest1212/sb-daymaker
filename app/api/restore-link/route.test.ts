import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@/lib/shares", () => ({
  createSaveRestore: vi.fn(async () => "0123456789abcdef0123456789abcdef"),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => true) }));

import { createSaveRestore } from "@/lib/shares";
import { sendEmail } from "@/lib/email";
import { POST } from "./route";

function restore(email: string, ip: string) {
  return new NextRequest("https://www.sbdaymaker.com/api/restore-link", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email, saves: { "thing-1": "want" } }),
  });
}

beforeEach(() => {
  counts.clear();
  vi.mocked(createSaveRestore).mockClear();
  vi.mocked(sendEmail).mockClear();
  vi.stubEnv("RESEND_API_KEY", "re_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/restore-link rate limit (T5)", () => {
  it("on the 4th request for one address in an hour: nothing stored, no email, same answer shape", async () => {
    const answers = [];
    for (let i = 0; i < 4; i++) {
      const res = await POST(restore("jim@example.com", `203.0.113.${i}`));
      answers.push({ status: res.status, body: await res.json() });
    }
    expect(createSaveRestore).toHaveBeenCalledTimes(3);
    expect(sendEmail).toHaveBeenCalledTimes(3);

    const ok = answers[0];
    const limited = answers[3];
    expect(ok).toEqual({ status: 200, body: { ok: true, sent: true } });
    expect(limited).toEqual(ok);
  });
});

describe("POST /api/restore-link never hands back a link it emailed (Wave 2, task A)", () => {
  it("when the email is sent, the answer carries no token, so the link only reaches the inbox", async () => {
    const res = await POST(restore("someone-else@example.com", "203.0.113.50"));
    const body = await res.json();
    expect(body).toEqual({ ok: true, sent: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendEmail).mock.calls[0][0].to).toBe("someone-else@example.com");
  });

  it("when no email can be sent, the token comes back as the copy-the-link fallback", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce(false);
    const res = await POST(restore("jim@example.com", "203.0.113.51"));
    expect(await res.json()).toEqual({ ok: true, sent: false, token: "0123456789abcdef0123456789abcdef" });
  });

  it("over the limit with email off, the answer still looks like a real fallback", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.mocked(sendEmail).mockResolvedValue(false);
    const answers = [];
    for (let i = 0; i < 4; i++) {
      const res = await POST(restore("jim@example.com", `198.51.100.${i}`));
      answers.push(await res.json());
    }
    vi.mocked(sendEmail).mockResolvedValue(true);
    expect(Object.keys(answers[3]).sort()).toEqual(Object.keys(answers[0]).sort());
    expect(answers[3].sent).toBe(false);
    expect(answers[3].token).toMatch(/^[0-9a-f]{32}$/);
  });
});
