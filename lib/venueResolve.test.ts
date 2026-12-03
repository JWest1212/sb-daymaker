import { describe, expect, it } from "vitest";
import { addressName, buildVenueIndex, normStreet, resolveVenue, type VenueRow } from "./venueResolve";

const rows: VenueRow[] = [
  { id: "v-soho", key: "soho-restaurant-music-club", display_name: "Soho Restaurant & Music Club", name_patterns: ["soho restaurant & music club", "1221 state st"], lat: null, lng: null },
  { id: "v-arl", key: "arlington-theatre", display_name: "Arlington Theatre", name_patterns: ["arlington theatre"], lat: null, lng: null },
  // A registry row named after an event, with a place attached: not a venue.
  { id: "v-bad", key: "live-music-at-lama-dog", display_name: "Live Music at Lama Dog", name_patterns: [], lat: null, lng: null },
  { id: "v-addr", key: "855-linden-ave", display_name: "855 Linden Ave", name_patterns: [], lat: null, lng: null },
];
const index = buildVenueIndex(
  rows,
  [{ venue_id: "v-bad", address: "120 Santa Barbara St, Santa Barbara, CA 93101", buy_url: null }],
  [
    { host: "statestreetballet.com", name: "State Street Ballet, The Nutcracker", address: "1214 State St, Santa Barbara, CA 93101", url: "https://statestreetballet.com/x" },
    { host: "islandbrewingcompany.com", name: "Island Brewing Company", address: "5049 6th Street, Carpinteria, CA 93013", url: null },
    { host: "ussb.org", name: "Unitarian Society of Santa Barbara", address: "1535 Santa Barbara Street, Santa Barbara, CA 93101", url: null },
  ],
);
const ev = (o: Partial<{ venue_id: string; venue_name: string; address: string; source: string }>) =>
  resolveVenue({ venue_id: o.venue_id ?? null, venue_name: o.venue_name ?? null, address: o.address ?? null, source: o.source ?? null }, index);

describe("normStreet", () => {
  it("reads spelled-out directions, suffixes and suites as the same building", () => {
    expect(normStreet("33 East Canon Perdido Street, Santa Barbara, CA, 93101")).toBe(normStreet("33 E Canon Perdido St"));
    expect(normStreet("1221 State St #205, Santa Barbara, CA, 93101")).toBe("1221 state st");
    expect(normStreet("113 Harbor Way, Suite 190, Santa Barbara")).toBe("113 harbor way");
  });
  it("is null without a house number", () => {
    expect(normStreet("Cabrillo Boulevard, Santa Barbara, CA")).toBeNull();
  });
});

describe("addressName", () => {
  it("takes a venue name at the front of the address", () => {
    expect(addressName("Alice Keck Park Memorial Garden, Santa Barbara, CA")).toBe("Alice Keck Park Memorial Garden");
  });
  it("never takes a town, a district or a street", () => {
    expect(addressName("Santa Barbara, Santa Barbara, CA")).toBeNull();
    expect(addressName("Ventura, Santa Barbara, CA")).toBeNull();
    expect(addressName("Cabrillo Boulevard, Santa Barbara, CA")).toBeNull();
  });
});

describe("resolveVenue", () => {
  it("names the Granada for an event at 1214 State, not the calendar that listed it", () => {
    expect(ev({ address: "1214 State Street, Santa Barbara, CA, 93101", source: "https://www.ticketmaster.com/x" })).toEqual({ key: "granada-theatre", name: "Granada Theatre" });
    expect(ev({ address: "1214 State St, Santa Barbara, CA 93101", source: "https://statestreetballet.com/the-nutcracker-2026" })?.name).toBe("Granada Theatre");
  });
  it("finds the Lobero from a spelled-out street", () => {
    expect(ev({ address: "33 East Canon Perdido Street, Santa Barbara, CA, 93101" })?.key).toBe("lobero-theatre");
  });
  it("uses a real venue row's street pattern", () => {
    expect(ev({ address: "1221 State St #205, Santa Barbara, CA, 93101" })?.key).toBe("soho-restaurant-music-club");
  });
  it("skips a venue row named after an event", () => {
    expect(ev({ venue_id: "v-bad", address: "120 Santa Barbara St, Santa Barbara, CA 93101" })).toBeNull();
    expect(ev({ venue_id: "v-addr" })).toBeNull();
  });
  it("uses a venue's own calendar when the row has no address of its own", () => {
    expect(ev({ address: "Island Brewing Company", source: "http://www.islandbrewingcompany.com/calendar" })?.name).toBe("Island Brewing Company");
    expect(ev({ source: "https://ussb.org/community/events-calendar/" })?.name).toBe("Unitarian Society of Santa Barbara");
  });
  it("does not lend a calendar's name to an event somewhere else", () => {
    expect(ev({ address: "500 Anacapa Street, Santa Barbara, CA, 93101", source: "https://statestreetballet.com/x" })).toBeNull();
  });
  it("gives a named place with no row a page of its own", () => {
    expect(ev({ address: "Alice Keck Park Memorial Garden, Santa Barbara, CA" })).toEqual({ key: "alice-keck-park-memorial-garden", name: "Alice Keck Park Memorial Garden" });
  });
  it("says nothing for a bare town", () => {
    expect(ev({ address: "Santa Barbara, Santa Barbara, CA" })).toBeNull();
  });
});
