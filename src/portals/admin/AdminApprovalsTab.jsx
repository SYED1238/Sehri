import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCheck,
  Clock,
  CornerDownRight,
  ExternalLink,
  GraduationCap,
  Home,
  Mail,
  MapPin,
  Navigation,
  Phone,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { HostelsOverviewMap } from '../../components/MapComponents';
import { AdminLocationReviewControls } from '../../components/AdminLocationReviewPanel';
import { getGoogleMapsDirectionsUrl, getGoogleMapsSearchUrl } from '../../services/mapsService';
import {
  formatExactCoords,
  isLocationReviewed,
  isValidLatLng,
  parseHostelMeta,
} from '../../utils/hostelUtils';
import { formatGenderLabel, formatStudentAcademicLine } from '../../utils/studentUtils';

function formatRequestTime(iso) {
  if (!iso) return 'Just now';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return 'Unknown';
    return dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AdminApprovalsTab({
  pendingUsers,
  pendingHostels,
  pendingGroups = [],
  pendingJoinRequests = [],
  pendingDeletionRequests = [],
  completedDeletionRequests = [],
  stayGroups = [],
  allHostels,
  allUsers,
  allowedSubTabs = ['users', 'places', 'groups', 'joins', 'deletions'],
  requestedSubTab = null,
  onSubTabChange,
  onApproveUser,
  onBulkApproveUsers,
  onRejectUser,
  onMarkLocationReviewed,
  onApproveHostel,
  onRejectHostel,
  onApproveGroup,
  onRejectGroup,
  onApproveJoinRequest,
  onRejectJoinRequest,
  onApproveAndPurgeDeletion,
  onDismissDeletionRequest,
}) {
  const allowedSet = new Set(allowedSubTabs || []);
  const defaultSubTab =
    allowedSet.has('users') && pendingUsers.length > 0
      ? 'users'
      : allowedSet.has('places') && pendingHostels.length > 0
        ? 'places'
        : allowedSet.has('groups') && pendingGroups.length > 0
          ? 'groups'
          : allowedSet.has('joins') && pendingJoinRequests.length > 0
            ? 'joins'
            : allowedSet.has('deletions') && pendingDeletionRequests.length > 0
              ? 'deletions'
              : (allowedSubTabs?.[0] || 'users');

  const [internalSubTab, setInternalSubTab] = useState(defaultSubTab);
  const [selectedIds, setSelectedIds] = useState([]);
  const [markingHostelId, setMarkingHostelId] = useState('');
  const [busyActionId, setBusyActionId] = useState('');
  const [rejectModal, setRejectModal] = useState(null); // { kind: 'place'|'group'|'join', item, title, required }
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  useEffect(() => {
    if (requestedSubTab && allowedSet.has(requestedSubTab)) {
      setInternalSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  const rawSubTab = requestedSubTab || internalSubTab;
  const subTab = allowedSet.has(rawSubTab) ? rawSubTab : (allowedSubTabs?.[0] || 'users');
  const setSubTab = (nextTab) => {
    setInternalSubTab(nextTab);
    onSubTabChange?.(nextTab);
  };

  const pendingUserIdSet = new Set(pendingUsers.map((u) => u.id));
  const activeSelectedIds = selectedIds.filter((id) => pendingUserIdSet.has(id));
  const allUsersSelected =
    pendingUsers.length > 0 && activeSelectedIds.length === pendingUsers.length;

  const toggleSelectUser = (userId) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const toggleSelectAll = () => {
    if (allUsersSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingUsers.map((u) => u.id));
    }
  };

  const handleBulkApprove = () => {
    if (!onBulkApproveUsers || activeSelectedIds.length === 0) return;
    onBulkApproveUsers(activeSelectedIds);
    setSelectedIds([]);
  };

  const handleMarkReviewed = async (hostel) => {
    if (!onMarkLocationReviewed || !hostel?.id) return;
    setMarkingHostelId(hostel.id);
    try {
      await onMarkLocationReviewed(hostel);
    } finally {
      setMarkingHostelId('');
    }
  };

  const openRejectModal = (kind, item, title, required = true) => {
    setRejectReason('');
    setRejectError('');
    setRejectModal({ kind, item, title, required });
  };

  const handleSubmitReject = async (e) => {
    e.preventDefault();
    if (!rejectModal) return;
    const reason = rejectReason.trim();
    if (rejectModal.required && !reason) {
      setRejectError('Please enter a short reason so the recipient knows what to fix.');
      return;
    }
    setBusyActionId(`${rejectModal.kind}:${rejectModal.item.id}`);
    try {
      if (rejectModal.kind === 'place') {
        await onRejectHostel?.(rejectModal.item, reason);
      } else if (rejectModal.kind === 'group') {
        await onRejectGroup?.(rejectModal.item, reason);
      } else if (rejectModal.kind === 'join') {
        await onRejectJoinRequest?.(rejectModal.item, reason);
      }
      setRejectModal(null);
      setRejectReason('');
      setRejectError('');
    } finally {
      setBusyActionId('');
    }
  };

  const hostelMap = new Map(allHostels.map((h) => [h.id, h]));
  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const groupMap = new Map(stayGroups.map((g) => [g.id, g]));

  const subTabs = [
    {
      id: 'users',
      shortLabel: 'Users',
      label: 'Pending Users',
      icon: UserCheck,
      count: pendingUsers.length,
      badgeClass: 'bg-[#E66B50] text-[#FAF7F1]',
    },
    {
      id: 'places',
      shortLabel: 'Places',
      label: 'New Places',
      icon: MapPin,
      count: pendingHostels.length,
      badgeClass: 'bg-[#F3B34F] text-[#191817]',
    },
    {
      id: 'groups',
      shortLabel: 'Groups',
      label: 'Pending Groups',
      icon: Home,
      count: pendingGroups.length,
      badgeClass: 'bg-[#191817] text-[#F3B34F]',
    },
    {
      id: 'joins',
      shortLabel: 'Joins',
      label: 'Join Requests',
      icon: UserPlus,
      count: pendingJoinRequests.length,
      badgeClass: 'bg-[#17593A] text-white',
    },
    {
      id: 'deletions',
      shortLabel: 'Deletions',
      label: 'Deletions',
      icon: Trash2,
      count: pendingDeletionRequests.length,
      badgeClass:
        pendingDeletionRequests.length > 0
          ? 'bg-[#DC2626] text-white'
          : 'bg-[#DFD5C5] text-[#5C544D]',
    },
  ].filter((t) => allowedSet.has(t.id));

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Approvals Queue
            </h2>
            <p className="text-xs text-[#5C544D]">
              Verify exact map pins, approve Student/Guide signups, Group Stay requests, join
              requests, and deletion requests.
            </p>
          </div>

          <div className="flex w-full gap-1 overflow-x-auto rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:w-auto">
            {subTabs.map(({ id, shortLabel, label, icon: Icon, count, badgeClass }) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-[11px] font-bold transition sm:px-3.5 sm:text-xs ${
                    active
                      ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                      : 'text-[#5C544D] hover:text-[#191817]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:inline">{label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums sm:px-2 ${
                      active && id === 'groups' ? 'bg-[#E66B50] text-white' : badgeClass
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 1. PENDING USERS (Approved Directory Hostels only — no duplicate cards with Places/Groups) */}
      {subTab === 'users' ? (
        pendingUsers.length === 0 ? (
          <div className="glass-card rounded-[28px] p-8 text-center">
            <p className="font-display text-sm font-bold text-[#191817]">
              No pending user registrations in approved hostels.
            </p>
            <p className="mt-1 text-xs text-[#5C544D]">
              Users requesting a Single Person / Beside pin appear under{' '}
              <strong>New Places</strong>; Group Stay requests appear under{' '}
              <strong>Pending Groups</strong> or <strong>Join Requests</strong>.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {onBulkApproveUsers ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[22px] border border-[#DFD5C5] bg-[#FAF7F1] px-4 py-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#191817]">
                  <input
                    type="checkbox"
                    checked={allUsersSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-[#DFD5C5] accent-[#E66B50]"
                  />
                  <span>
                    Select All ({pendingUsers.length})
                    {activeSelectedIds.length > 0
                      ? ` • ${activeSelectedIds.length} selected`
                      : ''}
                  </span>
                </label>

                {activeSelectedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleBulkApprove}
                    className="fb-btn-coral py-1.5 text-xs"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>Approve Selected ({activeSelectedIds.length})</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {pendingUsers.map((u) => {
                const requestedHostel = u.hostel_id ? hostelMap.get(u.hostel_id) : null;
                const isHostelPending = requestedHostel?.status === 'pending';
                const checked = activeSelectedIds.includes(u.id);

                return (
                  <div
                    key={u.id}
                    className={`glass-card fb-hover-card flex flex-col justify-between rounded-[26px] p-5 space-y-4 ${
                      checked ? 'ring-2 ring-[#E66B50]' : ''
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectUser(u.id)}
                            aria-label={`Select ${u.full_name}`}
                            className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[#DFD5C5] accent-[#E66B50]"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-base font-extrabold text-[#191817]">
                              {u.full_name}
                            </h3>
                            <p className="break-all text-xs text-[#5C544D]">{u.email}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pl-6.5 sm:shrink-0 sm:pl-0">
                          {u.gender ? (
                            <span className="shrink-0 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817]">
                              {formatGenderLabel(u.gender)}
                            </span>
                          ) : null}
                          <StatusBadge
                            status={u.role}
                            label={
                              u.role === 'guide'
                                ? `Guide • ${u.people_count} meals`
                                : 'Student • 1 meal'
                            }
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs">
                        <p className="flex items-center gap-2 font-semibold text-[#24211E]">
                          <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                          <span>{u.phone}</span>
                        </p>
                        {formatStudentAcademicLine(u) || u.student_id || u.room_number ? (
                          <p className="flex items-start gap-2 font-semibold text-[#24211E]">
                            <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                            <span>
                              {[
                                formatStudentAcademicLine(u),
                                u.student_id ? `ID: ${u.student_id}` : '',
                                u.room_number || '',
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </span>
                          </p>
                        ) : null}
                        <p className="flex items-start gap-2 font-semibold text-[#24211E]">
                          <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                          <span>
                            {requestedHostel ? requestedHostel.name : 'No hostel specified'}
                            {isHostelPending ? (
                              <span className="ml-1.5 inline-block rounded-full bg-[#F3B34F]/25 px-2.5 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                                Review in New Places
                              </span>
                            ) : null}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isHostelPending}
                        onClick={() => onApproveUser(u, isHostelPending)}
                        className="fb-btn-coral flex-1 text-xs disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectUser(u)}
                        className="fb-btn-cream px-4 text-xs text-[#9E3520]"
                      >
                        <X className="h-4 w-4" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : null}

      {/* 2. PENDING NEW PLACES (Single Person & Beside Individual) */}
      {subTab === 'places' ? (
        pendingHostels.length === 0 ? (
          <div className="glass-card rounded-[28px] p-8 text-center">
            <p className="font-display text-sm font-bold text-[#191817]">
              No pending Single Person or Beside locations.
            </p>
            <p className="mt-1 text-xs text-[#5C544D]">
              Custom pins submitted by individual recipients appear here with exact map verification.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {pendingHostels.map((hostel) => {
              const submitter = hostel.submitted_by_user_id
                ? userMap.get(hostel.submitted_by_user_id)
                : null;
              const parentHostel = hostel.parent_hostel_id
                ? hostelMap.get(hostel.parent_hostel_id)
                : null;
              const hasParentRef = Boolean(hostel.parent_hostel_id);
              const parentApproved = !hasParentRef || parentHostel?.status === 'approved';
              const linkedPendingUsers = allUsers.filter(
                (u) => u.status === 'pending' && u.hostel_id === hostel.id
              );
              const coordsValid = isValidLatLng(hostel.lat, hostel.lng);
              const reviewed = isLocationReviewed(hostel);
              const canApprove = coordsValid && reviewed && parentApproved;
              const meta = parseHostelMeta(hostel);

              const previewMarkers = coordsValid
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
                      color: 'amber',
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
                            badgeText: 'Parent Hostel',
                            lat: parentHostel.lat,
                            lng: parentHostel.lng,
                            color: 'charcoal',
                          },
                        ]
                      : []),
                  ]
                : [];

              const blockedReason = !coordsValid
                ? 'Valid exact coordinates are required before approval.'
                : !parentApproved
                  ? 'Referenced parent hostel is missing or no longer approved.'
                  : !reviewed
                    ? 'Click "Mark Reviewed" after checking the exact pin & directions.'
                    : '';

              return (
                <div key={hostel.id} className="glass-card rounded-[28px] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          status="pending"
                          label={
                            hasParentRef
                              ? `Beside Individual • ${meta.badgeLabel}`
                              : `Single Person • ${meta.badgeLabel}`
                          }
                        />
                        {parentHostel ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#FAF7F1]">
                            <CornerDownRight className="h-3 w-3 text-[#F3B34F]" />
                            <span>Under: {parentHostel.name}</span>
                          </span>
                        ) : null}
                      </div>
                      <h3 className="mt-2 font-display text-base font-extrabold text-[#191817]">
                        {hostel.name}
                      </h3>
                      <p className="text-xs text-[#5C544D]">{hostel.address}</p>
                      <p className="mt-0.5 text-xs font-semibold text-[#B64D36]">
                        Landmark: {hostel.landmark}
                      </p>
                    </div>
                  </div>

                  {coordsValid ? (
                    <HostelsOverviewMap markers={previewMarkers} heightClass="h-44" />
                  ) : null}

                  <AdminLocationReviewControls
                    hostel={hostel}
                    parentHostel={parentHostel}
                    marking={markingHostelId === hostel.id}
                    onMarkReviewed={handleMarkReviewed}
                  />

                  <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1.5">
                    {submitter ? (
                      <p className="flex items-center gap-1.5 font-semibold text-[#191817]">
                        <Users className="h-3.5 w-3.5 text-[#E66B50]" />
                        <span>
                          Submitted by {submitter.full_name} ({submitter.role}
                          {submitter.gender ? `, ${formatGenderLabel(submitter.gender)}` : ''}
                          {submitter.role === 'guide' ? `, ${submitter.people_count} meals` : ''})
                          • {submitter.phone}
                          {formatStudentAcademicLine(submitter)
                            ? ` • ${formatStudentAcademicLine(submitter)}`
                            : ''}
                        </span>
                      </p>
                    ) : null}
                    {hostel.pickup_phone || hostel.pickup_phone_2 ? (
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-[#191817] tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                        {hostel.pickup_phone ? <span>Main: {hostel.pickup_phone}</span> : null}
                        {hostel.pickup_phone_2 ? (
                          <span className="text-[#5C544D]">• 2nd: {hostel.pickup_phone_2}</span>
                        ) : null}
                      </p>
                    ) : null}
                    {meta.cleanNotes ? (
                      <p className="text-[#5C544D]">Delivery Note: {meta.cleanNotes}</p>
                    ) : null}
                    <p className="font-bold text-[#B64D36]">
                      Accepting approves this location &amp; {linkedPendingUsers.length} linked
                      user request(s).
                    </p>
                  </div>

                  {blockedReason ? (
                    <p className="flex items-center gap-1.5 rounded-[14px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-3 py-2 text-[11px] font-bold text-[#8B5A12]">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      <span>{blockedReason}</span>
                    </p>
                  ) : null}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canApprove || busyActionId === `place:${hostel.id}`}
                      onClick={async () => {
                        setBusyActionId(`place:${hostel.id}`);
                        try {
                          await onApproveHostel?.(hostel);
                        } finally {
                          setBusyActionId('');
                        }
                      }}
                      className="fb-btn-coral flex-1 text-xs disabled:opacity-45"
                    >
                      <Check className="h-4 w-4" />
                      <span>Accept &amp; Publish Location</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRejectModal('place', hostel, `Reject "${hostel.name}"`, false)}
                      className="fb-btn-cream px-4 text-xs text-[#9E3520]"
                    >
                      <X className="h-4 w-4" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {/* 3. PENDING GROUPS (Group Stay creation requests — independent & beside-hostel) */}
      {subTab === 'groups' ? (
        pendingGroups.length === 0 ? (
          <div className="glass-card rounded-[28px] p-8 text-center">
            <p className="font-display text-sm font-bold text-[#191817]">
              No pending Group Stay requests.
            </p>
            <p className="mt-1 text-xs text-[#5C544D]">
              New Group Stay requests appear here with their own exact pin and optional parent
              hostel reference. Group IDs are generated only after approval.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {pendingGroups.map((group) => {
              const location = hostelMap.get(group.location_hostel_id) || null;
              const parentHostel = location?.parent_hostel_id
                ? hostelMap.get(location.parent_hostel_id) || null
                : null;
              const creator = group.created_by_user_id
                ? userMap.get(group.created_by_user_id) || null
                : null;
              const hasParentRef = Boolean(location?.parent_hostel_id);
              const parentApproved = !hasParentRef || parentHostel?.status === 'approved';
              const coordsValid = Boolean(location && isValidLatLng(location.lat, location.lng));
              const reviewed = Boolean(location && isLocationReviewed(location));
              const canApprove = Boolean(location && coordsValid && reviewed && parentApproved);
              const meta = location ? parseHostelMeta(location) : null;

              const previewMarkers = coordsValid
                ? [
                    {
                      id: location.id,
                      name: location.name,
                      address: location.address,
                      landmark: location.landmark,
                      parentName: parentHostel?.name || '',
                      lat: location.lat,
                      lng: location.lng,
                      badgeText: 'Group Pin',
                      color: 'amber',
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
                            badgeText: 'Parent Ref',
                            lat: parentHostel.lat,
                            lng: parentHostel.lng,
                            color: 'charcoal',
                          },
                        ]
                      : []),
                  ]
                : [];

              const blockedReason = !location
                ? 'Group delivery location record is missing.'
                : !coordsValid
                  ? 'Valid exact coordinates are required before approving the group.'
                  : !parentApproved
                    ? 'Referenced parent hostel is unavailable or not approved.'
                    : !reviewed
                      ? 'Review & mark the group\'s own delivery pin before approving.'
                      : '';

              return (
                <div
                  key={group.id}
                  className="glass-card rounded-[28px] border-l-4 border-l-[#191817] p-5 space-y-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        status="pending"
                        label={hasParentRef ? 'Beside Group Request' : 'Independent Group Request'}
                      />
                      <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-0.5 text-[10px] font-bold text-[#5C544D]">
                        Group ID issued on approval
                      </span>
                      {parentHostel ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F3B34F]/25 px-2.5 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                          <CornerDownRight className="h-3 w-3" />
                          <span>Beside: {parentHostel.name} (ref only)</span>
                        </span>
                      ) : null}
                    </div>
                    <h3 className="font-display text-lg font-extrabold text-[#191817]">
                      {group.group_name}
                    </h3>
                    {location ? (
                      <>
                        <p className="text-xs font-bold text-[#24211E]">
                          {location.name}{' '}
                          {meta?.badgeLabel ? (
                            <span className="ml-1 rounded-full bg-[#EDE5D8] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                              {meta.badgeLabel}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-[#5C544D]">{location.address}</p>
                        <p className="text-xs font-semibold text-[#B64D36]">
                          Landmark: {location.landmark}
                        </p>
                      </>
                    ) : null}
                  </div>

                  {coordsValid ? (
                    <HostelsOverviewMap markers={previewMarkers} heightClass="h-44" />
                  ) : null}

                  <AdminLocationReviewControls
                    hostel={location}
                    parentHostel={parentHostel}
                    marking={Boolean(location && markingHostelId === location.id)}
                    onMarkReviewed={handleMarkReviewed}
                  />

                  <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1.5">
                    {creator ? (
                      <p className="flex items-start gap-1.5 font-semibold text-[#191817]">
                        <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                        <span>
                          Creator (becomes Leader): {creator.full_name} ({creator.email}) •{' '}
                          {creator.phone}
                          {creator.gender ? ` • ${formatGenderLabel(creator.gender)}` : ''}
                        </span>
                      </p>
                    ) : null}
                    {location?.pickup_phone || location?.pickup_phone_2 ? (
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-[#191817] tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                        {location.pickup_phone ? <span>Main: {location.pickup_phone}</span> : null}
                        {location.pickup_phone_2 ? (
                          <span className="text-[#5C544D]">• 2nd: {location.pickup_phone_2}</span>
                        ) : null}
                      </p>
                    ) : null}
                    {meta?.cleanNotes ? (
                      <p className="text-[#5C544D]">Delivery Note: {meta.cleanNotes}</p>
                    ) : null}
                    <p className="font-bold text-[#17593A]">
                      Approving atomically generates a unique Group ID, publishes this private
                      group location, adds the creator as leader, and approves their account.
                    </p>
                  </div>

                  {blockedReason ? (
                    <p className="flex items-center gap-1.5 rounded-[14px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-3 py-2 text-[11px] font-bold text-[#8B5A12]">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      <span>{blockedReason}</span>
                    </p>
                  ) : null}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canApprove || busyActionId === `group:${group.id}`}
                      onClick={async () => {
                        setBusyActionId(`group:${group.id}`);
                        try {
                          await onApproveGroup?.(group);
                        } finally {
                          setBusyActionId('');
                        }
                      }}
                      className="fb-btn-coral flex-1 text-xs disabled:opacity-45"
                    >
                      <Check className="h-4 w-4" />
                      <span>Approve Group &amp; Issue ID</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openRejectModal('group', group, `Reject group "${group.group_name}"`, true)
                      }
                      className="fb-btn-cream px-4 text-xs text-[#9E3520]"
                    >
                      <X className="h-4 w-4" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {/* 4. PENDING GROUP JOIN REQUESTS */}
      {subTab === 'joins' ? (
        pendingJoinRequests.length === 0 ? (
          <div className="glass-card rounded-[28px] p-8 text-center">
            <p className="font-display text-sm font-bold text-[#191817]">
              No pending group join requests.
            </p>
            <p className="mt-1 text-xs text-[#5C544D]">
              When recipients look up an approved Group ID and request to join, they appear here
              for admin approval.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {pendingJoinRequests.map((req) => {
              const applicant = userMap.get(req.user_id) || null;
              const group = groupMap.get(req.group_id) || null;
              const location = group ? hostelMap.get(group.location_hostel_id) || null : null;
              const coordsValid = Boolean(location && isValidLatLng(location.lat, location.lng));
              const canApprove = Boolean(
                group && group.status === 'approved' && location && location.status === 'approved'
              );

              return (
                <div
                  key={req.id}
                  className="glass-card flex flex-col justify-between rounded-[26px] border-l-4 border-l-[#17593A] p-5 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status="pending" label="Join Request" />
                          <span className="text-[11px] font-semibold text-[#82786F]">
                            {formatRequestTime(req.requested_at)}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-base font-extrabold text-[#191817]">
                          {applicant?.full_name || 'Applicant'}
                        </h3>
                        {applicant?.email ? (
                          <p className="break-all text-xs text-[#5C544D]">{applicant.email}</p>
                        ) : null}
                      </div>
                      {applicant?.gender ? (
                        <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817]">
                          {formatGenderLabel(applicant.gender)}
                        </span>
                      ) : null}
                    </div>

                    <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1.5">
                      {applicant?.phone ? (
                        <p className="flex items-center gap-1.5 font-semibold text-[#191817] tabular-nums">
                          <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                          <span>{applicant.phone}</span>
                        </p>
                      ) : null}
                      {applicant && formatStudentAcademicLine(applicant) ? (
                        <p className="flex items-start gap-1.5 font-semibold text-[#191817]">
                          <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                          <span>{formatStudentAcademicLine(applicant)}</span>
                        </p>
                      ) : null}
                      <div className="border-t border-[#DFD5C5] pt-2">
                        <p className="font-bold text-[#191817]">
                          Target Group: {group?.group_name || 'Unavailable'}{' '}
                          {group?.group_code ? (
                            <span className="ml-1 rounded-full bg-[#191817] px-2 py-0.5 font-mono text-[10px] font-bold text-[#F3B34F]">
                              {group.group_code}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] font-semibold text-[#5C544D]">
                          Status: {group?.status || 'unknown'}
                          {location ? ` • ${location.name}` : ''}
                        </p>
                        {location ? (
                          <p className="text-[11px] text-[#5C544D]">
                            {location.address} • Landmark: {location.landmark}
                          </p>
                        ) : null}
                        {coordsValid ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[10.5px] font-bold text-[#5C544D] tabular-nums">
                              {formatExactCoords(location.lat, location.lng, 6)}
                            </span>
                            <a
                              href={getGoogleMapsSearchUrl(location.lat, location.lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#191817] hover:border-[#E66B50]"
                            >
                              <MapPin className="h-3 w-3 text-[#E66B50]" />
                              <span>Map</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                            <a
                              href={getGoogleMapsDirectionsUrl(location.lat, location.lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#FAF7F1]"
                            >
                              <Navigation className="h-3 w-3 text-[#F3B34F]" />
                              <span>Directions</span>
                            </a>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {!canApprove ? (
                      <p className="flex items-center gap-1.5 rounded-[14px] border border-[#DC2626]/35 bg-[#FEF2F2] px-3 py-2 text-[11px] font-bold text-[#991B1B]">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Cannot approve: group is {group?.status || 'unavailable'} or its delivery
                          location is not approved.
                        </span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canApprove || busyActionId === `join:${req.id}`}
                      onClick={async () => {
                        setBusyActionId(`join:${req.id}`);
                        try {
                          await onApproveJoinRequest?.(req);
                        } finally {
                          setBusyActionId('');
                        }
                      }}
                      className="fb-btn-coral flex-1 text-xs disabled:opacity-45"
                    >
                      <Check className="h-4 w-4" />
                      <span>Approve Join</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openRejectModal(
                          'join',
                          req,
                          `Reject join request from ${applicant?.full_name || 'applicant'}`,
                          true
                        )
                      }
                      className="fb-btn-cream px-4 text-xs text-[#9E3520]"
                    >
                      <X className="h-4 w-4" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {/* 5. DELETION REQUESTS */}
      {subTab === 'deletions' ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-[22px] border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3.5 text-xs text-[#7F1D1D]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
            <div>
              <p className="font-display font-extrabold text-[#991B1B]">
                Google Play Compliance — Web Account Deletion Requests
              </p>
              <p className="mt-0.5 leading-relaxed">
                Requests submitted at <code className="font-bold">/delete-account</code> must be
                purged within 7 days. Clicking <strong>Approve &amp; Purge User Data</strong>{' '}
                immediately deletes the user profile, hostel link, and all Ramadan availability
                overrides.
              </p>
            </div>
          </div>

          {pendingDeletionRequests.length === 0 ? (
            <div className="glass-card rounded-[28px] p-8 text-center">
              <p className="font-display text-sm font-bold text-[#191817]">
                No pending account deletion requests.
              </p>
              <p className="mt-1 text-xs text-[#5C544D]">
                Web deletion requests submitted via <code>/delete-account</code> appear here for
                one-click purge.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {pendingDeletionRequests.map((req) => {
                const matchedUser = allUsers.find(
                  (u) =>
                    String(u.email || '').trim().toLowerCase() ===
                    String(req.email || '').trim().toLowerCase()
                );
                const matchedHostel = matchedUser?.hostel_id
                  ? hostelMap.get(matchedUser.hostel_id)
                  : null;

                return (
                  <div
                    key={req.id}
                    className="glass-card fb-hover-card flex flex-col justify-between rounded-[26px] border-l-4 border-l-[#DC2626] p-5 space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-2.5 py-0.5 text-[10px] font-extrabold text-[#991B1B] uppercase">
                              <Clock className="h-3 w-3" />
                              Pending Purge
                            </span>
                            <span className="font-mono text-[10.5px] font-semibold text-[#82786F]">
                              {req.id}
                            </span>
                          </div>
                          <h3 className="mt-2 flex items-center gap-1.5 break-all font-display text-base font-extrabold text-[#191817]">
                            <Mail className="h-4 w-4 shrink-0 text-[#DC2626]" />
                            <span>{req.email}</span>
                          </h3>
                        </div>
                        <span className="text-[11px] font-semibold text-[#5C544D]">
                          {formatRequestTime(req.requested_at)}
                        </span>
                      </div>

                      <div className="space-y-1.5 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs">
                        {req.phone ? (
                          <p className="flex items-center gap-2 font-semibold text-[#24211E]">
                            <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                            <span>Provided Phone: {req.phone}</span>
                          </p>
                        ) : null}

                        {matchedUser ? (
                          <div className="space-y-1 text-[#17593A]">
                            <p className="font-bold">
                              Matched Account: {matchedUser.full_name} ({matchedUser.role}
                              {matchedUser.role === 'guide'
                                ? ` • ${matchedUser.people_count} meals`
                                : ''}
                              )
                            </p>
                            <p className="text-[11px] font-semibold text-[#5C544D]">
                              Hostel: {matchedHostel ? matchedHostel.name : 'Unassigned'} • Status:{' '}
                              {matchedUser.status}
                            </p>
                          </div>
                        ) : (
                          <p className="font-medium text-[#5C544D]">
                            No active profile found for this email (already deleted or never
                            completed onboarding).
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            typeof window !== 'undefined' &&
                            !window.confirm(
                              `Permanently purge all account data for ${req.email}? This cannot be undone.`
                            )
                          ) {
                            return;
                          }
                          onApproveAndPurgeDeletion?.(req);
                        }}
                        className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-4 py-2 text-xs font-bold text-white shadow-[0_10px_20px_-10px_rgba(220,38,38,0.7)] transition hover:bg-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Purge User Data</span>
                      </button>

                      {onDismissDeletionRequest ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              typeof window !== 'undefined' &&
                              !window.confirm(
                                `Dismiss the deletion request for ${req.email} without purging data?`
                              )
                            ) {
                              return;
                            }
                            onDismissDeletionRequest(req);
                          }}
                          className="fb-btn-cream min-h-[42px] px-3.5 text-xs text-[#5C544D]"
                          title="Dismiss request without purge action"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {completedDeletionRequests.length > 0 ? (
            <div className="glass-card rounded-[24px] p-4 sm:p-5 space-y-2.5">
              <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                Completed Deletion Log ({completedDeletionRequests.length})
              </p>
              <div className="space-y-2">
                {completedDeletionRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#191817]">{req.email}</span>
                      <span className="ml-2 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-bold text-[#17593A]">
                        Purged
                      </span>
                      <span className="block text-[11px] text-[#5C544D]">
                        Processed {formatRequestTime(req.processed_at)}
                        {req.processed_by ? ` by ${req.processed_by}` : ''}
                      </span>
                    </div>
                    {onDismissDeletionRequest ? (
                      <button
                        type="button"
                        onClick={() => onDismissDeletionRequest(req)}
                        className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#5C544D] hover:bg-[#EDE5D8]"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Shared Rejection Reason Modal (Places, Groups, Join Requests) */}
      <GlassModal
        open={Boolean(rejectModal)}
        onClose={() => {
          setRejectModal(null);
          setRejectError('');
        }}
        eyebrow="REJECTION FEEDBACK"
        title={rejectModal?.title || 'Reject Request'}
        subtitle={
          rejectModal?.required
            ? 'Provide a clear reason — it will be shown to the applicant so they can fix or retry.'
            : 'Optionally explain why this location was rejected so the recipient can resubmit a corrected pin.'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmitReject} className="space-y-4">
          <div>
            <label htmlFor="reject-reason-input" className="mb-1 block text-xs font-bold text-[#191817]">
              Rejection Reason {rejectModal?.required ? '*' : '(Optional)'}
            </label>
            <textarea
              id="reject-reason-input"
              rows={3}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                setRejectError('');
              }}
              placeholder="e.g. Pin is on the wrong street — please move the marker to the building gate."
              className="fb-input text-xs"
            />
            {rejectError ? (
              <p className="mt-1 text-xs font-semibold text-[#991B1B]">{rejectError}</p>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setRejectModal(null);
                setRejectError('');
              }}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(busyActionId)}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#DC2626] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#B91C1C]"
            >
              <X className="h-4 w-4" />
              <span>Confirm Reject</span>
            </button>
          </div>
        </form>
      </GlassModal>
    </div>
  );
}
