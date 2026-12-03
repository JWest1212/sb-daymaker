import { NextResponse } from "next/server";
import { monthItems } from "@/lib/home/homeData";

// Rebuild Wave 3, task 5 (T6). This month's list, fetched only when someone
// opens the tab. Built from the cached catalog and kept like the home page:
// at most five minutes old, and dropped after each nightly run.
export const revalidate = 300;

export async function GET() {
  const items = await monthItems(Date.now());
  return NextResponse.json(
    { items },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
}
