import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CornerDownRight,
  Info,
  Loader2,
  MapPin,
  Send,
  Users,
} from 'lucide-react';
import { ExactLocationPinPicker } from '../../components/ExactLocationPinPicker';
import {
  encodeHostelNotes,
  LOCATION_CATEGORY_OPTIONS,
  parseHostelMeta,
  validateExactLocationPin,
} from '../../utils/hostelUtils';

/**
 * Shared Group Creation form used by BOTH:
 *   1. Beside Hostel -> "Create a Group" (with parent hostel preselected)
 *   2. Group Stay -> "Create a Group" (Independent or Beside Approved Hostel)
 *   3. Resubmitting a rejected group request
 */
export function GroupCreationForm({
  approvedHostels = [],
  profilePreview = {},
  initialLocationType = 'independent',
  initialParentHostelId = '',
  lockParentHostel = false,
  editingRejectedGroup = null,
  isSubmitting = false,
  onSubmitGroup,
  onBack,
  onChangeParentRequest,
}) {
  const mainApprovedHostels = useMemo(
    () =>
      approvedHostels.filter(
        (h) => !h.parent_hostel_id && (h.location_scope || 'directory') === 'directory'
      ),
    [approvedHostels]
  );

  const hostelMap = useMemo(
    () => new Map(mainApprovedHostels.map((h) => [h.id, h])),
    [mainApprovedHostels]
  );

  const initialMeta = useMemo(
    () => (editingRejectedGroup?.location ? parseHostelMeta(editingRejectedGroup.location) : null),
    [editingRejectedGroup]
  );

  const [groupName, setGroupName] = useState(editingRejectedGroup?.group_name || '');
  const [locationType, setLocationType] = useState(() => {
    if (editingRejectedGroup?.location?.parent_hostel_id) return 'beside';
    if (initialLocationType === 'beside' && (initialParentHostelId || mainApprovedHostels.length > 0)) {
      return 'beside';
    }
    return 'independent';
  });
  const [parentHostelId, setParentHostelId] = useState(
    editingRejectedGroup?.location?.parent_hostel_id ||
      initialParentHostelId ||
      mainApprovedHostels[0]?.id ||
      ''
  );
  const [locationCategory, setLocationCategory] = useState(initialMeta?.categoryId || 'hostel');
  const [customLocationType, setCustomLocationType] = useState(initialMeta?.customType || '');
  const [buildingName, setBuildingName] = useState(editingRejectedGroup?.location?.name || '');
  const [address, setAddress] = useState(editingRejectedGroup?.location?.address || '');
  const [landmark, setLandmark] = useState(editingRejectedGroup?.location?.landmark || '');
  const [pickupPhone, setPickupPhone] = useState(
    editingRejectedGroup?.location?.pickup_phone || profilePreview?.phone || ''
  );
  const [pickupPhone2, setPickupPhone2] = useState(
    editingRejectedGroup?.location?.pickup_phone_2 || ''
  );
  const [deliveryNotes, setDeliveryNotes] = useState(initialMeta?.cleanNotes || '');
  const [coords, setCoords] = useState(() => {
    const loc = editingRejectedGroup?.location;
    if (loc && Number.isFinite(Number(loc.lat)) && Number.isFinite(Number(loc.lng))) {
      return { lat: Number(loc.lat), lng: Number(loc.lng) };
    }
    return null;
  });
  // Always require explicit confirmation on create AND resubmission
  const [pinConfirmed, setPinConfirmed] = useState(false);
  const [touched, setTouched] = useState({});
  const [error, setError] = useState('');

  const chosenParent =
    locationType === 'beside' && parentHostelId ? hostelMap.get(parentHostelId) || null : null;

  const activeCategoryOpt =
    LOCATION_CATEGORY_OPTIONS.find((opt) => opt.id === locationCategory) ||
    LOCATION_CATEGORY_OPTIONS[0];
  const resolvedCategoryLabel =
    locationCategory === 'other'
      ? customLocationType.trim() || 'Custom'
      : activeCategoryOpt.label;

  const mapCenterHint = chosenParent
    ? { lat: Number(chosenParent.lat), lng: Number(chosenParent.lng) }
    : null;

  const referenceMarkers = chosenParent
    ? [
        {
          id: chosenParent.id,
          name: chosenParent.name,
          shortLabel: chosenParent.name,
          landmark: chosenParent.landmark,
          lat: chosenParent.lat,
          lng: chosenParent.lng,
          badgeText: 'Reference Hostel',
        },
      ]
    : [];

  const handleSwitchLocationType = (nextType) => {
    setError('');
    setLocationType(nextType);
    if (nextType === 'beside' && !parentHostelId && mainApprovedHostels[0]) {
      setParentHostelId(mainApprovedHostels[0].id);
    }
    setPinConfirmed(false);
  };

  const handleParentChange = (nextId) => {
    setError('');
    setParentHostelId(nextId);
    // Changing parent hostel never auto-inherits coordinates or confirmation
    setPinConfirmed(false);
  };

  const handleFormSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (isSubmitting) return;

    setTouched({
      groupName: true,
      buildingName: true,
      address: true,
      landmark: true,
      pickupPhone: true,
    });

    if (groupName.trim().length < 2) {
      setError('Please enter a Group Name (at least 2 characters).');
      return;
    }
    if (locationType === 'beside' && !parentHostelId) {
      setError('Please select the approved parent hostel this group stays beside.');
      return;
    }
    if (locationType === 'beside' && !chosenParent) {
      setError('Selected parent hostel is no longer available. Please choose another approved hostel.');
      return;
    }
    if (!buildingName.trim() || !address.trim() || !landmark.trim()) {
      setError('Please enter the building/place name, full address, and nearby landmark.');
      return;
    }
    if (!pickupPhone.trim()) {
      setError('Please enter the main contact number for delivery coordination.');
      return;
    }

    const pinCheck = validateExactLocationPin({ coords, pinConfirmed });
    if (!pinCheck.ok) {
      setError(pinCheck.error);
      return;
    }

    setError('');
    try {
      await onSubmitGroup({
        groupName: groupName.trim(),
        resubmitGroupId: editingRejectedGroup?.id || null,
        location: {
          name: buildingName.trim(),
          address: address.trim(),
          landmark: landmark.trim(),
          pickup_phone: pickupPhone.trim(),
          pickup_phone_2: pickupPhone2.trim(),
          parent_hostel_id: locationType === 'beside' ? parentHostelId : null,
          notes: encodeHostelNotes(locationCategory, customLocationType, deliveryNotes),
          lat: pinCheck.coords.lat,
          lng: pinCheck.coords.lng,
          location_confirmed: true,
        },
      });
    } catch (err) {
      setError(err?.message || 'Could not submit group request. Please try again.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#F3B34F]">
            <Users className="h-4 w-4" />
          </span>
          <div>
            <h3 className="font-display text-sm font-extrabold text-[#191817] sm:text-base">
              {editingRejectedGroup ? 'Edit & Resubmit Group Request' : 'Create a Stay Group'}
            </h3>
            <p className="text-[11px] font-medium text-[#5C544D]">
              One shared delivery stop for your group — every member keeps individual daily meals.
            </p>
          </div>
        </div>
        {onBack ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onBack}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:bg-[#EDE5D8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
        ) : null}
      </div>

      {/* Location Type Selector (or locked Beside summary) */}
      {lockParentHostel && chosenParent ? (
        <div className="rounded-[18px] border border-[#F3B34F]/55 bg-[#FFF7E6] p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#8B5A12]">
              <CornerDownRight className="h-3.5 w-3.5" />
              <span>Beside Approved Hostel: {chosenParent.name}</span>
            </span>
            {onChangeParentRequest ? (
              <button
                type="button"
                onClick={onChangeParentRequest}
                className="cursor-pointer text-[11px] font-bold text-[#B64D36] hover:underline"
              >
                Change
              </button>
            ) : null}
          </div>
          <p className="text-[11px] text-[#8B5A12]/90">
            Reference only — pin your group&apos;s own exact delivery entrance below. Members will
            be assigned to this group&apos;s approved location, not the parent hostel.
          </p>
        </div>
      ) : (
        <div className="space-y-2 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
          <span className="block text-xs font-extrabold text-[#191817]">Group Location Type *</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleSwitchLocationType('independent')}
              className={`flex cursor-pointer items-center gap-2.5 rounded-[14px] border p-3 text-left transition ${
                locationType === 'independent'
                  ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50]'
              }`}
            >
              <MapPin
                className={`h-4 w-4 shrink-0 ${
                  locationType === 'independent' ? 'text-[#F3B34F]' : 'text-[#E66B50]'
                }`}
              />
              <div className="min-w-0">
                <p className="font-display text-xs font-extrabold">Independent Location</p>
                <p
                  className={`text-[10.5px] ${
                    locationType === 'independent' ? 'text-[#FAF7F1]/75' : 'text-[#82786F]'
                  }`}
                >
                  New PG, flat, house, or building
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchLocationType('beside')}
              className={`flex cursor-pointer items-center gap-2.5 rounded-[14px] border p-3 text-left transition ${
                locationType === 'beside'
                  ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1] shadow-sm'
                  : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50]'
              }`}
            >
              <CornerDownRight
                className={`h-4 w-4 shrink-0 ${
                  locationType === 'beside' ? 'text-[#FAF7F1]' : 'text-[#E66B50]'
                }`}
              />
              <div className="min-w-0">
                <p className="font-display text-xs font-extrabold">Beside Approved Hostel</p>
                <p
                  className={`text-[10.5px] ${
                    locationType === 'beside' ? 'text-[#FAF7F1]/85' : 'text-[#82786F]'
                  }`}
                >
                  Linked for reference with own pin
                </p>
              </div>
            </button>
          </div>

          {locationType === 'beside' ? (
            <div className="space-y-1.5 pt-2">
              <label
                htmlFor="group-parent-hostel"
                className="block text-xs font-bold text-[#191817]"
              >
                Select Approved Parent Hostel *
              </label>
              <select
                id="group-parent-hostel"
                value={parentHostelId}
                onChange={(e) => handleParentChange(e.target.value)}
                className="fb-input bg-white font-bold"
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
              <p className="flex items-start gap-1.5 text-[11px] font-medium text-[#8B5A12]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  The parent hostel is only a reference marker. Pin your group&apos;s own exact
                  building entrance below.
                </span>
              </p>
            </div>
          ) : null}
        </div>
      )}

      {/* Group Name */}
      <div>
        <label htmlFor="group-name-input" className="mb-1 block text-xs font-bold text-[#24211E]">
          Group Name *
        </label>
        <input
          id="group-name-input"
          type="text"
          maxLength={120}
          value={groupName}
          onChange={(e) => {
            setError('');
            setGroupName(e.target.value);
          }}
          onBlur={() => setTouched((t) => ({ ...t, groupName: true }))}
          placeholder="e.g. Mosque Road 2nd Floor Roommates"
          className={`fb-input ${touched.groupName && groupName.trim().length < 2 ? 'border-[#E66B50]' : ''}`}
        />
      </div>

      {/* Place Type */}
      <div className="space-y-2">
        <span className="block text-xs font-extrabold text-[#191817]">Place Type / Category</span>
        <div className="flex flex-wrap gap-1.5">
          {LOCATION_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLocationCategory(opt.id)}
              className={`cursor-pointer rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                locationCategory === opt.id
                  ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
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
            onChange={(e) => setCustomLocationType(e.target.value)}
            placeholder="Custom label (e.g. Guest House, Annex, Wing...)"
            className="fb-input text-xs"
          />
        ) : null}
      </div>

      {/* Building & Contact Details */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            htmlFor="group-building-name"
            className="mb-1 block text-xs font-bold text-[#24211E]"
          >
            {locationType === 'beside'
              ? `Building / Place Name (Beside ${chosenParent?.name || 'Hostel'}) *`
              : `${activeCategoryOpt.nameLabel} *`}
          </label>
          <input
            id="group-building-name"
            type="text"
            maxLength={160}
            value={buildingName}
            onChange={(e) => {
              setError('');
              setBuildingName(e.target.value);
            }}
            onBlur={() => setTouched((t) => ({ ...t, buildingName: true }))}
            placeholder={activeCategoryOpt.placeholder}
            className={`fb-input ${touched.buildingName && !buildingName.trim() ? 'border-[#E66B50]' : ''}`}
          />
        </div>

        <div>
          <label htmlFor="group-address" className="mb-1 block text-xs font-bold text-[#24211E]">
            Full Address *
          </label>
          <input
            id="group-address"
            type="text"
            maxLength={300}
            value={address}
            onChange={(e) => {
              setError('');
              setAddress(e.target.value);
            }}
            onBlur={() => setTouched((t) => ({ ...t, address: true }))}
            placeholder="Street, building no, floor, area"
            className={`fb-input ${touched.address && !address.trim() ? 'border-[#E66B50]' : ''}`}
          />
        </div>

        <div>
          <label htmlFor="group-landmark" className="mb-1 block text-xs font-bold text-[#24211E]">
            Nearby Landmark *
          </label>
          <input
            id="group-landmark"
            type="text"
            maxLength={200}
            value={landmark}
            onChange={(e) => {
              setError('');
              setLandmark(e.target.value);
            }}
            onBlur={() => setTouched((t) => ({ ...t, landmark: true }))}
            placeholder={
              locationType === 'beside'
                ? 'e.g. Blue gate 30m beside main hostel'
                : 'e.g. Opposite Masjid main gate'
            }
            className={`fb-input ${touched.landmark && !landmark.trim() ? 'border-[#E66B50]' : ''}`}
          />
        </div>

        <div>
          <label htmlFor="group-phone" className="mb-1 block text-xs font-bold text-[#24211E]">
            Main Contact Number *
          </label>
          <input
            id="group-phone"
            type="tel"
            maxLength={32}
            value={pickupPhone}
            onChange={(e) => {
              setError('');
              setPickupPhone(e.target.value);
            }}
            onBlur={() => setTouched((t) => ({ ...t, pickupPhone: true }))}
            placeholder="+91 98450 11201"
            className={`fb-input tabular-nums ${touched.pickupPhone && !pickupPhone.trim() ? 'border-[#E66B50]' : ''}`}
          />
        </div>

        <div>
          <label htmlFor="group-phone2" className="mb-1 block text-xs font-bold text-[#24211E]">
            2nd Contact Number (Optional)
          </label>
          <input
            id="group-phone2"
            type="tel"
            maxLength={32}
            value={pickupPhone2}
            onChange={(e) => setPickupPhone2(e.target.value)}
            placeholder="+91 98450 11202"
            className="fb-input tabular-nums"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="group-notes" className="mb-1 block text-xs font-bold text-[#24211E]">
            Delivery Notes (Optional)
          </label>
          <input
            id="group-notes"
            type="text"
            maxLength={320}
            value={deliveryNotes}
            onChange={(e) => setDeliveryNotes(e.target.value)}
            placeholder="Gate instructions, bell, floor info..."
            className="fb-input"
          />
        </div>
      </div>

      {/* Mandatory Exact Pin Picker */}
      <ExactLocationPinPicker
        coords={coords}
        pinConfirmed={pinConfirmed}
        mapCenterHint={mapCenterHint}
        categoryLabel={resolvedCategoryLabel}
        label={buildingName || groupName || 'Group Delivery Location'}
        title={
          locationType === 'beside' && chosenParent
            ? `Exact Group Pin (Beside ${chosenParent.name}) *`
            : 'Exact Group Delivery Pin *'
        }
        helperText="Move the marker to your group's exact delivery entrance, inspect it, and click Confirm Exact Pin."
        referenceMarkers={referenceMarkers}
        onCoordsChange={(nextCoords) => {
          setError('');
          setCoords(nextCoords);
          setPinConfirmed(false);
        }}
        onConfirmPin={(confirmedCoords) => {
          setError('');
          setCoords(confirmedCoords);
          setPinConfirmed(true);
        }}
        onPlaceDetails={(details) => {
          // Only prefill empty text inputs — never overwrite or auto-confirm exact coordinates
          if (details?.formattedAddress && !address.trim()) {
            setAddress(details.formattedAddress);
          }
          if (details?.landmark && !landmark.trim()) {
            setLandmark(details.landmark);
          }
          if (details?.name && !buildingName.trim()) {
            setBuildingName(details.name);
          }
        }}
      />

      <div className="flex items-start gap-2 rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-2.5 text-[11px] font-medium text-[#5C544D]">
        <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
        <span>
          Your group stays <strong>private</strong> (hidden from the public hostel directory). A
          unique Group ID will only be generated after Markaz Admin verifies the exact pin and
          approves your request.
        </span>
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
        type="button"
        disabled={isSubmitting}
        onClick={() => void handleFormSubmit()}
        className="fb-btn-coral w-full min-h-[50px]"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Submitting Group Request...</span>
          </>
        ) : (
          <>
            <Send className="h-4 w-4" />
            <span>
              {editingRejectedGroup
                ? 'Resubmit Group for Admin Review'
                : 'Submit Group Request for Approval'}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
