import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CornerDownRight,
  ExternalLink,
  KeyRound,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { StatusBadge } from '../../components/GlassUI';
import { HostelsOverviewMap } from '../../components/MapComponents';
import {
  getGoogleMapsDirectionsUrl,
  getGoogleMapsSearchUrl,
} from '../../services/mapsService';
import {
  formatExactCoords,
  isValidGroupCode,
  normalizeGroupCode,
  parseHostelMeta,
} from '../../utils/hostelUtils';
import { fetchApprovedGroupsDirectory } from '../../services/dataService';
import { GroupCreationForm } from './GroupCreationForm';

/**
 * Full-lifecycle Group Stay panel covering all 15 recipient states:
 *   1. No group selected (Create / Join chooser)
 *   2. Create a Group (independent)
 *   3. Create a Group beside an approved hostel
 *   4. Group creation pending (NO Group ID displayed)
 *   5. Group creation rejected (with reason & resubmit path)
 *   6. Group approved / Active membership (Copy & Share Group ID)
 *   7. Join a Group (lookup input)
 *   8. Safe group preview result (zero member PII)
 *   9. Join request pending
 *  10. Join request rejected (with reason & retry path)
 *  11. Suspended group (clear restriction notice)
 *  12. Removed from previous group notice
 *  13. Network / request errors
 */
export function GroupStayPanel({
  groupState,
  approvedHostels = [],
  profilePreview = {},
  initialAction = null, // null | 'create' | 'join'
  embeddedMode = null, // null | 'join' (hides internal chooser/back button when controlled by parent tabs)
  canSwitchToHostel = false,
  onCreateGroup,
  onLookupGroup,
  onRequestJoin,
  onRefresh,
  onChooseOtherOption,
  onNotify,
  refreshing = false,
}) {
  const [action, setAction] = useState(initialAction); // null | 'create' | 'join' | 'resubmit'
  const [submitting, setSubmitting] = useState(false);
  const [lookupCode, setLookupCode] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [panelError, setPanelError] = useState('');
  const [showJoinRetry, setShowJoinRetry] = useState(false);
  const [directoryGroups, setDirectoryGroups] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');

  const activeMembership = groupState?.active_membership || null;
  const group = groupState?.group || null;
  const latestJoinReq = groupState?.latest_join_request || null;
  const pastMembership = groupState?.past_membership || null;
  const isJoinViewOpen = Boolean(
    !(activeMembership && group) &&
      group?.status !== 'pending' &&
      action !== 'resubmit' &&
      action !== 'create' &&
      (embeddedMode === 'join' || action === 'join' || showJoinRetry)
  );

  const loadDirectoryGroups = useCallback(async () => {
    setDirectoryLoading(true);
    try {
      const list = await fetchApprovedGroupsDirectory();
      setDirectoryGroups(Array.isArray(list) ? list : []);
    } catch {
      setDirectoryGroups([]);
    } finally {
      setDirectoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isJoinViewOpen) {
      void loadDirectoryGroups();
    }
  }, [isJoinViewOpen, loadDirectoryGroups]);

  const filteredDirectoryGroups = useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    if (!q) return directoryGroups;
    return directoryGroups.filter(
      (g) =>
        String(g.group_name || '').toLowerCase().includes(q) ||
        String(g.group_code || '').toLowerCase().includes(q) ||
        String(g.building_name || '').toLowerCase().includes(q) ||
        String(g.landmark || '').toLowerCase().includes(q) ||
        String(g.address_summary || '').toLowerCase().includes(q)
    );
  }, [directoryGroups, directorySearch]);

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      onNotify?.(`Copied Group ID: ${code}`, 'success');
    } catch {
      onNotify?.(`Group ID: ${code}`, 'amber');
    }
  };

  const handleShareCode = async (grp) => {
    const shareText = `Join my Markaz Sehri Group "${grp.group_name}" using Group ID: ${grp.group_code}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Markaz Sehri Group — ${grp.group_name}`,
          text: shareText,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopyCode(grp.group_code);
  };

  const handleLookup = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (lookingUp) return;
    const normalized = normalizeGroupCode(lookupCode);
    setLookupError('');
    setPanelError('');
    setLookupResult(null);

    if (!isValidGroupCode(normalized)) {
      setLookupError('Enter a valid Group ID in the format MS-GRP-XXXXXXXX (e.g., MS-GRP-8K29QX7P).');
      return;
    }

    setLookingUp(true);
    try {
      const res = await onLookupGroup(normalized);
      if (!res?.found) {
        setLookupError(
          'No active approved group found with that Group ID. Double-check the code or confirm the group is approved.'
        );
      } else {
        setLookupResult(res);
      }
    } catch (err) {
      setLookupError(err?.message || 'Could not look up Group ID right now. Please try again.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleConfirmJoin = async () => {
    if (!lookupResult?.group_code || submitting) return;
    setPanelError('');
    setSubmitting(true);
    try {
      await onRequestJoin(lookupResult.group_code);
      setLookupResult(null);
      setLookupCode('');
      setShowJoinRetry(false);
      setAction(null);
    } catch (err) {
      setPanelError(err?.message || 'Could not submit join request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (payload) => {
    setPanelError('');
    setSubmitting(true);
    try {
      await onCreateGroup(payload);
      setAction(null);
    } catch (err) {
      setPanelError(err?.message || 'Could not submit group request.');
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  // A. ACTIVE GROUP MEMBERSHIP (Approved or Suspended)
  if (activeMembership && group) {
    const isSuspended = group.status === 'suspended';
    const loc = group.location;
    const meta = loc ? parseHostelMeta({ notes: loc.notes || '' }) : null;

    return (
      <div className="space-y-4">
        {isSuspended ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-[22px] border border-[#DC2626]/40 bg-[#FEF2F2] p-4 text-xs text-[#7F1D1D]"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
            <div className="space-y-1">
              <p className="font-display text-sm font-extrabold text-[#991B1B]">
                This Group Is Currently Suspended
              </p>
              <p className="leading-relaxed">
                Membership additions and meal delivery dispatches for this group are temporarily
                restricted by Markaz Administration.
                {group.rejection_reason ? ` Reason: ${group.rejection_reason}` : ''}
              </p>
            </div>
          </div>
        ) : null}

        <div className="rounded-[24px] border border-[#DFD5C5] bg-[#FAF7F1] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge
                  status={isSuspended ? 'rejected' : 'approved'}
                  label={isSuspended ? 'Suspended' : 'Approved Group'}
                />
                <span className="rounded-full border border-[#DFD5C5] bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] uppercase">
                  {activeMembership.role === 'leader' ? 'Group Leader' : 'Member'}
                </span>
              </div>
              <h3 className="font-display text-xl font-extrabold text-[#191817]">
                {group.group_name}
              </h3>
              {loc?.parent_hostel_name ? (
                <p className="inline-flex items-center gap-1 text-xs font-bold text-[#8B5A12]">
                  <CornerDownRight className="h-3.5 w-3.5" />
                  <span>Beside {loc.parent_hostel_name} (own delivery pin)</span>
                </p>
              ) : null}
            </div>

            {onRefresh ? (
              <button
                type="button"
                disabled={refreshing}
                onClick={onRefresh}
                className="fb-btn-cream min-h-[36px] px-3 py-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#E66B50] ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            ) : null}
          </div>

          {/* Group ID Card */}
          {group.group_code ? (
            <div className="flex flex-col gap-3 rounded-[20px] border border-[#E66B50]/35 bg-[#FFF4F1] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-extrabold tracking-[0.12em] text-[#B64D36] uppercase">
                  Shareable Group ID
                </p>
                <p className="mt-0.5 font-mono text-lg font-extrabold tracking-[0.06em] text-[#191817] sm:text-xl">
                  {group.group_code}
                </p>
                <p className="text-[11px] text-[#5C544D]">
                  {isSuspended
                    ? 'New join requests are blocked while suspended.'
                    : 'Share this ID so roommates can request to join (admin approval required).'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode(group.group_code)}
                  className="fb-btn-cream min-h-[38px] px-3.5 py-1.5 text-xs"
                >
                  <Copy className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Copy ID</span>
                </button>
                <button
                  type="button"
                  disabled={isSuspended}
                  onClick={() => void handleShareCode(group)}
                  className="fb-btn-coral min-h-[38px] px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] p-3">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
                Group Leader
              </p>
              <p className="mt-0.5 font-display font-extrabold text-[#191817]">
                {group.leader_name || 'Awaiting assignment'}
              </p>
            </div>
            <div className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] p-3">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
                Members
              </p>
              <p className="mt-0.5 font-display font-extrabold text-[#191817] tabular-nums">
                {group.member_count || 1} member{(group.member_count || 1) === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {loc ? (
            <div className="space-y-3 border-t border-[#DFD5C5] pt-4">
              <div className="space-y-1 text-xs text-[#5C544D]">
                <p className="font-display text-sm font-extrabold text-[#191817]">
                  {loc.name}
                  {loc.place_type ? (
                    <span className="ml-2 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                      {loc.place_type}
                    </span>
                  ) : null}
                </p>
                <p className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                  <span>{loc.address}</span>
                </p>
                {loc.landmark ? (
                  <p className="font-semibold text-[#B64D36]">Landmark: {loc.landmark}</p>
                ) : null}
                {meta?.cleanNotes ? <p>Note: {meta.cleanNotes}</p> : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={getGoogleMapsSearchUrl(loc.lat, loc.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fb-btn-charcoal min-h-[38px] px-4 py-1.5 text-xs"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#F3B34F]" />
                  <span>View Pin</span>
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
                <a
                  href={getGoogleMapsDirectionsUrl(loc.lat, loc.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fb-btn-cream min-h-[38px] px-4 py-1.5 text-xs"
                >
                  <Navigation className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Directions</span>
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // B. GROUP CREATION PENDING (Strictly NO Group ID shown!)
  if (group?.status === 'pending') {
    const loc = group.location;
    return (
      <div className="rounded-[24px] border border-[#F3B34F]/60 bg-[#FAF7F1] p-6 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#F3B34F]/55 bg-[#FFF7E6] text-[#8B5A12]">
          <Clock className="h-7 w-7 animate-pulse" />
        </div>
        <div className="space-y-1.5">
          <StatusBadge status="pending" label="Group Request Pending" />
          <h3 className="font-display text-xl font-extrabold text-[#191817]">
            {group.group_name}
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            Your group request has been submitted. The Markaz administration team will review your
            group details and delivery location.
          </p>
        </div>

        {loc ? (
          <div className="mx-auto max-w-md rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left text-xs space-y-1.5">
            <p className="font-bold text-[#191817]">{loc.name}</p>
            {loc.parent_hostel_name ? (
              <p className="font-semibold text-[#8B5A12]">
                Beside reference: {loc.parent_hostel_name}
              </p>
            ) : null}
            <p className="text-[#5C544D]">{loc.address}</p>
            <p className="font-semibold text-[#B64D36]">Landmark: {loc.landmark}</p>
            <p className="font-mono text-[11px] font-bold text-[#191817] tabular-nums">
              Pin: {formatExactCoords(loc.lat, loc.lng, 6)}
            </p>
            <p className="pt-1 text-[11px] font-medium text-[#82786F]">
              Your Group ID will be generated securely once Admin reviews the pin and approves the
              group.
            </p>
          </div>
        ) : null}

        {onRefresh ? (
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="fb-btn-coral text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Checking Status...' : 'Refresh Status'}</span>
          </button>
        ) : null}
      </div>
    );
  }

  // C. JOIN REQUEST PENDING
  if (latestJoinReq?.status === 'pending') {
    return (
      <div className="rounded-[24px] border border-[#F3B34F]/60 bg-[#FAF7F1] p-6 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#F3B34F]/55 bg-[#FFF7E6] text-[#8B5A12]">
          <Clock className="h-7 w-7 animate-pulse" />
        </div>
        <div className="space-y-1.5">
          <StatusBadge status="pending" label="Join Request Pending" />
          <h3 className="font-display text-xl font-extrabold text-[#191817]">
            Waiting to Join {latestJoinReq.group_name}
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            Your request to join this group has been sent to the Markaz Admin team. Your delivery
            location will be assigned once approved.
          </p>
        </div>

        <div className="mx-auto max-w-md rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left text-xs space-y-1.5">
          {latestJoinReq.group_code ? (
            <p className="font-mono font-bold text-[#191817]">ID: {latestJoinReq.group_code}</p>
          ) : null}
          <p className="font-bold text-[#191817]">{latestJoinReq.building_name}</p>
          <p className="text-[#5C544D]">{latestJoinReq.address_summary}</p>
          {latestJoinReq.landmark ? (
            <p className="font-semibold text-[#B64D36]">Landmark: {latestJoinReq.landmark}</p>
          ) : null}
        </div>

        {onRefresh ? (
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="fb-btn-coral text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Checking Status...' : 'Refresh Status'}</span>
          </button>
        ) : null}
      </div>
    );
  }

  // D. EDIT & RESUBMIT REJECTED GROUP
  if (action === 'resubmit' && group?.status === 'rejected') {
    return (
      <GroupCreationForm
        approvedHostels={approvedHostels}
        profilePreview={profilePreview}
        editingRejectedGroup={group}
        isSubmitting={submitting}
        onSubmitGroup={handleCreateSubmit}
        onBack={() => setAction(null)}
      />
    );
  }

  // E. CREATE GROUP FLOW
  if (action === 'create') {
    return (
      <GroupCreationForm
        approvedHostels={approvedHostels}
        profilePreview={profilePreview}
        initialLocationType="independent"
        isSubmitting={submitting}
        onSubmitGroup={handleCreateSubmit}
        onBack={() => setAction(null)}
      />
    );
  }

  // F. JOIN GROUP FLOW (Step 1 Lookup -> Step 2 Preview -> Step 3 Explicit Request)
  if (embeddedMode === 'join' || action === 'join' || showJoinRetry) {
    return (
      <div className="space-y-4">
        {embeddedMode === 'join' && latestJoinReq?.status === 'rejected' ? (
          <div
            role="alert"
            className="rounded-[20px] border border-[#E66B50]/45 bg-[#FCEAE6] p-4 text-xs text-[#9E3520] space-y-1"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-display font-extrabold">
                  Previous Join Request Rejected: {latestJoinReq.group_name}
                </p>
                <p className="leading-relaxed">
                  {latestJoinReq.rejection_reason || 'The admin team could not approve this request.'}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#F3B34F]">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-display text-sm font-extrabold text-[#191817] sm:text-base">
                Join an Approved Group
              </h3>
              <p className="text-[11px] font-medium text-[#5C544D]">
                Pick an approved group below or enter a Group ID from your leader. Admin approval is
                required.
              </p>
            </div>
          </div>
          {embeddedMode !== 'join' ? (
            <button
              type="button"
              disabled={submitting || lookingUp}
              onClick={() => {
                setAction(null);
                setShowJoinRetry(false);
                setLookupResult(null);
                setLookupError('');
                setPanelError('');
              }}
              className="inline-flex cursor-pointer items-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:bg-[#EDE5D8]"
            >
              Back
            </button>
          ) : null}
        </div>

        <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
          <label htmlFor="join-group-code" className="block text-xs font-extrabold text-[#191817]">
            Group ID *
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="join-group-code"
              type="text"
              value={lookupCode}
              onChange={(e) => {
                setLookupError('');
                setPanelError('');
                setLookupResult(null);
                setLookupCode(e.target.value.toUpperCase());
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleLookup();
                }
              }}
              placeholder="MS-GRP-XXXXXXXX"
              autoCapitalize="characters"
              className="fb-input flex-1 bg-white font-mono text-sm font-bold tracking-[0.04em]"
            />
            <button
              type="button"
              disabled={lookingUp || !lookupCode.trim()}
              onClick={() => void handleLookup()}
              className="fb-btn-charcoal shrink-0 text-xs"
            >
              {lookingUp ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#F3B34F]" />
              ) : (
                <Search className="h-4 w-4 text-[#F3B34F]" />
              )}
              <span>{lookingUp ? 'Checking...' : 'Find Group'}</span>
            </button>
          </div>

          {lookupError ? (
            <p role="alert" className="text-xs font-semibold text-[#9E3520]">
              {lookupError}
            </p>
          ) : (
            <p className="text-[11px] text-[#82786F]">
              Looking up a Group ID never joins automatically. You will review the group summary
              and confirm before submitting your request.
            </p>
          )}
        </div>

        {/* Available Approved Groups List (Zero Member PII) */}
        {!lookupResult?.found ? (
          <div className="rounded-[20px] border border-[#DFD5C5] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#E66B50]" />
                <p className="font-display text-xs font-extrabold text-[#191817] sm:text-sm">
                  Available Groups ({directoryGroups.length})
                </p>
              </div>
              <button
                type="button"
                disabled={directoryLoading}
                onClick={() => void loadDirectoryGroups()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-1 text-[10.5px] font-bold text-[#5C544D] transition hover:bg-[#EDE5D8] hover:text-[#191817] disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 text-[#E66B50] ${directoryLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {directoryGroups.length > 3 ? (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#82786F]" />
                <input
                  type="text"
                  value={directorySearch}
                  onChange={(e) => setDirectorySearch(e.target.value)}
                  placeholder="Search group name, area, or Group ID..."
                  className="fb-input bg-[#FAF7F1] py-2 pl-8 text-xs"
                />
              </div>
            ) : null}

            {directoryLoading && directoryGroups.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-5 text-xs font-semibold text-[#5C544D]">
                <Loader2 className="h-4 w-4 animate-spin text-[#E66B50]" />
                <span>Loading approved groups...</span>
              </div>
            ) : filteredDirectoryGroups.length === 0 ? (
              <p className="py-3 text-center text-xs font-medium text-[#82786F]">
                {directoryGroups.length === 0
                  ? 'No approved groups available yet.'
                  : 'No groups match your search.'}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredDirectoryGroups.map((g) => (
                  <button
                    key={g.group_id || g.group_code}
                    type="button"
                    onClick={() => {
                      setLookupError('');
                      setPanelError('');
                      setLookupCode(g.group_code || '');
                      setLookupResult({ ...g, found: true });
                    }}
                    className="group flex w-full cursor-pointer items-start justify-between gap-3 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 text-left transition hover:border-[#E66B50] hover:bg-[#FFF4F1]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display text-sm font-extrabold text-[#191817] group-hover:text-[#B64D36]">
                          {g.group_name}
                        </span>
                        <span className="rounded-full border border-[#DFD5C5] bg-white px-2 py-0.5 text-[9.5px] font-bold text-[#5C544D]">
                          {g.place_type || 'Group Stay'}
                        </span>
                      </div>
                      <p className="truncate text-[11px] font-medium text-[#5C544D]">
                        {g.building_name}
                        {g.landmark ? ` • ${g.landmark}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                        <span className="font-mono font-bold text-[#191817]">{g.group_code}</span>
                        <span className="font-semibold text-[#17593A] tabular-nums">
                          {g.member_count || 0} member{(g.member_count || 0) === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 self-center rounded-full bg-[#191817] px-3 py-1 text-[10.5px] font-extrabold text-[#F3B34F] transition group-hover:bg-[#E66B50] group-hover:text-white">
                      Select
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Safe Preview Result (Zero Member PII) */}
        {lookupResult?.found ? (
          <div className="rounded-[22px] border border-[#B9DBC9] bg-[#EAF6EF] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status="approved" label="Approved Group" />
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#17593A]">
                    {lookupResult.place_type || 'Group Stay'}
                  </span>
                </div>
                <h4 className="mt-2 font-display text-lg font-extrabold text-[#17593A]">
                  {lookupResult.group_name}
                </h4>
                <p className="font-mono text-xs font-bold text-[#191817]">
                  {lookupResult.group_code}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="rounded-full border border-[#B9DBC9] bg-white px-3 py-1 text-[11px] font-extrabold text-[#17593A] tabular-nums">
                  {lookupResult.member_count} active member{lookupResult.member_count === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setLookupResult(null);
                    setPanelError('');
                  }}
                  className="cursor-pointer text-[11px] font-bold text-[#17593A] underline underline-offset-2 hover:text-[#191817]"
                >
                  Choose another
                </button>
              </div>
            </div>

            <div className="rounded-[16px] border border-[#B9DBC9]/80 bg-white/85 p-3.5 text-xs space-y-1">
              <p className="font-bold text-[#191817]">{lookupResult.building_name}</p>
              {lookupResult.parent_hostel_name ? (
                <p className="font-semibold text-[#8B5A12]">
                  Beside reference: {lookupResult.parent_hostel_name}
                </p>
              ) : null}
              <p className="text-[#5C544D]">{lookupResult.address_summary}</p>
              {lookupResult.landmark ? (
                <p className="font-semibold text-[#B64D36]">Landmark: {lookupResult.landmark}</p>
              ) : null}
            </div>

            {panelError ? (
              <div
                role="alert"
                className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]"
              >
                {panelError}
              </div>
            ) : null}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmJoin()}
              className="fb-btn-coral w-full min-h-[48px]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Sending Join Request...</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>Request to Join {lookupResult.group_name}</span>
                </>
              )}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  // G. DEFAULT CHOOSER (+ optional rejected / removed notices!)
  return (
    <div className="space-y-4">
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
              <strong>{pastMembership.group_name || 'your previous group'}</strong>. You can choose
              an approved hostel, register a custom location, create a new group, or request to join
              another approved group.
            </p>
          </div>
        </div>
      ) : null}

      {group?.status === 'rejected' ? (
        <div
          role="alert"
          className="rounded-[20px] border border-[#E66B50]/45 bg-[#FCEAE6] p-4 text-xs text-[#9E3520] space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-display font-extrabold">
                Group Request Rejected: {group.group_name}
              </p>
              <p className="leading-relaxed">
                {group.rejection_reason || 'Please review your location pin and details before resubmitting.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAction('resubmit')}
            className="fb-btn-coral min-h-[38px] px-4 py-1.5 text-xs"
          >
            Edit Pin &amp; Resubmit Group
          </button>
        </div>
      ) : null}

      {latestJoinReq?.status === 'rejected' ? (
        <div
          role="alert"
          className="rounded-[20px] border border-[#E66B50]/45 bg-[#FCEAE6] p-4 text-xs text-[#9E3520] space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-display font-extrabold">
                Join Request Rejected: {latestJoinReq.group_name}
              </p>
              <p className="leading-relaxed">
                {latestJoinReq.rejection_reason || 'The admin team could not approve this request.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowJoinRetry(true)}
            className="fb-btn-cream min-h-[36px] px-4 py-1.5 text-xs"
          >
            Try Another Group ID
          </button>
        </div>
      ) : null}

      {panelError ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]"
        >
          {panelError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setAction('create')}
          className="group flex cursor-pointer flex-col items-start justify-between gap-3 rounded-[22px] border border-[#DFD5C5] bg-white p-5 text-left transition hover:border-[#E66B50] hover:bg-[#FFF4F1]"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F] transition group-hover:bg-[#E66B50] group-hover:text-white">
            <Users className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <h4 className="font-display text-base font-extrabold text-[#191817]">Create a Group</h4>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Start a shared private delivery location (new place or beside an approved hostel).
              You become the group leader once approved.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold text-[#191817] group-hover:bg-[#E66B50] group-hover:text-white">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Exact Map Pin Required</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => setAction('join')}
          className="group flex cursor-pointer flex-col items-start justify-between gap-3 rounded-[22px] border border-[#DFD5C5] bg-white p-5 text-left transition hover:border-[#E66B50] hover:bg-[#FFF4F1]"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EDE5D8] text-[#191817] transition group-hover:bg-[#191817] group-hover:text-[#F3B34F]">
            <KeyRound className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <h4 className="font-display text-base font-extrabold text-[#191817]">Join a Group</h4>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Have a Group ID from your roommate or leader? Preview the approved group safely and
              request membership.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F0E7] px-3 py-1 text-[11px] font-bold text-[#5C544D]">
            <Building2 className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>No New Pin Needed</span>
          </span>
        </button>
      </div>

      {canSwitchToHostel && onChooseOtherOption ? (
        <button
          type="button"
          onClick={onChooseOtherOption}
          className="w-full cursor-pointer rounded-full border border-[#DFD5C5] bg-[#F5F0E7] py-2.5 text-xs font-bold text-[#5C544D] transition hover:text-[#191817]"
        >
          Choose an Individual Hostel Instead
        </button>
      ) : null}
    </div>
  );
}
