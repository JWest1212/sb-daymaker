import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { decideAdmin, parseAdminEmails, verifiedFactorCount } from "./lib/adminAccess";

// This Next version uses the `proxy` file convention (formerly `middleware`).
// Two responsibilities, kept separate so listing requests never pay for the
// cockpit auth client:
//   1. Elevation v1 · Gate 2 · G2.2, 308 legacy /thing/<uuid> and /discover/<uuid>
//      paths (and Gate 0 merged-dupe paths) to their canonical slug URL.
//   2. Guard /cockpit/* behind a Supabase auth session.
//   3. Rebuild Wave 1 task 5 (R05): guard /admin/* with the admin rule in
//      lib/adminAccess.ts. A signed-in account that is not in ADMIN_EMAILS gets
//      a real 401; an admin who enrolled a second factor but has not entered
//      its code this session is sent to /admin/mfa.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** For a legacy UUID-shaped /thing or /discover path, look up url_redirects and
 *  return a 308 to the slug. null when there's nothing to redirect (the common
 *  slug case never even hits the DB). Direct PostgREST fetch, no supabase-js. */
async function redirectLegacyPath(req: NextRequest): Promise<NextResponse | null> {
  const { pathname } = req.nextUrl;
  const seg = pathname.split("/")[2] ?? "";
  if (!UUID_RE.test(seg)) return null;

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !key) return null;

  try {
    const url =
      `${base.replace(/\/+$/, "")}/rest/v1/url_redirects` +
      `?from_path=eq.${encodeURIComponent(pathname)}&select=to_path&limit=1`;
    const res = await fetch(url, { headers: { apikey: key, authorization: `Bearer ${key}` } });
    if (res.ok) {
      const rows = (await res.json()) as { to_path: string }[];
      const to = rows[0]?.to_path;
      // R1 W6.7 (DET-007). 308, not 301, so this agrees with the page-level
      // permanentRedirect that now catches every UUID with a slug. Two paths to
      // the same destination should not answer with two different statuses.
      if (to && to !== pathname) return NextResponse.redirect(new URL(to, req.url), 308);
    }
  } catch {
    // Never let a redirect-lookup failure break the page; fall through to render.
  }
  return null;
}

/** A Supabase auth client bound to this request's cookies, writing any
 *  refreshed session cookies onto `res`. */
function authClient(req: NextRequest, res: NextResponse) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );
}

/** Cockpit pages that must stay reachable before the admin check passes. */
const ADMIN_OPEN_PATHS = new Set(["/admin/login", "/admin/signout"]);

const FORBIDDEN_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta name="robots" content="noindex"><title>Not allowed</title></head>' +
  '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">' +
  "<main><h1>Not allowed</h1><p>This account cannot use the SB Daymaker cockpit.</p>" +
  '<form method="post" action="/admin/signout"><button type="submit" style="min-height:44px;padding:0 1rem">Sign out</button></form>' +
  "</main></body></html>";

async function guardAdmin(req: NextRequest): Promise<NextResponse> {
  const path = req.nextUrl.pathname;
  const res = NextResponse.next({ request: req });
  if (ADMIN_OPEN_PATHS.has(path)) return res;

  const supabase = authClient(req, res);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/admin/login", req.url));

  // getUser() validated this access token with the auth server; the level is
  // read from that same token.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const decision = decideAdmin({
    signedIn: true,
    email: user.email,
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
    verifiedFactorCount: verifiedFactorCount(user),
    currentLevel: aal?.currentLevel ?? null,
  });

  if (decision === "forbidden") {
    return new NextResponse(FORBIDDEN_HTML, {
      status: 401,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (decision === "needs_mfa" && path !== "/admin/mfa") {
    return NextResponse.redirect(new URL("/admin/mfa", req.url));
  }
  return res;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // (1) Legacy UUID -> slug 301 for listing + guide paths.
  if (path.startsWith("/thing/") || path.startsWith("/discover/")) {
    return (await redirectLegacyPath(req)) ?? NextResponse.next();
  }

  // (3) The cockpit itself.
  if (path === "/admin" || path.startsWith("/admin/")) {
    return guardAdmin(req);
  }

  // (2) Legacy /cockpit URLs (they only redirect into /admin).
  if (path.startsWith("/cockpit")) {
    const res = NextResponse.next({ request: req });
    const supabase = authClient(req, res);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (path !== "/cockpit/login" && !user) {
      return NextResponse.redirect(new URL("/admin/login", req.url));
    }
    if (path === "/cockpit/login" && user) {
      return NextResponse.redirect(new URL("/cockpit", req.url));
    }
    return res;
  }

  return NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*", "/cockpit/:path*", "/thing/:path*", "/discover/:path*"] };
