import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Loader2, RotateCcw, ShieldAlert } from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';

const TYPE_LABEL = {
  normal_admin: 'Normal Admin',
  rider: 'Rider',
  student: 'Student / Guide',
};

export function AccountRevokeModal({
  open,
  action = 'revoke', // 'revoke' | 'reinstate'
  targetType, // 'normal_admin' | 'rider' | 'student'
  target, // { id, name, email, status, subtitle }
  busy = false,
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setReason('');
    setAcknowledged(false);
    setError('');
  }, [open, target?.id, action]);

  const isRevoke = action === 'revoke';
  const roleLabel = TYPE_LABEL[targetType] || 'Account';

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (isRevoke && trimmed.length < 3) {
      setError('Please enter a revocation reason (at least 3 characters).');
      return;
    }
    if (isRevoke && !acknowledged) {
      setError('Please confirm that you understand the consequences before revoking access.');
      return;
    }
    onConfirm?.({
      targetType,
      targetId: target.id,
      reason: trimmed,
    });
  };

  return (
    <GlassModal
      open={open}
      onClose={() => {
        if (!busy) onClose?.();
      }}
      eyebrow={isRevoke ? 'MASTER ADMIN EXCLUSIVE REVOCATION' : 'MASTER ADMIN REINSTATEMENT'}
      title={isRevoke ? `Revoke ${roleLabel} Account` : `Reinstate ${roleLabel} Account`}
      subtitle={
        isRevoke
          ? 'Operational access will be revoked immediately. Historical records are preserved.'
          : 'Restore operational access and record a reinstatement audit entry.'
      }
      maxWidth="max-w-lg"
    >
      {target ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Target identity summary */}
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display text-sm font-extrabold text-[#191817]">
                {target.name || target.email}
              </p>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#F3B34F] uppercase">
                  {roleLabel}
                </span>
                {target.status ? <StatusBadge status={target.status} /> : null}
              </div>
            </div>
            <p className="break-all text-xs font-medium text-[#5C544D]">{target.email}</p>
            {target.subtitle ? (
              <p className="text-[11px] font-medium text-[#82786F]">{target.subtitle}</p>
            ) : null}
          </div>

          {isRevoke ? (
            <div className="flex items-start gap-2.5 rounded-[18px] border border-[#DC2626]/35 bg-[#FEF2F2] p-3.5 text-xs text-[#7F1D1D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <div className="space-y-1 leading-snug">
                <p className="font-bold">What happens immediately:</p>
                <ul className="list-disc space-y-0.5 pl-4 text-[11.5px]">
                  <li>All operational access for this role is blocked immediately by PostgreSQL RLS and RPC guards.</li>
                  <li>If this user holds no other active role, their Supabase Auth account is also banned server-side.</li>
                  <li>All past orders, dispatches, delivery history, hostel links, and audit entries are preserved permanently.</li>
                  <li>Only a Master Admin can reinstate this account later.</li>
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-[18px] border border-[#B9DBC9] bg-[#EAF6EF] p-3.5 text-xs text-[#17593A]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#17593A]" />
              <p className="leading-snug">
                The previous revocation entry remains preserved in the immutable audit log. A new{' '}
                <strong>reinstatement</strong> event will be recorded with your identity and reason.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="account-revoke-reason"
              className="mb-1.5 block text-xs font-bold text-[#24211E]"
            >
              {isRevoke ? 'Revocation Reason (required)' : 'Reinstatement Reason (optional)'}
            </label>
            <textarea
              id="account-revoke-reason"
              rows={3}
              maxLength={500}
              required={isRevoke}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder={
                isRevoke
                  ? 'Describe why this account is being revoked (saved to immutable audit log)...'
                  : 'Optional note explaining why access is being restored...'
              }
              className="fb-input resize-none text-xs"
            />
          </div>

          {isRevoke ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[16px] border border-[#DFD5C5] bg-[#FAF7F1] p-3 text-xs text-[#24211E]">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => {
                  setAcknowledged(e.target.checked);
                  if (error) setError('');
                }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#DC2626]"
              />
              <span>
                I confirm revoking <strong>{target.name || target.email}</strong>&rsquo;s {roleLabel}{' '}
                access while preserving all historical records.
              </span>
            </label>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-2xl border border-[#DC2626]/40 bg-[#FEF2F2] px-4 py-2 text-xs font-semibold text-[#991B1B]">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className={
                isRevoke
                  ? 'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#B91C1C] disabled:opacity-50'
                  : 'fb-btn-coral text-xs disabled:opacity-50'
              }
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isRevoke ? (
                <Ban className="h-4 w-4" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              <span>{isRevoke ? 'Confirm Revocation' : 'Confirm Reinstatement'}</span>
            </button>
          </div>
        </form>
      ) : null}
    </GlassModal>
  );
}
