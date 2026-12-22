import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CornerDownRight,
  Crown,
  ExternalLink,
  Lock,
  MapPin,
  Navigation,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { HostelsOverviewMap } from '../../components/MapComponents';
import { getGoogleMapsDirectionsUrl } from '../../services/mapsService';
import { formatExactCoords, parseHostelMeta } from '../../utils/hostelUtils';

export function AdminGroupsTab({
  stayGroups = [],
  groupMemberships = [],
  allHostels = [],
  allUsers = [],
  studentAdminAssignments = [],
  canManage = true,
  onSuspendGroup,
  onReinstateGroup,
  onRemoveMember,
  onTransferLeadership,
  onNotify,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewGroupLocation, setViewGroupLocation] = useState(null);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [busyId, setBusyId] = useState('');

  const hostelMap = useMemo(() => new Map(allHostels.map((h) => [h.id, h])), [allHostels]);
  const userMap = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);

  const enrichedGroups = useMemo(() => {
    return stayGroups.map((g) => {
      const location = hostelMap.get(g.location_hostel_id) || null;
      const parentHostel = location?.parent_hostel_id
        ? hostelMap.get(location.parent_hostel_id) || null
        : null;
      const activeMembers = groupMemberships
        .filter((m) => m.group_id === g.id && m.status === 'active')
        .map((m) => ({
          ...m,
          user: userMap.get(m.user_id) || null,
        }))
        .sort((a, b) => (a.role === 'leader' ? -1 : b.role === 'leader' ? 1 : 0));
      const groupStudentAdminIds = new Set(
        studentAdminAssignments
          .filter((a) => a.status === 'active' && a.scope_type === 'group' && a.scope_id === g.id)
          .map((a) => a.user_id)
      );
      const leader = activeMembers.find((m) => m.role === 'leader') || null;
      const creator = g.created_by_user_id ? userMap.get(g.created_by_user_id) || null : null;
      return {
        group: g,
        location,
        parentHostel,
        activeMembers,
        leader,
        creator,
        groupStudentAdminIds,
        studentAdminCount: groupStudentAdminIds.size,
      };
    });
  }, [stayGroups, groupMemberships, hostelMap, userMap, studentAdminAssignments]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedGroups.filter(({ group, location, parentHostel, leader }) => {
      if (statusFilter !== 'all' && group.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(group.group_name || '').toLowerCase().includes(q) ||
        String(group.group_code || '').toLowerCase().includes(q) ||
        String(location?.name || '').toLowerCase().includes(q) ||
        String(location?.address || '').toLowerCase().includes(q) ||
        String(location?.landmark || '').toLowerCase().includes(q) ||
        String(parentHostel?.name || '').toLowerCase().includes(q) ||
        String(leader?.user?.full_name || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedGroups, search, statusFilter]);

  const handleCopy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      onNotify?.(`Copied Group ID: ${code}`, 'success');
    } catch {
      onNotify?.(`Group ID: ${code}`, 'amber');
    }
  };

  const handleConfirmSuspend = async (e) => {
    e.preventDefault();
    if (!suspendTarget) return;
    setBusyId(suspendTarget.id);
    try {
      await onSuspendGroup?.(suspendTarget, suspendReason.trim());
      setSuspendTarget(null);
      setSuspendReason('');
    } finally {
      setBusyId('');
    }
  };

  const approvedCount = stayGroups.filter((g) => g.status === 'approved').length;
  const suspendedCount = stayGroups.filter((g) => g.status === 'suspended').length;
  const pendingCount = stayGroups.filter((g) => g.status === 'pending').length;

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Group Stay Management
            </h2>
            <p className="text-xs text-[#5C544D]">
              {approvedCount} approved • {suspendedCount} suspended • {pendingCount} pending review
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1 text-[11px] font-bold text-[#5C544D]">
            <Lock className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Private locations hidden from public directory</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search group name, Group ID, building, leader..."
              className="fb-input py-2.5 pl-9 text-xs font-medium"
            />
          </div>
          <select
            aria-label="Filter groups by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="fb-input py-2.5 text-xs font-bold"
          >
            <option value="all">All Statuses ({stayGroups.length})</option>
            <option value="approved">Approved ({approvedCount})</option>
            <option value="suspended">Suspended ({suspendedCount})</option>
            <option value="pending">Pending ({pendingCount})</option>
            <option value="rejected">
              Rejected ({stayGroups.filter((g) => g.status === 'rejected').length})
            </option>
          </select>
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="glass-card rounded-[28px] p-8 text-center">
          <p className="font-display text-sm font-bold text-[#191817]">No groups found.</p>
          <p className="mt-1 text-xs text-[#5C544D]">
            Group Stay requests submitted by recipients will appear in Approvals first and can be
            managed here after review.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map(({ group, location, parentHostel, activeMembers, leader, creator, groupStudentAdminIds, studentAdminCount }) => {
            const meta = location ? parseHostelMeta(location) : null;
            const isApproved = group.status === 'approved';
            const isSuspended = group.status === 'suspended';
            const hasNoLeader = (isApproved || isSuspended) && activeMembers.length > 0 && !leader;

            return (
              <div
                key={group.id}
                className={`glass-card rounded-[26px] p-5 space-y-4 ${
                  isSuspended ? 'border-l-4 border-l-[#DC2626]' : isApproved ? 'border-l-4 border-l-[#17593A]' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        status={isSuspended ? 'rejected' : group.status}
                        label={
                          isSuspended
                            ? 'Suspended'
                            : group.status === 'approved'
                              ? 'Approved'
                              : group.status === 'pending'
                                ? 'Pending Approval'
                                : 'Rejected'
                        }
                      />
                      {group.group_code ? (
                        <button
                          type="button"
                          onClick={() => void handleCopy(group.group_code)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#191817] hover:border-[#E66B50]"
                          title="Copy Group ID"
                        >
                          <span>{group.group_code}</span>
                          <Copy className="h-3 w-3 text-[#E66B50]" />
                        </button>
                      ) : (
                        <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-0.5 text-[10px] font-bold text-[#82786F]">
                          No Group ID yet
                        </span>
                      )}
                      {parentHostel ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F3B34F]/25 px-2.5 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                          <CornerDownRight className="h-3 w-3" />
                          <span>Beside {parentHostel.name}</span>
                        </span>
                      ) : null}
                    </div>
                    <h3 className="font-display text-lg font-extrabold text-[#191817]">
                      {group.group_name}
                    </h3>
                    <p className="text-xs text-[#5C544D]">
                      Leader:{' '}
                      <strong className="text-[#191817]">
                        {leader?.user?.full_name ||
                          (isApproved || isSuspended ? 'None assigned' : creator?.full_name || 'Pending creator')}
                      </strong>{' '}
                      • Active Members:{' '}
                      <strong className="text-[#191817] tabular-nums">{activeMembers.length}</strong>
                      {studentAdminCount > 0 ? (
                        <>
                          {' '}• Student Admins:{' '}
                          <strong className="text-[#17593A] tabular-nums">{studentAdminCount}</strong>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {location ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setViewGroupLocation({ group, location, parentHostel })}
                          className="fb-btn-cream min-h-[36px] px-3 py-1.5 text-[11px]"
                        >
                          <MapPin className="h-3.5 w-3.5 text-[#E66B50]" />
                          <span>View Location</span>
                        </button>
                        <a
                          href={getGoogleMapsDirectionsUrl(location.lat, location.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="fb-btn-charcoal min-h-[36px] px-3 py-1.5 text-[11px]"
                        >
                          <Navigation className="h-3.5 w-3.5 text-[#F3B34F]" />
                          <span>Directions</span>
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                      </>
                    ) : null}
                    {isApproved && canManage ? (
                      <button
                        type="button"
                        disabled={busyId === group.id}
                        onClick={() => {
                          setSuspendTarget(group);
                          setSuspendReason('');
                        }}
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-3.5 py-1.5 text-[11px] font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        <span>Suspend</span>
                      </button>
                    ) : null}
                    {isSuspended && canManage ? (
                      <button
                        type="button"
                        disabled={busyId === group.id}
                        onClick={async () => {
                          if (
                            typeof window !== 'undefined' &&
                            !window.confirm(
                              `Reinstate "${group.group_name}"? Membership and deliveries will resume.`
                            )
                          ) {
                            return;
                          }
                          setBusyId(group.id);
                          try {
                            await onReinstateGroup?.(group);
                          } finally {
                            setBusyId('');
                          }
                        }}
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#17593A] px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#12452D]"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>Reinstate</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {hasNoLeader ? (
                  <div className="flex items-center gap-2 rounded-[14px] border border-[#F3B34F]/65 bg-[#FFF7E6] px-3.5 py-2 text-xs font-semibold text-[#8B5A12]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>No active leader assigned. Click &ldquo;Make Leader&rdquo; on a member below.</span>
                  </div>
                ) : null}

                {group.rejection_reason ? (
                  <p className="rounded-[14px] border border-[#E66B50]/35 bg-[#FCEAE6] px-3.5 py-2 text-xs font-semibold text-[#9E3520]">
                    {isSuspended ? 'Suspension reason: ' : 'Rejection reason: '}
                    {group.rejection_reason}
                  </p>
                ) : null}

                {location ? (
                  <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1">
                    <p className="font-bold text-[#191817]">
                      {location.name}{' '}
                      <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                        {meta?.badgeLabel || 'Location'}
                      </span>
                    </p>
                    <p className="text-[#5C544D]">{location.address}</p>
                    <p className="font-semibold text-[#B64D36]">Landmark: {location.landmark}</p>
                    <p className="font-mono text-[11px] font-bold text-[#191817] tabular-nums">
                      Coords: {formatExactCoords(location.lat, location.lng, 6)}
                    </p>
                  </div>
                ) : null}

                {/* Active Members List */}
                {(isApproved || isSuspended) ? (
                  <div className="space-y-2 border-t border-[#DFD5C5] pt-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.08em] text-[#5C544D] uppercase">
                      <Users className="h-3.5 w-3.5 text-[#E66B50]" />
                      <span>Active Members ({activeMembers.length})</span>
                    </p>
                    {activeMembers.length === 0 ? (
                      <p className="text-xs font-medium text-[#82786F]">
                        No active members remain in this group. Historical dispatches and records are
                        preserved.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {activeMembers.map((mem) => {
                          const memberUser = mem.user;
                          const isLeader = mem.role === 'leader';
                          return (
                            <div
                              key={mem.id}
                              className="flex items-center justify-between gap-2 rounded-[16px] border border-[#DFD5C5] bg-white px-3.5 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-bold text-[#191817]">
                                    {memberUser?.full_name || mem.user_id}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase ${
                                      isLeader
                                        ? 'bg-[#191817] text-[#F3B34F]'
                                        : 'bg-[#EDE5D8] text-[#5C544D]'
                                    }`}
                                  >
                                    {isLeader ? 'Leader' : 'Member'}
                                  </span>
                                  {groupStudentAdminIds.has(mem.user_id) ? (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EAF6EF] px-2 py-0.5 text-[9.5px] font-extrabold text-[#17593A]">
                                      <ShieldCheck className="h-2.5 w-2.5" />
                                      Student Admin
                                    </span>
                                  ) : null}
                                </div>
                                {memberUser?.email ? (
                                  <p className="truncate text-[11px] text-[#5C544D]">
                                    {memberUser.email}
                                  </p>
                                ) : null}
                                {memberUser?.phone ? (
                                  <p className="text-[11px] text-[#82786F] tabular-nums">
                                    {memberUser.phone}
                                  </p>
                                ) : null}
                              </div>

                              {canManage ? (
                                <div className="flex shrink-0 items-center gap-1">
                                  {!isLeader ? (
                                    <button
                                      type="button"
                                      disabled={busyId === `${group.id}:${mem.user_id}`}
                                      onClick={async () => {
                                        if (
                                          typeof window !== 'undefined' &&
                                          !window.confirm(
                                            `Transfer leadership of "${group.group_name}" to ${memberUser?.full_name || 'this member'}?`
                                          )
                                        ) {
                                          return;
                                        }
                                        setBusyId(`${group.id}:${mem.user_id}`);
                                        try {
                                          await onTransferLeadership?.(group, mem.user_id);
                                        } finally {
                                          setBusyId('');
                                        }
                                      }}
                                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 text-[10px] font-bold text-[#191817] hover:border-[#E66B50]"
                                      title="Transfer group leadership"
                                    >
                                      <Crown className="h-3 w-3 text-[#D9822B]" />
                                      <span className="hidden sm:inline">Leader</span>
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    disabled={busyId === `${group.id}:${mem.user_id}`}
                                    onClick={async () => {
                                      const warn = isLeader
                                        ? `Remove LEADER ${memberUser?.full_name || ''} from "${group.group_name}"? Their account will become unassigned and the group will have no leader until reassigned.`
                                        : `Remove ${memberUser?.full_name || 'this member'} from "${group.group_name}"? Their account will become unassigned.`;
                                      if (typeof window !== 'undefined' && !window.confirm(warn)) {
                                        return;
                                      }
                                      setBusyId(`${group.id}:${mem.user_id}`);
                                      try {
                                        await onRemoveMember?.(group, mem.user_id);
                                      } finally {
                                        setBusyId('');
                                      }
                                    }}
                                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E66B50]/35 bg-[#FCEAE6] text-[#9E3520] hover:bg-[#DC2626] hover:text-white"
                                    title="Remove member"
                                    aria-label={`Remove ${memberUser?.full_name || 'member'}`}
                                  >
                                    <UserMinus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Historical Integrity Footer Note */}
      <p className="flex items-center justify-center gap-1.5 px-2 text-center text-[11px] font-medium text-[#82786F]">
        <CheckCircle2 className="h-3.5 w-3.5 text-[#17593A]" />
        <span>
          Groups and delivery locations cannot be physically deleted — use Suspend to pause
          operations while preserving dispatch history.
        </span>
      </p>

      {/* View Group Exact Location Modal */}
      <GlassModal
        open={Boolean(viewGroupLocation)}
        onClose={() => setViewGroupLocation(null)}
        eyebrow="GROUP DELIVERY LOCATION"
        title={viewGroupLocation?.group?.group_name || ''}
        subtitle={
          viewGroupLocation?.location
            ? formatExactCoords(viewGroupLocation.location.lat, viewGroupLocation.location.lng, 6)
            : ''
        }
        maxWidth="max-w-2xl"
      >
        {viewGroupLocation?.location ? (
          <div className="space-y-4">
            <HostelsOverviewMap
              markers={[
                {
                  id: viewGroupLocation.location.id,
                  name: viewGroupLocation.location.name,
                  address: viewGroupLocation.location.address,
                  landmark: viewGroupLocation.location.landmark,
                  parentName: viewGroupLocation.parentHostel?.name || '',
                  lat: viewGroupLocation.location.lat,
                  lng: viewGroupLocation.location.lng,
                  badgeText: viewGroupLocation.group.group_name,
                  color: 'coral',
                  pulse: true,
                },
                ...(viewGroupLocation.parentHostel
                  ? [
                      {
                        id: viewGroupLocation.parentHostel.id,
                        name: viewGroupLocation.parentHostel.name,
                        shortLabel: viewGroupLocation.parentHostel.name,
                        landmark: viewGroupLocation.parentHostel.landmark,
                        badgeText: 'Parent Hostel (Ref)',
                        lat: viewGroupLocation.parentHostel.lat,
                        lng: viewGroupLocation.parentHostel.lng,
                        color: 'charcoal',
                      },
                    ]
                  : []),
              ]}
              heightClass="h-72"
              showDirectionsLink={true}
            />
            <div className="flex justify-end gap-2">
              <a
                href={getGoogleMapsDirectionsUrl(
                  viewGroupLocation.location.lat,
                  viewGroupLocation.location.lng
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="fb-btn-coral text-xs"
              >
                <Navigation className="h-3.5 w-3.5" />
                <span>Get Directions</span>
              </a>
            </div>
          </div>
        ) : null}
      </GlassModal>

      {/* Suspend Group Modal */}
      <GlassModal
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        eyebrow="RESTRICT GROUP"
        title={`Suspend "${suspendTarget?.group_name || ''}"?`}
        subtitle="New join requests and meal deliveries will be paused. Historical memberships and dispatches remain intact."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmSuspend} className="space-y-4">
          <div>
            <label htmlFor="suspend-reason" className="mb-1 block text-xs font-bold text-[#191817]">
              Reason (Optional — shown to group members)
            </label>
            <textarea
              id="suspend-reason"
              rows={3}
              maxLength={500}
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="e.g. Location verification pending update..."
              className="fb-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSuspendTarget(null)}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === suspendTarget?.id}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#DC2626] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#B91C1C]"
            >
              <PauseCircle className="h-4 w-4" />
              <span>Confirm Suspend</span>
            </button>
          </div>
        </form>
      </GlassModal>
    </div>
  );
}
