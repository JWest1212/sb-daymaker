import { describe, expect, it } from "vitest";
import { decideAdmin, isAllowed, parseAdminEmails, verifiedFactorCount } from "./adminAccess";

const admins = parseAdminEmails(" Jim@Example.com, other@example.com ");

describe("parseAdminEmails", () => {
  it("lowercases, trims and drops junk", () => {
    expect(admins).toEqual(["jim@example.com", "other@example.com"]);
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails("")).toEqual([]);
  });
});

describe("decideAdmin", () => {
  const base = { signedIn: true, adminEmails: admins, verifiedFactorCount: 0, currentLevel: "aal1" };

  it("refuses a signed-in user who is not in ADMIN_EMAILS", () => {
    expect(decideAdmin({ ...base, email: "second@example.com" })).toBe("forbidden");
    expect(isAllowed("forbidden")).toBe(false);
  });

  it("refuses everyone when ADMIN_EMAILS is empty", () => {
    expect(decideAdmin({ ...base, email: "jim@example.com", adminEmails: [] })).toBe("forbidden");
  });

  it("matches the admin email case-insensitively", () => {
    expect(decideAdmin({ ...base, email: "JIM@example.COM" })).toBe("ok_grace");
  });

  it("lets the admin in without a factor until one is enrolled", () => {
    expect(decideAdmin({ ...base, email: "jim@example.com" })).toBe("ok_grace");
    expect(isAllowed("ok_grace")).toBe(true);
  });

  it("requires the second factor once one is enrolled", () => {
    expect(decideAdmin({ ...base, email: "jim@example.com", verifiedFactorCount: 1, currentLevel: "aal1" })).toBe("needs_mfa");
    expect(isAllowed("needs_mfa")).toBe(false);
    expect(decideAdmin({ ...base, email: "jim@example.com", verifiedFactorCount: 1, currentLevel: "aal2" })).toBe("ok");
  });

  it("a second account with its own factor is still forbidden", () => {
    expect(decideAdmin({ ...base, email: "second@example.com", verifiedFactorCount: 1, currentLevel: "aal2" })).toBe("forbidden");
  });

  it("anonymous stays anonymous", () => {
    expect(decideAdmin({ ...base, signedIn: false, email: null })).toBe("anonymous");
  });
});

describe("verifiedFactorCount", () => {
  it("counts only verified factors", () => {
    expect(verifiedFactorCount({ factors: [{ status: "unverified" }, { status: "verified" }] })).toBe(1);
    expect(verifiedFactorCount(null)).toBe(0);
  });
});
