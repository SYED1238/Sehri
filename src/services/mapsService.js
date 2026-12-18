/**
 * Maps, Geocoding & Navigation Service.
 * Primary map engine: Google Maps JavaScript SDK (when VITE_GOOGLE_MAPS_API_KEY is set),
 * with automatic runtime fallback to Ola Maps GL (VITE_OLA_MAPS_API_KEY) and OpenStreetMap.
 */

const GOOGLE_MAPS_API_KEY = String(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const OLA_API_KEY = String(import.meta.env?.VITE_OLA_MAPS_API_KEY || '').trim();
const OLA_PROJECT_ID = String(import.meta.env?.VITE_OLA_MAPS_PROJECT_ID || '').trim();

export const OLA_MAP_STYLES = {
  street: 'https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json',
  satellite:
    'https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard-satellite/style.json',
};

let googleMapsLoadPromise = null;
let googleMapsAuthFailed = false;
const googleFailureListeners = new Set();

export function isGoogleMapsConfigured() {
  return Boolean(GOOGLE_MAPS_API_KEY) && !googleMapsAuthFailed;
}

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

export function onGoogleMapsAuthFailure(callback) {
  googleFailureListeners.add(callback);
  return () => googleFailureListeners.delete(callback);
}

function notifyGoogleMapsAuthFailure() {
  googleMapsAuthFailed = true;
  googleMapsLoadPromise = null;
  googleFailureListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

/**
 * Dynamically load the official Google Maps JavaScript SDK (+ Places library) once.
 * Automatically notifies subscribers and rejects if key/billing auth fails so maps
 * can fall back to Ola Maps or Leaflet without a blank canvas.
 */
export function loadGoogleMapsApi() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps requires a browser environment.'));
  }
  if (!GOOGLE_MAPS_API_KEY || googleMapsAuthFailed) {
    return Promise.reject(new Error('Google Maps API key unavailable.'));
  }
  if (window.google?.maps?.Map) {
    return Promise.resolve(window.google.maps);
  }
  if (googleMapsLoadPromise) {
    return googleMapsLoadPromise;
  }

  const prevAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => {
    notifyGoogleMapsAuthFailure();
    if (typeof prevAuthFailure === 'function') prevAuthFailure();
  };

  googleMapsLoadPromise = new Promise((resolve, reject) => {
    const callbackName = '__markazGoogleMapsInit';
    let settled = false;

    const cleanup = (timerId) => {
      if (timerId) clearTimeout(timerId);
      if (window[callbackName]) {
        delete window[callbackName];
      }
    };

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup(null);
      googleMapsLoadPromise = null;
      reject(new Error('Timed out loading Google Maps SDK.'));
    }, 10000);

    window[callbackName] = () => {
      if (settled) return;
      settled = true;
      cleanup(timeoutId);
      if (window.google?.maps?.Map) {
        resolve(window.google.maps);
      } else {
        googleMapsLoadPromise = null;
        reject(new Error('Google Maps loaded without Map constructor.'));
      }
    };

    const existingScript = document.querySelector('script[data-markaz-gmaps="true"]');
    if (existingScript) {
      existingScript.remove();
    }

    const script = document.createElement('script');
    script.dataset.markazGmaps = 'true';
    script.async = true;
    script.defer = true;
    const params = new URLSearchParams({
      key: GOOGLE_MAPS_API_KEY,
      libraries: 'places',
      v: 'weekly',
      callback: callbackName,
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup(timeoutId);
      googleMapsLoadPromise = null;
      reject(new Error('Failed to load Google Maps script.'));
    };
    document.head.appendChild(script);
  });

  return googleMapsLoadPromise;
}

function makeOlaRequestHeaders() {
  const headers = {};
  if (OLA_PROJECT_ID) {
    headers['X-Request-Id'] = `${OLA_PROJECT_ID}-${Date.now().toString(36)}`;
  }
  return headers;
}

function isValidLatLngPair(lat, lng) {
  if (lat === null || lat === '' || typeof lat === 'boolean') return false;
  if (lng === null || lng === '' || typeof lng === 'boolean') return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180
  );
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Append api_key cleanly to any https://*.olamaps.io URL for MapLibre GL transformRequest.
 */
export function transformOlaMapUrl(url) {
  if (!OLA_API_KEY) return { url };
  try {
    const parsed = new URL(url);
    const isOlaHost =
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'olamaps.io' || parsed.hostname.endsWith('.olamaps.io'));
    if (isOlaHost) {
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

async function searchWithGoogleMaps(query, biasCenter) {
  const maps = await loadGoogleMapsApi();
  if (!maps) return [];

  // 1) Try Places AutocompleteService + Geocoder fallback for coordinates
  if (maps.places?.AutocompleteService) {
    try {
      const autoSvc = new maps.places.AutocompleteService();
      const request = { input: query };
      if (
        maps.Circle &&
        Number.isFinite(biasCenter?.lat) &&
        Number.isFinite(biasCenter?.lng)
      ) {
        request.locationBias = new maps.Circle({
          center: { lat: Number(biasCenter.lat), lng: Number(biasCenter.lng) },
          radius: 30000,
        });
      }
      const preds = await new Promise((resolve) => {
        autoSvc.getPlacePredictions(request, (list, status) => {
          if (status === maps.places.PlacesServiceStatus?.OK && Array.isArray(list)) {
            resolve(list.slice(0, 5));
          } else {
            resolve([]);
          }
        });
      });

      if (preds.length > 0) {
        const geocoder = maps.Geocoder ? new maps.Geocoder() : null;
        const placesSvc = maps.places?.PlacesService
          ? new maps.places.PlacesService(document.createElement('div'))
          : null;

        const resolved = await Promise.all(
          preds.map(
            (p) =>
              new Promise((resolve) => {
                if (placesSvc && p.place_id) {
                  placesSvc.getDetails(
                    {
                      placeId: p.place_id,
                      fields: ['name', 'formatted_address', 'geometry.location'],
                    },
                    (place, st) => {
                      const loc = place?.geometry?.location;
                      if (st === maps.places.PlacesServiceStatus?.OK && loc) {
                        resolve({
                          id: p.place_id,
                          mainText:
                            place.name ||
                            p.structured_formatting?.main_text ||
                            p.description ||
                            query,
                          secondaryText:
                            p.structured_formatting?.secondary_text || place.formatted_address || '',
                          description: place.formatted_address || p.description || '',
                          lat: loc.lat(),
                          lng: loc.lng(),
                          source: 'google',
                        });
                        return;
                      }
                      if (geocoder) {
                        geocoder.geocode({ placeId: p.place_id }, (results, gStatus) => {
                          const gLoc = results?.[0]?.geometry?.location;
                          if (gStatus === 'OK' && gLoc) {
                            resolve({
                              id: p.place_id,
                              mainText: p.structured_formatting?.main_text || p.description || query,
                              secondaryText:
                                p.structured_formatting?.secondary_text ||
                                results[0].formatted_address ||
                                '',
                              description: results[0].formatted_address || p.description || '',
                              lat: gLoc.lat(),
                              lng: gLoc.lng(),
                              source: 'google',
                            });
                          } else {
                            resolve(null);
                          }
                        });
                      } else {
                        resolve(null);
                      }
                    }
                  );
                } else {
                  resolve(null);
                }
              })
          )
        );

        const clean = resolved.filter(Boolean);
        if (clean.length > 0) return clean;
      }
    } catch {
      // fall through to Google Geocoder / Ola Maps
    }
  }

  // 2) Try Places API (New) AutocompleteSuggestion if present
  if (maps.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
    try {
      const req = { input: query };
      if (Number.isFinite(biasCenter?.lat) && Number.isFinite(biasCenter?.lng)) {
        req.locationBias = {
          center: { lat: Number(biasCenter.lat), lng: Number(biasCenter.lng) },
          radius: 30000,
        };
      }
      const { suggestions } =
        await maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
      const top = (Array.isArray(suggestions) ? suggestions : [])
        .map((s) => s?.placePrediction)
        .filter(Boolean)
        .slice(0, 5);
      const resolved = await Promise.all(
        top.map(async (pred) => {
          try {
            const place = pred.toPlace();
            await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
            if (!place.location) return null;
            return {
              id: place.id || pred.placeId || `${place.location.lat()},${place.location.lng()}`,
              mainText: place.displayName || pred.mainText?.text || pred.text?.text || query,
              secondaryText: pred.secondaryText?.text || place.formattedAddress || '',
              description: place.formattedAddress || pred.text?.text || '',
              lat: place.location.lat(),
              lng: place.location.lng(),
              source: 'google',
            };
          } catch {
            return null;
          }
        })
      );
      const clean = resolved.filter(Boolean);
      if (clean.length > 0) return clean;
    } catch {
      // fall through to Google Geocoder
    }
  }

  // 3) Google Geocoder direct text fallback
  if (maps.Geocoder) {
    try {
      const geocoder = new maps.Geocoder();
      const results = await new Promise((resolve) => {
        geocoder.geocode({ address: query }, (list, status) => {
          resolve(status === 'OK' && Array.isArray(list) ? list.slice(0, 5) : []);
        });
      });
      if (results.length > 0) {
        return results
          .filter((r) => r?.geometry?.location)
          .map((r) => ({
            id: r.place_id || `${r.geometry.location.lat()},${r.geometry.location.lng()}`,
            mainText: r.address_components?.[0]?.long_name || r.formatted_address?.split(',')[0] || query,
            secondaryText: r.formatted_address || '',
            description: r.formatted_address || '',
            lat: r.geometry.location.lat(),
            lng: r.geometry.location.lng(),
            source: 'google',
          }));
      }
    } catch {
      // fall through
    }
  }

  return [];
}

/**
 * Search places / hostels / landmarks via Google Maps (when configured),
 * falling back cleanly to Ola Maps Places Autocomplete and OpenStreetMap Nominatim.
 */
export async function searchPlaces(query, biasCenter = { lat: 12.9716, lng: 77.6095 }) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  if (isGoogleMapsConfigured()) {
    try {
      const gResults = await searchWithGoogleMaps(q, biasCenter);
      if (gResults.length > 0) return gResults;
    } catch {
      // fall through to Ola Maps / Nominatim
    }
  }

  if (OLA_API_KEY) {
    try {
      const params = new URLSearchParams({
        input: q,
        api_key: OLA_API_KEY,
      });
      if (Number.isFinite(biasCenter?.lat) && Number.isFinite(biasCenter?.lng)) {
        params.set('location', `${biasCenter.lat},${biasCenter.lng}`);
      }
      const res = await fetchWithTimeout(
        `https://api.olamaps.io/places/v1/autocomplete?${params.toString()}`,
        { headers: makeOlaRequestHeaders() }
      );
      if (res.ok) {
        const json = await res.json();
        const preds = Array.isArray(json?.predictions) ? json.predictions : [];
        const mapped = preds
          .filter((p) =>
            isValidLatLngPair(p?.geometry?.location?.lat, p?.geometry?.location?.lng)
          )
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

  try {
    const params = new URLSearchParams({
      format: 'json',
      q,
      limit: '6',
      addressdetails: '1',
    });
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`
    );
    if (!res.ok) return [];
    const list = await res.json();
    return (Array.isArray(list) ? list : [])
      .filter((item) => isValidLatLngPair(item?.lat, item?.lon))
      .map((item) => ({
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

function parseGoogleGeocodeResult(first) {
  if (!first) return null;
  const components = Array.isArray(first.address_components) ? first.address_components : [];
  const findComp = (type) =>
    components.find((c) => Array.isArray(c.types) && c.types.includes(type))?.long_name || '';

  const poi = findComp('point_of_interest') || findComp('establishment') || findComp('premise');
  const route = findComp('route');
  const neighborhood =
    findComp('neighborhood') ||
    findComp('sublocality_level_1') ||
    findComp('sublocality') ||
    findComp('locality');

  const landmark = poi
    ? `Near ${poi}`
    : route
      ? `On ${route}`
      : neighborhood
        ? `In ${neighborhood}`
        : '';

  return {
    formattedAddress: first.formatted_address || '',
    landmark,
    name: poi || neighborhood || route || '',
    source: 'google',
  };
}

/**
 * Reverse geocode coordinates to a human-readable street address & nearby landmark.
 * Tries Google Maps Geocoder first when configured, then Ola Maps, then OSM Nominatim.
 */
export async function reverseGeocode(lat, lng) {
  if (!isValidLatLngPair(lat, lng)) return null;
  const numLat = Number(lat);
  const numLng = Number(lng);

  if (isGoogleMapsConfigured()) {
    try {
      const maps = await loadGoogleMapsApi();
      if (maps?.Geocoder) {
        const geocoder = new maps.Geocoder();
        const first = await new Promise((resolve) => {
          geocoder.geocode({ location: { lat: numLat, lng: numLng } }, (results, status) => {
            resolve(status === 'OK' && Array.isArray(results) ? results[0] : null);
          });
        });
        const parsed = parseGoogleGeocodeResult(first);
        if (parsed?.formattedAddress) return parsed;
      }
    } catch {
      // fall through to Ola Maps / Nominatim
    }
  }

  if (OLA_API_KEY) {
    try {
      const params = new URLSearchParams({
        latlng: `${numLat},${numLng}`,
        api_key: OLA_API_KEY,
      });
      const res = await fetchWithTimeout(
        `https://api.olamaps.io/places/v1/reverse-geocode?${params.toString()}`,
        { headers: makeOlaRequestHeaders() }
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
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
        numLat
      )}&lon=${encodeURIComponent(numLng)}`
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
  if (!isValidLatLngPair(lat, lng)) return 'https://www.google.com/maps';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${Number(lat)},${Number(lng)}`
  )}`;
}

export function getGoogleMapsDirectionsUrl(lat, lng) {
  if (!isValidLatLngPair(lat, lng)) return 'https://www.google.com/maps';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${Number(lat)},${Number(lng)}`
  )}`;
}

/**
 * Great-circle Haversine distance in kilometers between two lat/lng points.
 */
export function getDistanceKm(lat1, lng1, lat2, lng2) {
  if (!isValidLatLngPair(lat1, lng1) || !isValidLatLngPair(lat2, lng2)) return NaN;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const aRaw =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(Number(lat1))) *
      Math.cos(toRad(Number(lat2))) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const a = Math.max(0, Math.min(1, aRaw));
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Sort ready hostel dispatch items in nearest-neighbor route order.
 */
export function optimizeHostelStopOrder(items, originCoords = null) {
  if (!Array.isArray(items) || items.length <= 1) return items || [];
  const remaining = [...items];
  const ordered = [];

  let curLat = isValidLatLngPair(originCoords?.lat, originCoords?.lng)
    ? Number(originCoords.lat)
    : null;
  let curLng = isValidLatLngPair(originCoords?.lat, originCoords?.lng)
    ? Number(originCoords.lng)
    : null;

  while (remaining.length > 0) {
    let bestIdx = 0;
    if (curLat !== null && curLng !== null) {
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i += 1) {
        const h = remaining[i]?.hostel;
        if (!h || !isValidLatLngPair(h.lat, h.lng)) continue;
        const d = getDistanceKm(curLat, curLng, h.lat, h.lng);
        if (Number.isFinite(d) && d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    if (picked?.hostel && isValidLatLngPair(picked.hostel.lat, picked.hostel.lng)) {
      curLat = Number(picked.hostel.lat);
      curLng = Number(picked.hostel.lng);
    } else {
      curLat = null;
      curLng = null;
    }
  }
  return ordered;
}

/**
 * Build a multi-stop Google Maps directions URL (up to 9 waypoints + final destination).
 */
export function getGoogleMapsMultiStopUrl(stops, originCoords = null) {
  const validStops = (Array.isArray(stops) ? stops : []).filter((s) =>
    isValidLatLngPair(s?.lat, s?.lng)
  );
  if (validStops.length === 0) return 'https://www.google.com/maps';
  if (validStops.length === 1) {
    const only = validStops[0];
    return getGoogleMapsDirectionsUrl(only.lat, only.lng);
  }

  const capped = validStops.slice(0, 10);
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
  if (isValidLatLngPair(originCoords?.lat, originCoords?.lng)) {
    params.set('origin', `${Number(originCoords.lat)},${Number(originCoords.lng)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Normalize phone number and build a pre-filled WhatsApp click-to-chat URL.
 */
export function buildWhatsAppUrl(phone, text = '') {
  // If someone entered dual numbers separated by /, comma, or semicolon, use the first
  const firstSegment = String(phone || '').split(/[/,;]+/)[0] || '';
  const digits = firstSegment.replace(/[^\d]/g, '');
  if (digits.length < 10 || digits.length > 15) return '';
  let normalized = digits;
  if (digits.length === 10) {
    normalized = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('0')) {
    normalized = `91${digits.slice(1)}`;
  }
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${normalized}${query}`;
}
