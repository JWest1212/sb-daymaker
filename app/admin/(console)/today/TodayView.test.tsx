import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayView } from "./TodayView";
import type { TodayData } from "@/lib/todayServer";

// Rebuild Wave 1 acceptance check: "The cockpit home shows a dated last run and
// is red when the last run is older than 36 hours."

function data(lastRunAt: string, stale: boolean): TodayData {
  return {
    generatedAt: "2026-12-02T16:00:00Z",
    nightSummary: "The queue has 0 things waiting. Sources: 19 active, 0 paused, 2 silent.",
    attention: [],
    rows: [],
    lastRunAt,
    intake: { level: stale ? "red" : "green", stale, counts: { active: 19, paused: 0, retired: 7, silent: 2 }, silent: [] },
    recentlyRejectedCount: 0,
    unhealthy: false,
  } as TodayData;
}

describe("TodayView intake health", () => {
  it("shows the full date and time of the last successful run", () => {
    const html = renderToStaticMarkup(<TodayView data={data("2026-12-02T07:41:00Z", false)} />);
    // 07:41 UTC on Dec 2 is 11:41 PM on Dec 1 in Santa Barbara. Intl may put a
    // narrow no-break space before PM, which \s matches.
    expect(html).toMatch(/Last successful run: Tue, Dec 1, 2026, 11:41\sPM PST/);
    expect(html).not.toContain("The nightly intake is down");
    expect(html).not.toContain("is-stale");
  });

  it("turns red with an alert band when the last success is older than 36 hours", () => {
    const html = renderToStaticMarkup(<TodayView data={data("2026-11-30T07:00:00Z", true)} />);
    expect(html).toContain("The nightly intake is down");
    expect(html).toContain('class="attention is-error"');
    expect(html).toContain("is-stale");
    expect(html).toContain("Nov 29, 2026");
  });
});
