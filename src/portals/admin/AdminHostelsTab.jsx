import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  CornerDownRight,
  Crosshair,
  Edit3,
  ExternalLink,
  MapPin,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { HostelsOverviewMap, LocationPickerMap } from '../../components/MapComponents';
import { getGoogleMapsSearchUrl, reverseGeocode } from '../../services/mapsService';
import {
  encodeHostelNotes,
  formatPinTitle,
  isGroupPrivateLocation,
  LOCATION_CATEGORY_OPTIONS,
  parseHostelMeta,
} from '../../utils/hostelUtils';

const EMPTY_FORM = {
  category: 'hostel',
  customType: '',
  name: '',
  address: '',
  landmark: '',
  pickup_phone: '',
  pickup_phone_2: '',
  parent_hostel_id: '',
  notes: '',
  lat: 12.9716,
  lng: 77.6095,
};

export function AdminHostelsTab({
  summary,
  users,
  studentAdminAssignments = [],
  canManage = true,
  onCreateHostel,
  onUpdateHostel,
  onDeleteHostel,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selectedHostelId, setSelectedHostelId] = useState(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [pickerFullscreenTrigger, setPickerFullscreenTrigger] = useState(0);
  const [tappedSpot, setTappedSpot] = useState(null);
  const mapSectionRef = useRef(null);
  const reverseGeoSeqRef = useRef(0);

  const handleFocusHostelPin = (hostelId) => {
    setSelectedHostelId(hostelId);
    setFocusTrigger((n) => n + 1);
    const el = mapSectionRef.current;
    if (el && typeof window !== 'undefined') {
      const rect = el.getBoundingClientRect();
      if (rect.top < 72 || rect.bottom > window.innerHeight) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  const mainHostels = useMemo(
    () =>
      summary.rows
        .map((r) => r.hostel)
        .filter((h) => !h.parent_hostel_id && !isGroupPrivateLocation(h)),
    [summary.rows]
  );

  const hostelMap = useMemo(
    () => new Map(summary.rows.map((r) => [r.hostel.id, r.hostel])),
    [summary.rows]
  );

  const openAddModal = (presetParentHostel = null, presetCoords = null) => {
    const seq = ++reverseGeoSeqRef.current;
    setEditingId(null);
    setTappedSpot(null);
    if (presetParentHostel) {
      setForm({
        ...EMPTY_FORM,
        parent_hostel_id: presetParentHostel.id,
        lat: Number((Number(presetParentHostel.lat) + 0.0004).toFixed(6)),
        lng: Number((Number(presetParentHostel.lng) + 0.0004).toFixed(6)),
      });
    } else if (presetCoords) {
      setForm({
        ...EMPTY_FORM,
        lat: Number(presetCoords.lat),
        lng: Number(presetCoords.lng),
      });
      void reverseGeocode(presetCoords.lat, presetCoords.lng)
        .then((details) => {
          if (seq !== reverseGeoSeqRef.current || !details) return;
          setForm((f) => ({
            ...f,
            address: !f.address.trim() && details.formattedAddress ? details.formattedAddress : f.address,
            landmark: !f.landmark.trim() && details.landmark ? details.landmark : f.landmark,
            name: !f.name.trim() && details.name ? details.name : f.name,
          }));
        })
        .catch(() => {});
    } else {
      setForm(EMPTY_FORM);
    }
    setPickerFullscreenTrigger((n) => (n > 0 ? n + 1 : 1));
    setModalOpen(true);
  };

  const openEditModal = (hostel) => {
    reverseGeoSeqRef.current += 1;
    const meta = parseHostelMeta(hostel);
    setEditingId(hostel.id);
    setPickerFullscreenTrigger(0);
    setForm({
      category: meta.categoryId,
      customType: meta.customType,
      name: hostel.name,
      address: hostel.address,
      landmark: hostel.landmark,
      pickup_phone: hostel.pickup_phone || '',
      pickup_phone_2: hostel.pickup_phone_2 || '',
      parent_hostel_id: hostel.parent_hostel_id || '',
      notes: meta.cleanNotes,
      lat: hostel.lat,
      lng: hostel.lng,
    });
    setModalOpen(true);
  };

  const handleParentChange = (nextParentId) => {
    const parent = nextParentId ? hostelMap.get(nextParentId) : null;
    setForm((f) => ({
      ...f,
      parent_hostel_id: nextParentId,
      ...(parent && !editingId
        ? {
            lat: Number((Number(parent.lat) + 0.0004).toFixed(6)),
            lng: Number((Number(parent.lng) + 0.0004).toFixed(6)),
          }
        : {}),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const numLat = Number(form.lat);
    const numLng = Number(form.lng);
    if (!form.name.trim() || !form.address.trim() || !form.landmark.trim()) return;
    if (
      form.lat === '' ||
      form.lng === '' ||
      !Number.isFinite(numLat) ||
      !Number.isFinite(numLng) ||
      numLat < -90 ||
      numLat > 90 ||
      numLng < -180 ||
      numLng > 180
    ) {
      return;
    }
    const payload = {
      name: form.name.trim(),
      address: form.address.trim(),
      landmark: form.landmark.trim(),
      pickup_phone: form.pickup_phone.trim(),
      pickup_phone_2: form.pickup_phone_2.trim(),
      parent_hostel_id: form.parent_hostel_id || null,
      notes: encodeHostelNotes(form.category, form.customType, form.notes),
      lat: numLat,
      lng: numLng,
    };
    const res = editingId
      ? await onUpdateHostel(editingId, payload)
      : await onCreateHostel({ ...payload, status: 'approved' });
    if (res !== false) {
      reverseGeoSeqRef.current += 1;
      setModalOpen(false);
    }
  };

  const activeCategoryOpt =
    LOCATION_CATEGORY_OPTIONS.find((opt) => opt.id === form.category) ||
    LOCATION_CATEGORY_OPTIONS[0];
  const resolvedCategoryLabel =
    form.category === 'other'
      ? form.customType.trim() || 'Custom'
      : activeCategoryOpt.label;

  const mapMarkers = summary.rows.map((row) => ({
    id: row.hostel.id,
    name: row.hostel.name,
    shortLabel: row.hostel.name,
    address: row.hostel.address,
    landmark: row.hostel.landmark,
    parentName: row.parentHostel?.name || '',
    lat: row.hostel.lat,
    lng: row.hostel.lng,
    badgeText: `${row.packagesToPack} meals`,
    color: row.dispatch.status === 'ready' ? 'coral' : row.parentHostel ? 'amber' : 'charcoal',
    pulse: row.dispatch.status === 'ready',
  }));

  const selectedParentForPicker = form.parent_hostel_id
    ? hostelMap.get(form.parent_hostel_id) || null
    : null;

  return (
    <div className="space-y-5">
      {/* Map Overview Card */}
      <div ref={mapSectionRef} className="glass-card rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Approved Hostels &amp; Locations Map Overview
            </h2>
            <p className="text-xs text-[#5C544D]">
              {summary.activeHostelsCount} main hostel(s) &amp; {summary.activeSubLocationsCount}{' '}
              beside-hostel location(s) pinned with Day {summary.ramadanDay} meal counts
            </p>
          </div>

          {canManage ? (
            <button type="button" onClick={() => openAddModal(null)} className="fb-btn-coral text-xs">
              <Plus className="h-4 w-4" />
              <span>Add Hostel / Location</span>
            </button>
          ) : null}
        </div>

        <HostelsOverviewMap
          markers={mapMarkers}
          selectedId={selectedHostelId}
          focusTrigger={focusTrigger}
          onSelectMarker={(m) => {
            setTappedSpot(null);
            setSelectedHostelId(m.id);
          }}
          onMapClick={(coords) => setTappedSpot(coords)}
          tempPin={tappedSpot ? { ...tappedSpot, label: 'Pinned Spot' } : null}
          showSearch={true}
          heightClass="h-72 sm:h-80"
          showDirectionsLink
        />

        {tappedSpot && canManage ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FFF4F1] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#191817]">
              <MapPin className="h-4 w-4 shrink-0 text-[#E66B50]" />
              <span>
                Pinned spot:{' '}
                <span className="font-mono font-bold tabular-nums">
                  {tappedSpot.lat.toFixed(5)}, {tappedSpot.lng.toFixed(5)}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openAddModal(null, tappedSpot)}
                className="fb-btn-coral min-h-[34px] px-3.5 py-1 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Name &amp; Add This Location</span>
              </button>
              <button
                type="button"
                onClick={() => setTappedSpot(null)}
                className="fb-btn-cream min-h-[34px] px-3 py-1 text-xs"
              >
                Clear
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] font-medium text-[#5C544D]">
            Tip: Click <strong>Add Hostel / Location</strong> for full-screen map pinning, or tap
            any spot on this map to pin a Hostel, PG, Flat, Masjid, or custom location.
          </p>
        )}
      </div>

      {/* Hostels & Sub-Locations Management List */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {summary.rows.map(({ hostel, parentHostel, approvedResidents, packagesToPack, dispatch }) => {
          const assignedCount = users.filter((u) => u.hostel_id === hostel.id).length;
          const hostelAdminCount = studentAdminAssignments.filter(
            (a) => a.status === 'active' && a.scope_type === 'hostel' && a.scope_id === hostel.id
          ).length;
          const isSub = Boolean(parentHostel);
          const isPrivateGroup = isGroupPrivateLocation(hostel);
          const meta = parseHostelMeta(hostel);

          return (
            <div
              key={hostel.id}
              className={`glass-card fb-hover-card flex flex-col justify-between rounded-[26px] p-5 space-y-4 ${
                isSub ? 'border-l-4 border-l-[#F3B34F]' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                        isSub
                          ? 'bg-[#F3B34F]/25 text-[#8B5A12]'
                          : 'bg-[#191817] text-[#F3B34F]'
                      }`}
                    >
                      {isSub ? (
                        <CornerDownRight className="h-5 w-5" />
                      ) : (
                        <Building2 className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-display text-sm font-extrabold text-[#191817]">
                          {hostel.name}
                        </h3>
                        {isPrivateGroup ? (
                          <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[10px] font-extrabold text-[#F3B34F]">
                            Private Group
                          </span>
                        ) : null}
                        {hostelAdminCount > 0 ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-extrabold text-[#17593A]">
                            <ShieldCheck className="h-3 w-3" />
                            <span>
                              {hostelAdminCount} Student Admin{hostelAdminCount === 1 ? '' : 's'}
                            </span>
                          </span>
                        ) : null}
                        {meta.badgeLabel && meta.badgeLabel !== 'Hostel' ? (
                          <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                            {meta.badgeLabel}
                          </span>
                        ) : null}
                      </div>
                      {parentHostel ? (
                        <p className="text-[11px] font-bold text-[#8B5A12]">
                          Sub-location under: {parentHostel.name}
                        </p>
                      ) : null}
                      <p className="text-[11px] font-semibold text-[#B64D36]">{hostel.landmark}</p>
                    </div>
                  </div>
                  <StatusBadge status={dispatch.status} />
                </div>

                <p className="flex items-start gap-1.5 text-xs text-[#5C544D]">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                  <span>{hostel.address}</span>
                </p>

                {hostel.pickup_phone || hostel.pickup_phone_2 ? (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {hostel.pickup_phone ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-1 text-[11px] font-bold text-[#191817] tabular-nums">
                        <Phone className="h-3 w-3 text-[#E66B50]" />
                        <span>Main: {hostel.pickup_phone}</span>
                      </span>
                    ) : null}
                    {hostel.pickup_phone_2 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-1 text-[11px] font-bold text-[#5C544D] tabular-nums">
                        <Phone className="h-3 w-3 text-[#E66B50]" />
                        <span>2nd: {hostel.pickup_phone_2}</span>
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {meta.cleanNotes ? (
                  <p className="rounded-[16px] border border-[#DFD5C5]/75 bg-[#F5F0E7] px-3 py-2 text-xs text-[#5C544D]">
                    Note: {meta.cleanNotes}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DFD5C5] pt-3.5">
                <div className="text-xs font-semibold text-[#5C544D] tabular-nums">
                  <span className="font-extrabold text-[#191817]">{approvedResidents}</span> residents
                  • <span className="font-extrabold text-[#E66B50]">{packagesToPack}</span>{' '}
                  packages ({assignedCount} accounts)
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canManage && !isSub && !isPrivateGroup ? (
                    <button
                      type="button"
                      onClick={() => openAddModal(hostel)}
                      className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] hover:bg-[#FFF2EE]"
                      title="Create a drop location beside this hostel"
                    >
                      <Plus className="h-3 w-3 text-[#E66B50]" />
                      <span>Sub-Location</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => handleFocusHostelPin(hostel.id)}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] hover:text-[#E66B50]"
                    title="Zoom map to this hostel pin"
                  >
                    <Crosshair className="h-3 w-3 text-[#E66B50]" />
                    <span>Zoom Pin</span>
                  </button>

                  <a
                    href={getGoogleMapsSearchUrl(hostel.lat, hostel.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] hover:text-[#E66B50]"
                    title="Open location in Google Maps"
                  >
                    <span>Maps</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>

                  {canManage ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(hostel)}
                        className="fb-btn-cream min-h-[36px] px-3.5 py-1.5 text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      {isPrivateGroup ? (
                        <span
                          className="inline-flex min-h-[36px] items-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 text-[10px] font-bold text-[#82786F]"
                          title="Private Group locations preserve history — manage via Groups tab (Suspend)."
                        >
                          Protected
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ hostel, assignedCount })}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E66B50]/35 bg-[#FCEAE6] text-[#9E3520] hover:bg-[#FAD7CF]"
                          aria-label={`Delete ${hostel.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Modal */}
      <GlassModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        eyebrow="HOSTEL & SUB-LOCATION DIRECTORY"
        title={
          editingId
            ? 'Edit Location & Coordinates'
            : form.parent_hostel_id
              ? 'Add Sub-Location Under Hostel'
              : 'Add Approved Hostel / Location'
        }
        subtitle="Click or drag the map pin to set exact delivery coordinates"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-3 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-extrabold text-[#191817]">
                Location Category (Hostel or Any Other Place)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {LOCATION_CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, category: opt.id }))}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                      form.category === opt.id
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'border-[#DFD5C5] bg-[#FAF7F1] text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {form.category === 'other' ? (
                <input
                  type="text"
                  value={form.customType}
                  onChange={(e) => setForm((f) => ({ ...f, customType: e.target.value }))}
                  placeholder="Custom label (e.g. Clinic, Library, Guest House, Shop...)"
                  className="fb-input mt-2 text-xs"
                />
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-extrabold text-[#191817]">
                Placement / Parent Hostel
              </label>
              <select
                value={form.parent_hostel_id}
                onChange={(e) => handleParentChange(e.target.value)}
                className="fb-input font-bold"
              >
                <option value="">Main Standalone Location</option>
                {mainHostels
                  .filter((mh) => mh.id !== editingId)
                  .map((mh) => (
                    <option key={mh.id} value={mh.id}>
                      Sub-Location Under: {mh.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                {form.parent_hostel_id
                  ? `Sub-Location Name (${resolvedCategoryLabel})`
                  : activeCategoryOpt.nameLabel}
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={
                  form.parent_hostel_id
                    ? 'e.g. Side Building / Room 4 (Beside Hostel)'
                    : activeCategoryOpt.placeholder
                }
                className="fb-input"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Street, area, city"
                className="fb-input"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Landmark</label>
              <input
                type="text"
                value={form.landmark}
                onChange={(e) => setForm((f) => ({ ...f, landmark: e.target.value }))}
                placeholder="Nearby recognizable point"
                className="fb-input"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Main Pickup Number (Primary)
              </label>
              <input
                type="tel"
                value={form.pickup_phone}
                onChange={(e) => setForm((f) => ({ ...f, pickup_phone: e.target.value }))}
                placeholder="+91 98450 11201"
                className="fb-input tabular-nums"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                2nd Pickup Number (Alternate / Optional)
              </label>
              <input
                type="tel"
                value={form.pickup_phone_2}
                onChange={(e) => setForm((f) => ({ ...f, pickup_phone_2: e.target.value }))}
                placeholder="+91 98450 11202"
                className="fb-input tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Delivery Notes (Optional)
              </label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Security gate instructions, bell, floor..."
                className="fb-input"
              />
            </div>
          </div>

          <LocationPickerMap
            lat={form.lat}
            lng={form.lng}
            fullscreenTrigger={pickerFullscreenTrigger}
            fullscreenTitle={
              editingId
                ? `Adjust Pin: ${form.name || resolvedCategoryLabel}`
                : formatPinTitle(resolvedCategoryLabel)
            }
            locationSummary={resolvedCategoryLabel}
            confirmLabel="Confirm Pin & Close"
            onChange={({ lat, lng }) => setForm((f) => ({ ...f, lat, lng }))}
            onPlaceDetails={(details) => {
              setForm((f) => ({
                ...f,
                address: details.formattedAddress || f.address,
                landmark: !f.landmark.trim() && details.landmark ? details.landmark : f.landmark,
                name: !f.name.trim() && details.name ? details.name : f.name,
              }));
            }}
            label={form.name || 'Location Pin'}
            referenceMarkers={
              selectedParentForPicker
                ? [
                    {
                      id: selectedParentForPicker.id,
                      name: selectedParentForPicker.name,
                      shortLabel: selectedParentForPicker.name,
                      landmark: selectedParentForPicker.landmark,
                      lat: selectedParentForPicker.lat,
                      lng: selectedParentForPicker.lng,
                      badgeText: 'Main Hostel',
                    },
                  ]
                : []
            }
            heightClass="h-64"
          />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="fb-btn-coral text-xs">
              {editingId ? 'Save Changes' : 'Publish Location'}
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Delete Confirmation Modal */}
      <GlassModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Location?"
        subtitle="This action removes the location from delivery routes."
        maxWidth="max-w-md"
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-[#24211E]">
              Are you sure you want to delete <strong>{deleteTarget.hostel.name}</strong>?
              {deleteTarget.assignedCount > 0 ? (
                <span className="mt-1.5 block text-xs font-semibold text-[#B64D36]">
                  Note: {deleteTarget.assignedCount} registered user account(s) currently reference
                  this location.
                </span>
              ) : null}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteHostel(deleteTarget.hostel.id);
                  setDeleteTarget(null);
                }}
                className="fb-btn-coral text-xs"
              >
                Delete Location
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
