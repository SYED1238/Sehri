import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Crown,
  Lock,
  Mail,
  Phone,
  Settings,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ADMIN_PERMISSION_MODULES,
  FORBIDDEN_NORMAL_ADMIN_MODULES,
  formatAdminRoleLabel,
} from '../../utils/adminPermissions';
import { AdminControlPanel } from './AdminControlPanel';
import { PermissionSummaryPills } from './PermissionMatrixModal';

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

function ProfileAvatar({ photoUrl, name, email, isMasterAdmin }) {
  const [imgErr, setImgErr] = useState(false);
  const initial = String(name || email || 'A').trim().charAt(0).toUpperCase();

  if (photoUrl && !imgErr) {
    return (
      <img
        src={photoUrl}
        alt={name || email || 'Admin profile'}
        onError={() => setImgErr(true)}
        referrerPolicy="no-referrer"
        className="h-18 w-18 shrink-0 rounded-[22px] border border-[#DFD5C5] object-cover shadow-xs"
      />
    );
  }
  return (
    <div
      className={`flex h-18 w-18 shrink-0 items-center justify-center rounded-[22px] font-display text-2xl font-extrabold shadow-xs ${
        isMasterAdmin ? 'bg-[#191817] text-[#F3B34F]' : 'bg-[#E66B50] text-[#FAF7F1]'
      }`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function AdminProfileTab({
  adminEmail,
  accessState,
  masterOverview = null,
  modules = ADMIN_PERMISSION_MODULES,
  isMasterAdmin = false,
  liveSupabase = false,
  refreshing = false,
  hydrating = false,
  pendingAdminRequestsCount = 0,
  onRefresh,
  onOpenAdminManagement,
  onOpenSettings,
  onSignOut,
}) {
  const ownProfile = accessState?.admin_profile || null;
  const masterPosition = isMasterAdmin ? accessState?.master_admin_position || null : null;
  const isPrimaryMaster = Boolean(isMasterAdmin && accessState?.is_primary_master_admin);

  const masterSlotAppointment = useMemo(() => {
    if (!isMasterAdmin || !Array.isArray(masterOverview?.slots)) return null;
    const match = masterOverview.slots.find((slot) => slot?.position === masterPosition);
    return match?.appointment || null;
  }, [isMasterAdmin, masterOverview, masterPosition]);

  const fullName =
    masterSlotAppointment?.full_name ||
    ownProfile?.full_name ||
    accessState?.full_name ||
    String(adminEmail || 'Admin').split('@')[0];
  const email =
    masterSlotAppointment?.email || ownProfile?.email || accessState?.email || adminEmail || '';
  const photoUrl =
    masterSlotAppointment?.profile_photo_url ||
    ownProfile?.profile_photo_url ||
    accessState?.avatar_url ||
    '';
  const mobileNumber = ownProfile?.mobile_number || '';

  const roleLabel = formatAdminRoleLabel(
    isMasterAdmin ? accessState?.admin_role : 'normal_admin',
    masterPosition
  );

  // Strictly expose only allowed operational modules on Normal Admin profile summary
  const safeModules = useMemo(
    () => (modules || ADMIN_PERMISSION_MODULES).filter((m) => !FORBIDDEN_NORMAL_ADMIN_MODULES.includes(m?.module_key)),
    [modules]
  );

  const safePermissions = useMemo(() => {
    const raw = accessState?.permissions || {};
    const out = {};
    for (const mod of safeModules) {
      if (raw[mod.module_key]) {
        out[mod.module_key] = raw[mod.module_key];
      }
    }
    return out;
  }, [accessState?.permissions, safeModules]);

  return (
    <div className="space-y-5">
      {/* Control panel rendered exclusively on Profile and Master Admin Settings */}
      <AdminControlPanel
        email={email}
        accessState={accessState}
        isMasterAdmin={isMasterAdmin}
        liveSupabase={liveSupabase}
        refreshing={refreshing}
        hydrating={hydrating}
        pendingAdminRequestsCount={pendingAdminRequestsCount}
        onRefresh={onRefresh}
        onOpenAdminManagement={isMasterAdmin ? onOpenAdminManagement : undefined}
        onSignOut={onSignOut}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* Identity & Personal Account Card */}
        <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start gap-4">
            <ProfileAvatar
              photoUrl={photoUrl}
              name={fullName}
              email={email}
              isMasterAdmin={isMasterAdmin}
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[10.5px] font-bold tracking-[0.08em] uppercase ${
                    isPrimaryMaster
                      ? 'bg-[#F3B34F] text-[#191817]'
                      : isMasterAdmin
                        ? 'bg-[#191817] text-[#F3B34F]'
                        : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817]'
                  }`}
                >
                  {isMasterAdmin ? (
                    <Crown className="h-3 w-3 shrink-0" />
                  ) : (
                    <ShieldCheck className="h-3 w-3 shrink-0 text-[#E66B50]" />
                  )}
                  <span>{roleLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10.5px] font-bold text-[#17593A]">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{isMasterAdmin ? 'Active' : 'Approved'}</span>
                </span>
              </div>
              <h2 className="truncate font-display text-xl font-extrabold tracking-[-0.02em] text-[#191817]">
                {fullName}
              </h2>
              <p className="inline-flex max-w-full items-center gap-1.5 break-all text-xs font-medium text-[#5C544D]">
                <Mail className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                <span>{email}</span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                Full Name
              </p>
              <p className="mt-1 text-sm font-bold text-[#191817]">{fullName}</p>
            </div>

            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                Registered Email
              </p>
              <p className="mt-1 break-all text-sm font-bold text-[#191817]">{email}</p>
            </div>

            {mobileNumber ? (
              <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                <p className="flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                  <Phone className="h-3 w-3" />
                  <span>Mobile Number</span>
                </p>
                <p className="mt-1 text-sm font-bold tabular-nums text-[#191817]">
                  {mobileNumber}
                </p>
              </div>
            ) : null}

            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                Authentication
              </p>
              <p className="mt-1 text-sm font-bold text-[#191817]">
                {liveSupabase ? 'Google Sign-In Verified' : 'Local Demo Session'}
              </p>
            </div>

            {isMasterAdmin ? (
              <>
                <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                  <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                    Master Admin Position
                  </p>
                  <p className="mt-1 text-sm font-bold text-[#191817]">
                    {isPrimaryMaster
                      ? 'Position 1 of 3 (Primary Owner)'
                      : masterPosition
                        ? `Position ${masterPosition} of 3 (Additional)`
                        : 'Master Admin'}
                  </p>
                </div>

                {masterSlotAppointment?.appointed_at ? (
                  <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                    <p className="flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                      <CalendarClock className="h-3 w-3" />
                      <span>Appointed</span>
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#191817]">
                      {formatDateTime(masterSlotAppointment.appointed_at)}
                    </p>
                    {masterSlotAppointment.appointed_by_email ? (
                      <p className="mt-0.5 break-all text-[11px] text-[#5C544D]">
                        By {masterSlotAppointment.appointed_by_email}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {ownProfile?.registered_at ? (
                  <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                    <p className="flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                      <CalendarClock className="h-3 w-3" />
                      <span>Registered</span>
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#191817]">
                      {formatDateTime(ownProfile.registered_at)}
                    </p>
                  </div>
                ) : null}

                {ownProfile?.approved_at ? (
                  <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
                    <p className="flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                      <UserCheck className="h-3 w-3" />
                      <span>Approved</span>
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#191817]">
                      {formatDateTime(ownProfile.approved_at)}
                    </p>
                    {ownProfile.approved_by_email ? (
                      <p className="mt-0.5 break-all text-[11px] text-[#5C544D]">
                        By {ownProfile.approved_by_email}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {!isMasterAdmin && ownProfile?.notes ? (
            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5">
              <p className="text-[10px] font-bold tracking-[0.1em] text-[#82786F] uppercase">
                Coordinator Note
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#5C544D]">{ownProfile.notes}</p>
            </div>
          ) : null}
        </section>

        {/* Role-specific Access & Actions Card */}
        {isMasterAdmin ? (
          <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
                <Crown className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-extrabold text-[#191817]">
                  Master Admin Authority
                </h3>
                <p className="text-xs leading-relaxed text-[#5C544D]">
                  {isPrimaryMaster
                    ? 'As the protected Primary Master Admin, you retain system ownership, Settings access, Admin governance, account revocation, and appointment control for Positions 2 and 3.'
                    : 'As an appointed Master Admin, you have full operational access, system Settings control, Normal Admin approval and permission assignment, and account revocation rights.'}
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-xs font-semibold text-[#191817]">
              <p className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#17593A]" />
                <span>System Settings &amp; Daily Dispatch Reset</span>
              </p>
              <p className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#17593A]" />
                <span>Normal Admin Approvals &amp; Module Permissions</span>
              </p>
              <p className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#17593A]" />
                <span>Exclusive Account Revocation &amp; Audit History</span>
              </p>
              {isPrimaryMaster ? (
                <p className="flex items-center gap-2">
                  <Crown className="h-4 w-4 shrink-0 text-[#B87B14]" />
                  <span>Appoint / Remove Master Admins (Positions 2 &amp; 3)</span>
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              {onOpenAdminManagement ? (
                <button
                  type="button"
                  onClick={onOpenAdminManagement}
                  className="fb-btn-charcoal flex-1 text-xs"
                >
                  <Crown className="h-4 w-4 text-[#F3B34F]" />
                  <span>
                    Admin Management
                    {pendingAdminRequestsCount > 0 ? ` (${pendingAdminRequestsCount})` : ''}
                  </span>
                </button>
              ) : null}
              {onOpenSettings ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="fb-btn-coral flex-1 text-xs"
                >
                  <Settings className="h-4 w-4" />
                  <span>Open Settings</span>
                </button>
              ) : null}
            </div>
          </section>
        ) : (
          <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EDE5D8] text-[#191817]">
                <ShieldCheck className="h-5 w-5 text-[#E66B50]" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-extrabold text-[#191817]">
                  Assigned Permissions
                </h3>
                <p className="text-xs leading-relaxed text-[#5C544D]">
                  Read-only summary of the operational modules currently assigned to your Normal
                  Admin account.
                </p>
              </div>
            </div>

            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
              <PermissionSummaryPills permissions={safePermissions} modules={safeModules} />
            </div>

            <div className="flex items-start gap-2.5 rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 text-[11.5px] leading-relaxed text-[#5C544D]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#82786F]" />
              <p>
                Your role and permissions are controlled exclusively by Master Admins and cannot be
                modified from this page. System-wide Settings and Admin Management are not available
                for Normal Admin accounts.
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
