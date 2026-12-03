import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { execFileSync } from "node:child_process";

/**
 * Rebuild Wave 1 task 16 (R15). Content security policy.
 *
 * What the site actually loads (checked before writing this): its own scripts
 * and styles, next/font files served from the same origin, event and venue
 * photos from many https hosts, the Supabase API from the browser (sign-in,
 * two-step codes, saves) and a same-origin iframe for the edition preview.
 * Nothing else. 'unsafe-inline' stays on scripts because Next writes small
 * inline bootstrap scripts and this app does not use nonces; 'unsafe-eval' is
 * only for the dev server. frame-ancestors is 'self', not 'none', because the
 * cockpit frames its own edition preview.
 */
function supabaseOrigins(): string[] {
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
    if (host) return [`https://${host}`, `wss://${host}`];
  } catch {
    // fall through to the wildcard
  }
  return ["https://*.supabase.co", "wss://*.supabase.co"];
}

const isDev = process.env.NODE_ENV !== "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigins().join(" ")}${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self)",
  },
];

const nextConfig: NextConfig = {
  // Rebuild Wave 3, task 8. The day generator is retired; a day is built from
  // what you saved. Old links and bookmarks to /plan land on Saved, with a
  // permanent redirect so search engines drop the old page too.
  async redirects() {
    return [{ source: "/plan", destination: "/saved", permanent: true }];
  },
  async headers() {
    const rules = [{ source: "/:path*", headers: securityHeaders }];
    // Dev only: Turbopack chunk URLs are stable and the dev server returns a
    // stale ETag, so browsers revalidate, get 304s, and keep old CSS/JS. Tell
    // the browser never to store dev static assets so it always refetches.
    if (isDev) {
      rules.push({
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      });
    }
    return rules;
  },
};

/**
 * R1 W8.4 (D9, DSC-002). The dash policy is a BUILD failure, not a lint note.
 *
 * scripts/check-emdash.mjs already existed, but only `npm run lint` ran it, and
 * nothing runs lint before a deploy. Hooking it to the production-build phase
 * here means `next build` itself fails on a U+2014 or U+2013 in app, components,
 * lib, ingest or scripts, however the build is started (locally, `npm run
 * build`, or Vercel's default `next build`). The env flag stops the check from
 * re-running in the build's worker processes, which load this file too.
 */
export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD && !process.env.SBD_DASH_CHECKED) {
    execFileSync(process.execPath, ["scripts/check-emdash.mjs"], { stdio: "inherit" });
    process.env.SBD_DASH_CHECKED = "1";
  }
  return nextConfig;
}
