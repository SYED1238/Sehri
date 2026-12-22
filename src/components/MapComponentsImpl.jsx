import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  NavigationControl,
  Popup as MapLibrePopup,
  setWorkerUrl,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(maplibreWorkerUrl);
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import {
  Check,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getGoogleMapsDirectionsUrl,
  getGoogleMapsSearchUrl,
  isGoogleMapsConfigured,
  isOlaMapsConfigured,
  loadGoogleMapsApi,
  OLA_MAP_STYLES,
  onGoogleMapsAuthFailure,
  reverseGeocode,
  searchPlaces,
  transformOlaMapUrl,
} from '../services/mapsService';

const DEFAULT_CENTER = [12.9716, 77.6095]; // [lat, lng]
const GOOGLE_TILE_SUBDOMAINS = ['mt0', 'mt1', 'mt2', 'mt3'];
const GOOGLE_STREET_TILE_URL = 'https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=en&gl=IN';
const GOOGLE_SATELLITE_TILE_URL = 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}&hl=en&gl=IN';
const GOOGLE_TILE_ATTRIBUTION = '&copy; Google Maps';

function GoogleMapsTileLayer({ styleMode = 'street' }) {
  const isSatellite = styleMode === 'satellite';
  const lyrs = isSatellite ? 'y' : 'm';
  return (
    <TileLayer
      key={`gmap-${lyrs}`}
      url={isSatellite ? GOOGLE_SATELLITE_TILE_URL : GOOGLE_STREET_TILE_URL}
      subdomains={GOOGLE_TILE_SUBDOMAINS}
      maxZoom={20}
      maxNativeZoom={19}
      keepBuffer={isSatellite ? 4 : 6}
      attribution={GOOGLE_TILE_ATTRIBUTION}
      eventHandlers={{
        tileerror(err) {
          if (err?.tile && !err.tile.dataset.retried && err.coords) {
            err.tile.dataset.retried = 'true';
            const { x, y, z } = err.coords;
            const sub = GOOGLE_TILE_SUBDOMAINS[Math.abs(x + y) % 4];
            err.tile.src = `https://${sub}.google.com/vt/lyrs=${lyrs}&x=${x}&y=${y}&z=${z}&hl=en&gl=IN`;
          } else if (
            err?.tile &&
            err.tile.dataset.retried === 'true' &&
            err.coords &&
            !err.tile.dataset.osmFallback
          ) {
            err.tile.dataset.osmFallback = 'true';
            const { x, y, z } = err.coords;
            err.tile.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
          }
        },
      }}
    />
  );
}

function isStrictFiniteCoord(value, min, max) {
  if (value === null || value === '' || typeof value === 'boolean') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

function isStrictLatLng(lat, lng) {
  return isStrictFiniteCoord(lat, -90, 90) && isStrictFiniteCoord(lng, -180, 180);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeTel(phone) {
  const firstSegment = String(phone || '').split(/[/,;]+/)[0] || '';
  const cleaned = firstSegment.replace(/[^+\d]/g, '');
  return /\d{7,}/.test(cleaned) ? cleaned : '';
}

function isWebGLAvailable() {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function getFallbackEngine() {
  // Match Savera Paradise: use Google Maps Street & Satellite tiles via Leaflet everywhere
  // when no Google Maps JS SDK key is set (zero API key needed, full Street + Satellite).
  return 'leaflet';
}

/**
 * Shared map engine selector:
 * 1) Official Google Maps JS SDK when VITE_GOOGLE_MAPS_API_KEY is present & valid
 * 2) Leaflet with Google Maps Street & Satellite Hybrid tiles (same as Savera Paradise)
 */
function useMapEngine() {
  const [engine, setEngine] = useState(() =>
    isGoogleMapsConfigured() ? 'google' : getFallbackEngine()
  );
  const [googleMapsApi, setGoogleMapsApi] = useState(() =>
    typeof window !== 'undefined' && isGoogleMapsConfigured() && window.google?.maps?.Map
      ? window.google.maps
      : null
  );

  const downgradeFromGoogle = useCallback(() => {
    setGoogleMapsApi(null);
    setEngine((prev) => (prev === 'google' ? getFallbackEngine() : prev));
  }, []);

  const downgradeToLeaflet = useCallback(() => {
    setEngine('leaflet');
  }, []);

  useEffect(() => {
    const unsub = onGoogleMapsAuthFailure(() => {
      downgradeFromGoogle();
    });

    if (engine !== 'google') {
      return unsub;
    }

    if (!isGoogleMapsConfigured()) {
      downgradeFromGoogle();
      return unsub;
    }

    let cancelled = false;
    loadGoogleMapsApi()
      .then((maps) => {
        if (!cancelled) {
          setGoogleMapsApi(maps);
        }
      })
      .catch(() => {
        if (!cancelled) {
          downgradeFromGoogle();
        }
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [engine, downgradeFromGoogle]);

  return {
    engine,
    googleMapsApi,
    downgradeFromGoogle,
    downgradeToLeaflet,
  };
}

function getPinPalette(color = 'coral') {
  if (color === 'amber') {
    return { bg: '#F3B34F', dot: '#191817', ring: 'rgba(243, 179, 79, 0.36)' };
  }
  if (color === 'charcoal' || color === 'emerald') {
    return { bg: '#191817', dot: '#FAF7F1', ring: 'rgba(25, 24, 23, 0.22)' };
  }
  return { bg: '#E66B50', dot: '#FAF7F1', ring: 'rgba(230, 107, 80, 0.34)' };
}

function getPinHtml({ color = 'coral', badgeText = '', label = '', pulse = false }) {
  const { bg, dot, ring } = getPinPalette(color);

  const badgeHtml = badgeText
    ? `<span style="margin-left:4px;background:#E66B50;color:#FAF7F1;border-radius:9999px;padding:1px 6px;font-size:9px;font-weight:800;flex-shrink:0;">${escapeHtml(badgeText)}</span>`
    : '';

  const labelHtml = label
    ? `<div style="margin-top:3px;max-width:142px;white-space:nowrap;background:#FAF7F1;color:#191817;border:1px solid #DFD5C5;border-radius:9999px;padding:2px 8px;font-size:10px;font-weight:700;box-shadow:0 6px 14px rgba(25,24,23,0.18);display:inline-flex;align-items:center;"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(label)}</span>${badgeHtml}</div>`
    : '';

  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
      <div style="width:26px;height:26px;border-radius:9999px;background:${bg};border:3px solid #FAF7F1;box-shadow:0 0 0 ${pulse ? '7px' : '5px'} ${ring}, 0 6px 14px rgba(25,24,23,0.3);display:flex;align-items:center;justify-content:center;">
        <div style="width:7px;height:7px;border-radius:9999px;background:${dot};"></div>
      </div>
      ${labelHtml}
    </div>
  `;
}

function createGooglePinIcon(maps, { color = 'coral', pulse = false } = {}) {
  const { bg, dot } = getPinPalette(color);
  const scale = pulse ? 38 : 34;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">
      <path d="M18 2C9.716 2 3 8.716 3 17c0 10.5 15 25 15 25s15-14.5 15-25C33 8.716 26.284 2 18 2z" fill="${bg}" stroke="#FAF7F1" stroke-width="3"/>
      <circle cx="18" cy="17" r="5.5" fill="${dot}"/>
    </svg>
  `.trim();
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new maps.Size(Math.round((scale * 36) / 44), scale),
    anchor: new maps.Point(Math.round(((scale * 36) / 44) / 2), scale),
  };
}

function createLeafletPinIcon(opts) {
  return L.divIcon({
    className: 'markaz-custom-pin',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16],
    html: `<div style="transform:translate(-50%,-50%);position:relative;left:14px;top:14px;">${getPinHtml(opts)}</div>`,
  });
}

function createDomPinElement(opts) {
  const wrapper = document.createElement('div');
  wrapper.dataset.markazPin = 'true';
  wrapper.innerHTML = getPinHtml(opts).trim();
  const root = wrapper.firstElementChild;
  if (root) root.dataset.markazPin = 'true';
  return root;
}

/**
 * Derive consistent marker color, label, badge, and pulse props for a hostel pin.
 */
function buildHostelPinOptions(m, isSelected) {
  return {
    color: isSelected
      ? 'coral'
      : m.color === 'amber'
        ? 'amber'
        : m.pulse
          ? 'coral'
          : 'charcoal',
    label: m.shortLabel || m.name,
    badgeText: isSelected ? 'Selected' : m.badgeText,
    pulse: isSelected || Boolean(m.pulse),
  };
}

/**
 * Update a MapLibre marker DOM element and popup content in place.
 */
function syncMapLibreMarkerVisuals({ m, el, popup }, { isSelected, showDirectionsLink, onSelectMarker }) {
  el.style.zIndex = isSelected ? '20' : '1';
  el.dataset.markazPin = 'true';
  el.innerHTML = getPinHtml(buildHostelPinOptions(m, isSelected)).trim();
  popup.setDOMContent(
    buildPopupElement(m, {
      showDirectionsLink,
      isSelected,
      onSelectMarker,
    })
  );
}

function buildPopupElement(m, { showDirectionsLink, isSelected, onSelectMarker }) {
  const container = document.createElement('div');
  container.className = 'min-w-[196px] space-y-2';
  const dirUrl = getGoogleMapsDirectionsUrl(m.lat, m.lng);
  const gmapsUrl = getGoogleMapsSearchUrl(m.lat, m.lng);

  let html = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
      <h4 style="font-weight:800;font-size:12px;color:#191817;margin:0;">${escapeHtml(m.name)}</h4>
      ${
        m.badgeText
          ? `<span style="flex-shrink:0;border-radius:9999px;background:#E66B50;padding:2px 8px;font-size:10px;font-weight:700;color:#FAF7F1;">${escapeHtml(m.badgeText)}</span>`
          : ''
      }
    </div>
  `;
  if (m.parentName) {
    html += `<p style="font-size:10.5px;font-weight:700;color:#8B5A12;margin:4px 0 0;">Under: ${escapeHtml(m.parentName)}</p>`;
  }
  if (m.address) {
    html += `<p style="font-size:11px;line-height:1.35;color:#5C544D;margin:4px 0 0;">${escapeHtml(m.address)}</p>`;
  }
  if (m.landmark) {
    html += `<p style="font-size:11px;font-weight:600;color:#B64D36;margin:4px 0 0;">Landmark: ${escapeHtml(m.landmark)}</p>`;
  }

  if (showDirectionsLink) {
    const tel1 = sanitizeTel(m.pickup_phone);
    const tel2 = sanitizeTel(m.pickup_phone_2);
    if (tel1 || tel2) {
      html += `<div style="display:flex;gap:6px;margin-top:8px;">`;
      if (tel1) {
        html += `<a href="tel:${escapeHtml(tel1)}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:9999px;border:1px solid #DFD5C5;background:#EDE5D8;padding:6px 10px;font-size:10.5px;font-weight:700;color:#191817;text-decoration:none;">Call 1</a>`;
      }
      if (tel2) {
        html += `<a href="tel:${escapeHtml(tel2)}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:9999px;border:1px solid #DFD5C5;background:#EDE5D8;padding:6px 10px;font-size:10.5px;font-weight:700;color:#191817;text-decoration:none;">Call 2</a>`;
      }
      html += `</div>`;
    }
    html += `<a href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener noreferrer" style="margin-top:6px;display:inline-flex;width:100%;align-items:center;justify-content:center;gap:6px;border-radius:9999px;background:#191817;padding:7px 12px;font-size:11px;font-weight:600;color:#FAF7F1;text-decoration:none;">Get Directions ↗</a>`;
  } else {
    html += `<a href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener noreferrer" style="margin-top:6px;display:inline-flex;width:100%;align-items:center;justify-content:center;gap:6px;border-radius:9999px;border:1px solid #DFD5C5;background:#F5F0E7;padding:5px 10px;font-size:10.5px;font-weight:700;color:#191817;text-decoration:none;">Open in Google Maps ↗</a>`;
  }

  container.innerHTML = html;

  if (onSelectMarker && !showDirectionsLink) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = isSelected ? 'Selected Location' : 'Choose This Location';
    btn.style.cssText =
      'margin-top:6px;width:100%;cursor:pointer;border-radius:9999px;background:#E66B50;padding:7px 12px;font-size:11px;font-weight:700;color:#FAF7F1;border:none;';
    btn.onclick = () => onSelectMarker(m);
    container.appendChild(btn);
  }

  return container;
}

/**
 * Shared Search & Autocomplete Bar powered by Google Maps Places (with Ola Maps & OSM fallback).
 */
export function MapPlaceSearchBar({
  placeholder = 'Search area, hostel, PG, street, or landmark...',
  biasCenter,
  onSelectPlace,
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const skipNextSearchRef = useRef(false);
  const rootRef = useRef(null);

  useEffect(() => {
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      setSearching(false);
      return undefined;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const items = await searchPlaces(trimmed, biasCenter);
      if (!cancelled) {
        setResults(items);
        setSearching(false);
        setOpen(true);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, biasCenter?.lat, biasCenter?.lng]);

  const handleChoose = (item) => {
    if (item.mainText !== query) {
      skipNextSearchRef.current = true;
    }
    setQuery(item.mainText);
    setOpen(false);
    onSelectPlace?.(item);
  };

  return (
    <div ref={rootRef} className="relative z-20">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#E66B50]" />
        <input
          type="text"
          value={query}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="fb-input pr-10 pl-11 text-xs font-semibold shadow-sm"
          aria-label="Search map location"
        />
        {searching ? (
          <Loader2 className="absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 animate-spin text-[#E66B50]" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
              setOpen(false);
            }}
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#82786F] hover:bg-[#EDE5D8] hover:text-[#191817]"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {open && results.length > 0 ? (
        <ul className="absolute right-0 left-0 mt-1.5 max-h-60 overflow-y-auto rounded-[20px] border border-[#DFD5C5] bg-[#FAF7F1] p-1.5 shadow-[0_18px_40px_-14px_rgba(25,24,23,0.3)]">
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => handleChoose(item)}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-[14px] px-3 py-2 text-left transition hover:bg-[#EDE5D8]"
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
                <div className="min-w-0">
                  <p className="truncate font-display text-xs font-bold text-[#191817]">
                    {item.mainText}
                  </p>
                  {item.secondaryText || item.description ? (
                    <p className="truncate text-[11px] text-[#5C544D]">
                      {item.secondaryText || item.description}
                    </p>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ============================================================================
// LEAFLET HELPERS (Safe Fallback Engine)
// ============================================================================

function LeafletResizeHandler() {
  const map = useMap();
  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 120);
    const container = map.getContainer();
    let observer;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(container);
    }
    return () => {
      clearTimeout(timer);
      if (observer) observer.disconnect();
    };
  }, [map]);
  return null;
}

function LeafletBoundsController({
  points,
  singleZoom = 15,
  focusSeq = 0,
  openPopupMarker = null,
}) {
  const map = useMap();
  const signature = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
  const openPopupRef = useRef(openPopupMarker);
  openPopupRef.current = openPopupMarker;

  useEffect(() => {
    if (!points.length) return undefined;
    if (points.length === 1) {
      const targetLatLng = L.latLng(points[0].lat, points[0].lng);
      const nextZoom = Math.max(map.getZoom(), singleZoom);
      const triggerOpenPopup = () => {
        openPopupRef.current?.();
      };
      const alreadyClose =
        map.getCenter().distanceTo(targetLatLng) < 10 &&
        Math.abs(map.getZoom() - nextZoom) < 0.25;
      if (alreadyClose) {
        triggerOpenPopup();
        return undefined;
      }
      const onDragStart = () => {
        map.off('moveend', triggerOpenPopup);
      };
      map.once('dragstart', onDragStart);
      map.once('moveend', triggerOpenPopup);
      map.flyTo(targetLatLng, nextZoom, { duration: 0.55 });
      return () => {
        map.off('dragstart', onDragStart);
        map.off('moveend', triggerOpenPopup);
      };
    }
    const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
    map.fitBounds(bounds, { padding: [42, 42], maxZoom: 15, animate: true });
    return undefined;
  }, [map, signature, singleZoom, focusSeq]);

  return null;
}

function LeafletPickerEvents({ onPick, lat, lng }) {
  const map = useMap();
  useMapEvents({
    click(e) {
      onPick({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    },
  });
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      map.panTo([lat, lng], { animate: true });
    }
  }, [map, lat, lng]);
  return null;
}

function LeafletOverviewClickEvents({ onMapClick }) {
  useMapEvents({
    click(e) {
      if (e.originalEvent?.target?.closest?.('.markaz-custom-pin')) return;
      onMapClick?.({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    },
  });
  return null;
}

// ============================================================================
// SINGLE-CANVAS INTERACTIVE PICKER CANVAS (Reused by Inline & Full-Screen View)
// ============================================================================

function InteractivePickerCanvas({
  engine,
  googleMapsApi,
  styleMode,
  validLat,
  validLng,
  interactive,
  label,
  referenceMarkers,
  onPickCoords,
  onDowngradeFromGoogle,
  onDowngradeToLeaflet,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const pickerMarkerRef = useRef(null);
  const refMarkersRef = useRef([]);
  const leafletMarkerRef = useRef(null);
  const styleLoadedRef = useRef(false);
  const appliedStyleRef = useRef(styleMode);

  const onPickRef = useRef(onPickCoords);
  onPickRef.current = onPickCoords;
  const downgradeGoogleRef = useRef(onDowngradeFromGoogle);
  downgradeGoogleRef.current = onDowngradeFromGoogle;
  const downgradeLeafletRef = useRef(onDowngradeToLeaflet);
  downgradeLeafletRef.current = onDowngradeToLeaflet;

  const leafletIcon = useMemo(() => createLeafletPinIcon({ color: 'coral', pulse: true }), []);

  // 1) Google Maps Picker Engine
  useEffect(() => {
    if (engine !== 'google' || !googleMapsApi || !containerRef.current) return undefined;

    let map;
    let marker;
    let clickListener;
    let dragListener;
    let resizeObs;
    let resizeTimer;

    try {
      const maps = googleMapsApi;
      map = new maps.Map(containerRef.current, {
        center: { lat: validLat, lng: validLng },
        zoom: 16,
        mapTypeId: styleMode === 'satellite' ? 'hybrid' : 'roadmap',
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: true,
        clickableIcons: false,
        gestureHandling: 'greedy',
      });

      marker = new maps.Marker({
        position: { lat: validLat, lng: validLng },
        map,
        draggable: interactive,
        icon: createGooglePinIcon(maps, { color: 'coral', pulse: true }),
        title: label,
      });

      if (interactive) {
        dragListener = marker.addListener('dragend', () => {
          const pos = marker.getPosition();
          if (pos) onPickRef.current?.(pos.lat(), pos.lng());
        });

        clickListener = map.addListener('click', (e) => {
          if (!e?.latLng) return;
          const nextLat = e.latLng.lat();
          const nextLng = e.latLng.lng();
          marker.setPosition({ lat: nextLat, lng: nextLng });
          onPickRef.current?.(nextLat, nextLng);
        });
      }

      mapRef.current = map;
      pickerMarkerRef.current = marker;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => maps.event.trigger(map, 'resize'));
        resizeObs.observe(containerRef.current);
      }
      resizeTimer = setTimeout(() => maps.event.trigger(map, 'resize'), 140);
    } catch {
      downgradeGoogleRef.current?.();
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      if (clickListener) clickListener.remove();
      if (dragListener) dragListener.remove();
      refMarkersRef.current.forEach((m) => m.setMap?.(null));
      refMarkersRef.current = [];
      pickerMarkerRef.current?.setMap?.(null);
      pickerMarkerRef.current = null;
      mapRef.current = null;
    };
  }, [engine, googleMapsApi, interactive]);

  // 2) Ola Maps GL Picker Engine
  useEffect(() => {
    if (engine !== 'ola' || !containerRef.current) return undefined;

    let map;
    let resizeObs;
    let resizeTimer;
    styleLoadedRef.current = false;
    appliedStyleRef.current = styleMode;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        style: OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street,
        center: [validLng, validLat],
        zoom: 15.5,
        attributionControl: { compact: true, customAttribution: 'Ola Maps (Krutrim)' },
        transformRequest: transformOlaMapUrl,
      });

      map.addControl(new NavigationControl({ showCompass: false }), 'top-left');

      map.on('style.load', () => {
        styleLoadedRef.current = true;
      });

      map.on('error', (e) => {
        const status = e?.error?.status;
        if (status === 401 || status === 403) {
          downgradeLeafletRef.current?.();
          return;
        }
        if (!styleLoadedRef.current && !e?.sourceId && status >= 400) {
          downgradeLeafletRef.current?.();
        }
      });

      const el = createDomPinElement({ color: 'coral', pulse: true });
      const marker = new MapLibreMarker({ element: el, draggable: interactive })
        .setLngLat([validLng, validLat])
        .addTo(map);

      if (interactive) {
        marker.on('dragend', () => {
          const pos = marker.getLngLat();
          onPickRef.current?.(pos.lat, pos.lng);
        });

        map.on('click', (e) => {
          marker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
          onPickRef.current?.(e.lngLat.lat, e.lngLat.lng);
        });
      }

      mapRef.current = map;
      pickerMarkerRef.current = marker;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => map.resize());
        resizeObs.observe(containerRef.current);
      }
      resizeTimer = setTimeout(() => map.resize(), 120);
    } catch {
      downgradeLeafletRef.current?.();
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      refMarkersRef.current.forEach((m) => m.remove?.());
      refMarkersRef.current = [];
      pickerMarkerRef.current?.remove?.();
      map?.remove?.();
      mapRef.current = null;
      pickerMarkerRef.current = null;
    };
  }, [engine, interactive]);

  // Switch Street / Satellite style cleanly for both Google Maps & Ola Maps
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (engine === 'google') {
      map.setMapTypeId?.(styleMode === 'satellite' ? 'hybrid' : 'roadmap');
      return;
    }
    if (engine === 'ola') {
      if (appliedStyleRef.current === styleMode) return;
      appliedStyleRef.current = styleMode;
      map.setStyle?.(OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street);
    }
  }, [engine, styleMode]);

  // Sync external lat/lng prop changes
  useEffect(() => {
    const map = mapRef.current;
    const marker = pickerMarkerRef.current;
    if (!map || !marker) return;
    if (engine === 'google') {
      marker.setPosition?.({ lat: validLat, lng: validLng });
      map.panTo?.({ lat: validLat, lng: validLng });
      return;
    }
    if (engine === 'ola') {
      marker.setLngLat?.([validLng, validLat]);
      map.easeTo?.({ center: [validLng, validLat], duration: 420 });
    }
  }, [engine, validLat, validLng]);

  // Sync reference markers (e.g., Main Hostel when picking Beside Hostel spot)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const validRefs = referenceMarkers.filter((rm) => isStrictLatLng(rm?.lat, rm?.lng));

    if (engine === 'google' && googleMapsApi) {
      refMarkersRef.current.forEach((m) => m.setMap?.(null));
      refMarkersRef.current = validRefs.map((rm) => {
        const marker = new googleMapsApi.Marker({
          position: { lat: Number(rm.lat), lng: Number(rm.lng) },
          map,
          icon: createGooglePinIcon(googleMapsApi, { color: 'charcoal', pulse: false }),
          title: rm.name,
        });
        const info = new googleMapsApi.InfoWindow({
          content: buildPopupElement(rm, { showDirectionsLink: false }),
        });
        marker.addListener('click', () => info.open({ anchor: marker, map }));
        return marker;
      });
      return;
    }

    if (engine === 'ola') {
      refMarkersRef.current.forEach((m) => m.remove?.());
      refMarkersRef.current = validRefs.map((rm) => {
        const el = createDomPinElement({
          color: 'charcoal',
          label: rm.shortLabel || rm.name,
          badgeText: rm.badgeText || 'Main Hostel',
        });
        const popup = new MapLibrePopup({ offset: 18 }).setDOMContent(
          buildPopupElement(rm, { showDirectionsLink: false })
        );
        return new MapLibreMarker({ element: el })
          .setLngLat([Number(rm.lng), Number(rm.lat)])
          .setPopup(popup)
          .addTo(map);
      });
    }
  }, [engine, googleMapsApi, referenceMarkers]);

  if (engine === 'leaflet') {
    return (
      <MapContainer
        center={[validLat, validLng]}
        zoom={16}
        maxZoom={20}
        scrollWheelZoom={interactive}
        dragging={interactive}
        className="markaz-map z-0 h-full w-full"
      >
        <GoogleMapsTileLayer styleMode={styleMode} />
        <LeafletResizeHandler />
        {interactive && (
          <LeafletPickerEvents
            onPick={(c) => onPickRef.current?.(c.lat, c.lng)}
            lat={validLat}
            lng={validLng}
          />
        )}
        {referenceMarkers
          .filter((rm) => isStrictLatLng(rm?.lat, rm?.lng))
          .map((rm) => (
          <Marker
            key={`ref-${rm.id}`}
            position={[Number(rm.lat), Number(rm.lng)]}
            icon={createLeafletPinIcon({
              color: 'charcoal',
              label: rm.shortLabel || rm.name,
              badgeText: rm.badgeText || 'Main Hostel',
            })}
          >
            <Popup>
              <div className="font-display text-xs font-extrabold text-[#191817]">{rm.name}</div>
            </Popup>
          </Marker>
        ))}
        <Marker
          ref={leafletMarkerRef}
          position={[validLat, validLng]}
          draggable={interactive}
          icon={leafletIcon}
          eventHandlers={{
            dragend() {
              const m = leafletMarkerRef.current;
              if (m) {
                const p = m.getLatLng();
                onPickRef.current?.(p.lat, p.lng);
              }
            },
          }}
        >
          <Popup>
            <div className="font-display text-xs font-extrabold text-[#191817]">{label}</div>
            <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#E66B50]">
              {validLat.toFixed(5)}, {validLng.toFixed(5)}
            </div>
          </Popup>
        </Marker>
      </MapContainer>
    );
  }

  return (
    <div className="relative h-full w-full bg-[#EDE5D8]">
      {engine === 'google' && !googleMapsApi ? (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs font-bold text-[#5C544D]">
          <Loader2 className="h-4 w-4 animate-spin text-[#E66B50]" />
          <span>Loading Google Maps...</span>
        </div>
      ) : null}
      <div key={engine} ref={containerRef} className="h-full w-full" />
    </div>
  );
}

// ============================================================================
// INTERACTIVE LOCATION PICKER MAP (Google Maps + Search + Full-Screen Pinning)
// ============================================================================

export function LocationPickerMap({
  lat,
  lng,
  onChange,
  onConfirmPin,
  onPlaceDetails,
  heightClass = 'h-64',
  interactive = true,
  allowFullscreen = true,
  fullscreenTrigger = 0,
  fullscreenTitle = 'Pin Delivery Location',
  confirmLabel = 'Confirm Pin & Close',
  locationSummary = '',
  label = 'Selected Hostel Pin',
  referenceMarkers = [],
}) {
  const validLat = isStrictFiniteCoord(lat, -90, 90) ? Number(lat) : DEFAULT_CENTER[0];
  const validLng = isStrictFiniteCoord(lng, -180, 180) ? Number(lng) : DEFAULT_CENTER[1];

  const { engine, googleMapsApi, downgradeFromGoogle, downgradeToLeaflet } = useMapEngine();
  const [locating, setLocating] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');
  const [styleMode, setStyleMode] = useState('street');
  const [resolvedPlace, setResolvedPlace] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(() => Boolean(fullscreenTrigger > 0));

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onConfirmPinRef = useRef(onConfirmPin);
  onConfirmPinRef.current = onConfirmPin;
  const onPlaceDetailsRef = useRef(onPlaceDetails);
  onPlaceDetailsRef.current = onPlaceDetails;
  const geocodeSeqRef = useRef(0);
  const applyPendingResolveRef = useRef(false);

  useEffect(() => {
    if (fullscreenTrigger > 0 && allowFullscreen) {
      setFullscreenOpen(true);
    }
  }, [fullscreenTrigger, allowFullscreen]);

  // Capture Escape when full-screen overlay is open so underlying modals never close simultaneously
  useEffect(() => {
    if (!fullscreenOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyPendingResolveRef.current = false;
        setFullscreenOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [fullscreenOpen]);

  const handleCoordsSelected = useCallback(async (nextLat, nextLng, presetPlace = null) => {
    const cleanLat = Number(Number(nextLat).toFixed(6));
    const cleanLng = Number(Number(nextLng).toFixed(6));
    const seq = ++geocodeSeqRef.current;

    onChangeRef.current?.({ lat: cleanLat, lng: cleanLng });

    if (presetPlace) {
      applyPendingResolveRef.current = false;
      setResolving(false);
      setResolvedPlace(presetPlace);
      onPlaceDetailsRef.current?.({ lat: cleanLat, lng: cleanLng, ...presetPlace });
      return;
    }

    setResolvedPlace(null);
    setResolving(true);
    const info = await reverseGeocode(cleanLat, cleanLng);
    if (seq !== geocodeSeqRef.current) return;

    setResolving(false);
    if (info) {
      setResolvedPlace(info);
      if (applyPendingResolveRef.current) {
        applyPendingResolveRef.current = false;
        onPlaceDetailsRef.current?.({ lat: cleanLat, lng: cleanLng, ...info });
      }
    } else {
      setResolvedPlace(null);
      applyPendingResolveRef.current = false;
    }
  }, []);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGeoMsg('Geolocation is unavailable in this browser.');
      return;
    }
    const startSeq = geocodeSeqRef.current;
    setLocating(true);
    setGeoMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        if (geocodeSeqRef.current !== startSeq) return;
        void handleCoordsSelected(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setLocating(false);
        setGeoMsg('Could not access GPS. Search above or tap anywhere on the map.');
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleSearchSelect = (item) => {
    const formattedAddress = item.description || item.secondaryText || item.mainText;
    const landmark = item.mainText ? `Near ${item.mainText}` : '';
    void handleCoordsSelected(item.lat, item.lng, {
      formattedAddress,
      landmark,
      name: item.mainText,
      source: item.source || engine,
    });
  };

  const handleConfirmFullscreen = () => {
    const confirmedCoords = { lat: validLat, lng: validLng };
    if (resolvedPlace?.formattedAddress) {
      onPlaceDetailsRef.current?.({
        ...confirmedCoords,
        ...resolvedPlace,
      });
    } else if (resolving) {
      applyPendingResolveRef.current = true;
    }
    onConfirmPinRef.current?.(confirmedCoords);
    setFullscreenOpen(false);
  };

  const engineDisplayName = engine === 'ola' ? 'Ola Maps' : 'Google Maps';

  const resolvedSourceName =
    resolvedPlace?.source === 'google'
      ? 'Google Maps'
      : resolvedPlace?.source === 'ola'
        ? 'Ola Maps'
        : 'Map Lookup';

  const renderFloatingControls = (isFullscreenView) => (
    <div className="pointer-events-none absolute top-2.5 right-2.5 left-14 z-[400] flex flex-wrap items-center justify-end gap-1.5">
      {allowFullscreen && !isFullscreenView ? (
        <button
          type="button"
          onClick={() => setFullscreenOpen(true)}
          className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/95 px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-sm backdrop-blur-md transition hover:border-[#E66B50] hover:text-[#E66B50]"
          aria-label="Open full-screen map"
        >
          <Maximize2 className="h-3.5 w-3.5 text-[#E66B50]" />
          <span>Full Screen</span>
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => setStyleMode((s) => (s === 'street' ? 'satellite' : 'street'))}
        className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/95 px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-sm backdrop-blur-md transition hover:bg-[#EDE5D8]"
      >
        <Layers className="h-3.5 w-3.5 text-[#E66B50]" />
        <span>{styleMode === 'street' ? 'Satellite' : 'Street'}</span>
      </button>

      {interactive ? (
        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#191817] px-3.5 py-1.5 text-[11px] font-semibold text-[#FAF7F1] shadow-sm transition hover:bg-[#2E2A27] disabled:opacity-60"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#F3B34F]" />
          <span>{locating ? 'Locating...' : 'Use GPS'}</span>
        </button>
      ) : null}
    </div>
  );

  const fullscreenOverlay =
    fullscreenOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-fullscreen-map-overlay="true"
            role="dialog"
            aria-modal="true"
            aria-label={fullscreenTitle}
            className="fixed inset-0 z-[1200] flex h-[100dvh] w-screen flex-col bg-[#F5F0E7]"
          >
            {/* Full-screen top bar & search */}
            <div className="z-30 shrink-0 space-y-2.5 border-b border-[#DFD5C5] bg-[#FAF7F1] px-3 pt-3 pb-3 shadow-sm sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFullscreenOpen(false)}
                    className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] transition hover:bg-[#E3D8C6]"
                    aria-label="Close full-screen map"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-extrabold text-[#191817] sm:text-base">
                      {fullscreenTitle}
                    </h3>
                    <p className="truncate text-[11px] text-[#5C544D]">
                      Tap anywhere or drag pin • {engineDisplayName}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmFullscreen}
                  className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#E66B50] px-4 py-1.5 text-xs font-bold text-[#FAF7F1] shadow-sm transition hover:bg-[#D4583D]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Done</span>
                </button>
              </div>

              {interactive ? (
                <MapPlaceSearchBar
                  placeholder={`Search area, hostel, PG, flat, or road (${engineDisplayName})...`}
                  biasCenter={{ lat: validLat, lng: validLng }}
                  onSelectPlace={handleSearchSelect}
                />
              ) : null}
            </div>

            {/* Full-screen interactive map canvas */}
            <div className="relative isolate z-0 min-h-0 flex-1">
              <InteractivePickerCanvas
                key="fullscreen-canvas"
                engine={engine}
                googleMapsApi={googleMapsApi}
                styleMode={styleMode}
                validLat={validLat}
                validLng={validLng}
                interactive={interactive}
                label={label}
                referenceMarkers={referenceMarkers}
                onPickCoords={(nLat, nLng) => void handleCoordsSelected(nLat, nLng)}
                onDowngradeFromGoogle={downgradeFromGoogle}
                onDowngradeToLeaflet={downgradeToLeaflet}
              />

              {renderFloatingControls(true)}
            </div>

            {/* Full-screen bottom confirmation bar */}
            <div className="z-20 shrink-0 space-y-2.5 border-t border-[#DFD5C5] bg-[#FAF7F1] px-4 py-3 pb-safe sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1 text-[11px] font-semibold text-[#191817]">
                  <MapPin className="h-3 w-3 text-[#E66B50]" />
                  <span className="tabular-nums">
                    {validLat.toFixed(5)}, {validLng.toFixed(5)}
                  </span>
                </div>
                <a
                  href={getGoogleMapsSearchUrl(validLat, validLng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50] hover:text-[#E66B50]"
                >
                  <span>Open in Google Maps</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {resolving ? (
                <p className="flex items-center gap-1.5 text-xs font-medium text-[#5C544D]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E66B50]" />
                  <span>Finding address for pinned coordinates...</span>
                </p>
              ) : resolvedPlace?.formattedAddress ? (
                <div className="rounded-[14px] border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-2 text-xs">
                  <p className="text-[10px] font-bold tracking-[0.08em] text-[#E66B50] uppercase">
                    Pinned Address ({resolvedSourceName})
                  </p>
                  <p className="truncate font-semibold text-[#191817]">
                    {resolvedPlace.formattedAddress}
                  </p>
                </div>
              ) : (
                <p className="text-xs font-medium text-[#5C544D]">
                  {locationSummary
                    ? `${locationSummary} — tap the map or drag the pin, then confirm.`
                    : 'Tap anywhere on the map or drag the pin, then confirm to fill your details.'}
                </p>
              )}

              {geoMsg ? <p className="text-xs font-semibold text-[#B64D36]">{geoMsg}</p> : null}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(false)}
                  className="fb-btn-cream min-h-[44px] px-4 text-xs"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleConfirmFullscreen}
                  className="fb-btn-coral min-h-[44px] flex-1 text-xs"
                >
                  <Check className="h-4 w-4" />
                  <span>{confirmLabel}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative isolate z-0 space-y-2.5">
      {interactive && !fullscreenOpen ? (
        <MapPlaceSearchBar
          placeholder={`Search place, hostel, PG, street, or landmark (${engineDisplayName})...`}
          biasCenter={{ lat: validLat, lng: validLng }}
          onSelectPlace={handleSearchSelect}
        />
      ) : null}

      <div
        className={`relative isolate z-0 overflow-hidden rounded-[22px] border border-[#DFD5C5] shadow-[0_14px_30px_-18px_rgba(25,24,23,0.22)] ${heightClass}`}
      >
        {!fullscreenOpen ? (
          <InteractivePickerCanvas
            key="inline-canvas"
            engine={engine}
            googleMapsApi={googleMapsApi}
            styleMode={styleMode}
            validLat={validLat}
            validLng={validLng}
            interactive={interactive}
            label={label}
            referenceMarkers={referenceMarkers}
            onPickCoords={(nLat, nLng) => void handleCoordsSelected(nLat, nLng)}
            onDowngradeFromGoogle={downgradeFromGoogle}
            onDowngradeToLeaflet={downgradeToLeaflet}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#EDE5D8]/80 px-4 text-center text-xs font-bold text-[#5C544D]">
            <MapPin className="h-5 w-5 text-[#E66B50]" />
            <span>Pinning location in Full-Screen Map...</span>
          </div>
        )}

        {!fullscreenOpen ? renderFloatingControls(false) : null}

        {/* Bottom-left coordinate + Open in Google Maps pill */}
        <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/94 px-3 py-1 text-[11px] font-semibold text-[#191817] shadow-sm backdrop-blur-md">
            <MapPin className="h-3 w-3 text-[#E66B50]" />
            <span className="tabular-nums">
              {validLat.toFixed(5)}, {validLng.toFixed(5)}
            </span>
          </div>

          <a
            href={getGoogleMapsSearchUrl(validLat, validLng)}
            target="_blank"
            rel="noopener noreferrer"
            className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/95 px-3 py-1 text-[11px] font-bold text-[#191817] shadow-sm transition hover:border-[#E66B50] hover:text-[#E66B50]"
          >
            <span>Google Maps</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Resolved Address / Auto-Fill Helper Bar */}
      {resolving ? (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[#5C544D]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E66B50]" />
          <span>Finding address for pinned coordinates...</span>
        </p>
      ) : resolvedPlace?.formattedAddress ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1] px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold tracking-[0.08em] text-[#E66B50] uppercase">
              Pinned Address ({resolvedSourceName})
            </p>
            <p className="truncate font-semibold text-[#191817]">{resolvedPlace.formattedAddress}</p>
          </div>
          {onPlaceDetails ? (
            <button
              type="button"
              onClick={() =>
                onPlaceDetails({
                  lat: validLat,
                  lng: validLng,
                  ...resolvedPlace,
                })
              }
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#191817] px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1] transition hover:bg-[#E66B50]"
            >
              <Sparkles className="h-3 w-3 text-[#F3B34F]" />
              <span>Use Address</span>
            </button>
          ) : null}
        </div>
      ) : interactive ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C544D]">
          <span>Search above, tap map, or drag the coral pin to set exact coordinates.</span>
          {allowFullscreen ? (
            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#E66B50] hover:underline"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Open Full Screen</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {geoMsg ? <p className="text-xs font-semibold text-[#B64D36]">{geoMsg}</p> : null}

      {fullscreenOverlay}
    </div>
  );
}

// ============================================================================
// MULTI-MARKER OVERVIEW MAP (Admin, Rider, & Student Map Chooser)
// ============================================================================

export function HostelsOverviewMap({
  markers = [],
  heightClass = 'h-72',
  showDirectionsLink = false,
  showSearch = false,
  selectedId = null,
  focusTrigger = 0,
  pinZoom = 16.5,
  onSelectMarker,
  onMapClick,
  tempPin = null,
}) {
  const validMarkers = useMemo(
    () => markers.filter((m) => isStrictLatLng(m?.lat, m?.lng)),
    [markers]
  );

  const { engine, googleMapsApi, downgradeFromGoogle, downgradeToLeaflet } = useMapEngine();
  const [styleMode, setStyleMode] = useState('street');
  const [flyTarget, setFlyTarget] = useState(null);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerInstancesRef = useRef([]);
  const tempMarkerRef = useRef(null);
  const googleInfoWindowRef = useRef(null);
  const leafletMarkerRefs = useRef({});
  const flySeqRef = useRef(0);
  const styleLoadedRef = useRef(false);
  const appliedStyleRef = useRef(styleMode);

  const onSelectRef = useRef(onSelectMarker);
  onSelectRef.current = onSelectMarker;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const validMarkersRef = useRef(validMarkers);
  validMarkersRef.current = validMarkers;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const center = validMarkers.length
    ? [Number(validMarkers[0].lat), Number(validMarkers[0].lng)]
    : DEFAULT_CENTER;

  const focusMarker = useCallback(
    (marker, { openPopup = false } = {}) => {
      if (!marker || !isStrictLatLng(marker.lat, marker.lng)) {
        return;
      }
      flySeqRef.current += 1;
      setFlyTarget({
        lat: Number(marker.lat),
        lng: Number(marker.lng),
        zoom: pinZoom,
        markerId: marker.id,
        openPopup,
        seq: flySeqRef.current,
      });
    },
    [pinZoom]
  );

  const handleResetAllPins = useCallback(() => {
    setFlyTarget(null);
    if (engine === 'leaflet') {
      Object.values(leafletMarkerRefs.current).forEach((marker) => marker?.closePopup?.());
      return;
    }

    const map = mapRef.current;
    if (!map || !validMarkers.length) return;

    if (engine === 'google' && googleMapsApi) {
      googleInfoWindowRef.current?.close?.();
      if (validMarkers.length === 1) {
        map.panTo({ lat: Number(validMarkers[0].lat), lng: Number(validMarkers[0].lng) });
        map.setZoom(15);
        return;
      }
      const bounds = new googleMapsApi.LatLngBounds();
      validMarkers.forEach((m) =>
        bounds.extend({ lat: Number(m.lat), lng: Number(m.lng) })
      );
      googleMapsApi.event.addListenerOnce(map, 'bounds_changed', () => {
        if ((map.getZoom() || 0) > 16) map.setZoom(16);
      });
      map.fitBounds(bounds, 48);
      return;
    }

    markerInstancesRef.current.forEach((entry) => {
      if (entry.popup.isOpen()) entry.marker.togglePopup();
    });
    if (validMarkers.length === 1) {
      map.easeTo({
        center: [Number(validMarkers[0].lng), Number(validMarkers[0].lat)],
        zoom: 15,
        duration: 450,
      });
      return;
    }
    const bounds = new LngLatBounds();
    validMarkers.forEach((m) => bounds.extend([Number(m.lng), Number(m.lat)]));
    map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
  }, [engine, googleMapsApi, validMarkers]);

  // 1) Initialize Google Maps Overview
  useEffect(() => {
    if (engine !== 'google' || !googleMapsApi || !containerRef.current) return undefined;

    let map;
    let clickListener;
    let resizeObs;
    let resizeTimer;

    try {
      const maps = googleMapsApi;
      map = new maps.Map(containerRef.current, {
        center: { lat: center[0], lng: center[1] },
        zoom: 13,
        mapTypeId: styleMode === 'satellite' ? 'hybrid' : 'roadmap',
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: true,
        clickableIcons: false,
        gestureHandling: 'greedy',
      });

      googleInfoWindowRef.current = new maps.InfoWindow();

      clickListener = map.addListener('click', (e) => {
        if (!e?.latLng || !onMapClickRef.current) return;
        onMapClickRef.current({
          lat: Number(e.latLng.lat().toFixed(6)),
          lng: Number(e.latLng.lng().toFixed(6)),
        });
      });

      mapRef.current = map;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => maps.event.trigger(map, 'resize'));
        resizeObs.observe(containerRef.current);
      }
      resizeTimer = setTimeout(() => maps.event.trigger(map, 'resize'), 140);
    } catch {
      downgradeFromGoogle();
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      if (clickListener) clickListener.remove();
      googleInfoWindowRef.current?.close?.();
      googleInfoWindowRef.current = null;
      markerInstancesRef.current.forEach((entry) => entry.marker?.setMap?.(null));
      markerInstancesRef.current = [];
      tempMarkerRef.current?.setMap?.(null);
      tempMarkerRef.current = null;
      mapRef.current = null;
    };
  }, [engine, googleMapsApi, downgradeFromGoogle]);

  // 2) Initialize MapLibre + Ola Maps Overview
  useEffect(() => {
    if (engine !== 'ola' || !containerRef.current) return undefined;

    let map;
    let resizeObs;
    let resizeTimer;
    styleLoadedRef.current = false;
    appliedStyleRef.current = styleMode;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        style: OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street,
        center: [center[1], center[0]],
        zoom: 13,
        attributionControl: { compact: true, customAttribution: 'Ola Maps (Krutrim)' },
        transformRequest: transformOlaMapUrl,
      });

      map.addControl(new NavigationControl({ showCompass: false }), 'top-left');

      map.on('style.load', () => {
        styleLoadedRef.current = true;
      });

      map.on('error', (e) => {
        const status = e?.error?.status;
        if (status === 401 || status === 403) {
          downgradeToLeaflet();
          return;
        }
        if (!styleLoadedRef.current && !e?.sourceId && status >= 400) {
          downgradeToLeaflet();
        }
      });

      map.on('click', (e) => {
        if (e.originalEvent?.target?.closest?.('[data-markaz-pin="true"]')) return;
        onMapClickRef.current?.({
          lat: Number(e.lngLat.lat.toFixed(6)),
          lng: Number(e.lngLat.lng.toFixed(6)),
        });
      });

      mapRef.current = map;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => map.resize());
        resizeObs.observe(containerRef.current);
      }
      resizeTimer = setTimeout(() => map.resize(), 120);
    } catch {
      downgradeToLeaflet();
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      markerInstancesRef.current.forEach((entry) => entry.marker?.remove?.());
      markerInstancesRef.current = [];
      tempMarkerRef.current?.remove?.();
      tempMarkerRef.current = null;
      map?.remove?.();
      mapRef.current = null;
    };
  }, [engine, downgradeToLeaflet]);

  // Style toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (engine === 'google') {
      map.setMapTypeId?.(styleMode === 'satellite' ? 'hybrid' : 'roadmap');
      return;
    }
    if (engine === 'ola') {
      if (appliedStyleRef.current === styleMode) return;
      appliedStyleRef.current = styleMode;
      map.setStyle?.(OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street);
    }
  }, [engine, styleMode]);

  // Sync markers list (Google Maps & Ola Maps)
  const markersSignature = validMarkers
    .map(
      (m) =>
        `${m.id}:${Number(m.lat).toFixed(6)},${Number(m.lng).toFixed(6)}:${m.name || ''}:${m.shortLabel || ''}:${m.address || ''}:${m.landmark || ''}:${m.pickup_phone || ''}:${m.pickup_phone_2 || ''}:${m.parentName || ''}:${m.color || ''}:${m.badgeText || ''}:${m.pulse ? 1 : 0}`
    )
    .join('|');

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (engine === 'google' && googleMapsApi) {
      markerInstancesRef.current.forEach((entry) => entry.marker?.setMap?.(null));
      markerInstancesRef.current = validMarkers.map((m) => {
        const isSelected = Boolean(selectedIdRef.current && m.id === selectedIdRef.current);
        const marker = new googleMapsApi.Marker({
          position: { lat: Number(m.lat), lng: Number(m.lng) },
          map,
          icon: createGooglePinIcon(googleMapsApi, buildHostelPinOptions(m, isSelected)),
          title: m.name,
          zIndex: isSelected ? 20 : 1,
        });

        marker.addListener('click', () => {
          focusMarker(m, { openPopup: false });
          if (googleInfoWindowRef.current) {
            googleInfoWindowRef.current.setContent(
              buildPopupElement(m, {
                showDirectionsLink,
                isSelected: Boolean(selectedIdRef.current && m.id === selectedIdRef.current),
                onSelectMarker: onSelectRef.current,
              })
            );
            googleInfoWindowRef.current.open({ anchor: marker, map });
          }
          onSelectRef.current?.(m);
        });

        return { marker, m };
      });
      return;
    }

    if (engine === 'ola') {
      markerInstancesRef.current.forEach((entry) => entry.marker?.remove?.());
      markerInstancesRef.current = validMarkers.map((m) => {
        const isSelected = Boolean(selectedIdRef.current && m.id === selectedIdRef.current);
        const el = document.createElement('div');
        const popup = new MapLibrePopup({ offset: 18 });
        const entry = { marker: null, m, el, popup };
        syncMapLibreMarkerVisuals(entry, {
          isSelected,
          showDirectionsLink,
          onSelectMarker: onSelectRef.current,
        });

        el.addEventListener('click', (e) => {
          e.stopPropagation();
          focusMarker(m, { openPopup: false });
          onSelectRef.current?.(m);
        });

        entry.marker = new MapLibreMarker({ element: el })
          .setLngLat([Number(m.lng), Number(m.lat)])
          .setPopup(popup)
          .addTo(map);

        return entry;
      });
    }
  }, [engine, googleMapsApi, markersSignature, showDirectionsLink, focusMarker]);

  // Sync optional temporary tapped pin (Google & Ola)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (engine === 'google' && googleMapsApi) {
      tempMarkerRef.current?.setMap?.(null);
      tempMarkerRef.current = null;
      if (tempPin && Number.isFinite(Number(tempPin.lat)) && Number.isFinite(Number(tempPin.lng))) {
        tempMarkerRef.current = new googleMapsApi.Marker({
          position: { lat: Number(tempPin.lat), lng: Number(tempPin.lng) },
          map,
          icon: createGooglePinIcon(googleMapsApi, { color: 'coral', pulse: true }),
          title: tempPin.label || 'Custom Pinned Location',
          zIndex: 30,
        });
      }
      return;
    }

    if (engine === 'ola') {
      tempMarkerRef.current?.remove?.();
      tempMarkerRef.current = null;
      if (tempPin && Number.isFinite(Number(tempPin.lat)) && Number.isFinite(Number(tempPin.lng))) {
        const el = createDomPinElement({
          color: 'coral',
          label: tempPin.label || 'New Pin',
          badgeText: 'Tap',
          pulse: true,
        });
        tempMarkerRef.current = new MapLibreMarker({ element: el })
          .setLngLat([Number(tempPin.lng), Number(tempPin.lat)])
          .addTo(map);
      }
    }
  }, [engine, googleMapsApi, tempPin?.lat, tempPin?.lng, tempPin?.label]);

  // Update selected pin visuals in-place without unmounting open popups
  useEffect(() => {
    if (engine === 'google' && googleMapsApi) {
      markerInstancesRef.current.forEach((entry) => {
        const isSelected = Boolean(selectedId && entry.m.id === selectedId);
        entry.marker?.setIcon?.(
          createGooglePinIcon(googleMapsApi, buildHostelPinOptions(entry.m, isSelected))
        );
        entry.marker?.setZIndex?.(isSelected ? 20 : 1);
      });
      return;
    }

    if (engine === 'ola') {
      markerInstancesRef.current.forEach((entry) => {
        const isSelected = Boolean(selectedId && entry.m.id === selectedId);
        syncMapLibreMarkerVisuals(entry, {
          isSelected,
          showDirectionsLink,
          onSelectMarker: onSelectRef.current,
        });
      });
    }
  }, [engine, googleMapsApi, selectedId, showDirectionsLink]);

  // Fit bounds when marker positions change
  const boundsSignature = validMarkers
    .map((m) => `${Number(m.lat).toFixed(4)},${Number(m.lng).toFixed(4)}`)
    .join('|');

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !validMarkers.length) return;

    if (engine === 'google' && googleMapsApi) {
      if (validMarkers.length === 1) {
        map.panTo({ lat: Number(validMarkers[0].lat), lng: Number(validMarkers[0].lng) });
        map.setZoom(15);
        return;
      }
      const bounds = new googleMapsApi.LatLngBounds();
      validMarkers.forEach((m) => bounds.extend({ lat: Number(m.lat), lng: Number(m.lng) }));
      googleMapsApi.event.addListenerOnce(map, 'bounds_changed', () => {
        if ((map.getZoom() || 0) > 16) map.setZoom(16);
      });
      map.fitBounds(bounds, 48);
      return;
    }

    if (engine === 'ola') {
      if (validMarkers.length === 1) {
        map.easeTo({
          center: [Number(validMarkers[0].lng), Number(validMarkers[0].lat)],
          zoom: 15,
          duration: 450,
        });
        return;
      }
      const bounds = new LngLatBounds();
      validMarkers.forEach((m) => bounds.extend([Number(m.lng), Number(m.lat)]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
    }
  }, [engine, googleMapsApi, boundsSignature]);

  // Zoom cleanly to the chosen hostel whenever caller explicitly triggers focus
  useEffect(() => {
    if (!focusTrigger) return;
    const activeId = selectedIdRef.current;
    if (!activeId) return;
    const match = validMarkersRef.current.find((m) => m.id === activeId);
    if (match) {
      focusMarker(match, { openPopup: true });
    }
  }, [focusTrigger, focusMarker]);

  // Fly map when search bar chooses an area or user taps a hostel pin/card
  useEffect(() => {
    if (!flyTarget || engine === 'leaflet') return;
    const map = mapRef.current;
    if (!map) return;

    if (engine === 'google' && googleMapsApi) {
      const targetZoom = Math.max(map.getZoom() || 13, Math.round(flyTarget.zoom || pinZoom));
      map.panTo({ lat: flyTarget.lat, lng: flyTarget.lng });
      map.setZoom(targetZoom);
      if (flyTarget.openPopup && flyTarget.markerId && googleInfoWindowRef.current) {
        const entry = markerInstancesRef.current.find((e) => e.m.id === flyTarget.markerId);
        if (entry) {
          googleInfoWindowRef.current.setContent(
            buildPopupElement(entry.m, {
              showDirectionsLink,
              isSelected: Boolean(selectedIdRef.current && entry.m.id === selectedIdRef.current),
              onSelectMarker: onSelectRef.current,
            })
          );
          googleInfoWindowRef.current.open({ anchor: entry.marker, map });
        }
      }
      return;
    }

    if (engine === 'ola') {
      const targetZoom = Math.max(map.getZoom(), flyTarget.zoom || pinZoom);
      map.flyTo({
        center: [flyTarget.lng, flyTarget.lat],
        zoom: targetZoom,
        duration: 650,
        essential: true,
      });
      if (flyTarget.openPopup && flyTarget.markerId) {
        markerInstancesRef.current.forEach((entry) => {
          if (entry.m.id === flyTarget.markerId) {
            if (!entry.popup.isOpen()) entry.marker.togglePopup();
          } else if (entry.popup.isOpen()) {
            entry.marker.togglePopup();
          }
        });
      }
    }
  }, [flyTarget, engine, googleMapsApi, pinZoom, showDirectionsLink]);

  return (
    <div className="relative isolate z-0 space-y-2.5">
      {showSearch ? (
        <MapPlaceSearchBar
          placeholder="Jump map to any area, landmark, or road..."
          biasCenter={{ lat: center[0], lng: center[1] }}
          onSelectPlace={(item) => {
            flySeqRef.current += 1;
            setFlyTarget({
              lat: item.lat,
              lng: item.lng,
              zoom: 15.5,
              seq: flySeqRef.current,
            });
          }}
        />
      ) : null}

      <div
        className={`relative isolate z-0 overflow-hidden rounded-[24px] border border-[#DFD5C5] shadow-[0_18px_36px_-22px_rgba(25,24,23,0.22)] ${heightClass}`}
      >
        {engine !== 'leaflet' ? (
          <div className="relative h-full w-full bg-[#EDE5D8]">
            {engine === 'google' && !googleMapsApi ? (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs font-bold text-[#5C544D]">
                <Loader2 className="h-4 w-4 animate-spin text-[#E66B50]" />
                <span>Loading Google Maps...</span>
              </div>
            ) : null}
            <div key={engine} ref={containerRef} className="h-full w-full" />
          </div>
        ) : (
          <MapContainer
            center={flyTarget ? [flyTarget.lat, flyTarget.lng] : center}
            zoom={13}
            maxZoom={20}
            scrollWheelZoom={true}
            className="markaz-map z-0 h-full w-full"
          >
            <GoogleMapsTileLayer styleMode={styleMode} />
            <LeafletResizeHandler />
            {onMapClick ? (
              <LeafletOverviewClickEvents onMapClick={(c) => onMapClickRef.current?.(c)} />
            ) : null}
            <LeafletBoundsController
              points={
                flyTarget
                  ? [{ lat: flyTarget.lat, lng: flyTarget.lng }]
                  : validMarkers.map((m) => ({ lat: Number(m.lat), lng: Number(m.lng) }))
              }
              singleZoom={flyTarget ? Math.round(flyTarget.zoom || pinZoom) : 15}
              focusSeq={flyTarget?.seq || 0}
              openPopupMarker={
                flyTarget?.openPopup && flyTarget?.markerId
                  ? () => leafletMarkerRefs.current[flyTarget.markerId]?.openPopup()
                  : null
              }
            />
            {tempPin && Number.isFinite(Number(tempPin.lat)) && Number.isFinite(Number(tempPin.lng)) ? (
              <Marker
                key="temp-pin"
                position={[Number(tempPin.lat), Number(tempPin.lng)]}
                icon={createLeafletPinIcon({
                  color: 'coral',
                  label: tempPin.label || 'New Pin',
                  badgeText: 'Tap',
                  pulse: true,
                })}
                zIndexOffset={700}
              />
            ) : null}
            {validMarkers.map((m) => {
              const isSelected = Boolean(selectedId && m.id === selectedId);
              const icon = createLeafletPinIcon(buildHostelPinOptions(m, isSelected));
              return (
                <Marker
                  key={m.id}
                  ref={(instance) => {
                    if (instance) {
                      leafletMarkerRefs.current[m.id] = instance;
                    } else {
                      delete leafletMarkerRefs.current[m.id];
                    }
                  }}
                  position={[Number(m.lat), Number(m.lng)]}
                  icon={icon}
                  zIndexOffset={isSelected ? 500 : 0}
                  eventHandlers={{
                    click() {
                      focusMarker(m, { openPopup: false });
                      onSelectMarker?.(m);
                    },
                  }}
                >
                  <Popup>
                    <div className="min-w-[190px] space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-xs font-extrabold text-[#191817]">
                          {m.name}
                        </h4>
                        {m.badgeText ? (
                          <span className="shrink-0 rounded-full bg-[#E66B50] px-2.5 py-0.5 text-[10px] font-bold text-[#FAF7F1]">
                            {m.badgeText}
                          </span>
                        ) : null}
                      </div>
                      {m.parentName ? (
                        <p className="text-[10.5px] font-bold text-[#8B5A12]">
                          Under: {m.parentName}
                        </p>
                      ) : null}
                      {m.address ? (
                        <p className="text-[11px] leading-snug text-[#5C544D]">{m.address}</p>
                      ) : null}
                      {m.landmark ? (
                        <p className="text-[11px] font-semibold text-[#B64D36]">
                          Landmark: {m.landmark}
                        </p>
                      ) : null}
                      {onSelectMarker && !showDirectionsLink ? (
                        <button
                          type="button"
                          onClick={() => onSelectMarker(m)}
                          className="mt-1 inline-flex w-full cursor-pointer items-center justify-center rounded-full bg-[#E66B50] px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1] transition hover:bg-[#D4583D]"
                        >
                          {isSelected ? 'Selected Location' : 'Choose This Location'}
                        </button>
                      ) : null}
                      {showDirectionsLink ? (
                        <div className="space-y-1.5 pt-1">
                          {sanitizeTel(m.pickup_phone) || sanitizeTel(m.pickup_phone_2) ? (
                            <div className="flex flex-wrap gap-1.5">
                              {sanitizeTel(m.pickup_phone) ? (
                                <a
                                  href={`tel:${sanitizeTel(m.pickup_phone)}`}
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-1.5 text-[10.5px] font-bold text-[#191817]"
                                >
                                  <span>Call 1</span>
                                </a>
                              ) : null}
                              {sanitizeTel(m.pickup_phone_2) ? (
                                <a
                                  href={`tel:${sanitizeTel(m.pickup_phone_2)}`}
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-1.5 text-[10.5px] font-bold text-[#191817]"
                                >
                                  <span>Call 2</span>
                                </a>
                              ) : null}
                            </div>
                          ) : null}
                          <a
                            href={getGoogleMapsDirectionsUrl(m.lat, m.lng)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3 py-2 text-[11px] font-semibold text-[#FAF7F1] transition hover:bg-[#E66B50]"
                          >
                            <span>Get Directions</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      ) : null}
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        )}

        {/* Top-right All Pins reset & Street / Satellite switcher */}
        <div className="pointer-events-none absolute top-2.5 right-2.5 z-[400] flex items-center gap-1.5">
          {validMarkers.length > 1 && flyTarget ? (
            <button
              type="button"
              onClick={handleResetAllPins}
              className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#191817]/92 px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1] shadow-sm backdrop-blur-md transition hover:bg-[#E66B50]"
              title="Zoom back out to see all hostel pins"
            >
              <Maximize2 className="h-3 w-3 text-[#F3B34F]" />
              <span>All Pins</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setStyleMode((s) => (s === 'street' ? 'satellite' : 'street'))}
            className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/94 px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-sm backdrop-blur-md transition hover:bg-[#EDE5D8]"
          >
            <Layers className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>{styleMode === 'street' ? 'Satellite' : 'Street'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
