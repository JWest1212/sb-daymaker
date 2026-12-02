// lib/adminAccess.ts
//
// Rebuild Wave 1 task 5 (R05). Who may use the cockpit, decided in one place.
// Pure (no Next, no network) so the proxy, the layout, the API routes and the
// tests all apply the same rule.
//
// The rule:
//   1. The signed-in email must be listed in ADMIN_EMAILS (comma separated,
//      case-insensitive). Unset or empty ADMIN_EMAILS admits nobody.
//   2. If the user has a verified second factor, the session must have used it
//      (assurance level aal2). Otherwise they are sent to the code screen.
//   3. Grace, so Jim cannot be locked out: an admin with NO verified factor yet
//      is let in at aal1, and the cockpit asks him to enroll. Once he enrolls,
//      rule 2 applies to every later sign-in.

export type AdminDecision =
  | "anonymous"   // not signed in
  | "forbidden"   // signed in, not an admin: 401
  | "needs_mfa"   // admin with a factor, session not yet verified with it
  | "ok"          // admin, verified with the second factor
  | "ok_grace";   // admin with no factor enrolled yet (let in, asked to enroll)

/** ADMIN_EMAILS parsed into lowercase addresses. */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(/[,\s;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes("@"));
}

export function decideAdmin(input: {
  signedIn: boolean;
  email: string | null | undefined;
  adminEmails: string[];
  verifiedFactorCount: number;
  currentLevel: string | null | undefined;
}): AdminDecision {
  if (!input.signedIn) return "anonymous";
  const email = (input.email ?? "").trim().toLowerCase();
  if (!email || !input.adminEmails.includes(email)) return "forbidden";
  if (input.verifiedFactorCount > 0) return input.currentLevel === "aal2" ? "ok" : "needs_mfa";
  return "ok_grace";
}

export function isAllowed(d: AdminDecision): boolean {
  return d === "ok" || d === "ok_grace";
}

/** The fields of a Supabase user this rule reads. */
export interface UserLike {
  email?: string | null;
  factors?: { status?: string | null; factor_type?: string | null }[] | null;
}

export function verifiedFactorCount(user: UserLike | null | undefined): number {
  return (user?.factors ?? []).filter((f) => f.status === "verified").length;
}
