import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Edit3,
  History,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import {
  ADMIN_PERMISSION_MODULES,
  MASTER_ADMIN_MAX_POSITIONS,
  canAppointOrRemoveMasterAdmin,
  formatAdminRoleLabel,
} from '../../utils/adminPermissions';
import { PermissionMatrixModal, PermissionSummaryPills } from './PermissionMatrixModal';
import { AccountRevokeModal } from './AccountRevokeModal';

const SUB_TABS = [
  { id: 'requests', label: 'Admin Requests', icon: Clock },
  { id: 'approved', label: 'Approved Admins', icon: ShieldCheck },
  { id: 'masters', label: 'Master Admin Management', icon: Crown },
  { id: 'audit', label: 'Audit History', icon: History },
];

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function AvatarBadge({ photoUrl, name, email, dark = true, sizeClass = 'h-12 w-12 text-sm' }) {
  const [failed, setFailed] = useState(false);
  const initial = String(name || email || 'A').trim().charAt(0).toUpperCase();
  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt={name || email || 'Admin'}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
        className={`${sizeClass} shrink-0 rounded-2xl border border-[#DFD5C5] object-cover`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-2xl font-display font-extrabold ${
        dark ? 'bg-[#191817] text-[#F3B34F]' : 'bg-[#EDE5D8] text-[#191817]'
      }`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

function formatActionLabel(action) {
  return String(action || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AdminManagementTab({
  accessState,
  masterOverview,
  adminProfiles = [],
  modules = ADMIN_PERMISSION_MODULES,
  getPermissionsMap,
  auditLogs = [],
  onInviteMasterAdmin,
  onCancelMasterInvite,
  onRemoveMasterAdmin,
  onUpdateInviteExpiry,
  onApproveAdmin,
  onRejectAdmin,
  onUpdateAdminPermissions,
  onRevokeAccount,
  onReinstateAccount,
  onNotify,
}) {
  const [subTab, setSubTab] = useState('requests');
  const [search, setSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState(null);

  // Modals
  const [permModal, setPermModal] = useState(null); // { mode: 'approve'|'edit'|'reinstate', profile, initialPermissions }
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [revokeModal, setRevokeModal] = useState(null); // { action: 'revoke'|'reinstate', profile }

  const [inviteSlot, setInviteSlot] = useState(null); // 2 or 3
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [createdTokenModal, setCreatedTokenModal] = useState(null); // { email, position, token, expiresAt }

  const [removeMasterTarget, setRemoveMasterTarget] = useState(null); // slot.appointment
  const [removeMasterReason, setRemoveMasterReason] = useState('');
  const [removeMasterError, setRemoveMasterError] = useState('');

  const [cancelInviteTarget, setCancelInviteTarget] = useState(null);
  const [expiryHoursInput, setExpiryHoursInput] = useState(
    String(masterOverview?.invite_expiry_hours || 168)
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (masterOverview?.invite_expiry_hours !== undefined && masterOverview?.invite_expiry_hours !== null) {
      setExpiryHoursInput(String(masterOverview.invite_expiry_hours));
    }
  }, [masterOverview?.invite_expiry_hours]);

  const isPrimaryCaller = canAppointOrRemoveMasterAdmin(accessState);
  const slots = masterOverview?.slots || [];
  const activeMasterCount = Number(masterOverview?.active_count || 0);
  const isAtMaxMasters = activeMasterCount >= MASTER_ADMIN_MAX_POSITIONS;

  const pendingRequests = useMemo(
    () => adminProfiles.filter((p) => p.status === 'pending'),
    [adminProfiles]
  );
  const rejectedRequests = useMemo(
    () => adminProfiles.filter((p) => p.status === 'rejected'),
    [adminProfiles]
  );
  const approvedAndRevokedAdmins = useMemo(
    () => adminProfiles.filter((p) => p.status === 'approved' || p.status === 'revoked'),
    [adminProfiles]
  );

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return approvedAndRevokedAdmins.filter((a) => {
      if (!q) return true;
      return (
        String(a.full_name || '').toLowerCase().includes(q) ||
        String(a.email || '').toLowerCase().includes(q) ||
        String(a.mobile_number || '').toLowerCase().includes(q) ||
        String(a.status || '').toLowerCase().includes(q)
      );
    });
  }, [approvedAndRevokedAdmins, search]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditFilter !== 'all' && entry.target_type !== auditFilter) return false;
      if (!q) return true;
      return (
        String(entry.action || '').toLowerCase().includes(q) ||
        String(entry.actor_email || '').toLowerCase().includes(q) ||
        String(entry.target_email || '').toLowerCase().includes(q) ||
        String(entry.reason || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditFilter, auditSearch]);

  const handleConfirmInvite = async (e) => {
    e.preventDefault();
    setInviteError('');
    const clean = inviteEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setInviteError('Please enter a valid Google email address.');
      return;
    }
    setBusy(true);
    try {
      const res = await onInviteMasterAdmin?.({ position: inviteSlot, email: clean });
      if (res !== false) {
        setInviteSlot(null);
        setInviteEmail('');
        if (res?.invite_token) {
          setCreatedTokenModal({
            email: clean,
            position: res.invitation?.position || inviteSlot,
            token: res.invite_token,
            expiresAt: res.invitation?.expires_at || '',
          });
        }
      }
    } catch (err) {
      setInviteError(err?.message || 'Unable to create Master Admin invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemoveMaster = async (e) => {
    e.preventDefault();
    setRemoveMasterError('');
    if (removeMasterReason.trim().length < 3) {
      setRemoveMasterError('Please provide a reason (at least 3 characters).');
      return;
    }
    setBusy(true);
    try {
      const ok = await onRemoveMasterAdmin?.(
        removeMasterTarget.position,
        removeMasterReason.trim()
      );
      if (ok !== false) {
        setRemoveMasterTarget(null);
        setRemoveMasterReason('');
      }
    } catch (err) {
      setRemoveMasterError(err?.message || 'Unable to remove Master Admin.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancelInvite = async () => {
    if (!cancelInviteTarget) return;
    setBusy(true);
    try {
      const ok = await onCancelMasterInvite?.(cancelInviteTarget.id, 'Cancelled by Primary Master Admin');
      if (ok !== false) setCancelInviteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExpiry = async (e) => {
    e.preventDefault();
    const hours = Number(expiryHoursInput);
    if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
      onNotify?.('Expiry must be between 1 and 720 hours.', 'error');
      return;
    }
    setBusy(true);
    try {
      await onUpdateInviteExpiry?.(hours);
    } finally {
      setBusy(false);
    }
  };

  const handlePermConfirm = async (permissions, reason) => {
    if (!permModal) return;
    setBusy(true);
    try {
      let ok = false;
      if (permModal.mode === 'approve') {
        ok = await onApproveAdmin?.(permModal.profile.id, permissions);
      } else if (permModal.mode === 'edit') {
        ok = await onUpdateAdminPermissions?.(permModal.profile.id, permissions, reason);
      } else if (permModal.mode === 'reinstate') {
        ok = await onReinstateAccount?.({
          targetType: 'normal_admin',
          targetId: permModal.profile.id,
          reason,
          permissions,
        });
      }
      if (ok !== false) setPermModal(null);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      const ok = await onRejectAdmin?.(rejectTarget.id, rejectReason.trim());
      if (ok !== false) {
        setRejectTarget(null);
        setRejectReason('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async ({ targetType, targetId, reason }) => {
    setBusy(true);
    try {
      const ok = await onRevokeAccount?.({ targetType, targetId, reason });
      if (ok !== false) setRevokeModal(null);
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.(`${label} copied to clipboard`, 'success');
    } catch {
      onNotify?.(`Copy failed — select and copy manually.`, 'amber');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-Navigation */}
      <section className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
                  Admin Management &amp; Master Hierarchy
                </h2>
                <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] uppercase">
                  {formatAdminRoleLabel(accessState?.admin_role, accessState?.master_admin_position)}
                </span>
              </div>
              <p className="text-xs text-[#5C544D]">
                Visible only to the 3 Master Admins. Manage normal Admin approvals, granular
                permissions, Master Admin appointments, and immutable security audits.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#17593A]" />
            <span>
              Master Slots: {activeMasterCount} / {MASTER_ADMIN_MAX_POSITIONS}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#DFD5C5] pt-3.5">
          {SUB_TABS.map(({ id, label, icon: Icon }) => {
            const active = subTab === id;
            const badge =
              id === 'requests'
                ? pendingRequests.length
                : id === 'approved'
                  ? approvedAndRevokedAdmins.filter((a) => a.status === 'approved').length
                  : 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#F3B34F]' : 'text-[#5C544D]'}`} />
                <span>{label}</span>
                {badge > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                      id === 'requests'
                        ? 'bg-[#E66B50] text-[#FAF7F1]'
                        : active
                          ? 'bg-[#FAF7F1]/20 text-[#FAF7F1]'
                          : 'bg-[#FFFFFF] text-[#5C544D]'
                    }`}
                  >
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* SUB-TAB 1: ADMIN REQUESTS */}
      {subTab === 'requests' ? (
        <div className="space-y-4">
          {pendingRequests.length === 0 ? (
            <section className="glass-card rounded-[28px] p-10 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EDE5D8] text-[#82786F]">
                <UserCheck className="h-6 w-6" />
              </div>
              <h3 className="font-display text-base font-extrabold text-[#191817]">
                No pending Admin requests
              </h3>
              <p className="text-xs text-[#5C544D]">
                New Google-verified normal Admin applications appear here for permission assignment.
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {pendingRequests.map((req) => (
                <article
                  key={req.id}
                  className="glass-card flex flex-col justify-between rounded-[26px] p-5 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <AvatarBadge
                          photoUrl={req.profile_photo_url}
                          name={req.full_name}
                          email={req.email}
                        />
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-base font-extrabold text-[#191817]">
                            {req.full_name}
                          </h3>
                          <p className="flex items-center gap-1 truncate text-xs text-[#5C544D]">
                            <Mail className="h-3 w-3 shrink-0 text-[#82786F]" />
                            <span className="truncate">{req.email}</span>
                          </p>
                        </div>
                      </div>
                      <StatusBadge status="pending" label="Pending" />
                    </div>

                    <div className="space-y-1.5 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-xs">
                      {req.mobile_number ? (
                        <p className="flex items-center gap-1.5 font-bold text-[#191817] tabular-nums">
                          <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                          <span>{req.mobile_number}</span>
                        </p>
                      ) : null}
                      {req.notes ? (
                        <p className="text-[#5C544D]">Note: {req.notes}</p>
                      ) : null}
                      <p className="text-[11px] text-[#82786F]">
                        Submitted: <strong className="text-[#5C544D]">{formatDateTime(req.registered_at)}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPermModal({
                          mode: 'approve',
                          profile: req,
                          initialPermissions: null,
                        })
                      }
                      className="fb-btn-coral min-h-[42px] flex-1 text-xs"
                    >
                      <UserCheck className="h-4 w-4" />
                      <span>Approve &amp; Assign Permissions</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectTarget(req);
                        setRejectReason('');
                      }}
                      className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E66B50]/45 bg-[#FCEAE6] px-4 text-xs font-bold text-[#9E3520] transition hover:bg-[#E66B50] hover:text-[#FAF7F1]"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {rejectedRequests.length > 0 ? (
            <section className="glass-card rounded-[26px] p-5 space-y-3">
              <h3 className="font-display text-sm font-extrabold text-[#5C544D]">
                Rejected Requests ({rejectedRequests.length})
              </h3>
              <div className="space-y-2">
                {rejectedRequests.map((rej) => (
                  <div
                    key={rej.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1] px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#191817]">{rej.full_name}</span>{' '}
                      <span className="text-[#5C544D]">({rej.email})</span>
                      {rej.status_reason ? (
                        <p className="text-[11px] text-[#9E3520]">Reason: {rej.status_reason}</p>
                      ) : null}
                    </div>
                    <StatusBadge status="rejected" label="Rejected" />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* SUB-TAB 2: APPROVED & REVOKED NORMAL ADMINS */}
      {subTab === 'approved' ? (
        <div className="space-y-4">
          <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-[24px] p-4">
            <p className="text-xs font-semibold text-[#5C544D]">
              Showing {filteredAdmins.length} normal Admin account(s). Permissions apply
              immediately on the backend.
            </p>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search admin name or email..."
                className="fb-input py-2 pl-10 text-xs font-medium"
                aria-label="Search normal admins"
              />
            </div>
          </div>

          {filteredAdmins.length === 0 ? (
            <section className="glass-card rounded-[28px] p-10 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EDE5D8] text-[#82786F]">
                <Users className="h-6 w-6" />
              </div>
              <h3 className="font-display text-base font-extrabold text-[#191817]">
                No normal Admins found
              </h3>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredAdmins.map((adm) => {
                const perms = getPermissionsMap ? getPermissionsMap(adm.id) : {};
                const isRevoked = adm.status === 'revoked';
                return (
                  <article
                    key={adm.id}
                    className={`glass-card rounded-[26px] p-5 space-y-4 ${
                      isRevoked ? 'border-l-4 border-l-[#DC2626] opacity-90' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <AvatarBadge
                          photoUrl={adm.profile_photo_url}
                          name={adm.full_name}
                          email={adm.email}
                          dark={!isRevoked}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate font-display text-base font-extrabold text-[#191817]">
                              {adm.full_name}
                            </h3>
                            <span className="rounded-full bg-[#EDE5D8] px-2.5 py-0.5 text-[10px] font-bold text-[#191817] uppercase">
                              Normal Admin
                            </span>
                            <StatusBadge status={adm.status} label={isRevoked ? 'Revoked' : 'Approved'} />
                          </div>
                          <p className="break-all text-xs text-[#5C544D]">{adm.email}</p>
                          <p className="text-[11px] text-[#82786F]">
                            {adm.user_id ? 'Google identity bound' : 'Will bind on first Google sign-in'}
                            {adm.approved_by_email ? ` • Approved by ${adm.approved_by_email}` : ''}
                            {adm.approved_at ? ` • ${formatDateTime(adm.approved_at)}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isRevoked ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setPermModal({
                                  mode: 'edit',
                                  profile: adm,
                                  initialPermissions: perms,
                                })
                              }
                              className="fb-btn-cream min-h-[38px] px-4 py-1.5 text-xs"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Edit Permissions</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRevokeModal({ action: 'revoke', profile: adm })}
                              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[#DC2626]/40 bg-[#FEF2F2] px-4 py-1.5 text-xs font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>Revoke Account</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setPermModal({
                                mode: 'reinstate',
                                profile: adm,
                                initialPermissions: perms,
                              })
                            }
                            className="fb-btn-charcoal min-h-[38px] px-4 py-1.5 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5 text-[#F3B34F]" />
                            <span>Reinstate Admin</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isRevoked && adm.status_reason ? (
                      <div className="rounded-[16px] border border-[#DC2626]/30 bg-[#FEF2F2] px-3.5 py-2 text-xs text-[#7F1D1D]">
                        <strong>Revoked {formatDateTime(adm.revoked_at)}:</strong> {adm.status_reason}
                      </div>
                    ) : null}

                    <PermissionSummaryPills permissions={perms} modules={modules} />
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* SUB-TAB 3: MASTER ADMIN MANAGEMENT (EXACTLY 3 POSITIONS) */}
      {subTab === 'masters' ? (
        <div className="space-y-4">
          {isAtMaxMasters ? (
            <div className="flex items-center gap-2.5 rounded-[22px] border border-[#17593A]/35 bg-[#EAF6EF] px-5 py-3.5 text-xs font-bold text-[#17593A]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Maximum limit reached: all {MASTER_ADMIN_MAX_POSITIONS} Master Admin positions are
                currently occupied. Remove an additional Master Admin to appoint a replacement.
              </span>
            </div>
          ) : null}

          {!isPrimaryCaller ? (
            <div className="flex items-center gap-2.5 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] px-5 py-3.5 text-xs font-medium text-[#5C544D]">
              <Lock className="h-4 w-4 shrink-0 text-[#E66B50]" />
              <span>
                Only the <strong>Primary Master Admin (Position 1)</strong> can appoint or remove
                additional Master Admins. You retain full authority to manage normal Admins and
                revoke Admin, Rider, or Student accounts.
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {slots.map((slot) => {
              const appt = slot.appointment;
              const inv = slot.pending_invitation;
              return (
                <article
                  key={slot.position}
                  className={`glass-card flex flex-col justify-between rounded-[28px] p-5 space-y-4 ${
                    slot.is_primary
                      ? 'border-2 border-[#191817]'
                      : slot.state === 'pending_invitation'
                        ? 'border-2 border-dashed border-[#F3B34F]'
                        : slot.state === 'vacant'
                          ? 'border-2 border-dashed border-[#DFD5C5]'
                          : ''
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1 text-[10.5px] font-extrabold text-[#F3B34F] uppercase">
                        <Crown className="h-3 w-3" />
                        <span>{slot.label}</span>
                      </span>
                      {slot.is_primary ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-bold text-[#17593A]">
                          <Lock className="h-3 w-3" />
                          <span>Protected</span>
                        </span>
                      ) : slot.state === 'occupied' ? (
                        <StatusBadge status="approved" label="Active" />
                      ) : slot.state === 'pending_invitation' ? (
                        <StatusBadge status="pending" label="Invited" />
                      ) : (
                        <span className="rounded-full bg-[#EDE5D8] px-2.5 py-0.5 text-[10px] font-bold text-[#5C544D]">
                          Vacant
                        </span>
                      )}
                    </div>

                    {appt ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <AvatarBadge
                            photoUrl={appt.profile_photo_url}
                            name={appt.full_name}
                            email={appt.email}
                            sizeClass="h-14 w-14 text-base"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-display text-base font-extrabold text-[#191817]">
                              {appt.full_name || 'Master Admin'}
                            </p>
                            <p className="break-all text-xs text-[#5C544D]">{appt.email}</p>
                          </div>
                        </div>

                        <div className="space-y-1 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-[11px] text-[#5C544D]">
                          <p>
                            <span className="text-[#82786F]">Status:</span>{' '}
                            <strong className="text-[#17593A]">Active (Verified Identity)</strong>
                          </p>
                          <p>
                            <span className="text-[#82786F]">Appointed:</span>{' '}
                            <strong className="text-[#191817]">{formatDateTime(appt.appointed_at)}</strong>
                          </p>
                          <p className="break-all">
                            <span className="text-[#82786F]">Appointed By:</span>{' '}
                            <strong className="text-[#191817]">
                              {slot.is_primary ? 'Original System Owner' : appt.appointed_by_email || 'Primary Master Admin'}
                            </strong>
                          </p>
                        </div>
                      </div>
                    ) : inv ? (
                      <div className="space-y-2.5 rounded-[18px] border border-[#F3B34F]/55 bg-[#FFF7E6] p-4 text-xs">
                        <p className="font-display text-sm font-extrabold text-[#191817]">
                          Pending Verification
                        </p>
                        <p className="break-all font-semibold text-[#8B5A12]">
                          {inv.invited_email}
                        </p>
                        <p className="text-[11px] text-[#5C544D]">
                          No privileges granted yet. The invited person must sign in with this exact
                          Google email before <strong>{formatDateTime(inv.expires_at)}</strong>.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-5 text-center space-y-1.5">
                        <p className="font-display text-sm font-extrabold text-[#191817]">
                          Position Vacant
                        </p>
                        <p className="text-[11px] text-[#5C544D]">
                          Available for appointment by the Primary Master Admin.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Slot footer controls */}
                  <div className="pt-1">
                    {slot.is_primary ? (
                      <p className="flex items-center justify-center gap-1.5 rounded-full bg-[#F5F0E7] py-2 text-[11px] font-bold text-[#5C544D]">
                        <Lock className="h-3.5 w-3.5 text-[#17593A]" />
                        <span>Permanent Owner — Cannot Be Removed</span>
                      </p>
                    ) : appt && isPrimaryCaller ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoveMasterTarget(appt);
                          setRemoveMasterReason('');
                          setRemoveMasterError('');
                        }}
                        className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#DC2626]/40 bg-[#FEF2F2] px-4 py-2 text-xs font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove Master Admin {slot.position}</span>
                      </button>
                    ) : inv && isPrimaryCaller ? (
                      <button
                        type="button"
                        onClick={() => setCancelInviteTarget(inv)}
                        className="fb-btn-cream min-h-[40px] w-full text-xs text-[#9E3520]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Cancel Pending Invitation</span>
                      </button>
                    ) : slot.state === 'vacant' && isPrimaryCaller && !isAtMaxMasters ? (
                      <button
                        type="button"
                        onClick={() => {
                          setInviteSlot(slot.position);
                          setInviteEmail('');
                          setInviteError('');
                        }}
                        className="fb-btn-coral min-h-[42px] w-full text-xs"
                      >
                        <UserPlus className="h-4 w-4" />
                        <span>Add Master Admin {slot.position}</span>
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Primary-only invitation expiry configuration */}
          {isPrimaryCaller ? (
            <form
              onSubmit={handleSaveExpiry}
              className="glass-card flex flex-wrap items-end justify-between gap-4 rounded-[26px] p-5"
            >
              <div className="space-y-1">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-extrabold text-[#191817]">
                  <KeyRound className="h-4 w-4 text-[#E66B50]" />
                  <span>Master Admin Invitation Expiry Policy</span>
                </h3>
                <p className="text-xs text-[#5C544D]">
                  Single-use invitations automatically expire if not verified within this window
                  (1–720 hours).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={expiryHoursInput}
                  onChange={(e) => setExpiryHoursInput(e.target.value)}
                  className="fb-input w-24 text-center text-xs font-bold tabular-nums"
                  aria-label="Invitation expiry hours"
                />
                <span className="text-xs font-semibold text-[#5C544D]">hours</span>
                <button type="submit" disabled={busy} className="fb-btn-charcoal text-xs">
                  Save Policy
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* SUB-TAB 4: IMMUTABLE ADMINISTRATIVE AUDIT HISTORY */}
      {subTab === 'audit' ? (
        <section className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#191817]">
                Immutable Administrative &amp; Security Audit Log
              </h3>
              <p className="text-xs text-[#5C544D]">
                Append-only history preserved permanently even after accounts are revoked.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="fb-input w-auto py-2 text-xs font-bold"
                aria-label="Filter audit target type"
              >
                <option value="all">All Events</option>
                <option value="master_admin">Master Admins</option>
                <option value="master_admin_invitation">Invitations</option>
                <option value="normal_admin">Normal Admins</option>
                <option value="rider">Riders</option>
                <option value="student">Students</option>
                <option value="auth_session">Auth Sessions</option>
                <option value="security">Security Alerts</option>
              </select>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#82786F]" />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search email, action, reason..."
                  className="fb-input py-2 pl-8 text-xs font-medium"
                />
              </div>
            </div>
          </div>

          {filteredAudit.length === 0 ? (
            <p className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-6 text-center text-xs text-[#82786F]">
              No matching audit events found.
            </p>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {filteredAudit.map((entry) => {
                const expanded = expandedAuditId === entry.id;
                const isDanger = /revoked|removed|unauthorized|failed|ban/i.test(entry.action || '');
                return (
                  <div
                    key={entry.id}
                    className={`rounded-[18px] border p-3.5 text-xs space-y-1.5 ${
                      isDanger
                        ? 'border-[#DC2626]/30 bg-[#FEF2F2]/60'
                        : 'border-[#DFD5C5] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            isDanger
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-[#191817] text-[#F3B34F]'
                          }`}
                        >
                          {formatActionLabel(entry.action)}
                        </span>
                        <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2 py-0.5 text-[10px] font-bold text-[#5C544D] uppercase">
                          {String(entry.target_type || '').replace(/_/g, ' ')}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-[#82786F] tabular-nums">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] text-[#5C544D]">
                      <span>
                        Actor: <strong className="text-[#191817]">{entry.actor_email || 'system'}</strong>{' '}
                        <span className="text-[#82786F]">({entry.actor_role})</span>
                      </span>
                      {entry.target_email ? (
                        <span>
                          Target: <strong className="text-[#191817]">{entry.target_email}</strong>
                        </span>
                      ) : null}
                    </div>

                    {entry.reason ? (
                      <p className="text-[11.5px] text-[#24211E]">
                        <strong>Reason:</strong> {entry.reason}
                      </p>
                    ) : null}

                    {(entry.previous_state || entry.new_state) ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedAuditId(expanded ? null : entry.id)}
                          className="cursor-pointer text-[11px] font-bold text-[#E66B50] hover:underline"
                        >
                          {expanded ? 'Hide state diff' : 'Inspect state diff'}
                        </button>
                        {expanded ? (
                          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <pre className="max-h-40 overflow-auto rounded-xl border border-[#DFD5C5] bg-[#FAF7F1] p-2.5 text-[10.5px] text-[#5C544D]">
                              {`Previous:\n${JSON.stringify(entry.previous_state, null, 2)}`}
                            </pre>
                            <pre className="max-h-40 overflow-auto rounded-xl border border-[#DFD5C5] bg-[#FAF7F1] p-2.5 text-[10.5px] text-[#191817]">
                              {`New:\n${JSON.stringify(entry.new_state, null, 2)}`}
                            </pre>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* MODALS */}
      <PermissionMatrixModal
        open={Boolean(permModal)}
        mode={permModal?.mode || 'approve'}
        adminProfile={permModal?.profile || null}
        modules={modules}
        initialPermissions={permModal?.initialPermissions || null}
        busy={busy}
        onClose={() => setPermModal(null)}
        onConfirm={handlePermConfirm}
      />

      <AccountRevokeModal
        open={Boolean(revokeModal)}
        action={revokeModal?.action || 'revoke'}
        targetType="normal_admin"
        target={
          revokeModal?.profile
            ? {
                id: revokeModal.profile.id,
                name: revokeModal.profile.full_name,
                email: revokeModal.profile.email,
                status: revokeModal.profile.status,
              }
            : null
        }
        busy={busy}
        onClose={() => setRevokeModal(null)}
        onConfirm={handleConfirmRevoke}
      />

      {/* Reject Normal Admin Request Modal */}
      <GlassModal
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!busy) setRejectTarget(null);
        }}
        eyebrow="REJECT ADMIN REQUEST"
        title={`Reject ${rejectTarget?.full_name || 'Applicant'}?`}
        subtitle={rejectTarget?.email || ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReject} className="space-y-4">
          <textarea
            rows={3}
            maxLength={500}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Optional reason saved to audit log and shown to applicant..."
            className="fb-input resize-none text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setRejectTarget(null)} className="fb-btn-cream text-xs">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full bg-[#DC2626] px-5 text-xs font-bold text-white transition hover:bg-[#B91C1C]"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
              <span>Confirm Rejection</span>
            </button>
          </div>
        </form>
      </GlassModal>

      {/* Invite Additional Master Admin Modal (Primary Only) */}
      <GlassModal
        open={Boolean(inviteSlot)}
        onClose={() => {
          if (!busy) setInviteSlot(null);
        }}
        eyebrow="APPOINT MASTER ADMIN"
        title={`Invite Master Admin ${inviteSlot || ''}`}
        subtitle="Creates a single-use expiring invitation bound to this exact Google email."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmInvite} className="space-y-4">
          <div className="flex items-start gap-2 rounded-[16px] border border-[#F3B34F]/55 bg-[#FFF7E6] p-3 text-[11.5px] text-[#8B5A12]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              A pending invitation grants <strong>zero privileges</strong>. The invited person must
              sign in using Google Auth with this exact email and confirm acceptance.
            </span>
          </div>
          <div>
            <label htmlFor="invite-master-email" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Intended Google Email Address *
            </label>
            <input
              id="invite-master-email"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => {
                setInviteEmail(e.target.value);
                if (inviteError) setInviteError('');
              }}
              placeholder="person@gmail.com"
              className="fb-input text-xs font-medium"
            />
          </div>
          {inviteError ? (
            <p role="alert" className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-3.5 py-2 text-xs font-semibold text-[#9E3520]">
              {inviteError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setInviteSlot(null)} className="fb-btn-cream text-xs">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="fb-btn-coral text-xs">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
              <span>Create Invitation</span>
            </button>
          </div>
        </form>
      </GlassModal>

      {/* One-Time Generated Token Modal */}
      <GlassModal
        open={Boolean(createdTokenModal)}
        onClose={() => setCreatedTokenModal(null)}
        eyebrow="INVITATION CREATED"
        title={`Master Admin ${createdTokenModal?.position} Invited`}
        subtitle="Share these instructions with the invited coordinator."
        maxWidth="max-w-md"
      >
        {createdTokenModal ? (
          <div className="space-y-4 text-xs">
            <p className="text-[#5C544D]">
              Ask <strong className="text-[#191817]">{createdTokenModal.email}</strong> to open{' '}
              <code className="rounded bg-[#EDE5D8] px-1.5 py-0.5 font-bold text-[#191817]">/admin</code>{' '}
              and sign in with Google before <strong>{formatDateTime(createdTokenModal.expiresAt)}</strong>.
            </p>
            <div className="space-y-1.5 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <p className="text-[10.5px] font-bold tracking-[0.08em] text-[#82786F] uppercase">
                Optional Single-Use Verification Token (shown once)
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-2.5 py-2 font-mono text-[10.5px] font-bold text-[#191817]">
                  {createdTokenModal.token}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(createdTokenModal.token, 'Invitation token')}
                  className="fb-btn-charcoal shrink-0 px-3 py-2 text-[11px]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#F3B34F]" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCreatedTokenModal(null)}
              className="fb-btn-coral w-full text-xs"
            >
              Done
            </button>
          </div>
        ) : null}
      </GlassModal>

      {/* Cancel Pending Invitation Modal */}
      <GlassModal
        open={Boolean(cancelInviteTarget)}
        onClose={() => {
          if (!busy) setCancelInviteTarget(null);
        }}
        eyebrow="CANCEL INVITATION"
        title={`Cancel Master Admin ${cancelInviteTarget?.position} Invite?`}
        subtitle={cancelInviteTarget?.invited_email || ''}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#5C544D]">
            The pending single-use invitation for{' '}
            <strong className="text-[#191817]">{cancelInviteTarget?.invited_email}</strong> will be
            invalidated immediately and logged in the audit trail.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setCancelInviteTarget(null)} className="fb-btn-cream text-xs">
              Keep Invitation
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmCancelInvite}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full bg-[#DC2626] px-5 text-xs font-bold text-white"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Cancel Invitation</span>
            </button>
          </div>
        </div>
      </GlassModal>

      {/* Remove Additional Master Admin Modal (Primary Only) */}
      <GlassModal
        open={Boolean(removeMasterTarget)}
        onClose={() => {
          if (!busy) setRemoveMasterTarget(null);
        }}
        eyebrow="REMOVE MASTER ADMIN APPOINTMENT"
        title={`Remove Master Admin ${removeMasterTarget?.position}?`}
        subtitle="Only the Primary Master Admin can remove additional Master Admins."
        maxWidth="max-w-md"
      >
        {removeMasterTarget ? (
          <form onSubmit={handleConfirmRemoveMaster} className="space-y-4">
            <div className="flex items-center gap-3 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <AvatarBadge
                photoUrl={removeMasterTarget.profile_photo_url}
                name={removeMasterTarget.full_name}
                email={removeMasterTarget.email}
              />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-extrabold text-[#191817]">
                  {removeMasterTarget.full_name || 'Additional Master Admin'}
                </p>
                <p className="break-all text-xs text-[#5C544D]">{removeMasterTarget.email}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-[16px] border border-[#DC2626]/35 bg-[#FEF2F2] p-3 text-xs text-[#7F1D1D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>
                Their Master Admin authority will be revoked immediately. Their underlying account
                and historical records remain preserved. No normal Admin permissions are granted
                automatically.
              </span>
            </div>

            <div>
              <label htmlFor="remove-master-reason" className="mb-1 block text-xs font-bold text-[#24211E]">
                Removal Reason (required)
              </label>
              <textarea
                id="remove-master-reason"
                rows={3}
                maxLength={500}
                required
                value={removeMasterReason}
                onChange={(e) => {
                  setRemoveMasterReason(e.target.value);
                  if (removeMasterError) setRemoveMasterError('');
                }}
                placeholder="Reason saved to immutable audit log..."
                className="fb-input resize-none text-xs"
              />
            </div>

            {removeMasterError ? (
              <p role="alert" className="rounded-2xl border border-[#DC2626]/40 bg-[#FEF2F2] px-3.5 py-2 text-xs font-semibold text-[#991B1B]">
                {removeMasterError}
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setRemoveMasterTarget(null)} className="fb-btn-cream text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full bg-[#DC2626] px-5 text-xs font-bold text-white"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                <span>Confirm Removal</span>
              </button>
            </div>
          </form>
        ) : null}
      </GlassModal>
    </div>
  );
}
