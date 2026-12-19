import React from 'react';
import { Crown, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatAdminRoleLabel } from '../../utils/adminPermissions';

/**
 * Markaz Coordinator Control Panel.
 *
 * Visibility contract:
 *   - Rendered ONLY on the Profile page (role-appropriate for Master & Normal Admins)
 *     and on the Settings page (Master Admins only).
 *   - NEVER mounted globally across operational Admin Portal sections.
 */
export function AdminControlPanel({
  email,
  accessState,
  isMasterAdmin = false,
  liveSupabase = false,
  refreshing = false,
  hydrating = false,
  pendingAdminRequestsCount = 0,
  onRefresh,
  onOpenAdminManagement,
  onSignOut,
}) {
  const isPrimaryMaster = Boolean(isMasterAdmin && accessState?.is_primary_master_admin);
  const roleLabel = formatAdminRoleLabel(
    isMasterAdmin ? accessState?.admin_role : 'normal_admin',
    isMasterAdmin ? accessState?.master_admin_position : null
  );

  return (
    <section
      data-testid="markaz-coordinator-control"
      className="no-print rounded-[28px] border border-[#2C2824] bg-[#191817] p-5 text-[#FAF7F1] shadow-[0_24px_48px_-22px_rgba(25,24,23,0.45)] sm:px-7 sm:py-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-[0_10px_22px_-10px_rgba(230,107,80,0.75)] ${
              isMasterAdmin ? 'bg-[#F3B34F] text-[#191817]' : 'bg-[#E66B50] text-[#FAF7F1]'
            }`}
          >
            {isMasterAdmin ? <Crown className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-base font-extrabold text-[#FAF7F1] sm:text-lg">
                Markaz Coordinator Control
              </h1>
              <span
                className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-[0.1em] uppercase ${
                  isPrimaryMaster
                    ? 'bg-[#F3B34F] text-[#191817]'
                    : isMasterAdmin
                      ? 'bg-[#F3B34F]/25 text-[#F3B34F]'
                      : 'bg-white/12 text-[#FAF7F1]/85'
                }`}
              >
                {roleLabel}
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E66B50]/20 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
                {liveSupabase ? 'Live DB' : 'Demo'}
              </span>
            </div>
            <p className="break-all text-xs text-[#FAF7F1]/65">
              Signed in as <span className="font-semibold text-[#FAF7F1]">{email}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefresh ? (
            <button
              type="button"
              disabled={refreshing || hydrating}
              onClick={onRefresh}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14 disabled:opacity-60"
              title="Sync latest permissions, approvals & dispatches"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#F3B34F] ${
                  refreshing || hydrating ? 'animate-spin' : ''
                }`}
              />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          ) : null}

          {isMasterAdmin && onOpenAdminManagement ? (
            <button
              type="button"
              onClick={onOpenAdminManagement}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#F3B34F]/50 bg-[#F3B34F]/15 px-4 py-2 text-xs font-bold text-[#F3B34F] transition hover:bg-[#F3B34F] hover:text-[#191817]"
            >
              <Crown className="h-3.5 w-3.5" />
              <span>
                Admin Management
                {pendingAdminRequestsCount > 0 ? ` (${pendingAdminRequestsCount})` : ''}
              </span>
            </button>
          ) : null}

          {onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
            >
              <LogOut className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Sign Out</span>
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
