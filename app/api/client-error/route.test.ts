import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/errorLog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/errorLog")>()),
  logError: vi.fn(async () => "logged"),
}));

import { logError } from "@/lib/errorLog";
import { POST } from "./route";

const SITE = "https://www.sbdaymaker.com";

function post(body: string, headers: Record<string, string> = { origin: SITE }) {
  return new NextRequest(`${SITE}/api/client-error`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

beforeEach(() => {
  vi.mocked(logError).mockClear();
});

describe("POST /api/client-error", () => {
  it("logs a same-origin report as a client error and answers 204", async () => {
    const res = await POST(post(JSON.stringify({ message: "boom", path: "/saved?x=1", digest: "42", stack: "s" })));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(logError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logError).mock.calls[0][0]).toEqual({
      kind: "client",
      message: "boom",
      path: "/saved?x=1",
      digest: "42",
      stack: "s",
    });
  });

  it("ignores cross-site requests", async () => {
    const res = await POST(post(JSON.stringify({ message: "boom" }), { origin: "https://evil.example" }));
    expect(res.status).toBe(204);
    const res2 = await POST(post(JSON.stringify({ message: "boom" }), { origin: SITE, "sec-fetch-site": "cross-site" }));
    expect(res2.status).toBe(204);
    expect(logError).not.toHaveBeenCalled();
  });

  it("drops bodies over 4 KB without logging", async () => {
    const res = await POST(post(JSON.stringify({ message: "x".repeat(5000) })));
    expect(res.status).toBe(204);
    expect(logError).not.toHaveBeenCalled();
  });

  it("ignores bad JSON and reports with no message", async () => {
    expect((await POST(post("{not json"))).status).toBe(204);
    expect((await POST(post(JSON.stringify({ path: "/x" })))).status).toBe(204);
    expect((await POST(post(""))).status).toBe(204);
    expect(logError).not.toHaveBeenCalled();
  });
});
