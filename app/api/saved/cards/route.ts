import { NextResponse } from "next/server";
import { getThingsByIds, ThingsUnreachableError } from "@/lib/things";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { toSavedRow } from "@/lib/saved/rows";

// Rebuild Wave 3, task 8 (X7, P1). Saved and My day send the ids saved on the
// device and get back the same cards the home page shows. The ids are looked
// up directly, never filtered through the browse pool (R1 W1.1), and an id the
// database does not return is reported as missing, never dropped.
//
// 200 { rows, missing }  every id was asked about
// 503                    the database did not answer: the page keeps the ids
//                        pending and says so (R1 W7.4), it never reads them as gone
const MAX_IDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const ids = [...new Set((new URL(req.url).searchParams.get("ids") ?? "").split(",").filter((s) => UUID.test(s)))].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ rows: [], missing: [] });
  try {
    const [byId, index] = await Promise.all([getThingsByIds(ids, { timeoutMs: 10_000 }), getVenueIndex()]);
    const now = Date.now();
    const rows = ids.filter((id) => byId.has(id)).map((id) => toSavedRow(byId.get(id)!, index, now));
    const missing = ids.filter((id) => !byId.has(id));
    return NextResponse.json(
      { rows, missing },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
  } catch (err) {
    if (err instanceof ThingsUnreachableError || (err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError") {
      return NextResponse.json({ error: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    throw err;
  }
}
