import React from 'react';
import { Crown, Lock, ShieldCheck } from 'lucide-react';

/**
 * Legacy flat allowlist editor replaced by the 3-position Master Admin hierarchy
 * and granular permission workflow inside Admin Management.
 */
export function AdminEmailsManager({ isMasterAdmin = false, onOpenAdminManagement }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
          {isMasterAdmin ? <Crown className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-base font-extrabold text-[#191817]">
            Role &amp; Permission Governance
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Direct editing of flat admin email lists is retired. Access is enforced through the
            three-position Master Admin hierarchy, Google-verified Admin registrations, and
            granular View / Manage / Approve permissions.
          </p>
        </div>
      </div>

      {isMasterAdmin && onOpenAdminManagement ? (
        <button
          type="button"
          onClick={onOpenAdminManagement}
          className="fb-btn-charcoal w-full text-xs"
        >
          <ShieldCheck className="h-4 w-4 text-[#F3B34F]" />
          <span>Open Admin Management &amp; Master Hierarchy</span>
        </button>
      ) : (
        <p className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-2.5 text-[11px] font-medium text-[#5C544D]">
          Only Master Admins can approve admin requests, assign module permissions, or revoke
          existing accounts.
        </p>
      )}
    </div>
  );
}
