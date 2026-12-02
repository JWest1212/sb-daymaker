import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { proposeNewVenues, MIN_ADDRESS_CLUSTER, type ProposalInput } from "./venuesServer";

const row = (over: Partial<ProposalInput> & { id: string }): ProposalInput => ({
  title: "Untitled", address: null, type: "event", happening_tier: 1, ...over,
});

describe("proposeNewVenues (Rebuild Wave 1, N13)", () => {
  it("never proposes a lone event as a venue", () => {
    const out = proposeNewVenues([
      row({ id: "e1", title: "Jazz Night", address: "SOhO Restaurant & Music Club, 1221 State St, Santa Barbara, CA" }),
      row({ id: "e2", title: "Library on the Go", address: null }),
    ]);
    expect(out.get("e1")).toBeNull();
    expect(out.get("e2")).toBeNull();
  });

  it("proposes a place under its own name", () => {
    const out = proposeNewVenues([
      row({ id: "p1", title: "Arroyo Burro Beach", type: "place", happening_tier: 3, address: "2981 Cliff Dr" }),
    ]);
    expect(out.get("p1")).toEqual({ kind: "place", name: "Arroyo Burro Beach", count: 1 });
  });

  it("treats an untyped evergreen row as a place, an untyped dated row as an event", () => {
    const out = proposeNewVenues([
      row({ id: "t3", title: "Lotusland", type: null, happening_tier: 3 }),
      row({ id: "t1", title: "Open Mic", type: null, happening_tier: 1, address: "12 Anacapa St" }),
    ]);
    expect(out.get("t3")?.kind).toBe("place");
    expect(out.get("t1")).toBeNull();
  });

  it("proposes an address that several unmatched events share, named from the address", () => {
    const addr = "SOhO Restaurant & Music Club, 1221 State St, Santa Barbara, CA";
    const out = proposeNewVenues([
      row({ id: "e1", title: "Jazz Night", address: addr }),
      // the same address with different spacing and case still clusters
      row({ id: "e2", title: "Funk Friday", address: "soho restaurant & music club,  1221 State St, Santa Barbara, CA" }),
    ]);
    expect(MIN_ADDRESS_CLUSTER).toBe(2);
    expect(out.get("e1")).toEqual({ kind: "address", name: "Soho Restaurant & Music Club", count: 2 });
    expect(out.get("e2")?.count).toBe(2);
    // neither proposal is an event title
    expect(out.get("e1")?.name).not.toBe("Jazz Night");
    expect(out.get("e2")?.name).not.toBe("Funk Friday");
  });

  it("falls back to the street line when the address carries no venue name", () => {
    const out = proposeNewVenues([
      row({ id: "e1", title: "Gallery Opening", address: "7 E Anapamu St, Santa Barbara, CA 93101" }),
      row({ id: "e2", title: "Poetry Reading", address: "7 E Anapamu St, Santa Barbara, CA 93101" }),
    ]);
    expect(out.get("e1")).toEqual({ kind: "address", name: "7 E Anapamu St", count: 2 });
  });

  it("does not let a place's address make a cluster for one event", () => {
    const out = proposeNewVenues([
      row({ id: "p1", title: "The Granada Theatre", type: "place", happening_tier: 3, address: "1214 State St" }),
      row({ id: "e1", title: "Symphony Night", address: "1214 State St" }),
    ]);
    expect(out.get("p1")?.kind).toBe("place");
    expect(out.get("e1")).toBeNull();
  });
});
