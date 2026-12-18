import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCheck,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { StatusBadge } from '../../components/GlassUI';
import { HostelsOverviewMap } from '../../components/MapComponents';
import { parseHostelMeta } from '../../utils/hostelUtils';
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
  pendingDeletionRequests = [],
  completedDeletionRequests = [],
  allHostels,
  allUsers,
  requestedSubTab = null,
  onSubTabChange,
  onApproveUser,
  onBulkApproveUsers,
  onRejectUser,
  onApproveHostel,
  onRejectHostel,
  onApproveAndPurgeDeletion,
  onDismissDeletionRequest,
}) {
  const [internalSubTab, setInternalSubTab] = useState(
    pendingUsers.length > 0
      ? 'users'
      : pendingHostels.length > 0
        ? 'places'
        : pendingDeletionRequests.length > 0
          ? 'deletions'
          : 'users'
  );
  const [selectedIds, setSelectedIds] = useState([]);

  useEffect(() => {
    if (requestedSubTab) {
      setInternalSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  const subTab = requestedSubTab || internalSubTab;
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

  const hostelMap = new Map(allHostels.map((h) => [h.id, h]));
  const userMap = new Map(allUsers.map((u) => [u.id, u]));

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Approvals Queue
            </h2>
            <p className="text-xs text-[#5C544D]">
              Review new Student/Guide signups, hostel map pins, and Play Store account deletion requests.
            </p>
          </div>

          <div className="grid w-full grid-cols-3 gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1 sm:inline-flex sm:w-auto sm:items-center">
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-[11px] font-bold transition sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                subTab === 'users'
                  ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'text-[#5C544D] hover:text-[#191817]'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Users</span>
              <span className="hidden sm:inline">Pending Users</span>
              <span className="rounded-full bg-[#E66B50] px-1.5 py-0.5 text-[10px] font-extrabold text-[#FAF7F1] tabular-nums sm:px-2">
                {pendingUsers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('places')}
              className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-[11px] font-bold transition sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                subTab === 'places'
                  ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'text-[#5C544D] hover:text-[#191817]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Places</span>
              <span className="hidden sm:inline">Pending New Places</span>
              <span className="rounded-full bg-[#F3B34F] px-1.5 py-0.5 text-[10px] font-extrabold text-[#191817] tabular-nums sm:px-2">
                {pendingHostels.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('deletions')}
              className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-[11px] font-bold transition sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                subTab === 'deletions'
                  ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'text-[#5C544D] hover:text-[#191817]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Deletions</span>
              <span className="hidden sm:inline">Deletion Requests</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums sm:px-2 ${
                  pendingDeletionRequests.length > 0
                    ? 'bg-[#DC2626] text-white'
                    : 'bg-[#DFD5C5] text-[#5C544D]'
                }`}
              >
                {pendingDeletionRequests.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {subTab === 'users' ? (
        pendingUsers.length === 0 ? (
          <div className="glass-card rounded-[28px] p-8 text-center">
            <p className="font-display text-sm font-bold text-[#191817]">
              No pending user registrations.
            </p>
            <p className="mt-1 text-xs text-[#5C544D]">
              All incoming Student and Guide requests have been processed.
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
                                New Place Pending
                              </span>
                            ) : null}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onApproveUser(u, isHostelPending)}
                        className="fb-btn-coral flex-1 text-xs"
                      >
                        <Check className="h-4 w-4" />
                        <span>{isHostelPending ? 'Accept User & Place' : 'Accept'}</span>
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

      {subTab === 'places' ? (
        pendingHostels.length === 0 ? (
        <div className="glass-card rounded-[28px] p-8 text-center">
          <p className="font-display text-sm font-bold text-[#191817]">
            No pending new hostel requests.
          </p>
          <p className="mt-1 text-xs text-[#5C544D]">
            New locations submitted by recipients will appear here with a map pin preview.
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
            const linkedPendingUsers = pendingUsers.filter((u) => u.hostel_id === hostel.id);

            const previewMarkers = [
              {
                id: hostel.id,
                name: hostel.name,
                address: hostel.address,
                landmark: hostel.landmark,
                parentName: parentHostel?.name || '',
                lat: hostel.lat,
                lng: hostel.lng,
                color: 'amber',
                pulse: true,
              },
              ...(parentHostel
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
            ];

            return (
              <div key={hostel.id} className="glass-card rounded-[28px] p-5 space-y-4">
                {(() => {
                  const meta = parseHostelMeta(hostel);
                  return (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                              status="pending"
                              label={
                                parentHostel
                                  ? 'Beside-Hostel Request'
                                  : `New ${meta.badgeLabel} Pin`
                              }
                            />
                            {parentHostel ? (
                              <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#FAF7F1]">
                                Under: {parentHostel.name}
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
                        <span className="rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 font-mono text-[11px] font-bold text-[#5C544D] tabular-nums">
                          {Number(hostel.lat).toFixed(4)}, {Number(hostel.lng).toFixed(4)}
                        </span>
                      </div>

                      {/* Mini-map preview (shows both Parent Hostel & Requested Pin when Beside-Hostel) */}
                      <HostelsOverviewMap markers={previewMarkers} heightClass="h-48" />

                      <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1.5">
                        {submitter ? (
                          <p className="flex items-center gap-1.5 font-semibold text-[#191817]">
                            <Users className="h-3.5 w-3.5 text-[#E66B50]" />
                            <span>
                              Submitted by {submitter.full_name} ({submitter.role}
                              {submitter.gender ? `, ${formatGenderLabel(submitter.gender)}` : ''}
                              {submitter.role === 'guide' ? `, ${submitter.people_count} meals` : ''}
                              ) • {submitter.phone}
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
                          Accepting automatically approves {linkedPendingUsers.length} linked user
                          request(s).
                        </p>
                      </div>
                    </>
                  );
                })()}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onApproveHostel(hostel)}
                    className="fb-btn-coral flex-1 text-xs"
                  >
                    <Check className="h-4 w-4" />
                    <span>Accept &amp; Publish Hostel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRejectHostel(hostel)}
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
                  (u) => String(u.email || '').trim().toLowerCase() === String(req.email || '').trim().toLowerCase()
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
    </div>
  );
}
