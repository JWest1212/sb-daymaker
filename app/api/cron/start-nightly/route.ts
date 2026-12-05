import type { NextRequest } from "next/server";
import { timerRoute } from "@/lib/cron/startRun";

export const dynamic = "force-dynamic";

// Rebuild Wave 4, task R1. Vercel cron, daily 07:17 UTC: starts the nightly
// intake on GitHub Actions (lib/cron/startRun.ts).
export async function GET(req: NextRequest) {
  return timerRoute(req, "nightly");
}
