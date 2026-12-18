import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  isOlaMapsConfigured,
  OLA_MAP_STYLES,
  reverseGeocode,
  searchPlaces,
  transformOlaMapUrl,
} from '../services/olaMapsService';

const DEFAULT_CENTER = [12.9716, 77.6095]; // [lat, lng]
const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeTel(phone) {
  return String(phone || '').replace(/[^+\d]/g, '');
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

function getPinHtml({ color = 'coral', badgeText = '', label = '', pulse = false }) {
  const bg =
    color === 'amber'
      ? '#F3B34F'
      : color === 'charcoal' || color === 'emerald'
        ? '#191817'
        : '#E66B50';
  const ring =
    color === 'amber'
      ? 'rgba(243, 179, 79, 0.36)'
      : color === 'charcoal' || color === 'emerald'
        ? 'rgba(25, 24, 23, 0.22)'
        : 'rgba(230, 107, 80, 0.34)';

  const badgeHtml = badgeText
    ? `<span style="margin-left:4px;background:#E66B50;color:#FAF7F1;border-radius:9999px;padding:1px 6px;font-size:9px;font-weight:800;flex-shrink:0;">${escapeHtml(badgeText)}</span>`
    : '';

  const labelHtml = label
    ? `<div style="margin-top:3px;max-width:142px;white-space:nowrap;background:#FAF7F1;color:#191817;border:1px solid #DFD5C5;border-radius:9999px;padding:2px 8px;font-size:10px;font-weight:700;box-shadow:0 6px 14px rgba(25,24,23,0.18);display:inline-flex;align-items:center;"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(label)}</span>${badgeHtml}</div>`
    : '';

  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
      <div style="width:26px;height:26px;border-radius:9999px;background:${bg};border:3px solid #FAF7F1;box-shadow:0 0 0 ${pulse ? '7px' : '5px'} ${ring}, 0 6px 14px rgba(25,24,23,0.3);display:flex;align-items:center;justify-content:center;">
        <div style="width:7px;height:7px;border-radius:9999px;background:${color === 'amber' ? '#191817' : '#FAF7F1'};"></div>
      </div>
      ${labelHtml}
    </div>
  `;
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
  wrapper.innerHTML = getPinHtml(opts).trim();
  return wrapper.firstElementChild;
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
    if (m.pickup_phone || m.pickup_phone_2) {
      html += `<div style="display:flex;gap:6px;margin-top:8px;">`;
      if (m.pickup_phone) {
        html += `<a href="tel:${escapeHtml(sanitizeTel(m.pickup_phone))}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:9999px;border:1px solid #DFD5C5;background:#EDE5D8;padding:6px 10px;font-size:10.5px;font-weight:700;color:#191817;text-decoration:none;">Call 1</a>`;
      }
      if (m.pickup_phone_2) {
        html += `<a href="tel:${escapeHtml(sanitizeTel(m.pickup_phone_2))}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:9999px;border:1px solid #DFD5C5;background:#EDE5D8;padding:6px 10px;font-size:10.5px;font-weight:700;color:#191817;text-decoration:none;">Call 2</a>`;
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
 * Google-Maps-style Search & Autocomplete Bar powered by Ola Maps (with OSM fallback).
 */
export function MapPlaceSearchBar({
  placeholder = 'Search area, hostel, street, or landmark...',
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
    skipNextSearchRef.current = true;
    setQuery(item.mainText);
    setOpen(false);
    onSelectPlace?.(item);
  };

  return (
    <div ref={rootRef} className="relative z-[500]">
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
        <ul className="absolute right-0 left-0 mt-1.5 max-h-56 overflow-y-auto rounded-[20px] border border-[#DFD5C5] bg-[#FAF7F1] p-1.5 shadow-[0_18px_40px_-14px_rgba(25,24,23,0.3)]">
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
// LEAFLET FALLBACK HELPERS (Used automatically if WebGL or Ola Maps unavailable)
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
      map.once('moveend', triggerOpenPopup);
      map.flyTo(targetLatLng, nextZoom, { duration: 0.55 });
      return () => {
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

// ============================================================================
// INTERACTIVE LOCATION PICKER MAP (Ola Maps GL + Search + Reverse Geocode)
// ============================================================================

export function LocationPickerMap({
  lat,
  lng,
  onChange,
  onPlaceDetails,
  heightClass = 'h-64',
  interactive = true,
  label = 'Selected Hostel Pin',
  referenceMarkers = [],
}) {
  const validLat = Number.isFinite(Number(lat)) ? Number(lat) : DEFAULT_CENTER[0];
  const validLng = Number.isFinite(Number(lng)) ? Number(lng) : DEFAULT_CENTER[1];

  const [locating, setLocating] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');
  const [styleMode, setStyleMode] = useState('street');
  const [resolvedPlace, setResolvedPlace] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [useLeafletFallback, setUseLeafletFallback] = useState(
    () => !isOlaMapsConfigured() || !isWebGLAvailable()
  );

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const pickerMarkerRef = useRef(null);
  const refMarkersRef = useRef([]);
  const leafletMarkerRef = useRef(null);
  const styleLoadedRef = useRef(false);
  const appliedStyleRef = useRef(styleMode);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const handleCoordsSelected = useCallback(async (nextLat, nextLng, presetPlace = null) => {
    const cleanLat = Number(Number(nextLat).toFixed(6));
    const cleanLng = Number(Number(nextLng).toFixed(6));
    onChangeRef.current?.({ lat: cleanLat, lng: cleanLng });

    if (presetPlace) {
      setResolvedPlace(presetPlace);
      onPlaceDetails?.({ lat: cleanLat, lng: cleanLng, ...presetPlace });
      return;
    }

    setResolving(true);
    const info = await reverseGeocode(cleanLat, cleanLng);
    setResolving(false);
    if (info) {
      setResolvedPlace(info);
    }
  }, [onPlaceDetails]);

  // Initialize MapLibre + Ola Maps vector map
  useEffect(() => {
    if (useLeafletFallback || !containerRef.current) return undefined;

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
        zoom: 15,
        attributionControl: { compact: true, customAttribution: 'Ola Maps (Krutrim)' },
        transformRequest: transformOlaMapUrl,
      });

      map.addControl(new NavigationControl({ showCompass: false }), 'top-left');

      map.on('style.load', () => {
        styleLoadedRef.current = true;
      });

      map.on('error', (e) => {
        const status = e?.error?.status;
        // Auth errors or fatal style load failures should fall back cleanly to Leaflet;
        // sparse 404 overlay vector tiles (e.g. vectordata/street) must not trigger fallback.
        if (status === 401 || status === 403) {
          setUseLeafletFallback(true);
          return;
        }
        if (!styleLoadedRef.current && !e?.sourceId && status >= 400) {
          setUseLeafletFallback(true);
        }
      });

      const el = createDomPinElement({ color: 'coral', pulse: true });
      const marker = new MapLibreMarker({ element: el, draggable: interactive })
        .setLngLat([validLng, validLat])
        .addTo(map);

      if (interactive) {
        marker.on('dragend', () => {
          const pos = marker.getLngLat();
          void handleCoordsSelected(pos.lat, pos.lng);
        });

        map.on('click', (e) => {
          marker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
          void handleCoordsSelected(e.lngLat.lat, e.lngLat.lng);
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
      setUseLeafletFallback(true);
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      refMarkersRef.current.forEach((m) => m.remove());
      refMarkersRef.current = [];
      pickerMarkerRef.current?.remove();
      map?.remove();
      mapRef.current = null;
      pickerMarkerRef.current = null;
    };
  }, [useLeafletFallback]);

  // Switch Street / Satellite style
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useLeafletFallback) return;
    if (appliedStyleRef.current === styleMode) return;
    appliedStyleRef.current = styleMode;
    const nextUrl = OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street;
    map.setStyle(nextUrl);
  }, [styleMode, useLeafletFallback]);

  // Sync external lat/lng prop changes
  useEffect(() => {
    const map = mapRef.current;
    const marker = pickerMarkerRef.current;
    if (!map || !marker || useLeafletFallback) return;
    marker.setLngLat([validLng, validLat]);
    map.easeTo({ center: [validLng, validLat], duration: 450 });
  }, [validLat, validLng, useLeafletFallback]);

  // Sync reference markers (e.g., Main Hostel when picking Beside Hostel spot)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useLeafletFallback) return;
    refMarkersRef.current.forEach((m) => m.remove());
    refMarkersRef.current = referenceMarkers
      .filter((rm) => Number.isFinite(Number(rm.lat)) && Number.isFinite(Number(rm.lng)))
      .map((rm) => {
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
  }, [referenceMarkers, useLeafletFallback]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGeoMsg('Geolocation is unavailable in this browser.');
      return;
    }
    setLocating(true);
    setGeoMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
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
    });
  };

  const leafletIcon = useMemo(() => createLeafletPinIcon({ color: 'coral', pulse: true }), []);

  return (
    <div className="space-y-2.5">
      {interactive ? (
        <MapPlaceSearchBar
          placeholder="Search place, hostel, street, or landmark (Ola Maps)..."
          biasCenter={{ lat: validLat, lng: validLng }}
          onSelectPlace={handleSearchSelect}
        />
      ) : null}

      <div
        className={`relative isolate z-0 overflow-hidden rounded-[22px] border border-[#DFD5C5] shadow-[0_14px_30px_-18px_rgba(25,24,23,0.22)] ${heightClass}`}
      >
        {!useLeafletFallback ? (
          <div ref={containerRef} className="h-full w-full" />
        ) : (
          <MapContainer
            center={[validLat, validLng]}
            zoom={15}
            scrollWheelZoom={interactive}
            dragging={interactive}
            className="markaz-map z-0 h-full w-full"
          >
            <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} />
            <LeafletResizeHandler />
            {interactive && (
              <LeafletPickerEvents
                onPick={(c) => void handleCoordsSelected(c.lat, c.lng)}
                lat={validLat}
                lng={validLng}
              />
            )}
            {referenceMarkers.map((rm) => (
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
                  <div className="font-display text-xs font-extrabold text-[#191817]">
                    {rm.name}
                  </div>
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
                    void handleCoordsSelected(p.lat, p.lng);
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
        )}

        {/* Top-right floating map controls */}
        <div className="pointer-events-none absolute top-2.5 right-2.5 left-12 z-[400] flex flex-wrap items-center justify-end gap-1.5">
          {!useLeafletFallback ? (
            <button
              type="button"
              onClick={() => setStyleMode((s) => (s === 'street' ? 'satellite' : 'street'))}
              className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/94 px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-sm backdrop-blur-md transition hover:bg-[#EDE5D8]"
            >
              <Layers className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>{styleMode === 'street' ? 'Satellite' : 'Street'}</span>
            </button>
          ) : null}

          {interactive && (
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locating}
              className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#191817] px-3.5 py-1.5 text-[11px] font-semibold text-[#FAF7F1] shadow-sm transition hover:bg-[#2E2A27] disabled:opacity-60"
            >
              <Crosshair className="h-3.5 w-3.5 text-[#F3B34F]" />
              {locating ? 'Locating...' : 'Use GPS'}
            </button>
          )}
        </div>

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
              Pinned Address ({resolvedPlace.source === 'ola' ? 'Ola Maps' : 'Map Lookup'})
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
        <p className="text-xs text-[#5C544D]">
          Search above, tap anywhere on the map, or drag the coral pin to set exact coordinates.
        </p>
      ) : null}

      {geoMsg ? <p className="text-xs font-semibold text-[#B64D36]">{geoMsg}</p> : null}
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
}) {
  const validMarkers = useMemo(
    () =>
      markers.filter(
        (m) => Number.isFinite(Number(m.lat)) && Number.isFinite(Number(m.lng))
      ),
    [markers]
  );

  const [styleMode, setStyleMode] = useState('street');
  const [flyTarget, setFlyTarget] = useState(null);
  const [useLeafletFallback, setUseLeafletFallback] = useState(
    () => !isOlaMapsConfigured() || !isWebGLAvailable()
  );

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerInstancesRef = useRef([]);
  const leafletMarkerRefs = useRef({});
  const flySeqRef = useRef(0);
  const styleLoadedRef = useRef(false);
  const appliedStyleRef = useRef(styleMode);
  const onSelectRef = useRef(onSelectMarker);
  onSelectRef.current = onSelectMarker;
  const validMarkersRef = useRef(validMarkers);
  validMarkersRef.current = validMarkers;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const center = validMarkers.length
    ? [Number(validMarkers[0].lat), Number(validMarkers[0].lng)]
    : DEFAULT_CENTER;

  const focusMarker = useCallback(
    (marker, { openPopup = false } = {}) => {
      if (!marker || !Number.isFinite(Number(marker.lat)) || !Number.isFinite(Number(marker.lng))) {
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
    if (useLeafletFallback) {
      Object.values(leafletMarkerRefs.current).forEach((marker) => marker?.closePopup?.());
      return;
    }
    const map = mapRef.current;
    if (!map || !validMarkers.length) return;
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
  }, [useLeafletFallback, validMarkers]);

  // Initialize MapLibre + Ola Maps
  useEffect(() => {
    if (useLeafletFallback || !containerRef.current) return undefined;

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
          setUseLeafletFallback(true);
          return;
        }
        if (!styleLoadedRef.current && !e?.sourceId && status >= 400) {
          setUseLeafletFallback(true);
        }
      });

      mapRef.current = map;

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => map.resize());
        resizeObs.observe(containerRef.current);
      }
      resizeTimer = setTimeout(() => map.resize(), 120);
    } catch {
      setUseLeafletFallback(true);
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObs) resizeObs.disconnect();
      markerInstancesRef.current.forEach((entry) => entry.marker.remove());
      markerInstancesRef.current = [];
      map?.remove();
      mapRef.current = null;
    };
  }, [useLeafletFallback]);

  // Style toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useLeafletFallback) return;
    if (appliedStyleRef.current === styleMode) return;
    appliedStyleRef.current = styleMode;
    map.setStyle(OLA_MAP_STYLES[styleMode] || OLA_MAP_STYLES.street);
  }, [styleMode, useLeafletFallback]);

  // Sync markers + fit bounds when markers list changes
  const markersSignature = validMarkers
    .map(
      (m) =>
        `${m.id}:${Number(m.lat).toFixed(4)},${Number(m.lng).toFixed(4)}:${m.badgeText || ''}:${m.pulse ? 1 : 0}`
    )
    .join('|');

  useEffect(() => {
    const map = mapRef.current;
    if (!map || useLeafletFallback) return;

    markerInstancesRef.current.forEach((entry) => entry.marker.remove());
    markerInstancesRef.current = validMarkers.map((m) => {
      const isSelected = Boolean(selectedId && m.id === selectedId);
      const el = document.createElement('div');
      const popup = new MapLibrePopup({ offset: 18 });
      const entry = { marker: null, m, el, popup };
      syncMapLibreMarkerVisuals(entry, {
        isSelected,
        showDirectionsLink,
        onSelectMarker: onSelectRef.current,
      });

      el.addEventListener('click', () => {
        focusMarker(m, { openPopup: false });
        onSelectRef.current?.(m);
      });

      entry.marker = new MapLibreMarker({ element: el })
        .setLngLat([Number(m.lng), Number(m.lat)])
        .setPopup(popup)
        .addTo(map);

      return entry;
    });
  }, [markersSignature, showDirectionsLink, useLeafletFallback, focusMarker]);

  // Update selected pin badge/color in-place without unmounting open popups
  useEffect(() => {
    if (useLeafletFallback) return;
    markerInstancesRef.current.forEach((entry) => {
      const isSelected = Boolean(selectedId && entry.m.id === selectedId);
      syncMapLibreMarkerVisuals(entry, {
        isSelected,
        showDirectionsLink,
        onSelectMarker: onSelectRef.current,
      });
    });
  }, [selectedId, showDirectionsLink, useLeafletFallback]);

  // Fit bounds when marker positions change
  const boundsSignature = validMarkers
    .map((m) => `${Number(m.lat).toFixed(4)},${Number(m.lng).toFixed(4)}`)
    .join('|');

  useEffect(() => {
    const map = mapRef.current;
    if (!map || useLeafletFallback || !validMarkers.length) return;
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
  }, [boundsSignature, useLeafletFallback]);

  // Zoom cleanly to the chosen hostel whenever caller explicitly triggers focus (e.g. list tap)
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
    if (!flyTarget || useLeafletFallback) return;
    const map = mapRef.current;
    if (!map) return;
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
  }, [flyTarget, useLeafletFallback, pinZoom]);

  return (
    <div className="space-y-2.5">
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
        {!useLeafletFallback ? (
          <div ref={containerRef} className="h-full w-full" />
        ) : (
          <MapContainer
            center={flyTarget ? [flyTarget.lat, flyTarget.lng] : center}
            zoom={13}
            scrollWheelZoom={true}
            className="markaz-map z-0 h-full w-full"
          >
            <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} />
            <LeafletResizeHandler />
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
                          {m.pickup_phone || m.pickup_phone_2 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {m.pickup_phone ? (
                                <a
                                  href={`tel:${sanitizeTel(m.pickup_phone)}`}
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-1.5 text-[10.5px] font-bold text-[#191817]"
                                >
                                  <span>Call 1</span>
                                </a>
                              ) : null}
                              {m.pickup_phone_2 ? (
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
        {!useLeafletFallback || (validMarkers.length > 1 && flyTarget) ? (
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

            {!useLeafletFallback ? (
              <button
                type="button"
                onClick={() => setStyleMode((s) => (s === 'street' ? 'satellite' : 'street'))}
                className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/94 px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-sm backdrop-blur-md transition hover:bg-[#EDE5D8]"
              >
                <Layers className="h-3.5 w-3.5 text-[#E66B50]" />
                <span>{styleMode === 'street' ? 'Satellite' : 'Street'}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
