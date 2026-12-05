// Rebuild Wave 7. One way for the cockpit screens to send a change and read
// the answer, so every button reports success and failure the same way.

export interface DeskAnswer {
  ok: boolean;
  error?: string;
  message?: string;
  auditId?: string | null;
}

export async function deskPost(url: string, body: unknown): Promise<DeskAnswer> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as DeskAnswer | null;
    if (!data) return { ok: false, error: `The server answered ${res.status}.` };
    return data;
  } catch {
    return { ok: false, error: "No connection. Nothing was changed." };
  }
}
