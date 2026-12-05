import type { Metadata } from "next";
import { after } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { PublicFrame } from "@/components/public/PublicFrame";
import { CADENCE_LINE, NEWSLETTER } from "@/lib/strings";
import { sendWelcomeEdition } from "@/lib/edition/deliver";
import { siteUrlFromEnv } from "@/lib/edition/build";
import { nextEditionDate } from "@/lib/edition/window";
import { editionDateLabel } from "@/lib/edition/render";
import { alertNewSubscriber } from "@/lib/desk/subscriberAlert";

export const metadata: Metadata = {
  title: "Confirm subscription · SB Daymaker",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rebuild Wave 5, task 10 (E10). Once confirmed, the subscriber gets the
 *  current edition straight away if one went out in the last six days (sent
 *  here, before the page answers, so it arrives within the minute). Otherwise
 *  the page says when the next one arrives. A second tap never sends twice. */
async function welcome(token: string): Promise<"sent" | "already" | null> {
  const admin = getAdminSupabase();
  if (!admin) return null;
  const { data: sub } = await admin
    .from("subscribers")
    .select("id, status")
    .eq("confirm_token", token)
    .maybeSingle();
  if (!sub || sub.status !== "confirmed") return null;
  try {
    const res = await sendWelcomeEdition(admin, sub.id as string, siteUrlFromEnv());
    return res.outcome === "sent" || res.outcome === "already" ? res.outcome : null;
  } catch {
    return null;
  }
}

export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  let ok = false;
  let sent: "sent" | "already" | null = null;
  if (token && UUID_RE.test(token)) {
    const sb = getSupabase();
    if (sb) {
      const { data } = await sb.rpc("confirm_subscription", { p_token: token });
      ok = Boolean(data);
    }
    if (ok) {
      sent = await welcome(token);
      // Rebuild Wave 7 (C2): tell Jim, after the page has answered.
      after(async () => {
        const admin = getAdminSupabase();
        if (!admin) return;
        try {
          await alertNewSubscriber(admin);
        } catch (e) {
          console.error("[confirm] subscriber alert failed", (e as Error).message);
        }
      });
    }
  }
  // eslint-disable-next-line react-hooks/purity -- a dynamic server page; the clock says when the next edition is due
  const next = editionDateLabel(nextEditionDate(Date.now()));

  return (
    // R1 W7.8 (A11Y-005): the shared frame, so this page has the same landmarks
    // as every other. The cadence line is the one string (W8, EML-002).
    <PublicFrame explainer="SB Daymaker, what's worth doing in Santa Barbara.">
        <p className="sbd-public__eyebrow">{NEWSLETTER} · {CADENCE_LINE}</p>
        <h1 className="sbd-public__title">
          {ok ? "You're in." : "Link not valid"}
        </h1>
        <p className="sbd-public__desc">
          {!ok
            ? "This confirmation link is invalid or has expired. Try signing up again."
            : sent === "sent"
              ? "Your subscription is confirmed. This weekend's edition is on its way to your inbox now."
              : sent === "already"
                ? "Your subscription is confirmed. This weekend's edition is already in your inbox."
                : `Your subscription is confirmed. Your first edition arrives ${next}, at 7 AM.`}
        </p>
    </PublicFrame>
  );
}
