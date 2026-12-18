import React, { useMemo, useRef } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  CornerDownRight,
  Edit3,
  GraduationCap,
  Loader2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Search,
  Send,
  User,
} from 'lucide-react';
import { HostelsOverviewMap, LocationPickerMap } from '../../../components/MapComponents';
import { reverseGeocode } from '../../../services/mapsService';
import {
  formatPinTitle,
  LOCATION_CATEGORY_OPTIONS,
  parseHostelMeta,
} from '../../../utils/hostelUtils';
import { formatGenderLabel, isNonStudentRecord } from '../../../utils/studentUtils';

export function StepHostelSelection({
  approvedHostels,
  profilePreview,
  hostelState,
  onUpdateHostelState,
  hostelTouched,
  onMarkHostelTouched,
  onEditProfile,
  showSectionHeading = true,
  isSubmitting,
  error,
  onClearError,
}) {
  const mapBoxRef = useRef(null);

  const {
    hostelMode,
    searchQuery,
    selectedHostelId,
    focusTrigger,
    parentHostelId,
    locationCategory,
    customLocationType,
    newHostelName,
    newHostelAddress,
    newHostelLandmark,
    newHostelPhone,
    newHostelPhone2,
    newHostelNotes,
    coords,
    pickerFullscreenTrigger,
    tappedMapSpot,
  } = hostelState;

  const mainApprovedHostels = useMemo(
    () => approvedHostels.filter((h) => !h.parent_hostel_id),
    [approvedHostels]
  );
  const hostelMap = useMemo(
    () => new Map(approvedHostels.map((h) => [h.id, h])),
    [approvedHostels]
  );

  // Order approved hostels so sub-locations sit right under their parent hostel
  const orderedHostels = useMemo(() => {
    const ordered = [];
    for (const main of mainApprovedHostels) {
      ordered.push(main);
      for (const sub of approvedHostels) {
        if (sub.parent_hostel_id === main.id) {
          ordered.push(sub);
        }
      }
    }
    for (const h of approvedHostels) {
      if (!ordered.some((item) => item.id === h.id)) ordered.push(h);
    }
    return ordered;
  }, [approvedHostels, mainApprovedHostels]);

  const filteredHostels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orderedHostels;
    return orderedHostels.filter((h) => {
      const parentName = h.parent_hostel_id
        ? hostelMap.get(h.parent_hostel_id)?.name?.toLowerCase() || ''
        : '';
      return (
        String(h?.name || '').toLowerCase().includes(q) ||
        String(h?.address || '').toLowerCase().includes(q) ||
        String(h?.landmark || '').toLowerCase().includes(q) ||
        parentName.includes(q)
      );
    });
  }, [orderedHostels, searchQuery, hostelMap]);

  const selectedHostel = selectedHostelId ? hostelMap.get(selectedHostelId) || null : null;
  const chosenParentHostel = parentHostelId ? hostelMap.get(parentHostelId) || null : null;

  const activeCategoryOpt =
    LOCATION_CATEGORY_OPTIONS.find((opt) => opt.id === locationCategory) ||
    LOCATION_CATEGORY_OPTIONS[0];
  const resolvedCategoryLabel =
    locationCategory === 'other'
      ? customLocationType.trim() || 'Custom'
      : activeCategoryOpt.label;

  const existingMapMarkers = useMemo(
    () =>
      approvedHostels.map((h) => {
        const meta = parseHostelMeta(h);
        return {
          id: h.id,
          name: h.name,
          shortLabel: h.name,
          address: h.address,
          landmark: h.landmark,
          parentName: h.parent_hostel_id ? hostelMap.get(h.parent_hostel_id)?.name || '' : '',
          lat: h.lat,
          lng: h.lng,
          badgeText: h.parent_hostel_id ? 'Beside' : meta.badgeLabel,
          color: h.parent_hostel_id ? 'amber' : 'charcoal',
        };
      }),
    [approvedHostels, hostelMap]
  );

  const switchMode = (nextMode) => {
    onClearError();
    const patch = {
      hostelMode: nextMode,
      tappedMapSpot: null,
    };
    if (nextMode === 'beside') {
      const parent =
        (selectedHostel && !selectedHostel.parent_hostel_id
          ? selectedHostel
          : selectedHostel?.parent_hostel_id
            ? hostelMap.get(selectedHostel.parent_hostel_id)
            : mainApprovedHostels[0]) || mainApprovedHostels[0];
      if (parent) {
        patch.parentHostelId = parent.id;
        patch.coords = {
          lat: Number((parent.lat + 0.0004).toFixed(6)),
          lng: Number((parent.lng + 0.0004).toFixed(6)),
        };
      }
    }
    onUpdateHostelState(patch);
  };

  const handleParentChange = (nextParentId) => {
    const parent = hostelMap.get(nextParentId);
    onUpdateHostelState({
      parentHostelId: nextParentId,
      ...(parent
        ? {
            coords: {
              lat: Number((parent.lat + 0.0004).toFixed(6)),
              lng: Number((parent.lng + 0.0004).toFixed(6)),
            },
          }
        : {}),
    });
  };

  const handleSelectHostelCard = (hostelId) => {
    onClearError();
    onUpdateHostelState({
      selectedHostelId: hostelId,
      focusTrigger: focusTrigger + 1,
    });
    const el = mapBoxRef.current;
    if (el && typeof window !== 'undefined') {
      const rect = el.getBoundingClientRect();
      if (rect.top < 72 || rect.bottom > window.innerHeight) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  const nameMissing = hostelTouched.newHostelName && !newHostelName.trim();
  const addressMissing = hostelTouched.newHostelAddress && !newHostelAddress.trim();
  const landmarkMissing = hostelTouched.newHostelLandmark && !newHostelLandmark.trim();

  const isNonStudent = isNonStudentRecord(profilePreview);
  const academicParts = [
    profilePreview.course || profilePreview.program || profilePreview.qualification,
    profilePreview.academic_level || profilePreview.semester,
    profilePreview.college,
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      {showSectionHeading ? (
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Delivery Hostel / Location
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            Choose an approved hostel, register beside an existing hostel, or pin your delivery
            location on the map.
          </p>
        </div>
      ) : null}

      {/* Compact Profile Summary Preview */}
      <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A]">
              <CheckCircle2 className="h-3 w-3" />
              <span>Profile Saved</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-display text-xs font-extrabold text-[#191817]">
              <User className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>{profilePreview.full_name}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {profilePreview.gender ? (
              <span className="rounded-full border border-[#DFD5C5] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#191817]">
                {formatGenderLabel(profilePreview.gender)}
              </span>
            ) : null}
            <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#F3B34F] tabular-nums">
              {profilePreview.phone}
            </span>
            {onEditProfile ? (
              <button
                type="button"
                onClick={onEditProfile}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817] transition hover:border-[#E66B50] hover:text-[#E66B50]"
              >
                <Edit3 className="h-3 w-3" />
                <span>Edit Profile</span>
              </button>
            ) : null}
          </div>
        </div>
        <p className="flex items-start gap-1.5 text-[11.5px] font-semibold text-[#5C544D]">
          <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
          <span>
            {isNonStudent
              ? ['Working Professional', profilePreview.profession].filter(Boolean).join(' • ')
              : academicParts.join(' • ')}
            {profilePreview.student_id ? ` • ID: ${profilePreview.student_id}` : ''}
            {profilePreview.room_number ? ` • ${profilePreview.room_number}` : ''}
          </span>
        </p>
      </div>

      {/* Existing 3 Hostel Selection Modes */}
      <div className="space-y-3.5">
        <div className="grid grid-cols-1 gap-1.5 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-1.5 sm:grid-cols-3 sm:rounded-full">
          <button
            type="button"
            onClick={() => switchMode('existing')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-bold transition ${
              hostelMode === 'existing'
                ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                : 'text-[#5C544D] hover:text-[#191817]'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span>Choose on Map / List</span>
          </button>

          <button
            type="button"
            onClick={() => switchMode('beside')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-bold transition ${
              hostelMode === 'beside'
                ? 'bg-[#E66B50] text-[#FAF7F1] shadow-sm'
                : 'text-[#5C544D] hover:text-[#191817]'
            }`}
          >
            <CornerDownRight className="h-3.5 w-3.5" />
            <span>Beside a Hostel</span>
          </button>

          <button
            type="button"
            onClick={() => switchMode('new')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-bold transition ${
              hostelMode === 'new'
                ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                : 'text-[#5C544D] hover:text-[#191817]'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Pin Any Location</span>
          </button>
        </div>

        {hostelMode === 'existing' ? (
          <div className="space-y-3">
            <div
              ref={mapBoxRef}
              className="space-y-2 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-xs font-bold text-[#191817]">
                  Tap an existing pin, or tap anywhere on the map to pin a new spot
                </span>
                {selectedHostel ? (
                  <span className="rounded-full bg-[#191817] px-3 py-0.5 text-[11px] font-bold text-[#FAF7F1]">
                    Selected: {selectedHostel.name}
                  </span>
                ) : null}
              </div>

              <HostelsOverviewMap
                markers={existingMapMarkers}
                selectedId={selectedHostelId}
                focusTrigger={focusTrigger}
                showSearch={true}
                onSelectMarker={(m) => {
                  onClearError();
                  onUpdateHostelState({
                    tappedMapSpot: null,
                    selectedHostelId: m.id,
                  });
                }}
                onMapClick={(spot) => onUpdateHostelState({ tappedMapSpot: spot })}
                tempPin={tappedMapSpot ? { ...tappedMapSpot, label: 'New Pin' } : null}
                heightClass="h-56 sm:h-64"
              />

              {tappedMapSpot ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#E66B50]/45 bg-[#FFF4F1] px-3 py-2 text-xs">
                  <span className="font-semibold text-[#191817]">
                    Pinned{' '}
                    <span className="font-mono font-bold tabular-nums">
                      {tappedMapSpot.lat.toFixed(5)}, {tappedMapSpot.lng.toFixed(5)}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const spot = tappedMapSpot;
                        onClearError();
                        onUpdateHostelState({
                          hostelMode: 'new',
                          coords: spot,
                          tappedMapSpot: null,
                          pickerFullscreenTrigger:
                            pickerFullscreenTrigger > 0 ? pickerFullscreenTrigger + 1 : 1,
                        });
                        void reverseGeocode(spot.lat, spot.lng).then((details) => {
                          if (!details) return;
                          onUpdateHostelState((prev) => ({
                            ...(details.formattedAddress && !prev.newHostelAddress.trim()
                              ? { newHostelAddress: details.formattedAddress }
                              : {}),
                            ...(details.landmark && !prev.newHostelLandmark.trim()
                              ? { newHostelLandmark: details.landmark }
                              : {}),
                            ...(details.name && !prev.newHostelName.trim()
                              ? { newHostelName: details.name }
                              : {}),
                          }));
                        });
                      }}
                      className="fb-btn-coral min-h-[32px] px-3 py-1 text-[11px]"
                    >
                      <MapPin className="h-3 w-3" />
                      <span>Name &amp; Request This Location</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateHostelState({ tappedMapSpot: null })}
                      className="fb-btn-cream min-h-[32px] px-2.5 py-1 text-[11px]"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onUpdateHostelState({ searchQuery: e.target.value })}
                placeholder="Search hostel or beside-hostel location..."
                className="fb-input pl-11"
              />
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {filteredHostels.length === 0 ? (
                <div className="rounded-[20px] border border-dashed border-[#DFD5C5] bg-[#F5F0E7] p-4 text-center text-xs text-[#5C544D]">
                  No approved location matches &ldquo;{searchQuery}&rdquo;. Try{' '}
                  <strong>Beside a Hostel</strong> or <strong>Pin Any Location</strong> above.
                </div>
              ) : (
                filteredHostels.map((h) => {
                  const selected = h.id === selectedHostelId;
                  const parent = h.parent_hostel_id ? hostelMap.get(h.parent_hostel_id) : null;
                  const meta = parseHostelMeta(h);
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => handleSelectHostelCard(h.id)}
                      className={`flex w-full cursor-pointer items-start justify-between gap-3 rounded-[20px] border p-3.5 text-left transition ${
                        parent ? 'ml-0 sm:ml-4' : ''
                      } ${
                        selected
                          ? 'border-[#E66B50] bg-[#FFF4F1] ring-2 ring-[#E66B50]/20'
                          : 'border-[#DFD5C5] bg-[#FFFFFF] hover:bg-[#EDE5D8]/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {parent ? (
                            <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                          ) : (
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-[#191817]" />
                          )}
                          <p className="font-display text-sm font-bold text-[#191817]">{h.name}</p>
                          {meta.badgeLabel &&
                          meta.badgeLabel !== 'Hostel' &&
                          meta.badgeLabel !== 'Beside' ? (
                            <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                              {meta.badgeLabel}
                            </span>
                          ) : null}
                          {parent ? (
                            <span className="rounded-full bg-[#F3B34F]/25 px-2 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                              Under: {parent.name}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[#5C544D]">{h.address}</p>
                        <p className="mt-0.5 text-[11px] font-semibold text-[#B64D36]">
                          Landmark: {h.landmark}
                        </p>
                      </div>
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1]'
                            : 'border-[#DFD5C5] bg-[#FAF7F1]'
                        }`}
                      >
                        {selected ? <Check className="h-3.5 w-3.5" /> : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-[22px] border border-[#DFD5C5] bg-[#EDE5D8]/70 p-4">
            {hostelMode === 'beside' ? (
              <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
                <label
                  htmlFor="beside-parent-hostel"
                  className="block text-xs font-extrabold text-[#191817]"
                >
                  Which Hostel Do You Stay Beside? *
                </label>
                <p className="text-[11px] text-[#5C544D]">
                  Your spot will be linked under this hostel so Markaz Admin &amp; Riders see your
                  exact building right next to it.
                </p>
                <select
                  id="beside-parent-hostel"
                  value={parentHostelId}
                  onChange={(e) => handleParentChange(e.target.value)}
                  className="fb-input font-bold"
                >
                  {mainApprovedHostels.length === 0 ? (
                    <option value="">No approved main hostels available</option>
                  ) : (
                    mainApprovedHostels.map((mh) => (
                      <option key={mh.id} value={mh.id}>
                        {mh.name} — {mh.landmark}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : null}

            <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
              <span className="block text-xs font-extrabold text-[#191817]">
                What Type of Place Are You Pinning?
              </span>
              <div className="flex flex-wrap gap-1.5">
                {LOCATION_CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateHostelState({ locationCategory: opt.id })}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                      locationCategory === opt.id
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {locationCategory === 'other' ? (
                <input
                  type="text"
                  value={customLocationType}
                  onChange={(e) => onUpdateHostelState({ customLocationType: e.target.value })}
                  placeholder="Custom label (e.g. Clinic, Gate, Shop, Guest House...)"
                  className="fb-input text-xs"
                />
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="new-hostel-name"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  {hostelMode === 'beside'
                    ? `Your ${resolvedCategoryLabel} Name (Beside ${chosenParentHostel?.name || 'Hostel'}) *`
                    : `${activeCategoryOpt.nameLabel} *`}
                </label>
                <input
                  id="new-hostel-name"
                  type="text"
                  value={newHostelName}
                  onChange={(e) => {
                    onClearError();
                    onUpdateHostelState({ newHostelName: e.target.value });
                  }}
                  onBlur={() => onMarkHostelTouched('newHostelName')}
                  placeholder={
                    hostelMode === 'beside'
                      ? 'e.g. Green Flat 2nd Floor (Beside Al-Ameen)'
                      : activeCategoryOpt.placeholder
                  }
                  className={`fb-input ${nameMissing ? 'border-[#E66B50]' : ''}`}
                />
                {nameMissing ? (
                  <p role="alert" className="mt-1 text-xs font-semibold text-[#B64D36]">
                    Please enter the place name.
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="new-hostel-address"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  Full Address *
                </label>
                <input
                  id="new-hostel-address"
                  type="text"
                  value={newHostelAddress}
                  onChange={(e) => {
                    onClearError();
                    onUpdateHostelState({ newHostelAddress: e.target.value });
                  }}
                  onBlur={() => onMarkHostelTouched('newHostelAddress')}
                  placeholder="Street, building no, lane"
                  className={`fb-input ${addressMissing ? 'border-[#E66B50]' : ''}`}
                />
                {addressMissing ? (
                  <p role="alert" className="mt-1 text-xs font-semibold text-[#B64D36]">
                    Please enter the full address.
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="new-hostel-landmark"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  Nearby Landmark *
                </label>
                <input
                  id="new-hostel-landmark"
                  type="text"
                  value={newHostelLandmark}
                  onChange={(e) => {
                    onClearError();
                    onUpdateHostelState({ newHostelLandmark: e.target.value });
                  }}
                  onBlur={() => onMarkHostelTouched('newHostelLandmark')}
                  placeholder={
                    hostelMode === 'beside'
                      ? 'e.g. Right next to hostel side gate'
                      : 'e.g. Near Masjid gate'
                  }
                  className={`fb-input ${landmarkMissing ? 'border-[#E66B50]' : ''}`}
                />
                {landmarkMissing ? (
                  <p role="alert" className="mt-1 text-xs font-semibold text-[#B64D36]">
                    Please enter a nearby landmark.
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="new-hostel-phone"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  Main Contact Number
                </label>
                <input
                  id="new-hostel-phone"
                  type="tel"
                  value={newHostelPhone}
                  onChange={(e) => onUpdateHostelState({ newHostelPhone: e.target.value })}
                  placeholder="+91 98450 11201"
                  className="fb-input tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="new-hostel-phone2"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  2nd Contact Number (Optional)
                </label>
                <input
                  id="new-hostel-phone2"
                  type="tel"
                  value={newHostelPhone2}
                  onChange={(e) => onUpdateHostelState({ newHostelPhone2: e.target.value })}
                  placeholder="+91 98450 11202"
                  className="fb-input tabular-nums"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="new-hostel-notes"
                  className="mb-1 block text-xs font-bold text-[#24211E]"
                >
                  Delivery Notes (Optional)
                </label>
                <input
                  id="new-hostel-notes"
                  type="text"
                  value={newHostelNotes}
                  onChange={(e) => onUpdateHostelState({ newHostelNotes: e.target.value })}
                  placeholder="Gate code, watchman bell, floor info..."
                  className="fb-input"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-xs font-bold text-[#24211E]">
                  {hostelMode === 'beside'
                    ? `Drop Your Exact Map Pin Beside ${chosenParentHostel?.name || 'Hostel'}`
                    : 'Drop Map Pin for Rider Navigation'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateHostelState({
                      pickerFullscreenTrigger: pickerFullscreenTrigger + 1,
                    })
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#191817] px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1] shadow-sm transition hover:bg-[#E66B50]"
                >
                  <Maximize2 className="h-3 w-3 text-[#F3B34F]" />
                  <span>Pin in Full Screen</span>
                </button>
              </div>

              <LocationPickerMap
                lat={coords.lat}
                lng={coords.lng}
                fullscreenTrigger={pickerFullscreenTrigger}
                fullscreenTitle={formatPinTitle(resolvedCategoryLabel)}
                locationSummary={resolvedCategoryLabel}
                confirmLabel="Confirm Pin & Close"
                onChange={(nextCoords) => onUpdateHostelState({ coords: nextCoords })}
                onPlaceDetails={(details) => {
                  onUpdateHostelState((prev) => ({
                    ...(details.formattedAddress ? { newHostelAddress: details.formattedAddress } : {}),
                    ...(details.landmark && !prev.newHostelLandmark.trim()
                      ? { newHostelLandmark: details.landmark }
                      : {}),
                    ...(details.name && !prev.newHostelName.trim()
                      ? { newHostelName: details.name }
                      : {}),
                  }));
                }}
                label={newHostelName || 'Requested Location Pin'}
                referenceMarkers={
                  hostelMode === 'beside' && chosenParentHostel
                    ? [
                        {
                          id: chosenParentHostel.id,
                          name: chosenParentHostel.name,
                          shortLabel: chosenParentHostel.name,
                          landmark: chosenParentHostel.landmark,
                          lat: chosenParentHostel.lat,
                          lng: chosenParentHostel.lng,
                          badgeText: 'Main Hostel',
                        },
                      ]
                    : []
                }
                heightClass="h-60"
              />
            </div>
          </div>
        )}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]"
        >
          {error}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="fb-btn-coral w-full min-h-[50px]"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Submitting Registration...</span>
          </>
        ) : (
          <>
            <Send className="h-4 w-4" />
            <span>Submit for Markaz Admin Approval</span>
          </>
        )}
      </button>
    </div>
  );
}
