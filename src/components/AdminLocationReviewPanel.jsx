import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  ShieldAlert,
} from 'lucide-react';
import { GlassModal } from './GlassUI';
import { HostelsOverviewMap } from './MapComponents';
import { getGoogleMapsDirectionsUrl, getGoogleMapsSearchUrl } from '../services/mapsService';
import { formatExactCoords, isLocationReviewed, isValidLatLng } from '../utils/hostelUtils';

function formatReviewTime(iso) {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Shared Admin location-review controls for:
 *   - Single Person custom locations
 *   - Beside Hostel — Individual locations
 *   - Pending Group Stay locations (independent or beside-hostel)
 */
export function AdminLocationReviewControls({
  hostel,
  parentHostel = null,
  onMarkReviewed,
  marking = false,
}) {
  const [mapModalOpen, setMapModalOpen] = useState(false);

  if (!hostel) {
    return (
      <div className="rounded-[18px] border border-[#DC2626]/40 bg-[#FEF2F2] p-3 text-xs font-semibold text-[#991B1B]">
        Delivery location record is missing. Approval is blocked.
      </div>
    );
  }

  const coordsValid = isValidLatLng(hostel.lat, hostel.lng);
  const reviewed = isLocationReviewed(hostel);
  const markers = coordsValid
    ? [
        {
          id: hostel.id,
          name: hostel.name,
          address: hostel.address,
          landmark: hostel.landmark,
          parentName: parentHostel?.name || '',
          lat: hostel.lat,
          lng: hostel.lng,
          badgeText: 'Exact Pin',
          color: 'coral',
          pulse: true,
        },
        ...(parentHostel && isValidLatLng(parentHostel.lat, parentHostel.lng)
          ? [
              {
                id: parentHostel.id,
                name: parentHostel.name,
                shortLabel: parentHostel.name,
                address: parentHostel.address,
                landmark: parentHostel.landmark,
                badgeText: 'Parent Hostel (Ref)',
                lat: parentHostel.lat,
                lng: parentHostel.lng,
                color: 'charcoal',
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-2.5">
      {/* Exact Saved Coordinates & Review Status */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-[16px] border px-3.5 py-2.5 text-xs ${
          !coordsValid
            ? 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
            : reviewed
              ? 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]'
              : 'border-[#F3B34F]/70 bg-[#FFF7E6] text-[#8B5A12]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {!coordsValid ? (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          ) : reviewed ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <MapPin className="h-4 w-4 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-mono font-extrabold tabular-nums">
              {coordsValid
                ? formatExactCoords(hostel.lat, hostel.lng, 6)
                : 'Missing / invalid coordinates'}
            </p>
            <p className="text-[11px] font-semibold">
              {!coordsValid
                ? 'Approval blocked until valid coordinates are submitted.'
                : reviewed
                  ? `Reviewed by ${hostel.location_reviewed_by}${
                      hostel.location_reviewed_at
                        ? ` • ${formatReviewTime(hostel.location_reviewed_at)}`
                        : ''
                    }`
                  : 'Location review required before approval is enabled.'}
            </p>
          </div>
        </div>
      </div>

      {/* 3 Mandatory Admin Actions: View Location | Get Directions | Mark Location Reviewed */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          disabled={!coordsValid}
          onClick={() => setMapModalOpen(true)}
          className="fb-btn-cream min-h-[38px] px-3 py-1.5 text-[11px] disabled:opacity-50"
        >
          <MapPin className="h-3.5 w-3.5 text-[#E66B50]" />
          <span>View Location</span>
        </button>

        {coordsValid ? (
          <a
            href={getGoogleMapsDirectionsUrl(hostel.lat, hostel.lng)}
            target="_blank"
            rel="noopener noreferrer"
            className="fb-btn-charcoal min-h-[38px] px-3 py-1.5 text-[11px]"
          >
            <Navigation className="h-3.5 w-3.5 text-[#F3B34F]" />
            <span>Get Directions</span>
            <ExternalLink className="h-3 w-3 opacity-80" />
          </a>
        ) : (
          <span className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-[11px] font-bold text-[#82786F]">
            No Directions
          </span>
        )}

        <button
          type="button"
          disabled={!coordsValid || reviewed || marking}
          onClick={() => onMarkReviewed?.(hostel)}
          className={
            reviewed
              ? 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#17593A] px-3 py-1.5 text-[11px] font-bold text-white'
              : 'fb-btn-coral min-h-[38px] px-3 py-1.5 text-[11px] disabled:opacity-50'
          }
        >
          {marking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : reviewed ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <ClipboardCheck className="h-3.5 w-3.5" />
          )}
          <span>{reviewed ? 'Location Reviewed' : 'Mark Reviewed'}</span>
        </button>
      </div>

      {/* Exact Saved Pin Inspection Modal */}
      <GlassModal
        open={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        eyebrow="EXACT PIN VERIFICATION"
        title={hostel.name}
        subtitle={`Saved Coordinates: ${formatExactCoords(hostel.lat, hostel.lng, 6)}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <HostelsOverviewMap markers={markers} heightClass="h-80" showDirectionsLink={true} />

          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1">
            <p className="font-bold text-[#191817]">{hostel.address}</p>
            <p className="font-semibold text-[#B64D36]">Landmark: {hostel.landmark}</p>
            {parentHostel ? (
              <p className="font-semibold text-[#8B5A12]">
                Reference Parent Hostel: {parentHostel.name} ({formatExactCoords(parentHostel.lat, parentHostel.lng, 6)})
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <a
              href={getGoogleMapsSearchUrl(hostel.lat, hostel.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="fb-btn-cream min-h-[40px] px-4 text-xs"
            >
              <span>Open in Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={getGoogleMapsDirectionsUrl(hostel.lat, hostel.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="fb-btn-charcoal min-h-[40px] px-4 text-xs"
            >
              <Navigation className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Get Directions</span>
            </a>
            {!reviewed && coordsValid ? (
              <button
                type="button"
                disabled={marking}
                onClick={async () => {
                  await onMarkReviewed?.(hostel);
                  setMapModalOpen(false);
                }}
                className="fb-btn-coral min-h-[40px] px-4 text-xs"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>Mark Location Reviewed</span>
              </button>
            ) : null}
          </div>
        </div>
      </GlassModal>
    </div>
  );
}
