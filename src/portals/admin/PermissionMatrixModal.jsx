import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { GlassModal } from '../../components/GlassUI';
import {
  ADMIN_PERMISSION_MODULES,
  createEmptyPermissionsMap,
  createFullOperationalPermissionsMap,
  hasAnyPermission,
  summarizePermissions,
} from '../../utils/adminPermissions';

function formatTimestamp(iso) {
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

function ApplicantAvatar({ profile, sizeClass = 'h-12 w-12 text-sm' }) {
  const [imgErr, setImgErr] = useState(false);
  const initial = String(profile?.full_name || profile?.email || 'A')
    .trim()
    .charAt(0)
    .toUpperCase();

  if (profile?.profile_photo_url && !imgErr) {
    return (
      <img
        src={profile.profile_photo_url}
        alt={profile.full_name || 'Applicant'}
        onError={() => setImgErr(true)}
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

export function PermissionSummaryPills({ permissions, modules = ADMIN_PERMISSION_MODULES }) {
  const summary = summarizePermissions(permissions, modules);
  if (summary.length === 0) {
    return (
      <span className="inline-flex rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-1 text-[10.5px] font-semibold text-[#82786F]">
        No module permissions assigned
      </span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {summary.map((item) => (
        <span
          key={item.module_key}
          className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-1 text-[10.5px] font-bold text-[#191817]"
        >
          <span>{item.label.split('&')[0].trim()}</span>
          <span className="text-[#E66B50]">({item.capabilities.join(' · ')})</span>
        </span>
      ))}
    </div>
  );
}

export function PermissionMatrixModal({
  open,
  mode = 'approve', // 'approve' | 'edit' | 'reinstate'
  adminProfile,
  modules = ADMIN_PERMISSION_MODULES,
  initialPermissions = null,
  busy = false,
  onClose,
  onConfirm,
}) {
  const [draft, setDraft] = useState(() => createEmptyPermissionsMap(modules));
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!open) return;
    const base = createEmptyPermissionsMap(modules);
    if (initialPermissions && typeof initialPermissions === 'object') {
      for (const mod of modules) {
        const entry = initialPermissions[mod.module_key];
        base[mod.module_key] = {
          can_view: Boolean(mod.supports_view && entry?.can_view),
          can_manage: Boolean(mod.supports_manage && entry?.can_manage),
          can_approve: Boolean(mod.supports_approve && entry?.can_approve),
        };
      }
    }
    setDraft(base);
    setReason('');
    setValidationError('');
  }, [open, adminProfile?.id, initialPermissions, modules]);

  const summary = useMemo(() => summarizePermissions(draft, modules), [draft, modules]);
  const hasAnySelected = hasAnyPermission(draft, modules);

  const toggleCapability = (moduleKey, cap) => {
    setValidationError('');
    setDraft((prev) => {
      const current = prev[moduleKey] || {
        can_view: false,
        can_manage: false,
        can_approve: false,
      };
      return {
        ...prev,
        [moduleKey]: {
          ...current,
          [cap]: !current[cap],
        },
      };
    });
  };

  const applyPreset = (kind) => {
    setValidationError('');
    if (kind === 'none') {
      setDraft(createEmptyPermissionsMap(modules));
      return;
    }
    if (kind === 'view_only') {
      const next = createEmptyPermissionsMap(modules);
      for (const mod of modules) {
        if (mod.supports_view) next[mod.module_key].can_view = true;
      }
      setDraft(next);
      return;
    }
    if (kind === 'full_ops') {
      setDraft(createFullOperationalPermissionsMap(modules));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (mode === 'approve' && !hasAnySelected) {
      setValidationError('Select at least one permission capability before confirming approval.');
      return;
    }
    onConfirm?.(draft, reason.trim());
  };

  const eyebrow =
    mode === 'approve'
      ? 'APPROVE NORMAL ADMIN'
      : mode === 'reinstate'
        ? 'REINSTATE NORMAL ADMIN'
        : 'EDIT ADMIN PERMISSIONS';
  const title =
    mode === 'approve'
      ? 'Assign Permissions & Approve'
      : mode === 'reinstate'
        ? 'Reinstate Admin & Set Access'
        : `Permissions: ${adminProfile?.full_name || 'Normal Admin'}`;
  const subtitle =
    mode === 'approve'
      ? 'Approval is finalized only when you confirm the exact permissions below.'
      : 'Changes take effect immediately on backend authorization checks.';
  const confirmLabel =
    mode === 'approve'
      ? 'Confirm Approval'
      : mode === 'reinstate'
        ? 'Confirm Reinstatement'
        : 'Save Permissions';

  return (
    <GlassModal
      open={open}
      onClose={() => {
        if (!busy) onClose?.();
      }}
      eyebrow={eyebrow}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-3xl"
    >
      {adminProfile ? (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Applicant / Admin identity header */}
          <div className="flex flex-wrap items-center gap-3.5 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
            <ApplicantAvatar profile={adminProfile} />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate font-display text-base font-extrabold text-[#191817]">
                {adminProfile.full_name}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C544D]">
                <span className="inline-flex items-center gap-1 break-all">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                  <span>{adminProfile.email}</span>
                </span>
                {adminProfile.mobile_number ? (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                    <span>{adminProfile.mobile_number}</span>
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-[#82786F]">
                Registered: <strong className="text-[#5C544D]">{formatTimestamp(adminProfile.registered_at)}</strong>
              </p>
            </div>
          </div>

          {/* Non-delegable authority notice */}
          <div className="flex items-start gap-2.5 rounded-[18px] border border-[#E66B50]/35 bg-[#FFF4F1] p-3 text-xs text-[#7F2A18]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
            <p className="leading-snug">
              <strong>Strict isolation:</strong> View, Manage, and Approve are independent
              capabilities. No normal Admin permission can grant Admin Management, Master Admin
              authority, or account-revocation rights.
            </p>
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold tracking-[0.06em] text-[#5C544D] uppercase">
              Module Permissions
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('view_only')}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50]"
              >
                View Only
              </button>
              <button
                type="button"
                onClick={() => applyPreset('full_ops')}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50]"
              >
                All Operational
              </button>
              <button
                type="button"
                onClick={() => applyPreset('none')}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1 text-[11px] font-bold text-[#5C544D] transition hover:bg-[#EDE5D8]"
              >
                Clear All
              </button>
            </div>
          </div>

          {/* Responsive Module Table */}
          <div className="overflow-hidden rounded-[22px] border border-[#DFD5C5] bg-[#FFFFFF]">
            <div className="hidden grid-cols-[minmax(0,1fr)_76px_76px_76px] items-center gap-2 border-b border-[#DFD5C5] bg-[#F5F0E7] px-4 py-2.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#5C544D] uppercase sm:grid">
              <span>Module</span>
              <span className="text-center">View</span>
              <span className="text-center">Manage</span>
              <span className="text-center">Approve</span>
            </div>
            <div className="divide-y divide-[#EDE5D8]">
              {modules.map((mod) => {
                const entry = draft[mod.module_key] || {
                  can_view: false,
                  can_manage: false,
                  can_approve: false,
                };
                return (
                  <div
                    key={mod.module_key}
                    className="grid grid-cols-1 items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_76px_76px_76px] sm:gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-xs font-extrabold text-[#191817]">
                        {mod.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-[#5C544D]">
                        {mod.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 sm:contents">
                      {[
                        { key: 'can_view', label: 'View', supported: mod.supports_view },
                        { key: 'can_manage', label: 'Manage', supported: mod.supports_manage },
                        { key: 'can_approve', label: 'Approve', supported: mod.supports_approve },
                      ].map(({ key, label, supported }) => (
                        <label
                          key={key}
                          className={`inline-flex items-center justify-center gap-1.5 sm:gap-0 ${
                            supported ? 'cursor-pointer' : 'cursor-not-allowed opacity-35'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!supported || busy}
                            checked={Boolean(supported && entry[key])}
                            onChange={() => toggleCapability(mod.module_key, key)}
                            className="h-4 w-4 cursor-pointer rounded border-[#DFD5C5] accent-[#E66B50] disabled:cursor-not-allowed"
                            aria-label={`${mod.label} — ${label}`}
                          />
                          <span className="text-[11px] font-bold text-[#5C544D] sm:hidden">
                            {label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}

              {/* Permanently locked Master Admin-only rows for visual clarity */}
              <div className="grid grid-cols-1 items-center gap-2 bg-[#FAF7F1] px-4 py-2.5 text-[11px] text-[#82786F] sm:grid-cols-[minmax(0,1fr)_76px_76px_76px]">
                <span className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                  <span>System Settings, Admin Management, Master Admins, Audit &amp; Revocation</span>
                </span>
                <span className="hidden text-center text-[10px] font-bold uppercase sm:inline">Locked</span>
                <span className="hidden text-center text-[10px] font-bold uppercase sm:inline">Locked</span>
                <span className="hidden text-center text-[10px] font-bold uppercase sm:inline">Locked</span>
              </div>
            </div>
          </div>

          {/* Summary of granted access */}
          <div className="space-y-2 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.08em] text-[#191817] uppercase">
              <ShieldCheck className="h-3.5 w-3.5 text-[#17593A]" />
              <span>Access Summary ({summary.length} module{summary.length === 1 ? '' : 's'} granted)</span>
            </p>
            <PermissionSummaryPills permissions={draft} modules={modules} />
          </div>

          {mode !== 'approve' ? (
            <div>
              <label
                htmlFor="admin-perm-reason"
                className="mb-1 block text-xs font-bold text-[#24211E]"
              >
                Audit Note / Reason (optional)
              </label>
              <input
                id="admin-perm-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for updating permissions..."
                className="fb-input text-xs"
              />
            </div>
          ) : null}

          {validationError ? (
            <p role="alert" className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-2.5 text-xs font-semibold text-[#9E3520]">
              {validationError}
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
              disabled={busy || (mode === 'approve' && !hasAnySelected)}
              className="fb-btn-coral text-xs disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </form>
      ) : null}
    </GlassModal>
  );
}
