import type { NextRequest } from "next/server";
import { timerRoute } from "@/lib/cron/startRun";

export const dynamic = "force-dynamic";

// Rebuild Wave 4, task R1. Vercel cron, Wednesday 19:43 UTC: starts the
// Thursday edition draft on GitHub Actions (lib/cron/startRun.ts).
export async function GET(req: NextRequest) {
  return timerRoute(req, "edition");
}
