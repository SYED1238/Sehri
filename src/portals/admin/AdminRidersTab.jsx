import React, { useMemo, useState } from 'react';
import {
  Ban,
  Bike,
  CheckCircle2,
  Clock,
  Eye,
  History,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { AccountRevokeModal } from './AccountRevokeModal';

const STATUS_TABS = [
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'approved', label: 'Approved', icon: CheckCircle2 },
  { id: 'rejected', label: 'Rejected', icon: XCircle },
  { id: 'suspended', label: 'Suspended', icon: Ban },
  { id: 'revoked', label: 'Revoked', icon: ShieldAlert },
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

function RiderAvatar({ rider, sizeClass = 'h-12 w-12 text-sm' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = String(rider?.full_name || rider?.email || 'R')
    .trim()
    .charAt(0)
    .toUpperCase();

  if (rider?.profile_photo_url && !imgFailed) {
    return (
      <img
        src={rider.profile_photo_url}
        alt={rider.full_name || 'Rider'}
        onError={() => setImgFailed(true)}
        referrerPolicy="no-referrer"
        className={`${sizeClass} shrink-0 rounded-2xl border border-[#DFD5C5] object-cover`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-2xl bg-[#191817] font-display font-extrabold text-[#F3B34F]`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function AdminRidersTab({
  riderProfiles = [],
  auditLogs = [],
  canApprove = false,
  canRevoke = false,
  onSetRiderStatus,
  onRevokeRider,
  onReinstateRider,
}) {
  const [statusFilter, setStatusFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [viewRider, setViewRider] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { rider, targetStatus, title, description, requireReason }
  const [revokeModal, setRevokeModal] = useState(null); // { action: 'revoke'|'reinstate', rider }
  const [actionReason, setActionReason] = useState('');
  const [busyId, setBusyId] = useState('');

  const counts = useMemo(() => {
    const out = { pending: 0, approved: 0, rejected: 0, suspended: 0, revoked: 0 };
    for (const r of riderProfiles) {
      if (r.status in out) out[r.status] += 1;
    }
    return out;
  }, [riderProfiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return riderProfiles
      .filter((r) => r.status === statusFilter)
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.full_name || '').toLowerCase().includes(q) ||
          String(r.email || '').toLowerCase().includes(q) ||
          String(r.mobile_number || '').toLowerCase().includes(q)
        );
      });
  }, [riderProfiles, statusFilter, search]);

  const selectedRiderAudit = useMemo(() => {
    if (!viewRider) return [];
    return auditLogs.filter((l) => l.rider_profile_id === viewRider.id);
  }, [auditLogs, viewRider]);

  const openConfirm = (rider, targetStatus) => {
    const copyMap = {
      approved: {
        title: rider.status === 'pending' ? 'Approve Rider Account' : 'Reactivate Rider Account',
        description:
          rider.status === 'pending'
            ? `Approve ${rider.full_name} to access available Sehri dispatches and claim deliveries?`
            : `Restore ${rider.full_name}'s access to the Rider Portal immediately?`,
        cta: rider.status === 'pending' ? 'Confirm Approval' : 'Confirm Reactivation',
      },
      rejected: {
        title: 'Reject Rider Registration',
        description: `Reject ${rider.full_name}'s rider registration? They will see a denial notice and cannot access dispatches.`,
        cta: 'Confirm Rejection',
      },
      suspended: {
        title: 'Suspend Approved Rider',
        description: `Immediately revoke ${rider.full_name}'s operational access? Even an active login session will be blocked on the next request.`,
        cta: 'Confirm Suspension',
      },
    };
    setActionReason('');
    setConfirmAction({
      rider,
      targetStatus,
      ...copyMap[targetStatus],
    });
  };

  const handleConfirm = async () => {
    if (!confirmAction || busyId) return;
    const { rider, targetStatus } = confirmAction;
    setBusyId(rider.id);
    try {
      const ok = await onSetRiderStatus(rider.id, targetStatus, actionReason.trim());
      if (ok !== false) {
        setConfirmAction(null);
        setActionReason('');
        if (viewRider?.id === rider.id) {
          setViewRider(null);
        }
      }
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <section className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
              <Bike className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
                Rider Management &amp; Approvals
              </h2>
              <p className="text-xs text-[#5C544D]">
                Every rider signs in individually with Google. Approve, reject, suspend, or
                reactivate accounts with a full audit trail.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, mobile..."
              className="fb-input py-2 pl-10 text-xs font-medium"
              aria-label="Search riders"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#DFD5C5] pt-3.5">
          {STATUS_TABS.map(({ id, label, icon: Icon }) => {
            const active = statusFilter === id;
            const cnt = counts[id] || 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#F3B34F]' : 'text-[#5C544D]'}`} />
                <span>{label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    active
                      ? id === 'pending' && cnt > 0
                        ? 'bg-[#E66B50] text-[#FAF7F1]'
                        : 'bg-[#FAF7F1]/20 text-[#FAF7F1]'
                      : id === 'pending' && cnt > 0
                        ? 'bg-[#E66B50] text-[#FAF7F1]'
                        : 'bg-[#FAF7F1] text-[#5C544D]'
                  }`}
                >
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Rider List */}
      {filtered.length === 0 ? (
        <section className="glass-card rounded-[28px] p-10 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EDE5D8] text-[#82786F]">
            <Bike className="h-6 w-6" />
          </div>
          <h3 className="font-display text-base font-extrabold text-[#191817]">
            No {statusFilter} riders
          </h3>
          <p className="text-xs text-[#5C544D]">
            {search.trim()
              ? 'No riders match your search filter.'
              : statusFilter === 'pending'
                ? 'All rider registrations have been reviewed.'
                : `There are currently no ${statusFilter} rider accounts.`}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((rider) => {
            const busy = busyId === rider.id;
            return (
              <article
                key={rider.id}
                className="glass-card fb-hover-card flex flex-col justify-between rounded-[26px] p-5 space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <RiderAvatar rider={rider} />
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-base font-extrabold text-[#191817]">
                          {rider.full_name}
                        </h3>
                        <p className="flex items-center gap-1.5 truncate text-xs text-[#5C544D]">
                          <Mail className="h-3 w-3 shrink-0 text-[#82786F]" />
                          <span className="truncate">{rider.email}</span>
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      status={rider.status}
                      label={
                        rider.status === 'pending'
                          ? 'Pending'
                          : rider.status === 'approved'
                            ? 'Approved'
                            : rider.status === 'rejected'
                              ? 'Rejected'
                              : 'Suspended'
                      }
                    />
                  </div>

                  <div className="space-y-1.5 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-xs">
                    <p className="flex items-center gap-2 font-bold text-[#191817] tabular-nums">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                      <a
                        href={`tel:${String(rider.mobile_number || '').replace(/[^+\d]/g, '')}`}
                        className="hover:underline"
                      >
                        {rider.mobile_number}
                      </a>
                    </p>
                    {rider.address ? (
                      <p className="flex items-start gap-2 text-[#5C544D]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                        <span>{rider.address}</span>
                      </p>
                    ) : null}
                    <p className="text-[11px] text-[#82786F]">
                      Registered: <strong className="text-[#5C544D]">{formatDateTime(rider.registered_at)}</strong>
                      {rider.approved_at ? (
                        <>
                          {' • '}Approved: <strong className="text-[#17593A]">{formatDateTime(rider.approved_at)}</strong>
                        </>
                      ) : null}
                    </p>
                    {rider.status_reason ? (
                      <p className="flex items-start gap-1.5 rounded-xl border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#5C544D]">
                        <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-[#E66B50]" />
                        <span>Note: {rider.status_reason}</span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setViewRider(rider)}
                    className="fb-btn-cream min-h-[40px] px-3.5 py-1.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View Profile</span>
                  </button>

                  {rider.status === 'pending' && (canApprove || canRevoke) ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openConfirm(rider, 'approved')}
                        className="fb-btn-coral min-h-[40px] flex-1 px-4 py-1.5 text-xs"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openConfirm(rider, 'rejected')}
                        className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-1.5 text-xs font-bold text-[#9E3520] transition hover:bg-[#E66B50] hover:text-[#FAF7F1] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </>
                  ) : null}

                  {rider.status === 'approved' && canRevoke ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openConfirm(rider, 'suspended')}
                        className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#F3B34F]/55 bg-[#FFF7E6] px-3.5 py-1.5 text-xs font-bold text-[#8B5A12] transition hover:bg-[#F3B34F] hover:text-[#191817] disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>Suspend</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRevokeModal({ action: 'revoke', rider })}
                        className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#DC2626]/40 bg-[#FEF2F2] px-4 py-1.5 text-xs font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    </>
                  ) : null}

                  {rider.status === 'revoked' && canRevoke ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRevokeModal({ action: 'reinstate', rider })}
                      className="fb-btn-charcoal min-h-[40px] flex-1 px-4 py-1.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#F3B34F]" />
                      <span>Reinstate Rider</span>
                    </button>
                  ) : null}

                  {(rider.status === 'rejected' || rider.status === 'suspended') && canRevoke ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openConfirm(rider, 'approved')}
                      className="fb-btn-charcoal min-h-[40px] flex-1 px-4 py-1.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#F3B34F]" />
                      <span>Reactivate</span>
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Profile & Audit Trail Modal */}
      <GlassModal
        open={Boolean(viewRider)}
        onClose={() => setViewRider(null)}
        eyebrow="RIDER PROFILE & AUDIT"
        title={viewRider?.full_name || 'Rider Details'}
        subtitle={viewRider?.email || ''}
        maxWidth="max-w-xl"
      >
        {viewRider ? (
          <div className="space-y-5">
            <div className="flex items-center gap-4 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
              <RiderAvatar rider={viewRider} sizeClass="h-16 w-16 text-lg" />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-lg font-extrabold text-[#191817]">
                    {viewRider.full_name}
                  </p>
                  <StatusBadge status={viewRider.status} />
                </div>
                <p className="text-xs font-semibold text-[#5C544D] tabular-nums">
                  {viewRider.mobile_number}
                </p>
                <p className="text-[11px] text-[#82786F]">
                  Registered {formatDateTime(viewRider.registered_at)}
                </p>
              </div>
            </div>

            {viewRider.address ? (
              <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FFFFFF] p-3.5 text-xs">
                <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                  Address
                </p>
                <p className="mt-1 font-medium text-[#191817]">{viewRider.address}</p>
              </div>
            ) : null}

            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 font-display text-xs font-extrabold tracking-[0.06em] text-[#5C544D] uppercase">
                <History className="h-3.5 w-3.5 text-[#E66B50]" />
                <span>Approval Status Audit Trail</span>
              </h4>
              {selectedRiderAudit.length === 0 ? (
                <p className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-xs text-[#82786F]">
                  No audit entries recorded yet.
                </p>
              ) : (
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {selectedRiderAudit.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-[16px] border border-[#DFD5C5] bg-[#FFFFFF] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#191817]">
                          {entry.previous_status ? `${entry.previous_status} → ` : ''}
                          <span className="text-[#E66B50] uppercase">{entry.new_status}</span>
                        </span>
                        <span className="text-[10.5px] text-[#82786F]">
                          {formatDateTime(entry.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#5C544D]">
                        By: <strong>{entry.acted_by_email || 'system'}</strong>
                      </p>
                      {entry.reason ? (
                        <p className="mt-0.5 text-[11px] text-[#5C544D]">Reason: {entry.reason}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </GlassModal>

      {/* Confirmation Modal */}
      <GlassModal
        open={Boolean(confirmAction)}
        onClose={() => {
          if (!busyId) setConfirmAction(null);
        }}
        eyebrow="CONFIRM STATUS CHANGE"
        title={confirmAction?.title || 'Confirm Action'}
        subtitle={confirmAction?.description || ''}
        maxWidth="max-w-md"
      >
        {confirmAction ? (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="rider-status-reason"
                className="mb-1.5 block text-xs font-bold text-[#24211E]"
              >
                Admin Note / Reason (optional, saved to audit log)
              </label>
              <textarea
                id="rider-status-reason"
                rows={3}
                maxLength={500}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Optional note explaining this status change..."
                className="fb-input resize-none text-xs"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setConfirmAction(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={handleConfirm}
                className={
                  confirmAction.targetStatus === 'suspended' ||
                  confirmAction.targetStatus === 'rejected'
                    ? 'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#B91C1C] disabled:opacity-50'
                    : 'fb-btn-coral text-xs'
                }
              >
                {busyId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{confirmAction.cta}</span>
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>

      <AccountRevokeModal
        open={Boolean(revokeModal)}
        action={revokeModal?.action || 'revoke'}
        targetType="rider"
        target={
          revokeModal?.rider
            ? {
                id: revokeModal.rider.id,
                name: revokeModal.rider.full_name,
                email: revokeModal.rider.email,
                status: revokeModal.rider.status,
                subtitle: revokeModal.rider.mobile_number,
              }
            : null
        }
        busy={Boolean(busyId)}
        onClose={() => setRevokeModal(null)}
        onConfirm={async ({ targetId, reason }) => {
          setBusyId(targetId);
          try {
            const ok =
              revokeModal?.action === 'reinstate'
                ? await onReinstateRider?.(targetId, reason)
                : await onRevokeRider?.(targetId, reason);
            if (ok !== false) setRevokeModal(null);
          } finally {
            setBusyId('');
          }
        }}
      />
    </div>
  );
}
