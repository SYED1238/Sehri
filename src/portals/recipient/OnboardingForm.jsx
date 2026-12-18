import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CornerDownRight,
  Mail,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Search,
  Send,
} from 'lucide-react';
import { HostelsOverviewMap, LocationPickerMap } from '../../components/MapComponents';
import { reverseGeocode } from '../../services/mapsService';
import {
  encodeHostelNotes,
  formatPinTitle,
  LOCATION_CATEGORY_OPTIONS,
  parseHostelMeta,
} from '../../utils/hostelUtils';
import {
  COMMON_COURSES,
  GENDER_OPTIONS,
  SEMESTER_OPTIONS,
} from '../../utils/studentUtils';

export function OnboardingForm({
  googleSession,
  approvedHostels,
  initialUser = null,
  onSubmit,
  onCancelResubmit,
}) {
  const [fullName, setFullName] = useState(
    initialUser?.full_name || googleSession?.name || ''
  );
  const [phone, setPhone] = useState(initialUser?.phone || '');
  const [gender, setGender] = useState(initialUser?.gender || '');
  const [college, setCollege] = useState(initialUser?.college || '');
  const [course, setCourse] = useState(initialUser?.course || '');
  const [semester, setSemester] = useState(initialUser?.semester || '');
  const [studentId, setStudentId] = useState(initialUser?.student_id || '');
  const [roomNumber, setRoomNumber] = useState(initialUser?.room_number || '');

  // 'existing' (Choose from Map / List) | 'beside' (Sub-location under a Hostel) | 'new' (Brand-new hostel)
  const [hostelMode, setHostelMode] = useState('existing');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHostelId, setSelectedHostelId] = useState(
    initialUser?.hostel_id && approvedHostels.some((h) => h.id === initialUser.hostel_id)
      ? initialUser.hostel_id
      : approvedHostels[0]?.id || ''
  );
  const [focusTrigger, setFocusTrigger] = useState(0);
  const mapBoxRef = useRef(null);

  const mainApprovedHostels = useMemo(
    () => approvedHostels.filter((h) => !h.parent_hostel_id),
    [approvedHostels]
  );
  const hostelMap = useMemo(
    () => new Map(approvedHostels.map((h) => [h.id, h])),
    [approvedHostels]
  );

  const [parentHostelId, setParentHostelId] = useState(mainApprovedHostels[0]?.id || '');
  const [locationCategory, setLocationCategory] = useState('hostel');
  const [customLocationType, setCustomLocationType] = useState('');
  const [newHostelName, setNewHostelName] = useState('');
  const [newHostelAddress, setNewHostelAddress] = useState('');
  const [newHostelLandmark, setNewHostelLandmark] = useState('');
  const [newHostelPhone, setNewHostelPhone] = useState('');
  const [newHostelPhone2, setNewHostelPhone2] = useState('');
  const [newHostelNotes, setNewHostelNotes] = useState('');
  const [coords, setCoords] = useState({
    lat: mainApprovedHostels[0]?.lat || 12.9716,
    lng: mainApprovedHostels[0]?.lng || 77.6095,
  });
  const [pickerFullscreenTrigger, setPickerFullscreenTrigger] = useState(0);
  const [tappedMapSpot, setTappedMapSpot] = useState(null);
  const [error, setError] = useState('');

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

  const switchMode = (nextMode) => {
    setHostelMode(nextMode);
    setTappedMapSpot(null);
    setError('');
    if (nextMode === 'beside') {
      const parent =
        (selectedHostel && !selectedHostel.parent_hostel_id
          ? selectedHostel
          : selectedHostel?.parent_hostel_id
            ? hostelMap.get(selectedHostel.parent_hostel_id)
            : mainApprovedHostels[0]) || mainApprovedHostels[0];
      if (parent) {
        setParentHostelId(parent.id);
        setCoords({
          lat: Number((parent.lat + 0.0004).toFixed(6)),
          lng: Number((parent.lng + 0.0004).toFixed(6)),
        });
      }
    }
  };

  const handleParentChange = (nextParentId) => {
    setParentHostelId(nextParentId);
    const parent = hostelMap.get(nextParentId);
    if (parent) {
      setCoords({
        lat: Number((parent.lat + 0.0004).toFixed(6)),
        lng: Number((parent.lng + 0.0004).toFixed(6)),
      });
    }
  };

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

  const handleSelectHostelCard = (hostelId) => {
    setSelectedHostelId(hostelId);
    setFocusTrigger((n) => n + 1);
    const el = mapBoxRef.current;
    if (el && typeof window !== 'undefined') {
      const rect = el.getBoundingClientRect();
      if (rect.top < 72 || rect.bottom > window.innerHeight) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!phone.trim() || phone.trim().length < 7) {
      setError('Please enter a valid contact phone number.');
      return;
    }
    if (!gender) {
      setError('Please select Male or Female.');
      return;
    }
    if (!college.trim()) {
      setError('Please enter your college or university name.');
      return;
    }
    if (!course.trim()) {
      setError('Please enter your course / branch (e.g. B.Tech CSE, MBBS, B.Com).');
      return;
    }
    if (!semester.trim()) {
      setError('Please select your current semester or year.');
      return;
    }

    const baseProfile = {
      email: googleSession.email,
      full_name: fullName.trim(),
      phone: phone.trim(),
      gender,
      college: college.trim(),
      course: course.trim(),
      semester: semester.trim(),
      student_id: studentId.trim(),
      room_number: roomNumber.trim(),
      role: 'student',
      people_count: 1,
    };

    if (hostelMode === 'existing') {
      if (!selectedHostelId) {
        setError('Please tap a pin on the map or choose an approved hostel/location.');
        return;
      }
      setError('');
      onSubmit({
        ...baseProfile,
        hostel_id: selectedHostelId,
        newHostel: null,
      });
    } else {
      if (hostelMode === 'beside' && !parentHostelId) {
        setError('Please choose which hostel you live beside.');
        return;
      }
      if (!newHostelName.trim() || !newHostelAddress.trim() || !newHostelLandmark.trim()) {
        setError('Please provide the place name, address, and nearby landmark.');
        return;
      }
      setError('');
      onSubmit({
        ...baseProfile,
        hostel_id: null,
        newHostel: {
          name: newHostelName.trim(),
          address: newHostelAddress.trim(),
          landmark: newHostelLandmark.trim(),
          pickup_phone: newHostelPhone.trim() || phone.trim(),
          pickup_phone_2: newHostelPhone2.trim(),
          parent_hostel_id: hostelMode === 'beside' ? parentHostelId : null,
          notes: encodeHostelNotes(locationCategory, customLocationType, newHostelNotes),
          lat: coords.lat,
          lng: coords.lng,
        },
      });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="glass-card rounded-[28px] p-5 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DFD5C5] pb-5">
        <div>
          <span className="inline-flex items-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
            {initialUser ? 'Update & Resubmit Registration' : 'Recipient Onboarding'}
          </span>
          <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            Complete Your Sehri Registration
          </h2>
          <p className="mt-1 text-sm text-[#5C544D]">
            Signed in as <span className="font-semibold text-[#191817]">{googleSession.email}</span>
          </p>
        </div>
        {onCancelResubmit ? (
          <button type="button" onClick={onCancelResubmit} className="fb-btn-cream text-xs">
            Cancel
          </button>
        ) : null}
      </div>

      {/* Personal & Contact Details */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#24211E]">Full Name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your full name"
              className="fb-input"
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Mobile / WhatsApp Phone
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="fb-input"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Email Address (Google Verified)
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#17593A]" />
              <input
                type="email"
                value={googleSession.email || ''}
                readOnly
                className="fb-input bg-[#F5F0E7] pl-10 font-semibold text-[#5C544D]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Gender *
            </label>
            <div className="grid grid-cols-2 gap-2">
              {GENDER_OPTIONS.map((opt) => {
                const active = gender === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setGender(opt.value)}
                    className={`cursor-pointer rounded-[16px] border px-3 py-2.5 text-xs font-extrabold transition ${
                      active
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:bg-[#EDE5D8]/60'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-display text-xs font-extrabold tracking-[0.06em] text-[#191817] uppercase">
                Student Academic &amp; Room Details
              </p>
              <p className="text-[11px] text-[#5C544D]">
                Helps Markaz coordinators &amp; hostel admins verify your registration.
              </p>
            </div>
            <span className="rounded-full bg-[#E66B50]/14 px-2.5 py-0.5 text-[10px] font-extrabold text-[#B64D36] uppercase">
              1 Meal / Account
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                College / University *
              </label>
              <input
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="e.g. BMS College of Engineering, St. John's Medical, Christ University"
                className="fb-input"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Course / Branch *
              </label>
              <input
                type="text"
                list="markaz-course-options"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="e.g. B.Tech CSE, MBBS, B.Com, BCA"
                className="fb-input"
                required
              />
              <datalist id="markaz-course-options">
                {COMMON_COURSES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Semester / Year *
              </label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="fb-input font-semibold"
                required
              >
                <option value="">Select semester or year...</option>
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Student ID / USN / Roll No. (Optional)
              </label>
              <input
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. 1BM24CS045"
                className="fb-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Room / Block / Floor (Optional)
              </label>
              <input
                type="text"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="e.g. Room 204, B-Block"
                className="fb-input"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Hostel / Residence Choice (3 Options) */}
      <div className="space-y-3.5">
        <label className="block text-[11px] font-bold tracking-[0.14em] text-[#5C544D] uppercase">
          Delivery Hostel / Location
        </label>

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
            {/* Interactive Map to Pick Existing Approved Hostel / Sub-Location */}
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
                  setTappedMapSpot(null);
                  setSelectedHostelId(m.id);
                }}
                onMapClick={(spot) => setTappedMapSpot(spot)}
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
                        setHostelMode('new');
                        setCoords(spot);
                        setTappedMapSpot(null);
                        setPickerFullscreenTrigger((n) => (n > 0 ? n + 1 : 1));
                        void reverseGeocode(spot.lat, spot.lng).then((details) => {
                          if (!details) return;
                          if (details.formattedAddress) {
                            setNewHostelAddress((prev) => (prev.trim() ? prev : details.formattedAddress));
                          }
                          if (details.landmark) {
                            setNewHostelLandmark((prev) => (prev.trim() ? prev : details.landmark));
                          }
                          if (details.name) {
                            setNewHostelName((prev) => (prev.trim() ? prev : details.name));
                          }
                        });
                      }}
                      className="fb-btn-coral min-h-[32px] px-3 py-1 text-[11px]"
                    >
                      <MapPin className="h-3 w-3" />
                      <span>Name &amp; Request This Location</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTappedMapSpot(null)}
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
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search hostel or beside-hostel location..."
                className="fb-input pl-11"
              />
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {filteredHostels.length === 0 ? (
                <div className="rounded-[20px] border border-dashed border-[#DFD5C5] bg-[#F5F0E7] p-4 text-center text-xs text-[#5C544D]">
                  No approved location matches &ldquo;{searchQuery}&rdquo;. Try{' '}
                  <strong>Beside a Hostel</strong> or <strong>New Area / Hostel</strong> above.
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
                          {meta.badgeLabel && meta.badgeLabel !== 'Hostel' && meta.badgeLabel !== 'Beside' ? (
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
                <label className="block text-xs font-extrabold text-[#191817]">
                  Which Hostel Do You Stay Beside?
                </label>
                <p className="text-[11px] text-[#5C544D]">
                  Your spot will be linked under this hostel so Markaz Admin &amp; Riders see your
                  exact building right next to it.
                </p>
                <select
                  value={parentHostelId}
                  onChange={(e) => handleParentChange(e.target.value)}
                  className="fb-input font-bold"
                >
                  {mainApprovedHostels.map((mh) => (
                    <option key={mh.id} value={mh.id}>
                      {mh.name} — {mh.landmark}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
              <label className="block text-xs font-extrabold text-[#191817]">
                What Type of Place Are You Pinning?
              </label>
              <div className="flex flex-wrap gap-1.5">
                {LOCATION_CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLocationCategory(opt.id)}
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
                  onChange={(e) => setCustomLocationType(e.target.value)}
                  placeholder="Custom label (e.g. Clinic, Gate, Shop, Guest House...)"
                  className="fb-input text-xs"
                />
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  {hostelMode === 'beside'
                    ? `Your ${resolvedCategoryLabel} Name (Beside ${chosenParentHostel?.name || 'Hostel'})`
                    : activeCategoryOpt.nameLabel}
                </label>
                <input
                  type="text"
                  value={newHostelName}
                  onChange={(e) => setNewHostelName(e.target.value)}
                  placeholder={
                    hostelMode === 'beside'
                      ? 'e.g. Green Flat 2nd Floor (Beside Al-Ameen)'
                      : activeCategoryOpt.placeholder
                  }
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Full Address</label>
                <input
                  type="text"
                  value={newHostelAddress}
                  onChange={(e) => setNewHostelAddress(e.target.value)}
                  placeholder="Street, building no, lane"
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Nearby Landmark
                </label>
                <input
                  type="text"
                  value={newHostelLandmark}
                  onChange={(e) => setNewHostelLandmark(e.target.value)}
                  placeholder={
                    hostelMode === 'beside'
                      ? 'e.g. Right next to hostel side gate'
                      : 'e.g. Near Masjid gate'
                  }
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Main Contact Number
                </label>
                <input
                  type="tel"
                  value={newHostelPhone}
                  onChange={(e) => setNewHostelPhone(e.target.value)}
                  placeholder="+91 98450 11201"
                  className="fb-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  2nd Contact Number (Optional)
                </label>
                <input
                  type="tel"
                  value={newHostelPhone2}
                  onChange={(e) => setNewHostelPhone2(e.target.value)}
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
                  value={newHostelNotes}
                  onChange={(e) => setNewHostelNotes(e.target.value)}
                  placeholder="Gate code, watchman bell, floor info..."
                  className="fb-input"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[#24211E]">
                  {hostelMode === 'beside'
                    ? `Drop Your Exact Map Pin Beside ${chosenParentHostel?.name || 'Hostel'}`
                    : 'Drop Map Pin for Rider Navigation'}
                </label>
                <button
                  type="button"
                  onClick={() => setPickerFullscreenTrigger((n) => n + 1)}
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
                onChange={setCoords}
                onPlaceDetails={(details) => {
                  if (details.formattedAddress) setNewHostelAddress(details.formattedAddress);
                  if (details.landmark && !newHostelLandmark.trim()) {
                    setNewHostelLandmark(details.landmark);
                  }
                  if (details.name && !newHostelName.trim()) {
                    setNewHostelName(details.name);
                  }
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
        <div className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]">
          {error}
        </div>
      ) : null}

      <button type="submit" className="fb-btn-coral w-full min-h-[50px]">
        <Send className="h-4 w-4" />
        <span>Submit for Markaz Admin Approval</span>
      </button>
    </form>
  );
}
