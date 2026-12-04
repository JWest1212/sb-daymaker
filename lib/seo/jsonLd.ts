// lib/seo/jsonLd.ts  (Elevation v1 · Gate 2 · G2.5, structured data)
//
// Pure builders for the JSON-LD a detail page emits: Event (dated things),
// LocalBusiness/subtype (places), and BreadcrumbList (every page). Deterministic,
// no I/O, so structure is unit-testable. Absolute URLs + ISO 8601 dates only, per
// Google's Rich Results requirements. Undefined-valued keys are pruned so the
// emitted JSON never carries empty/nullish fields.

import { absoluteUrl } from "./site";
import { allDayDateBounds } from "../format/eventTime";
import { trustedEnd } from "../poolFilter";

export interface JsonLdThing {
  id: string;
  slug: string | null;
  type: string;
  title: string;
  blurb: string | null;
  blurb_long: string | null;
  reason_to_go: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  neighborhood: string | null;
  happening_category: string | null;
  price_band: string | null;
  free: boolean | null;
  buy_url: string | null;
  starts_at: string | null;
  ends_at: string | null;
  photo_url: string | null;
  photo_source: string | null;
  hours: { dow: number; open: string; close: string }[] | null;
  /** Rebuild Wave 2 (R06). The venue, the Event's location name. Optional so
   *  older callers and fixtures still type-check. */
  venue_name?: string | null;
  /** Rebuild Wave 2 (R06). Written price, e.g. "$15 to $25" or "Free". */
  price_note?: string | null;
  /** Rebuild Wave 2 (D2). A stated date with no clock time. */
  all_day?: boolean | null;
}

type Json = Record<string, unknown>;

/** Drop undefined/null/empty-array/empty-object values recursively so the emitted
 *  JSON-LD has no hollow fields (Google flags empties). */
export function prune<T>(value: T): T {
  if (Array.isArray(value)) {
    const arr = value.map(prune).filter((v) => v !== undefined);
    return (arr.length ? arr : undefined) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Json = {};
    for (const [k, v] of Object.entries(value as Json)) {
      const pv = prune(v);
      if (pv !== undefined) out[k] = pv;
    }
    return (Object.keys(out).length ? out : undefined) as unknown as T;
  }
  if (value === null || value === "") return undefined as unknown as T;
  return value;
}

function description(t: JsonLdThing): string | undefined {
  return t.blurb ?? t.reason_to_go ?? t.blurb_long ?? undefined;
}

function firstSegment(address: string | null): string | undefined {
  return address ? address.split(",")[0].trim() || undefined : undefined;
}

/** schema.org PostalAddress from the single stored address string. */
function postalAddress(t: JsonLdThing): Json | undefined {
  if (!t.address) return undefined;
  // Rebuild Wave 2 (R06). "Lobero Theatre, 33 E. Canon Perdido St, ..." puts
  // the venue first; the street is the first part that starts with a number.
  const street = t.address.split(",").map((p) => p.trim()).find((p) => /^\d/.test(p));
  return {
    "@type": "PostalAddress",
    streetAddress: street ?? firstSegment(t.address),
    addressLocality: "Santa Barbara",
    addressRegion: "CA",
    addressCountry: "US",
  };
}

const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Rebuild Wave 2 (R06). The photo sources that are our own art, the only
 *  images an Event's structured data may carry. Google, Wikimedia and venue
 *  photos are never offered to search as ours. Empty until the Wave 4
 *  illustrated art set lands; it adds its photo_source value here. */
export const OWN_ART_PHOTO_SOURCES: ReadonlySet<string> = new Set<string>();

/** Rebuild Wave 2 (R06). The Event's location name: the venue, never a bare
 *  street address. Falls back to the address's first part only when that part
 *  is a name ("Lobero Theatre, 33 E. Canon Perdido St"), not a street number. */
export function eventLocationName(t: Pick<JsonLdThing, "venue_name" | "address">): string | undefined {
  const venue = t.venue_name?.trim();
  if (venue) return venue;
  const first = firstSegment(t.address);
  if (first && !/^\d/.test(first)) return first;
  return undefined;
}

/** Rebuild Wave 2 (R06). The lowest stated price in USD, when known: 0 for a
 *  free event, else the first dollar amount in the written price ("$15 to $25"
 *  is 15). Never derived from the coarse $ band, which is not a price. */
export function knownPrice(t: Pick<JsonLdThing, "free" | "price_note">): string | undefined {
  if (t.free) return "0";
  const note = t.price_note?.trim();
  if (!note) return undefined;
  if (/^free\b/i.test(note)) return "0";
  const m = note.match(/\$\s?(\d+(?:\.\d{1,2})?)/);
  return m ? m[1] : undefined;
}

/** Event JSON-LD. Required: name, startDate, location. */
export function eventJsonLd(t: JsonLdThing, canonical: string): Json {
  const price = knownPrice(t);
  const offers = t.buy_url || price != null
    ? {
        "@type": "Offer",
        url: t.buy_url ?? canonical,
        availability: "https://schema.org/InStock",
        ...(price != null ? { price, priceCurrency: "USD" } : {}),
      }
    : undefined;

  // D2. An all-day event carries date-only bounds: a midnight clock time
  // would claim a start nobody stated.
  const days = allDayDateBounds(t);

  return prune({
    "@context": "https://schema.org",
    "@type": "Event",
    name: t.title,
    startDate: days ? days.start : t.starts_at ?? undefined,
    // Rebuild Wave 6. Never an endDate before the startDate.
    endDate: days ? days.end : trustedEnd(t.starts_at, t.ends_at) ?? undefined,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    description: description(t),
    image: t.photo_url && t.photo_source && OWN_ART_PHOTO_SOURCES.has(t.photo_source) ? [t.photo_url] : undefined,
    url: canonical,
    location: {
      "@type": "Place",
      name: eventLocationName(t),
      address: postalAddress(t),
    },
    offers,
  });
}

const CATEGORY_TYPE: Record<string, string> = {
  food_drink_spot: "Restaurant",
  culture_spot: "TouristAttraction",
  scenic_chill: "TouristAttraction",
  shopping_browse: "Store",
  outdoor_activity: "TouristAttraction",
};

function priceRange(band: string | null, free: boolean | null): string | undefined {
  if (free) return "Free";
  return band && band !== "free" ? band : undefined;
}

/** LocalBusiness (or a more specific subtype) JSON-LD for a place. */
export function localBusinessJsonLd(t: JsonLdThing, canonical: string): Json {
  const type = (t.happening_category && CATEGORY_TYPE[t.happening_category]) || "LocalBusiness";
  const openingHours = (t.hours ?? [])
    .filter((h) => h.dow >= 0 && h.dow <= 6 && h.open && h.close)
    .map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${DOW[h.dow]}`,
      opens: h.open,
      closes: h.close,
    }));

  return prune({
    "@context": "https://schema.org",
    "@type": type,
    name: t.title,
    description: description(t),
    image: t.photo_url ? [t.photo_url] : undefined,
    url: canonical,
    address: postalAddress(t),
    geo:
      t.lat != null && t.lng != null
        ? { "@type": "GeoCoordinates", latitude: t.lat, longitude: t.lng }
        : undefined,
    priceRange: priceRange(t.price_band, t.free),
    openingHoursSpecification: openingHours,
  });
}

/** BreadcrumbList. Items are [{name, path}] in order; paths become absolute. */
export function breadcrumbJsonLd(items: { name: string; path: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

/** The full JSON-LD graph for a thing detail page: Event OR LocalBusiness, plus a
 *  Breadcrumb. `canonical` must be an absolute URL. */
export function thingJsonLd(t: JsonLdThing, canonical: string, canonicalPath: string): Json[] {
  const primary = t.type === "event" ? eventJsonLd(t, canonical) : localBusinessJsonLd(t, canonical);
  // Home IS Explore ("/") in this app, so the crumb is Home > Thing (no dup URL).
  const crumb = breadcrumbJsonLd([
    { name: "SB Daymaker", path: "/" },
    { name: t.title, path: canonicalPath },
  ]);
  return [primary, crumb];
}

/**
 * Rebuild Wave 6 (T7). ItemList for a list page, Google's "summary page"
 * form: each entry is a position and the absolute address of the event's own
 * page, which carries the Event data itself. `name` labels the list. A list
 * with nothing in it emits no ItemList at all.
 */
export function itemListJsonLd(name: string, paths: string[]): Json | null {
  const unique = [...new Set(paths)];
  if (!unique.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: unique.length,
    itemListElement: unique.map((path, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: absoluteUrl(path),
    })),
  };
}

/** A list page's structured data: the ItemList, when it has entries, and the
 *  Home > Page breadcrumb. */
export function listPageJsonLd(name: string, canonicalPath: string, paths: string[]): Json[] {
  const list = itemListJsonLd(name, paths);
  const crumb = breadcrumbJsonLd([
    { name: "SB Daymaker", path: "/" },
    { name, path: canonicalPath },
  ]);
  return list ? [list, crumb] : [crumb];
}

/** JSON-LD as a string safe to put inside a <script> tag ("<" escaped, per
 *  Next's JSON-LD guide, so a scraped title can never close the tag). */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Breadcrumb for a guide page: Home > Discover SB > Guide. */
export function guideBreadcrumbJsonLd(guideTitle: string, canonicalPath: string): Json {
  return breadcrumbJsonLd([
    { name: "SB Daymaker", path: "/" },
    { name: "Discover SB", path: "/discover" },
    { name: guideTitle, path: canonicalPath },
  ]);
}
