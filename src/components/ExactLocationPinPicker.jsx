import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Maximize2,
  Navigation,
} from 'lucide-react';
import { LocationPickerMap } from './MapComponents';
import { getGoogleMapsDirectionsUrl, getGoogleMapsSearchUrl } from '../services/mapsService';
import {
  formatExactCoords,
  formatPinTitle,
  isValidLatLng,
  parseStrictCoord,
} from '../utils/hostelUtils';

/**
 * Reusable mandatory exact-pin location picker & explicit confirmation control.
 * Shared across:
 *   1. Single Person custom location
 *   2. Beside Hostel — Individual
 *   3. Create Group (independent location)
 *   4. Create Group (beside approved hostel)
 *
 * Never silently assigns default coordinates as confirmed and resets confirmation
 * whenever the marker is moved or searched to a new spot.
 */
export function ExactLocationPinPicker({
  coords,
  pinConfirmed = false,
  mapCenterHint = null,
  categoryLabel = 'Delivery Location',
  label = 'Selected Delivery Entrance Pin',
  title = 'Exact Map Pin (Required)',
  helperText = 'Tap the map, search your street, or use GPS to place the marker on your exact delivery entrance, then confirm.',
  referenceMarkers = [],
  fullscreenTrigger = 0,
  onRequestFullscreen,
  onCoordsChange,
  onConfirmPin,
  onPlaceDetails,
  error = '',
  heightClass = 'h-60',
}) {
  const [addressPreview, setAddressPreview] = useState('');
  const [localFullscreenTick, setLocalFullscreenTick] = useState(0);

  const hasSelectedCoords = isValidLatLng(coords?.lat, coords?.lng);
  const displayLat = hasSelectedCoords
    ? parseStrictCoord(coords.lat, -90, 90)
    : parseStrictCoord(mapCenterHint?.lat, -90, 90) ?? 12.9716;
  const displayLng = hasSelectedCoords
    ? parseStrictCoord(coords.lng, -180, 180)
    : parseStrictCoord(mapCenterHint?.lng, -180, 180) ?? 77.6095;

  const combinedFullscreenTrigger = useMemo(
    () => (Number(fullscreenTrigger) || 0) + localFullscreenTick,
    [fullscreenTrigger, localFullscreenTick]
  );

  const handleOpenFullscreen = () => {
    if (onRequestFullscreen) {
      onRequestFullscreen();
    } else {
      setLocalFullscreenTick((n) => n + 1);
    }
  };

  const handleMapPick = (nextCoords) => {
    const cleanLat = parseStrictCoord(nextCoords?.lat, -90, 90);
    const cleanLng = parseStrictCoord(nextCoords?.lng, -180, 180);
    if (cleanLat === null || cleanLng === null) return;
    onCoordsChange?.({ lat: cleanLat, lng: cleanLng });
  };

  const handleExplicitConfirm = (explicitCoords = null) => {
    const target = explicitCoords || coords;
    const cleanLat = parseStrictCoord(target?.lat, -90, 90);
    const cleanLng = parseStrictCoord(target?.lng, -180, 180);
    if (cleanLat === null || cleanLng === null) return;
    onConfirmPin?.({ lat: cleanLat, lng: cleanLng });
  };

  const handleDetails = (details) => {
    if (details?.formattedAddress) {
      setAddressPreview(details.formattedAddress);
    }
    // Preserve caller-selected marker coordinates; only pass address/landmark hints
    onPlaceDetails?.(details);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-xs font-extrabold text-[#191817]">{title}</span>
          <p className="text-[11px] font-medium text-[#5C544D]">{helperText}</p>
        </div>
        <button
          type="button"
          onClick={handleOpenFullscreen}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1] shadow-sm transition hover:bg-[#E66B50]"
        >
          <Maximize2 className="h-3 w-3 text-[#F3B34F]" />
          <span>Pin in Full Screen</span>
        </button>
      </div>

      <LocationPickerMap
        lat={displayLat}
        lng={displayLng}
        fullscreenTrigger={combinedFullscreenTrigger}
        fullscreenTitle={formatPinTitle(categoryLabel)}
        locationSummary={categoryLabel}
        confirmLabel="Confirm Exact Pin & Close"
        onChange={handleMapPick}
        onConfirmPin={(confirmed) => handleExplicitConfirm(confirmed)}
        onPlaceDetails={handleDetails}
        label={label}
        referenceMarkers={referenceMarkers}
        heightClass={heightClass}
      />

      {/* Explicit Pin Status & Confirmation Bar */}
      <div
        className={`rounded-[18px] border p-3.5 text-xs transition ${
          pinConfirmed && hasSelectedCoords
            ? 'border-[#B9DBC9] bg-[#EAF6EF]'
            : hasSelectedCoords
              ? 'border-[#F3B34F]/70 bg-[#FFF7E6]'
              : 'border-[#E66B50]/45 bg-[#FFF4F1]'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            {pinConfirmed && hasSelectedCoords ? (
              <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#17593A]" />
            ) : hasSelectedCoords ? (
              <MapPin className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#8B5A12]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#B64D36]" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p
                className={`font-display font-extrabold ${
                  pinConfirmed && hasSelectedCoords
                    ? 'text-[#17593A]'
                    : hasSelectedCoords
                      ? 'text-[#8B5A12]'
                      : 'text-[#9E3520]'
                }`}
              >
                {pinConfirmed && hasSelectedCoords
                  ? 'Exact Delivery Pin Confirmed'
                  : hasSelectedCoords
                    ? 'Pin Placed — Confirmation Required'
                    : 'No Exact Pin Selected Yet'}
              </p>
              {hasSelectedCoords ? (
                <p className="font-mono text-[11px] font-bold text-[#191817] tabular-nums">
                  {formatExactCoords(coords.lat, coords.lng, 6)}
                </p>
              ) : (
                <p className="text-[11px] font-medium text-[#9E3520]">
                  Typed addresses alone are not sufficient. Place the marker on your actual entrance
                  using the map, search, or GPS above.
                </p>
              )}
              {addressPreview ? (
                <p className="truncate text-[11px] text-[#5C544D]" title={addressPreview}>
                  Map preview: {addressPreview}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {hasSelectedCoords ? (
              <>
                <a
                  href={getGoogleMapsSearchUrl(coords.lat, coords.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-3 py-1 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] hover:text-[#E66B50]"
                >
                  <span>Verify</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={getGoogleMapsDirectionsUrl(coords.lat, coords.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-3 py-1 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] hover:text-[#E66B50]"
                >
                  <Navigation className="h-3 w-3 text-[#E66B50]" />
                  <span>Route</span>
                </a>
              </>
            ) : null}

            <button
              type="button"
              disabled={!hasSelectedCoords}
              onClick={() => handleExplicitConfirm(coords)}
              className={
                pinConfirmed && hasSelectedCoords
                  ? 'inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border border-[#17593A]/25 bg-[#17593A] px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#12452D]'
                  : 'fb-btn-coral min-h-[36px] px-3.5 py-1.5 text-[11px] disabled:opacity-50'
              }
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {pinConfirmed && hasSelectedCoords
                  ? 'Pin Confirmed'
                  : 'Confirm Exact Pin'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-semibold text-[#9E3520]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
