import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  CornerDownRight,
  Edit3,
  Info,
  KeyRound,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  PlusCircle,
  Search,
  Send,
  ShieldAlert,
  User,
  Users,
  X,
} from 'lucide-react';
import { ExactLocationPinPicker } from '../../../components/ExactLocationPinPicker';
import { GlassModal } from '../../../components/GlassUI';
import { HostelsOverviewMap } from '../../../components/MapComponents';
import { reverseGeocode } from '../../../services/mapsService';
import {
  LOCATION_CATEGORY_OPTIONS,
  parseHostelMeta,
} from '../../../utils/hostelUtils';
import {
  formatGenderLabel,
  formatRoomLabel,
  formatStudentAcademicLine,
  isNonStudentRecord,
} from '../../../utils/studentUtils';
import { GroupCreationForm } from '../GroupCreationForm';
import { GroupStayPanel } from '../GroupStayPanel';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StepHostelSelection({
  approvedHostels,
  profilePreview,
  groupState = null,
  hostelState,
  onUpdateHostelState,
  hostelTouched,
  onMarkHostelTouched,
  onEditProfile,
  onCancelResubmit,
  onCreateGroup,
  onLookupGroup,
  onRequestJoin,
  onRefreshGroup,
  onNotify,
  isResubmitting = false,
  isSubmitting,
  error,
  onClearError,
}) {
  const [approvedView, setApprovedView] = useState('list'); // 'list' | 'map'
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [submittingGroup, setSubmittingGroup] = useState(false);
  const reverseGeoSeqRef = React.useRef(0);
  const lastJoinModeRef = React.useRef(
    hostelState.hostelMode === 'join_group' ? 'join_group' : 'existing'
  );
  const lastCreateModeRef = React.useRef(
    hostelState.hostelMode === 'new' ? 'new' : 'create_group'
  );

  const {
    hostelMode,
    singleLocationType = 'independent',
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
    pinConfirmed = false,
    pickerFullscreenTrigger,
    tappedMapSpot,
  } = hostelState;

  const isCreateTabActive = hostelMode === 'create_group' || hostelMode === 'new';
  const isSingleBeside = hostelMode === 'new' && singleLocationType === 'beside';

  const mainApprovedHostels = useMemo(
    () =>
      approvedHostels.filter(
        (h) => !h.parent_hostel_id && (h.location_scope || 'directory') === 'directory'
      ),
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

  const switchMode = (nextMode, extraPatch = {}) => {
    reverseGeoSeqRef.current += 1;
    onClearError();
    if (nextMode === 'existing' || nextMode === 'join_group') {
      lastJoinModeRef.current = nextMode;
    } else if (nextMode === 'create_group' || nextMode === 'new') {
      lastCreateModeRef.current = nextMode;
    }
    const patch = {
      hostelMode: nextMode,
      tappedMapSpot: null,
      ...extraPatch,
    };
    if (nextMode === 'new') {
      const nextLocType = extraPatch.singleLocationType || singleLocationType;
      if (nextLocType === 'beside' && !parentHostelId && mainApprovedHostels[0]) {
        patch.parentHostelId = mainApprovedHostels[0].id;
      }
      patch.pinConfirmed = false;
    }
    onUpdateHostelState(patch);
  };

  const switchPrimaryTab = (tab) => {
    if (tab === 'join') {
      switchMode(lastJoinModeRef.current || 'existing');
    } else {
      switchMode(lastCreateModeRef.current || 'create_group');
    }
  };

  const handleSingleLocationTypeChange = (nextType) => {
    onClearError();
    const patch = {
      singleLocationType: nextType,
      pinConfirmed: false,
    };
    if (nextType === 'beside' && !parentHostelId && mainApprovedHostels[0]) {
      patch.parentHostelId = mainApprovedHostels[0].id;
    }
    onUpdateHostelState(patch);
  };

  const handleParentChange = (nextParentId) => {
    onClearError();
    // Changing parent hostel never copies parent coordinates or confirms a pin
    onUpdateHostelState({
      parentHostelId: nextParentId,
      pinConfirmed: false,
    });
  };

  const handleSelectHostelCard = (hostelId) => {
    onClearError();
    onUpdateHostelState({
      selectedHostelId: hostelId,
      focusTrigger: focusTrigger + 1,
    });
  };

  const handleCreateGroupSubmit = async (payload) => {
    if (!onCreateGroup) return;
    setSubmittingGroup(true);
    try {
      await onCreateGroup(payload);
    } finally {
      setSubmittingGroup(false);
    }
  };

  const nameMissing = hostelTouched.newHostelName && !newHostelName.trim();
  const addressMissing = hostelTouched.newHostelAddress && !newHostelAddress.trim();
  const landmarkMissing = hostelTouched.newHostelLandmark && !newHostelLandmark.trim();

  const isNonStudent = isNonStudentRecord(profilePreview);
  const fullAcademicLine = formatStudentAcademicLine(profilePreview);
  const roomLabel = formatRoomLabel(profilePreview.room_number);
  const initials = getInitials(profilePreview.full_name);

  const shortProfileSummary = [
    profilePreview.phone,
    isNonStudent
      ? profilePreview.profession || 'Resident'
      : profilePreview.program || profilePreview.course || profilePreview.qualification,
    profilePreview.academic_level || profilePreview.semester,
    roomLabel,
  ]
    .filter(Boolean)
    .join(' • ');

  const isGroupFlowActive = hostelMode === 'join_group' || hostelMode === 'create_group';
  const rejectedGroup = groupState?.group?.status === 'rejected' ? groupState.group : null;
  const pastMembership = groupState?.past_membership || null;

  const isSelectionReady =
    hostelMode === 'existing'
      ? Boolean(selectedHostel)
      : isGroupFlowActive
        ? false
        : Boolean(
            newHostelName.trim() &&
              newHostelAddress.trim() &&
              newHostelLandmark.trim() &&
              pinConfirmed &&
              coords &&
              (!isSingleBeside || parentHostelId)
          );

  const modeHelperText =
    hostelMode === 'existing'
      ? approvedView === 'map'
        ? 'Tap any pin to select your approved hostel, or tap an empty spot to create a Single Person pin.'
        : 'Pick an already-approved hostel below, or switch to Map view to browse pins.'
      : hostelMode === 'join_group'
        ? 'Have a Group ID from a roommate or leader? Preview the approved group and request to join.'
        : hostelMode === 'create_group'
          ? 'Create a private shared stop for your group (standalone or beside an approved hostel).'
          : 'Register just yourself with your own location details and confirmed entrance pin.';

  const modeBadgeText =
    hostelMode === 'existing'
      ? `${approvedHostels.length} Hostels`
      : hostelMode === 'join_group'
        ? 'Join Group'
        : hostelMode === 'create_group'
          ? 'Create Group'
          : isSingleBeside
            ? 'Beside Hostel'
            : 'Single Person';

  return (
    <div className="space-y-4">
      {/* 1. Signature Dark-Warm Hero Profile Card */}
      <section className="fb-dark-coral-gradient relative overflow-hidden rounded-[26px] border border-white/10 p-4 text-[#FAF7F1] shadow-[0_20px_40px_-20px_rgba(25,24,23,0.52)] sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-8 h-36 w-36 rounded-full bg-[#F3B34F]/22 blur-2xl"
        />

        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-[#FAF7F1]/80 bg-[#FAF7F1] font-display text-sm font-extrabold text-[#191817] shadow-md">
              {initials || <User className="h-5 w-5 text-[#191817]" />}
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[#191817] bg-[#16A34A] text-white"
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </span>
            </div>

            <div className="min-w-0">
              <h1 className="truncate font-display text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-lg">
                {profilePreview.full_name || 'Recipient'}
              </h1>
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                className="mt-1 inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-white/15 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF7F1]/92 transition hover:bg-white/20"
              >
                <span>Full Profile</span>
                <ChevronRight className="h-3 w-3 opacity-80" />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {onCancelResubmit ? (
              <button
                type="button"
                disabled={isSubmitting || submittingGroup}
                onClick={onCancelResubmit}
                className="inline-flex cursor-pointer items-center rounded-full border border-white/20 bg-black/28 px-2.5 py-1 text-[10.5px] font-bold text-[#FAF7F1] transition hover:bg-black/45 disabled:opacity-50 whitespace-nowrap"
              >
                Cancel
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/28 px-2.5 py-1 text-[10.5px] font-bold text-[#FAF7F1] whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
                <span>Profile Saved</span>
              </span>
            )}

            {onEditProfile ? (
              <button
                type="button"
                disabled={isSubmitting || submittingGroup}
                onClick={onEditProfile}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FAF7F1] px-3 py-1.5 text-[11px] font-extrabold text-[#191817] shadow-sm transition hover:bg-white disabled:opacity-50 whitespace-nowrap"
              >
                <Edit3 className="h-3 w-3 text-[#E66B50]" />
                <span>Edit Profile</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="relative z-10 mt-3.5 flex items-center justify-between gap-2 rounded-[14px] border border-white/10 bg-black/30 px-3 py-2 text-[11px] backdrop-blur-sm">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 font-bold text-[#FAF7F1] whitespace-nowrap">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isSelectionReady ? 'bg-[#4ADE80]' : 'bg-[#F3B34F]'
              }`}
            />
            <span>{isResubmitting ? 'Update Location' : 'Step 2 of 2'}</span>
          </span>

          <span aria-hidden="true" className="shrink-0 text-[9px] text-[#F3B34F]/90">
            ◆
          </span>

          <span className="min-w-0 truncate text-right font-medium text-[#FAF7F1]/85 tabular-nums">
            {shortProfileSummary || 'Choose your stay & delivery option'}
          </span>
        </div>
      </section>

      {/* 2. Section Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="font-display text-[17px] font-extrabold tracking-[-0.02em] text-[#191817] sm:text-lg">
            {isResubmitting ? 'Updated Stay & Location' : 'Delivery Location'}
          </h2>
          <span className="rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-0.5 text-[10px] font-extrabold tracking-[0.06em] text-[#8A4D38] uppercase whitespace-nowrap">
            {modeBadgeText}
          </span>
        </div>

        {hostelMode === 'existing' ? (
          selectedHostel ? (
            <span className="inline-flex max-w-[190px] items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-1 text-[11px] font-bold text-[#17593A]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{selectedHostel.name}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F3B34F]/55 bg-[#FFF7E6] px-2.5 py-1 text-[11px] font-bold text-[#8B5A12] whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-[#D9822B]" />
              <span>Not Selected</span>
            </span>
          )
        ) : hostelMode === 'join_group' ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-1 text-[11px] font-bold text-[#191817]">
            <KeyRound className="h-3 w-3 text-[#E66B50]" />
            <span>Enter Group ID</span>
          </span>
        ) : hostelMode === 'create_group' ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-1 text-[11px] font-bold text-[#191817]">
            <Users className="h-3 w-3 text-[#E66B50]" />
            <span>Shared Stop</span>
          </span>
        ) : (
          <span
            className={`inline-flex max-w-[200px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              pinConfirmed && coords
                ? 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]'
                : 'border-[#E66B50]/35 bg-[#FFF2EE] text-[#B64D36]'
            }`}
          >
            {isSingleBeside ? (
              <CornerDownRight className="h-3 w-3 shrink-0" />
            ) : (
              <MapPin className="h-3 w-3 shrink-0" />
            )}
            <span className="truncate">
              {isSingleBeside
                ? chosenParentHostel
                  ? `Beside ${chosenParentHostel.name}`
                  : 'Beside Hostel'
                : newHostelName.trim() || 'Single Person'}
            </span>
          </span>
        )}
      </div>

      {/* 3. Main 2-Level Stay & Location Card: Join (Hostel | Group) / Not listed? Create (Group | Single Person) */}
      <div className="glass-card relative overflow-hidden rounded-[26px]">
        <div
          aria-hidden="true"
          className={`absolute top-0 bottom-0 left-0 w-1 transition-colors duration-200 ${
            isSelectionReady ? 'bg-[#16A34A]' : 'bg-[#E66B50]'
          }`}
        />

        <div className="space-y-4 p-4 pl-5 sm:p-6 sm:pl-7">
          {pastMembership?.status === 'removed' ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[18px] border border-[#F3B34F]/65 bg-[#FFF7E6] p-3.5 text-xs text-[#8B5A12]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-extrabold">Removed from Previous Group</p>
                <p>
                  You were removed from{' '}
                  <strong>{pastMembership.group_name || 'your previous group'}</strong>. Choose an
                  option under <strong>Join</strong> or <strong>Not listed? Create</strong> below.
                </p>
              </div>
            </div>
          ) : null}

          {/* Level 1: Join | Not listed? Create */}
          <div className="space-y-2.5">
            <div
              role="tablist"
              aria-label="Choose whether to join or create a delivery location"
              className="grid grid-cols-2 gap-1.5 rounded-[20px] border border-[#DFD5C5] bg-[#EFE8DC] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isCreateTabActive}
                onClick={() => switchPrimaryTab('join')}
                className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[15px] px-3 py-2 text-xs font-extrabold transition sm:text-[13px] ${
                  !isCreateTabActive
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-[0_10px_22px_-12px_rgba(25,24,23,0.65)]'
                    : 'text-[#5C544D] hover:bg-[#FAF7F1]/60 hover:text-[#191817]'
                }`}
              >
                <Building2 className={`h-4 w-4 shrink-0 ${!isCreateTabActive ? 'text-[#F3B34F]' : ''}`} />
                <span>Join</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={isCreateTabActive}
                onClick={() => switchPrimaryTab('create')}
                className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[15px] px-3 py-2 text-xs font-extrabold transition sm:text-[13px] ${
                  isCreateTabActive
                    ? 'bg-[#E66B50] text-[#FAF7F1] shadow-[0_10px_22px_-12px_rgba(230,107,80,0.8)]'
                    : 'text-[#5C544D] hover:bg-[#FAF7F1]/60 hover:text-[#191817]'
                }`}
              >
                <PlusCircle className="h-4 w-4 shrink-0" />
                <span className="truncate">Not listed? Create</span>
              </button>
            </div>

            {/* Level 2: Two clear sub-options under the selected primary tab */}
            {!isCreateTabActive ? (
              <div
                role="tablist"
                aria-label="Join options"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={hostelMode === 'existing'}
                  onClick={() => switchMode('existing')}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-[16px] border p-3 text-left transition ${
                    hostelMode === 'existing'
                      ? 'border-[#E66B50] bg-[#FFF4F1] ring-2 ring-[#E66B50]/18'
                      : 'border-[#DFD5C5] bg-white hover:border-[#C9B9A2] hover:bg-[#FAF7F1]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                        hostelMode === 'existing'
                          ? 'bg-[#191817] text-[#F3B34F]'
                          : 'bg-[#EDE5D8] text-[#5C544D]'
                      }`}
                    >
                      <Building2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-xs font-extrabold text-[#191817] sm:text-[13px]">
                        Join Hostel
                      </p>
                      <p className="truncate text-[10.5px] font-medium text-[#82786F]">
                        Listed hostel
                      </p>
                    </div>
                  </div>
                  <span
                    className={`hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border sm:flex ${
                      hostelMode === 'existing'
                        ? 'border-[#E66B50] bg-[#E66B50] text-white'
                        : 'border-[#DFD5C5] bg-[#FAF7F1]'
                    }`}
                  >
                    {hostelMode === 'existing' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={hostelMode === 'join_group'}
                  onClick={() => switchMode('join_group')}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-[16px] border p-3 text-left transition ${
                    hostelMode === 'join_group'
                      ? 'border-[#E66B50] bg-[#FFF4F1] ring-2 ring-[#E66B50]/18'
                      : 'border-[#DFD5C5] bg-white hover:border-[#C9B9A2] hover:bg-[#FAF7F1]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                        hostelMode === 'join_group'
                          ? 'bg-[#191817] text-[#F3B34F]'
                          : 'bg-[#EDE5D8] text-[#5C544D]'
                      }`}
                    >
                      <KeyRound className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-xs font-extrabold text-[#191817] sm:text-[13px]">
                        Join Group
                      </p>
                      <p className="truncate text-[10.5px] font-medium text-[#82786F]">
                        With Group ID
                      </p>
                    </div>
                  </div>
                  <span
                    className={`hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border sm:flex ${
                      hostelMode === 'join_group'
                        ? 'border-[#E66B50] bg-[#E66B50] text-white'
                        : 'border-[#DFD5C5] bg-[#FAF7F1]'
                    }`}
                  >
                    {hostelMode === 'join_group' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                  </span>
                </button>
              </div>
            ) : (
              <div
                role="tablist"
                aria-label="Create location options"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={hostelMode === 'create_group'}
                  onClick={() => switchMode('create_group')}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-[16px] border p-3 text-left transition ${
                    hostelMode === 'create_group'
                      ? 'border-[#191817] bg-[#FAF7F1] ring-2 ring-[#191817]/12'
                      : 'border-[#DFD5C5] bg-white hover:border-[#C9B9A2] hover:bg-[#FAF7F1]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                        hostelMode === 'create_group'
                          ? 'bg-[#E66B50] text-white'
                          : 'bg-[#EDE5D8] text-[#5C544D]'
                      }`}
                    >
                      <Users className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-xs font-extrabold text-[#191817] sm:text-[13px]">
                        Create a Group
                      </p>
                      <p className="truncate text-[10.5px] font-medium text-[#82786F]">
                        Shared stop
                      </p>
                    </div>
                  </div>
                  <span
                    className={`hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border sm:flex ${
                      hostelMode === 'create_group'
                        ? 'border-[#191817] bg-[#191817] text-[#F3B34F]'
                        : 'border-[#DFD5C5] bg-[#FAF7F1]'
                    }`}
                  >
                    {hostelMode === 'create_group' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={hostelMode === 'new'}
                  onClick={() => switchMode('new')}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-[16px] border p-3 text-left transition ${
                    hostelMode === 'new'
                      ? 'border-[#191817] bg-[#FAF7F1] ring-2 ring-[#191817]/12'
                      : 'border-[#DFD5C5] bg-white hover:border-[#C9B9A2] hover:bg-[#FAF7F1]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                        hostelMode === 'new'
                          ? 'bg-[#E66B50] text-white'
                          : 'bg-[#EDE5D8] text-[#5C544D]'
                      }`}
                    >
                      <User className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-xs font-extrabold text-[#191817] sm:text-[13px]">
                        Single Person
                      </p>
                      <p className="truncate text-[10.5px] font-medium text-[#82786F]">
                        Just yourself
                      </p>
                    </div>
                  </div>
                  <span
                    className={`hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border sm:flex ${
                      hostelMode === 'new'
                        ? 'border-[#191817] bg-[#191817] text-[#F3B34F]'
                        : 'border-[#DFD5C5] bg-[#FAF7F1]'
                    }`}
                  >
                    {hostelMode === 'new' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                  </span>
                </button>
              </div>
            )}

            <p className="px-0.5 text-xs font-medium text-[#5C544D]">{modeHelperText}</p>
          </div>

          {/* A. APPROVED HOSTEL (Existing flow preserved unchanged) */}
          {hostelMode === 'existing' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                {approvedView === 'list' ? (
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => onUpdateHostelState({ searchQuery: e.target.value })}
                      placeholder="Search hostel, area, or landmark..."
                      className="fb-input py-2.5 pr-9 pl-10 text-xs sm:text-sm"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => onUpdateHostelState({ searchQuery: '' })}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#82786F] transition hover:bg-[#EDE5D8] hover:text-[#191817]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="min-w-0 flex-1 text-xs font-bold text-[#191817]">
                    {selectedHostel ? (
                      <span className="inline-flex items-center gap-1.5 text-[#17593A]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{selectedHostel.name}</span>
                      </span>
                    ) : (
                      <span className="text-[#5C544D]">Tap any pin on the map</span>
                    )}
                  </div>
                )}

                <div
                  role="tablist"
                  aria-label="Approved hostels view"
                  className="inline-flex shrink-0 items-center rounded-full border border-[#DFD5C5] bg-[#EFE8DC] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={approvedView === 'list'}
                    onClick={() => setApprovedView('list')}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold transition ${
                      approvedView === 'list'
                        ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'text-[#5C544D] hover:text-[#191817]'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={approvedView === 'map'}
                    onClick={() => setApprovedView('map')}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold transition ${
                      approvedView === 'map'
                        ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'text-[#5C544D] hover:text-[#191817]'
                    }`}
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    <span>Map</span>
                  </button>
                </div>
              </div>

              {approvedView === 'list' ? (
                <>
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
                    {filteredHostels.length === 0 ? (
                      <div className="rounded-[18px] border border-dashed border-[#DFD5C5] bg-[#F5F0E7] p-4 text-center space-y-2.5">
                        <p className="text-xs font-semibold text-[#5C544D]">
                          {searchQuery.trim()
                            ? `No approved hostel matches "${searchQuery.trim()}".`
                            : 'No approved hostels available yet.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {searchQuery.trim() ? (
                            <button
                              type="button"
                              onClick={() => onUpdateHostelState({ searchQuery: '' })}
                              className="cursor-pointer rounded-full border border-[#DFD5C5] bg-white px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:bg-[#EDE5D8]"
                            >
                              Clear Search
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => switchMode('join_group')}
                            className="cursor-pointer rounded-full border border-[#DFD5C5] bg-white px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:bg-[#EDE5D8]"
                          >
                            Join Group
                          </button>
                          <button
                            type="button"
                            onClick={() => switchMode('create_group')}
                            className="cursor-pointer rounded-full border border-[#E66B50]/40 bg-[#FFF2EE] px-3 py-1 text-[11px] font-bold text-[#B64D36] transition hover:bg-[#FCEAE6]"
                          >
                            Create a Group
                          </button>
                          <button
                            type="button"
                            onClick={() => switchMode('new', { singleLocationType: 'independent' })}
                            className="cursor-pointer rounded-full bg-[#191817] px-3 py-1 text-[11px] font-bold text-[#FAF7F1] transition hover:bg-[#2E2A27]"
                          >
                            Single Person
                          </button>
                        </div>
                      </div>
                    ) : (
                      filteredHostels.map((h) => {
                        const selected = h.id === selectedHostelId;
                        const parent = h.parent_hostel_id
                          ? hostelMap.get(h.parent_hostel_id)
                          : null;
                        const meta = parseHostelMeta(h);
                        return (
                          <button
                            key={h.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleSelectHostelCard(h.id)}
                            className={`flex w-full cursor-pointer items-start justify-between gap-3 rounded-[18px] border p-3.5 text-left transition ${
                              parent ? 'ml-0 sm:ml-3' : ''
                            } ${
                              selected
                                ? 'border-[#E66B50] bg-[#FFF4F1] ring-2 ring-[#E66B50]/20'
                                : 'border-[#DFD5C5] bg-white hover:border-[#C9B9A2] hover:bg-[#FAF7F1]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {parent ? (
                                  <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                                ) : (
                                  <Building2 className="h-3.5 w-3.5 shrink-0 text-[#191817]" />
                                )}
                                <p className="font-display text-sm font-bold text-[#191817]">
                                  {h.name}
                                </p>
                                {meta.badgeLabel &&
                                meta.badgeLabel !== 'Hostel' &&
                                meta.badgeLabel !== 'Beside' ? (
                                  <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                                    {meta.badgeLabel}
                                  </span>
                                ) : null}
                                {parent ? (
                                  <span className="rounded-full bg-[#F3B34F]/25 px-2 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                                    Beside {parent.name}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-[#5C544D]">{h.address}</p>
                              <p className="mt-0.5 text-[11px] font-semibold text-[#B64D36]">
                                Landmark: {h.landmark}
                              </p>
                            </div>
                            <span
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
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

                  {filteredHostels.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#F5F0E7] px-3 py-2 text-[11px] text-[#5C544D]">
                      <span className="font-medium">Not listed?</span>
                      <div className="flex flex-wrap items-center gap-2 font-bold">
                        <button
                          type="button"
                          onClick={() => switchMode('create_group')}
                          className="cursor-pointer text-[#B64D36] hover:underline"
                        >
                          Create a Group
                        </button>
                        <span aria-hidden="true" className="text-[#C9B9A2]">
                          •
                        </span>
                        <button
                          type="button"
                          onClick={() => switchMode('new', { singleLocationType: 'independent' })}
                          className="cursor-pointer text-[#191817] hover:underline"
                        >
                          Single Person
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="space-y-2.5 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-2.5">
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
                    tempPin={tappedMapSpot ? { ...tappedMapSpot, label: 'Single Person Pin' } : null}
                    heightClass="h-64 sm:h-72"
                  />

                  {tappedMapSpot ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E66B50]/45 bg-[#FFF4F1] px-3 py-2 text-xs">
                      <span className="font-semibold text-[#191817]">
                        Pinned{' '}
                        <span className="font-mono font-bold tabular-nums">
                          {tappedMapSpot.lat.toFixed(6)}, {tappedMapSpot.lng.toFixed(6)}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const spot = tappedMapSpot;
                            const seq = ++reverseGeoSeqRef.current;
                            onClearError();
                            lastCreateModeRef.current = 'new';
                            onUpdateHostelState({
                              hostelMode: 'new',
                              singleLocationType: 'independent',
                              coords: spot,
                              pinConfirmed: false,
                              tappedMapSpot: null,
                              pickerFullscreenTrigger:
                                pickerFullscreenTrigger > 0 ? pickerFullscreenTrigger + 1 : 1,
                            });
                            void reverseGeocode(spot.lat, spot.lng)
                              .then((details) => {
                                if (seq !== reverseGeoSeqRef.current || !details) return;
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
                              })
                              .catch(() => {});
                          }}
                          className="fb-btn-coral min-h-[32px] px-3 py-1 text-[11px]"
                        >
                          <MapPin className="h-3 w-3" />
                          <span>Use as Single Person Pin</span>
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
                  ) : selectedHostel ? (
                    <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-display font-bold text-[#17593A]">
                          {selectedHostel.name}
                        </p>
                        <p className="truncate text-[11px] text-[#17593A]/85">
                          {selectedHostel.address}
                        </p>
                      </div>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#17593A]" />
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {/* B. JOIN -> JOIN GROUP (embedded Group ID lookup & join request) */}
          {hostelMode === 'join_group' ? (
            <GroupStayPanel
              groupState={groupState}
              approvedHostels={approvedHostels}
              profilePreview={profilePreview}
              initialAction="join"
              embeddedMode="join"
              onCreateGroup={onCreateGroup}
              onLookupGroup={onLookupGroup}
              onRequestJoin={onRequestJoin}
              onRefresh={onRefreshGroup}
              onNotify={onNotify}
            />
          ) : null}

          {/* C. NOT LISTED? CREATE -> CREATE A GROUP (Independent or Beside Approved Hostel inside) */}
          {hostelMode === 'create_group' ? (
            <div className="space-y-4">
              {rejectedGroup ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[20px] border border-[#E66B50]/45 bg-[#FCEAE6] p-4 text-xs text-[#9E3520]"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-0.5">
                    <p className="font-display font-extrabold">
                      Previous Group Request Rejected: {rejectedGroup.group_name}
                    </p>
                    <p className="leading-relaxed">
                      {rejectedGroup.rejection_reason ||
                        'Please review your location pin and details before resubmitting.'}
                    </p>
                  </div>
                </div>
              ) : null}

              <GroupCreationForm
                approvedHostels={approvedHostels}
                profilePreview={profilePreview}
                initialLocationType="independent"
                editingRejectedGroup={rejectedGroup}
                isSubmitting={submittingGroup}
                onSubmitGroup={handleCreateGroupSubmit}
              />
            </div>
          ) : null}

          {/* D. NOT LISTED? CREATE -> SINGLE PERSON (Independent or Beside Approved Hostel) */}
          {hostelMode === 'new' ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                <span className="block text-xs font-extrabold text-[#191817]">Location Type</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleSingleLocationTypeChange('independent')}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-[14px] border p-3 text-left transition ${
                      singleLocationType === 'independent'
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                        : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50]'
                    }`}
                  >
                    <MapPin
                      className={`h-4 w-4 shrink-0 ${
                        singleLocationType === 'independent' ? 'text-[#F3B34F]' : 'text-[#E66B50]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-display text-xs font-extrabold">Independent Location</p>
                      <p
                        className={`text-[10.5px] ${
                          singleLocationType === 'independent'
                            ? 'text-[#FAF7F1]/75'
                            : 'text-[#82786F]'
                        }`}
                      >
                        New PG, flat, house, or room
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSingleLocationTypeChange('beside')}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-[14px] border p-3 text-left transition ${
                      singleLocationType === 'beside'
                        ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1] shadow-sm'
                        : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50]'
                    }`}
                  >
                    <CornerDownRight
                      className={`h-4 w-4 shrink-0 ${
                        singleLocationType === 'beside' ? 'text-[#FAF7F1]' : 'text-[#E66B50]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-display text-xs font-extrabold">Beside Approved Hostel</p>
                      <p
                        className={`text-[10.5px] ${
                          singleLocationType === 'beside' ? 'text-[#FAF7F1]/85' : 'text-[#82786F]'
                        }`}
                      >
                        Linked for reference with own pin
                      </p>
                    </div>
                  </button>
                </div>

                {isSingleBeside ? (
                  <div className="space-y-1.5 pt-2">
                    <label
                      htmlFor="beside-parent-hostel"
                      className="block text-xs font-bold text-[#191817]"
                    >
                      Which Approved Hostel Do You Stay Beside? *
                    </label>
                    <select
                      id="beside-parent-hostel"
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
                        The parent hostel is only a reference marker. Pin your own exact entrance
                        below.
                      </span>
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-extrabold text-[#191817]">Place Type</span>
                <div className="flex flex-wrap gap-1.5">
                  {LOCATION_CATEGORY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateHostelState({ locationCategory: opt.id })}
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
                    {isSingleBeside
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
                      isSingleBeside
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
                      isSingleBeside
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

              {/* Mandatory Exact Location Pin Picker */}
              <ExactLocationPinPicker
                coords={coords}
                pinConfirmed={pinConfirmed}
                mapCenterHint={
                  isSingleBeside && chosenParentHostel
                    ? { lat: Number(chosenParentHostel.lat), lng: Number(chosenParentHostel.lng) }
                    : null
                }
                categoryLabel={resolvedCategoryLabel}
                label={newHostelName || 'Requested Location Pin'}
                title={
                  isSingleBeside
                    ? `Exact Map Pin Beside ${chosenParentHostel?.name || 'Hostel'} *`
                    : 'Exact Single Person Map Pin *'
                }
                fullscreenTrigger={pickerFullscreenTrigger}
                onRequestFullscreen={() =>
                  onUpdateHostelState({
                    pickerFullscreenTrigger: pickerFullscreenTrigger + 1,
                  })
                }
                onCoordsChange={(nextCoords) => {
                  onClearError();
                  onUpdateHostelState({ coords: nextCoords, pinConfirmed: false });
                }}
                onConfirmPin={(confirmedCoords) => {
                  onClearError();
                  onUpdateHostelState({ coords: confirmedCoords, pinConfirmed: true });
                }}
                onPlaceDetails={(details) => {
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
                }}
                referenceMarkers={
                  isSingleBeside && chosenParentHostel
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
                heightClass="h-56"
              />
            </div>
          ) : null}

          {!isGroupFlowActive ? (
            <>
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
                className={
                  hostelMode === 'existing' && !selectedHostel
                    ? 'fb-btn-cream w-full min-h-[50px] border-[#DFD5C5] text-[#5C544D]'
                    : 'fb-btn-coral w-full min-h-[50px]'
                }
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Submitting Registration...</span>
                  </>
                ) : hostelMode === 'existing' && !selectedHostel ? (
                  <>
                    <Building2 className="h-4 w-4 text-[#82786F]" />
                    <span>Select a Hostel Above to Submit</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Submit for Markaz Admin Approval</span>
                  </>
                )}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* 4. Full Profile Read-Only Details Modal */}
      <GlassModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        eyebrow="Saved Profile"
        title={profilePreview.full_name || 'Your Profile'}
        subtitle={profilePreview.email}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="divide-y divide-[#DFD5C5] rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] px-4 text-xs">
            <div className="flex items-center justify-between gap-3 py-3">
              <span className="font-semibold text-[#5C544D]">Mobile / WhatsApp</span>
              <span className="font-bold text-[#191817] tabular-nums">
                {profilePreview.phone || '—'}
              </span>
            </div>
            {profilePreview.gender ? (
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="font-semibold text-[#5C544D]">Gender</span>
                <span className="font-bold text-[#191817]">
                  {formatGenderLabel(profilePreview.gender)}
                </span>
              </div>
            ) : null}
            {fullAcademicLine ? (
              <div className="flex items-start justify-between gap-3 py-3">
                <span className="shrink-0 font-semibold text-[#5C544D]">
                  {isNonStudent ? 'Profession' : 'Education'}
                </span>
                <span className="text-right font-bold text-[#191817]">{fullAcademicLine}</span>
              </div>
            ) : null}
            {profilePreview.student_id ? (
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="font-semibold text-[#5C544D]">Student ID</span>
                <span className="font-bold text-[#191817]">{profilePreview.student_id}</span>
              </div>
            ) : null}
            {roomLabel ? (
              <div className="flex items-center justify-between gap-3 py-3">
                <span className="font-semibold text-[#5C544D]">Room / Block</span>
                <span className="font-bold text-[#191817]">{roomLabel}</span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5">
            {onEditProfile ? (
              <button
                type="button"
                disabled={isSubmitting || submittingGroup}
                onClick={() => {
                  setProfileModalOpen(false);
                  onEditProfile();
                }}
                className="fb-btn-coral flex-1"
              >
                <Edit3 className="h-4 w-4" />
                <span>Edit Profile</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setProfileModalOpen(false)}
              className="fb-btn-cream"
            >
              Close
            </button>
          </div>
        </div>
      </GlassModal>
    </div>
  );
}
