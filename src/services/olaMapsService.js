// Compatibility shim: re-exports unified Google Maps + Ola Maps + OSM helpers.
export {
  buildWhatsAppUrl,
  getDistanceKm,
  getGoogleMapsDirectionsUrl,
  getGoogleMapsMultiStopUrl,
  getGoogleMapsSearchUrl,
  getOlaMapsConfig,
  isGoogleMapsConfigured,
  isOlaMapsConfigured,
  loadGoogleMapsApi,
  OLA_MAP_STYLES,
  onGoogleMapsAuthFailure,
  optimizeHostelStopOrder,
  reverseGeocode,
  searchPlaces,
  transformOlaMapUrl,
} from './mapsService';
