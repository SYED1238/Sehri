/**
 * Ola Maps & Google Maps Navigation Service.
 * Uses Ola Maps Places Autocomplete, Reverse Geocoding, and Vector Map Styles
 * with graceful fallback to OpenStreetMap Nominatim if the API key is missing/unreachable.
 */

const OLA_API_KEY = String(import.meta.env?.VITE_OLA_MAPS_API_KEY || '').trim();
const OLA_PROJECT_ID = String(import.meta.env?.VITE_OLA_MAPS_PROJECT_ID || '').trim();

export const OLA_MAP_STYLES = {
  street: 'https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json',
  satellite:
    'https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard-satellite/style.json',
};

export function isOlaMapsConfigured() {
  return Boolean(OLA_API_KEY);
}

export function getOlaMapsConfig() {
  return {
    apiKey: OLA_API_KEY,
    projectId: OLA_PROJECT_ID,
    configured: isOlaMapsConfigured(),
  };
}

function makeRequestHeaders() {
  const headers = {};
  if (OLA_PROJECT_ID) {
    headers['X-Request-Id'] = `${OLA_PROJECT_ID}-${Date.now().toString(36)}`;
  }
  return headers;
}

/**
 * Append api_key cleanly to any olamaps.io URL for MapLibre GL transformRequest.
 */
export function transformOlaMapUrl(url) {
  if (!OLA_API_KEY) return { url };
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('olamaps.io')) {
      if (!parsed.searchParams.has('api_key')) {
        parsed.searchParams.set('api_key', OLA_API_KEY);
      }
      return { url: parsed.toString() };
    }
  } catch {
    // non-absolute or relative asset URLs
  }
  return { url };
}

/**
 * Search places / hostels / landmarks via Ola Maps Places Autocomplete,
 * falling back to OpenStreetMap Nominatim when needed.
 */
export async function searchPlaces(query, biasCenter = { lat: 12.9716, lng: 77.6095 }) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  if (OLA_API_KEY) {
    try {
      const params = new URLSearchParams({
        input: q,
        api_key: OLA_API_KEY,
      });
      if (Number.isFinite(biasCenter?.lat) && Number.isFinite(biasCenter?.lng)) {
        params.set('location', `${biasCenter.lat},${biasCenter.lng}`);
      }
      const res = await fetch(`https://api.olamaps.io/places/v1/autocomplete?${params.toString()}`, {
        headers: makeRequestHeaders(),
      });
      if (res.ok) {
        const json = await res.json();
        const preds = Array.isArray(json?.predictions) ? json.predictions : [];
        const mapped = preds
          .filter((p) => Number.isFinite(Number(p?.geometry?.location?.lat)))
          .map((p) => ({
            id: p.place_id || p.reference || `${p.geometry.location.lat},${p.geometry.location.lng}`,
            mainText:
              p.structured_formatting?.main_text ||
              p.terms?.[0]?.value ||
              p.description ||
              'Selected Location',
            secondaryText: p.structured_formatting?.secondary_text || '',
            description: p.description || '',
            lat: Number(p.geometry.location.lat),
            lng: Number(p.geometry.location.lng),
            source: 'ola',
          }));
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // fall through to Nominatim
    }
  }

  // Nominatim fallback
  try {
    const params = new URLSearchParams({
      format: 'json',
      q,
      limit: '6',
      addressdetails: '1',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
    if (!res.ok) return [];
    const list = await res.json();
    return (Array.isArray(list) ? list : []).map((item) => ({
      id: String(item.place_id),
      mainText: item.name || item.display_name?.split(',')[0] || q,
      secondaryText: item.display_name || '',
      description: item.display_name || '',
      lat: Number(item.lat),
      lng: Number(item.lon),
      source: 'osm',
    }));
  } catch {
    return [];
  }
}

/**
 * Reverse geocode coordinates to a human-readable street address & nearby landmark.
 */
export async function reverseGeocode(lat, lng) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;

  if (OLA_API_KEY) {
    try {
      const params = new URLSearchParams({
        latlng: `${Number(lat)},${Number(lng)}`,
        api_key: OLA_API_KEY,
      });
      const res = await fetch(
        `https://api.olamaps.io/places/v1/reverse-geocode?${params.toString()}`,
        { headers: makeRequestHeaders() }
      );
      if (res.ok) {
        const json = await res.json();
        const first = Array.isArray(json?.results) ? json.results[0] : null;
        if (first) {
          const components = Array.isArray(first.address_components)
            ? first.address_components
            : [];
          const findComp = (type) =>
            components.find((c) => Array.isArray(c.types) && c.types.includes(type))?.long_name ||
            '';
          const neighborhood =
            findComp('neighborhood') || findComp('sublocality') || findComp('locality');
          const landmark =
            first.name && first.name !== neighborhood
              ? `Near ${first.name}`
              : neighborhood
                ? `In ${neighborhood}`
                : '';

          return {
            formattedAddress: first.formatted_address || '',
            landmark,
            name: first.name || neighborhood || '',
            source: 'ola',
          };
        }
      }
    } catch {
      // fall through to Nominatim
    }
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const addr = json?.address || {};
    const landmarkSource = addr.amenity || addr.building || addr.suburb || addr.neighbourhood || '';
    return {
      formattedAddress: json?.display_name || '',
      landmark: landmarkSource ? `Near ${landmarkSource}` : '',
      name: json?.name || landmarkSource || '',
      source: 'osm',
    };
  } catch {
    return null;
  }
}

export function getGoogleMapsSearchUrl(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${Number(lat)},${Number(lng)}`
  )}`;
}

export function getGoogleMapsDirectionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${Number(lat)},${Number(lng)}`
  )}`;
}

/**
 * Great-circle Haversine distance in kilometers between two lat/lng points.
 */
export function getDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(Number(lat1))) *
      Math.cos(toRad(Number(lat2))) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Sort ready hostel dispatch items in nearest-neighbor route order.
 */
export function optimizeHostelStopOrder(items, originCoords = null) {
  if (!Array.isArray(items) || items.length <= 1) return items || [];
  const remaining = [...items];
  const ordered = [];

  let curLat = Number.isFinite(originCoords?.lat) ? Number(originCoords.lat) : null;
  let curLng = Number.isFinite(originCoords?.lng) ? Number(originCoords.lng) : null;

  while (remaining.length > 0) {
    let bestIdx = 0;
    if (curLat !== null && curLng !== null) {
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i += 1) {
        const h = remaining[i].hostel;
        const d = getDistanceKm(curLat, curLng, h.lat, h.lng);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    curLat = Number(picked.hostel.lat);
    curLng = Number(picked.hostel.lng);
  }
  return ordered;
}

/**
 * Build a multi-stop Google Maps directions URL (up to 9 waypoints + final destination).
 */
export function getGoogleMapsMultiStopUrl(stops, originCoords = null) {
  if (!Array.isArray(stops) || stops.length === 0) return 'https://www.google.com/maps';
  if (stops.length === 1) {
    const only = stops[0];
    return getGoogleMapsDirectionsUrl(only.lat, only.lng);
  }

  // Google Maps URL allows up to ~9 waypoints plus destination cleanly on mobile
  const capped = stops.slice(0, 10);
  const destination = capped[capped.length - 1];
  const waypoints = capped.slice(0, -1).map((s) => `${Number(s.lat)},${Number(s.lng)}`);

  const params = new URLSearchParams({
    api: '1',
    destination: `${Number(destination.lat)},${Number(destination.lng)}`,
    travelmode: 'driving',
  });
  if (waypoints.length > 0) {
    params.set('waypoints', waypoints.join('|'));
  }
  if (Number.isFinite(originCoords?.lat) && Number.isFinite(originCoords?.lng)) {
    params.set('origin', `${Number(originCoords.lat)},${Number(originCoords.lng)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Normalize phone number and build a pre-filled WhatsApp click-to-chat URL.
 */
export function buildWhatsAppUrl(phone, text = '') {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${normalized}${query}`;
}
