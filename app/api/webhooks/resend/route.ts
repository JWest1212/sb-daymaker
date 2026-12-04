// Resend webhook receiver (spec §7.5). Handles bounces/complaints (suppress
// the address) and open/click tracking (bump the edition's counters for the
// cockpit archive). Rebuild Wave 5, task 12 (E11, N05): every edition email is
// tagged with its edition id; an open or a click also records the reader (a
// one-way hash, never the address) so "opened" and "clicked" count people, and
// a click records its link for the most-clicked event in the Monday note. Signature-verified via svix, Resend signs webhooks the
// same way (see https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests);
// the raw request body must be used as-is, never re-parsed and re-stringified,
// or the signature check fails.

import { NextResponse, type NextRequest } from "next/server";
import { Webhook } from "svix";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { readerHash } from "@/lib/edition/deliver";

export const dynamic = "force-dynamic";

interface ResendWebhookEvent {
  type: string;
  data: {
    email_id?: string;
    to?: string[];
    tags?: Record<string, string> | { name: string; value: string }[];
    click?: { link?: string };
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 500 });

  const payload = await req.text();
  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json({ error: "missing signature headers" }, { status: 400 });
  }

  let event: ResendWebhookEvent;
  try {
    const wh = new Webhook(secret);
    event = wh.verify(payload, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as ResendWebhookEvent;
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ error: "not configured" }, { status: 500 });

  const email = event.data.to?.[0];
  const tags = event.data.tags;
  const rawId = Array.isArray(tags) ? tags.find((t) => t.name === "edition_id")?.value : tags?.edition_id;
  const editionId = rawId && UUID_RE.test(rawId) ? rawId : undefined;
  const reader = email ? readerHash(email) : null;

  switch (event.type) {
    case "email.bounced":
      if (email) await sb.from("subscribers").update({ status: "bounced" }).eq("email", email);
      break;
    case "email.complained":
      if (email) await sb.from("subscribers").update({ status: "complained" }).eq("email", email);
      break;
    case "email.opened":
      if (editionId) {
        await sb.rpc("increment_edition_open", { p_edition_id: editionId });
        if (reader) {
          await sb.from("edition_reader_events").upsert(
            { edition_id: editionId, reader, kind: "opened" },
            { onConflict: "edition_id,reader,kind", ignoreDuplicates: true },
          );
        }
      }
      break;
    case "email.clicked":
      if (editionId) {
        await sb.rpc("increment_edition_click", { p_edition_id: editionId });
        if (reader) {
          await sb.from("edition_reader_events").upsert(
            { edition_id: editionId, reader, kind: "clicked" },
            { onConflict: "edition_id,reader,kind", ignoreDuplicates: true },
          );
        }
        const link = event.data.click?.link;
        if (link) await sb.rpc("increment_edition_link_click", { p_edition_id: editionId, p_link: link });
      }
      break;
    default:
      break; // delivered/sent/scheduled/etc., nothing to record for V1
  }

  return NextResponse.json({ ok: true });
}
