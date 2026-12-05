// ingest/googlePlacesText.ts
//
// The cockpit's venue place ID lookup (Card Imagery Phase 2 follow-up,
// 2026-07-10): find a venue's Google place_id by its name, or the named places
// at a point. Text only. The field mask asks for id, location, name and
// address, never photos (Rebuild Wave 4, section 6.4: no Google images). Moved
// here from ingest/images.ts when the photo resolver was removed.

const GOOGLE_KEY = process.env.GOOGLE_PLACES_KEY;
const FIELD_MASK = 'places.id,places.location,places.displayName,places.formattedAddress';

export interface PlaceSearchResult {
  placeId: string;
  lat: number;
  lng: number;
  name: string;
  formattedAddress: string;
}

interface GooglePlace {
  id?: string;
  location?: { latitude?: number; longitude?: number };
  displayName?: { text?: string };
  formattedAddress?: string;
}

function named(p: GooglePlace | undefined): PlaceSearchResult | null {
  if (!p?.id || p.location?.latitude == null || p.location?.longitude == null || !p.displayName?.text) return null;
  return {
    placeId: p.id,
    lat: p.location.latitude,
    lng: p.location.longitude,
    name: p.displayName.text,
    formattedAddress: p.formattedAddress ?? '',
  };
}

async function post(path: 'places:searchText' | 'places:searchNearby', body: unknown): Promise<GooglePlace[]> {
  if (!GOOGLE_KEY) return [];
  try {
    const res = await fetch(`https://places.googleapis.com/v1/${path}`, {
      method: 'POST',
      headers: { 'X-Goog-Api-Key': GOOGLE_KEY, 'X-Goog-FieldMask': FIELD_MASK, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { places?: GooglePlace[] } | null;
    return json?.places ?? [];
  } catch {
    return [];
  }
}

/** The best match only; the cockpit shows it to Jim before anything is written. */
export async function searchPlaceByText(query: string): Promise<PlaceSearchResult | null> {
  const [first] = await post('places:searchText', { textQuery: query });
  const p = named(first);
  return p ? { ...p, name: p.name || query } : null;
}

/** Named places within `radiusMeters` of a point, in Google's order, leaving out
 *  any result that is itself only an address. */
export async function searchNearbyNamedPlaces(lat: number, lng: number, radiusMeters: number, limit = 5): Promise<PlaceSearchResult[]> {
  const places = await post('places:searchNearby', {
    maxResultCount: limit,
    locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: radiusMeters } },
  });
  return places.map(named).filter((p): p is PlaceSearchResult => !!p && !/^\d/.test(p.name.trim()));
}
