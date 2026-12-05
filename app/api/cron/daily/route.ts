import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { sendEmail } from "@/lib/email";
import { renderTransactionalEmail } from "@/lib/email/transactional";
import { pacificDate } from "@/lib/alerts";
import { SITE_URL } from "@/lib/seo/site";
import { alertSubscriberRollup } from "@/lib/desk/subscriberAlert";

export const dynamic = "force-dynamic";

// Rebuild Wave 1 task 11 (N03, N07). Daily housekeeping, 16:00 UTC.
//   · Any edition draft whose date has passed is marked skipped, so nothing
//     stale can ever be approved and sent late.
//   · A subscriber pending more than 7 days gets ONE reminder (reminded_at).
//   · A subscriber still pending at 14 days is marked expired; the confirm
//     link stops working, and signing up again starts fresh.
//   · Rebuild Wave 7 (C2): a day with five or more new subscribers arrives as
//     one alert line the next morning (the first four were sent one by one).
// Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` automatically.

const DAY_MS = 86_400_000;
const REMIND_AFTER_DAYS = 7;
const EXPIRE_AFTER_DAYS = 14;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ ok: false, error: "database not configured" }, { status: 500 });

  const now = Date.now();
  const report: Record<string, unknown> = {};
  const problems: string[] = [];

  // 1. Expire past edition drafts.
  const today = pacificDate(new Date(now));
  const drafts = await sb
    .from("editions")
    .update({ status: "skipped", skip_reason: "Expired: the edition date passed before it was sent." })
    .eq("status", "draft")
    .lt("edition_date", today)
    .select("edition_date");
  if (drafts.error) problems.push(`drafts: ${drafts.error.message}`);
  report.draftsExpired = (drafts.data ?? []).map((d) => d.edition_date);

  // 2. Expire signups still pending at 14 days.
  const expireCutoff = new Date(now - EXPIRE_AFTER_DAYS * DAY_MS).toISOString();
  const expired = await sb
    .from("subscribers")
    .update({ status: "expired" })
    .eq("status", "pending")
    .lt("consented_at", expireCutoff)
    .select("id");
  if (expired.error) problems.push(`expire: ${expired.error.message}`);
  report.subscribersExpired = expired.data?.length ?? 0;

  // 3. One reminder to signups pending more than 7 days (and under 14).
  const remindCutoff = new Date(now - REMIND_AFTER_DAYS * DAY_MS).toISOString();
  const pending = await sb
    .from("subscribers")
    .select("id, email, confirm_token, unsubscribe_token")
    .eq("status", "pending")
    .is("reminded_at", null)
    .lt("consented_at", remindCutoff)
    .gte("consented_at", expireCutoff)
    .limit(50);
  if (pending.error) problems.push(`remind: ${pending.error.message}`);
  let reminded = 0;
  for (const s of pending.data ?? []) {
    const mail = renderTransactionalEmail({
      preheader: "One tap left to finish signing up.",
      heading: "Still want Santa Barbara in your inbox?",
      paragraphs: [
        "A week ago you asked to subscribe to SB Daymaker, but the confirmation is still waiting. One tap and you're in.",
        "This is the only reminder. If you don't confirm in the next week, the request simply lapses.",
      ],
      button: { label: "Confirm my subscription", url: `${SITE_URL}/confirm?token=${s.confirm_token}` },
      footNote: "Didn't sign up? Ignore this email, or {unsubscribe}.",
      unsubscribeUrl: `${SITE_URL}/unsubscribe?token=${s.unsubscribe_token}`,
      cadence: true,
    });
    const ok = await sendEmail({
      to: s.email as string,
      subject: "Confirm your SB Daymaker subscription",
      html: mail.html,
      text: mail.text,
    });
    if (!ok) { problems.push("remind: an email failed to send"); continue; }
    const { error } = await sb.from("subscribers").update({ reminded_at: new Date().toISOString() }).eq("id", s.id);
    if (error) problems.push(`remind mark: ${error.message}`);
    else reminded++;
  }
  report.remindersSent = reminded;

  // 4. Yesterday's new subscribers in one line, when there were five or more.
  try {
    report.subscriberRollup = await alertSubscriberRollup(sb, now);
  } catch (e) {
    problems.push(`subscriber rollup: ${(e as Error).message}`);
  }

  return NextResponse.json({ ok: problems.length === 0, ...report, problems }, { status: problems.length ? 500 : 200 });
}
