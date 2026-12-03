import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSaveRestore } from "@/lib/shares";
import { sendEmail } from "@/lib/email";
import { renderTransactionalEmail } from "@/lib/email/transactional";
import { allowEmailSend } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

// Save-restore snapshot + magic-link email. Uses the anon client's SECURITY
// DEFINER RPC (an end-user action, never the service-role key). Like
// /api/subscribe, this public route can be made to email an arbitrary address;
// the content is fixed and non-sensitive, and since Rebuild Wave 1 (task 13, T5)
// it sends at most 3 emails per address and 5 per visitor each hour.
//
// Rebuild Wave 2, task A. Every request stores a NEW snapshot under a new
// token (create_save_restore never updates an earlier one), so typing someone
// else's address can neither overwrite their saved list nor reveal their link.
// The link goes to the inbox only. The answer carries the token only when no
// email could be sent (email not set up), as the copy-the-link fallback, and
// that token restores just the list this visitor sent.

type SaveState = "want" | "been";

function isValidSaves(v: unknown): v is Record<string, SaveState> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  if (entries.length > 500) return false; // bound payload abuse
  return entries.every(([, val]) => val === "want" || val === "been");
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 });
  }

  const { email, saves } = (body ?? {}) as { email?: unknown; saves?: unknown };
  if (typeof email !== "string" || !email.includes("@")) {
    return NextResponse.json({ ok: false, error: "invalid email" }, { status: 400 });
  }
  if (!isValidSaves(saves)) {
    return NextResponse.json({ ok: false, error: "invalid saves" }, { status: 400 });
  }

  // T5. Checked before the snapshot is written and before any send. Over the
  // limit nothing is stored or sent, and the answer has the same shape as a
  // success: the `sent` a real send would most likely report and, only when
  // that is false, a token in the real format (one that restores nothing), so
  // the limit is not revealed.
  if (!(await allowEmailSend({ email, headers: req.headers }))) {
    const sent = Boolean(process.env.RESEND_API_KEY);
    return NextResponse.json(sent ? { ok: true, sent } : { ok: true, sent, token: randomUUID().replace(/-/g, "") });
  }

  const token = await createSaveRestore(email, saves);
  if (!token) {
    return NextResponse.json({ ok: false, error: "restore failed" }, { status: 500 });
  }

  const origin = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;
  const link = `${origin}/r/${token}`;

  // R1 W7.7 (EML-001). The digest's template, shared with the confirm email.
  const mail = renderTransactionalEmail({
    preheader: "Your saves, safe and sound.",
    heading: "Your saved list",
    paragraphs: ["Open this link on any device to bring your saves back."],
    button: { label: "Restore my saved list", url: link },
    footNote: "Didn't ask for this? Ignore this email; the link only restores a list, it never removes one.",
  });
  const sent = await sendEmail({
    to: email,
    subject: "Your SB Daymaker saved list",
    html: mail.html,
    text: mail.text,
  });

  // Never log the email or the token. When the email went out, the link stays
  // in the inbox; the token comes back only as the no-email fallback.
  return NextResponse.json(sent ? { ok: true, sent } : { ok: true, sent, token });
}
