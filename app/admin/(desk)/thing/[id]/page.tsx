import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { EDITOR_SELECT, type EditorRow } from "@/lib/desk/thingOps";
import { artFor, artSubjects, subjectOfVariant, lightingFor } from "@/lib/art/pick";
import { areaForThing } from "@/lib/areas";
import { sbDay } from "@/lib/explore";
import { dayLabel } from "@/lib/desk/rules";
import { cleanText } from "@/lib/text/stripEmDash";
import type { ActivityKey } from "@/lib/activities";
import { ThingEditor, type EditorProps } from "../../ui/ThingEditor";

// Rebuild Wave 7 (C6, task 3). The editor for one event or place: hide it,
// fix its title, time or venue, choose its picture, pin it as its day's lead.
// Each change saves on its own with an Undo for 10 seconds.

export const metadata: Metadata = { title: "Edit · Cockpit · SB Daymaker", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function wall(iso: string | null): { date: string; time: string } | null {
  if (!iso) return null;
  const p = Object.fromEntries(PARTS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sb = getAdminSupabase();
  if (!sb) notFound();
  const { data } = await sb.from("things").select(EDITOR_SELECT).eq("id", id).maybeSingle();
  const row = data as EditorRow | null;
  if (!row) notFound();

  const isEvent = Number(row.happening_tier) === 1;
  const day = row.starts_at ? sbDay(Date.parse(row.starts_at)) : null;
  const { data: pin } = day ? await sb.from("hero_pins").select("thing_id").eq("pin_date", day).maybeSingle() : { data: null };
  let otherPin: string | null = null;
  if (pin?.thing_id && pin.thing_id !== id) {
    const { data: o } = await sb.from("things").select("title").eq("id", pin.thing_id).maybeSingle();
    otherPin = cleanText((o?.title as string) ?? null);
  }

  const artInput = {
    id: row.id,
    title: row.title,
    type: row.type,
    happening_category: row.happening_category,
    activities: (row.activities ?? []) as ActivityKey[],
    area: areaForThing({ neighborhood: row.neighborhood, nearby_zone: row.nearby_zone as never }),
    starts_at: row.starts_at,
    all_day: row.all_day,
    blurb: row.blurb,
  };
  const lighting = lightingFor(row.starts_at, row.all_day);
  const start = wall(row.starts_at);
  const end = wall(row.ends_at);
  // eslint-disable-next-line react-hooks/purity -- a dynamic server page; the clock says whether the day has passed
  const today = sbDay(Date.now());

  const props: EditorProps = {
    id: row.id,
    title: cleanText(row.title) ?? "",
    publicHref: `/thing/${row.slug ?? row.id}`,
    kind: isEvent ? "event" : Number(row.happening_tier) === 2 ? "weekly" : "place",
    live: row.status === "published",
    hidden: !!row.hidden_at,
    statusWord: row.hidden_at ? "Hidden from the site" : row.status === "published" ? "Live on the site" : row.status === "archived" ? "Archived (already happened)" : row.status === "draft" ? "Held by the nightly checks" : "Waiting for tonight's checks",
    time: isEvent
      ? {
          date: start?.date ?? today,
          start: row.all_day ? "" : start?.time ?? "",
          end: row.all_day ? "" : end?.time ?? "",
          allDay: !!row.all_day,
        }
      : null,
    venueName: cleanText(row.venue_name) ?? null,
    art: {
      chosen: subjectOfVariant(row.art_variant) ? row.art_variant : null,
      autoPic: artFor(artInput),
      lighting,
      subjects: artSubjects(),
    },
    pin: isEvent && day
      ? { dayLabel: dayLabel(day), pinned: pin?.thing_id === id, other: otherPin, canPin: row.status === "published" && day >= today }
      : null,
  };

  return (
    <>
      <Link className="desk-back" href="/admin">Back to the cockpit</Link>
      <ThingEditor {...props} />
    </>
  );
}
