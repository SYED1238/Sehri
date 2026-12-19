import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

function formatDate(iso) {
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

export function AdminRegistrationFlow({
  authUser,
  accessState,
  onSubmitRegistration,
  onAcceptMasterInvite,
  onRefreshStatus,
  onSignOut,
}) {
  const ownProfile = accessState?.admin_profile || null;
  const pendingInvite = accessState?.pending_master_invite || null;

  const [fullName, setFullName] = useState(
    ownProfile?.full_name || authUser?.name || accessState?.full_name || ''
  );
  const [mobile, setMobile] = useState(ownProfile?.mobile_number || '');
  const [notes, setNotes] = useState(ownProfile?.notes || '');
  const [tokenInput, setTokenInput] = useState('');
  const [resubmitting, setResubmitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (ownProfile?.full_name && !fullName) setFullName(ownProfile.full_name);
    else if (authUser?.name && !fullName) setFullName(authUser.name);
  }, [ownProfile?.full_name, authUser?.name]);

  const email = authUser?.email || accessState?.email || '';
  const avatarUrl = authUser?.avatarUrl || accessState?.avatar_url || '';

  const handleAcceptInvite = async () => {
    setError('');
    setBusy(true);
    try {
      await onAcceptMasterInvite?.({
        invitationId: pendingInvite?.id || null,
        token: tokenInput.trim() || null,
      });
    } catch (err) {
      setError(err?.message || 'Unable to verify Master Admin invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      await onSubmitRegistration?.({
        full_name: fullName.trim(),
        mobile_number: mobile.trim(),
        notes: notes.trim(),
      });
      setResubmitting(false);
    } catch (err) {
      setError(err?.message || 'Unable to submit Admin registration request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError('');
    try {
      await onRefreshStatus?.();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-6 sm:py-10 space-y-4">
      {/* Signed-in Google identity card */}
      <div className="glass-card flex items-center justify-between gap-3 rounded-[24px] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={fullName || email}
              referrerPolicy="no-referrer"
              className="h-10 w-10 shrink-0 rounded-full border border-[#DFD5C5] object-cover"
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#191817] font-display text-sm font-extrabold text-[#F3B34F]">
              {String(fullName || email || 'U').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-extrabold text-[#191817]">
              {fullName || 'Google Account'}
            </p>
            <p className="truncate text-[11px] text-[#5C544D]">{email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50]"
        >
          <LogOut className="h-3.5 w-3.5 text-[#E66B50]" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* 1. Pending Master Admin Invitation Verification */}
      {pendingInvite ? (
        <div className="glass-card-strong rounded-[30px] border-2 border-[#F3B34F]/70 p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F] shadow-[0_14px_28px_-14px_rgba(25,24,23,0.6)]">
              <Crown className="h-7 w-7" />
            </div>
            <p className="text-[11px] font-bold tracking-[0.14em] text-[#B64D36] uppercase">
              MASTER ADMIN INVITATION
            </p>
            <h1 className="font-display text-2xl font-extrabold text-[#191817]">
              Appoint Master Admin {pendingInvite.position}
            </h1>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Your verified Google account matches a pending single-use invitation issued by the
              Primary Master Admin. No elevated privileges are active until you verify and accept
              below.
            </p>
          </div>

          <div className="space-y-2 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-xs">
            <p className="flex justify-between gap-2">
              <span className="text-[#82786F]">Position</span>
              <strong className="text-[#191817]">Master Admin {pendingInvite.position}</strong>
            </p>
            <p className="flex justify-between gap-2">
              <span className="text-[#82786F]">Verified Email</span>
              <strong className="break-all text-[#191817]">{pendingInvite.invited_email}</strong>
            </p>
            <p className="flex justify-between gap-2">
              <span className="text-[#82786F]">Invited By</span>
              <strong className="break-all text-[#191817]">{pendingInvite.invited_by_email}</strong>
            </p>
            <p className="flex justify-between gap-2">
              <span className="text-[#82786F]">Expires</span>
              <strong className="text-[#191817]">{formatDate(pendingInvite.expires_at)}</strong>
            </p>
          </div>

          <div>
            <label htmlFor="master-invite-token" className="mb-1 block text-xs font-bold text-[#24211E]">
              Invitation Token (optional if provided by Primary Master Admin)
            </label>
            <input
              id="master-invite-token"
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste single-use token (optional)"
              className="fb-input font-mono text-xs"
            />
          </div>

          {error ? (
            <div role="alert" className="flex items-start gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3 text-xs font-semibold text-[#9E3520]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <button
            type="button"
            disabled={busy}
            onClick={handleAcceptInvite}
            className="fb-btn-charcoal w-full min-h-[48px] text-xs"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin text-[#F3B34F]" /> : <CheckCircle2 className="h-4 w-4 text-[#F3B34F]" />}
            <span>Verify Google Identity &amp; Activate Master Admin {pendingInvite.position}</span>
          </button>
        </div>
      ) : null}

      {/* 2. Revoked Normal Admin */}
      {ownProfile?.status === 'revoked' ? (
        <div className="glass-card-strong rounded-[30px] p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#DC2626]">
            <Ban className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#DC2626] uppercase">
            ACCESS REVOKED
          </p>
          <h2 className="font-display text-xl font-extrabold text-[#191817]">
            Your Admin Access Has Been Revoked
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Your historical records are preserved, but administrative access is disabled. Only a
            Master Admin can reinstate this account.
          </p>
          {ownProfile.status_reason ? (
            <div className="rounded-[18px] border border-[#DC2626]/30 bg-[#FEF2F2] p-3 text-xs font-medium text-[#7F1D1D]">
              Reason: {ownProfile.status_reason}
            </div>
          ) : null}
          <button
            type="button"
            disabled={refreshing}
            onClick={handleCheckStatus}
            className="fb-btn-cream text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Check Status</span>
          </button>
        </div>
      ) : null}

      {/* 3. Pending Normal Admin Waiting Screen */}
      {ownProfile?.status === 'pending' && !pendingInvite ? (
        <div className="glass-card-strong rounded-[30px] p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF7E6] text-[#B45309]">
            <Clock className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#B45309] uppercase">
            AWAITING APPROVAL
          </p>
          <h2 className="font-display text-xl font-extrabold text-[#191817]">
            Admin Request Submitted
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Your Google-verified Admin registration is waiting for a Master Admin to review your
            identity and assign your module permissions.
          </p>
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-left text-xs space-y-1">
            <p><span className="text-[#82786F]">Name:</span> <strong className="text-[#191817]">{ownProfile.full_name}</strong></p>
            <p><span className="text-[#82786F]">Email:</span> <strong className="text-[#191817]">{ownProfile.email}</strong></p>
            {ownProfile.mobile_number ? (
              <p><span className="text-[#82786F]">Mobile:</span> <strong className="text-[#191817] tabular-nums">{ownProfile.mobile_number}</strong></p>
            ) : null}
            <p><span className="text-[#82786F]">Submitted:</span> <strong className="text-[#191817]">{formatDate(ownProfile.registered_at)}</strong></p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleCheckStatus}
            className="fb-btn-coral text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Checking...' : 'Check Approval Status'}</span>
          </button>
        </div>
      ) : null}

      {/* 4. Rejected Normal Admin */}
      {ownProfile?.status === 'rejected' && !resubmitting && !pendingInvite ? (
        <div className="glass-card-strong rounded-[30px] p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCEAE6] text-[#9E3520]">
            <XCircle className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#9E3520] uppercase">
            REQUEST NOT APPROVED
          </p>
          <h2 className="font-display text-xl font-extrabold text-[#191817]">
            Admin Request Rejected
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            A Master Admin declined your previous Admin request.
          </p>
          {ownProfile.status_reason ? (
            <div className="rounded-[18px] border border-[#E66B50]/40 bg-[#FCEAE6] p-3 text-xs font-medium text-[#9E3520]">
              Reason: {ownProfile.status_reason}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setResubmitting(true)}
            className="fb-btn-charcoal text-xs"
          >
            <span>Edit &amp; Resubmit Request</span>
          </button>
        </div>
      ) : null}

      {/* 5. Registration Form (new applicant or resubmission) */}
      {!pendingInvite && (!ownProfile || resubmitting) ? (
        <form
          onSubmit={handleSubmitForm}
          className="glass-card-strong rounded-[30px] p-6 sm:p-8 space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
              ADMIN REGISTRATION
            </p>
            <h1 className="font-display text-2xl font-extrabold text-[#191817]">
              Request Coordinator Access
            </h1>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Submit your details below. A Master Admin will review your request and assign only
              the specific modules you are authorized to operate.
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-[11px] text-[#5C544D]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
            <span>
              Submitting a request does not grant access. Approved normal Admins receive
              granular module permissions assigned by a Master Admin.
            </span>
          </div>

          <div className="space-y-3.5">
            <div>
              <label htmlFor="adm-reg-email" className="mb-1 block text-xs font-bold text-[#24211E]">
                Verified Google Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                <input
                  id="adm-reg-email"
                  type="email"
                  value={email}
                  readOnly
                  disabled
                  className="fb-input bg-[#EDE5D8] pl-10 text-xs font-semibold text-[#5C544D]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="adm-reg-name" className="mb-1 block text-xs font-bold text-[#24211E]">
                Full Name *
              </label>
              <input
                id="adm-reg-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="fb-input text-xs font-medium"
              />
            </div>

            <div>
              <label htmlFor="adm-reg-mobile" className="mb-1 block text-xs font-bold text-[#24211E]">
                Mobile Number (optional)
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                <input
                  id="adm-reg-mobile"
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="e.g. 9876543210 or +919876543210"
                  className="fb-input pl-10 text-xs font-medium tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="adm-reg-notes" className="mb-1 block text-xs font-bold text-[#24211E]">
                Role / Responsibility Note (optional)
              </label>
              <textarea
                id="adm-reg-notes"
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Helping with hostel approvals or kitchen packing..."
                className="fb-input resize-none text-xs"
              />
            </div>
          </div>

          {error ? (
            <div role="alert" className="flex items-start gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3 text-xs font-semibold text-[#9E3520]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {resubmitting ? (
              <button
                type="button"
                onClick={() => setResubmitting(false)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
            ) : null}
            <button type="submit" disabled={busy} className="fb-btn-coral flex-1 min-h-[46px] text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>{resubmitting ? 'Resubmit Admin Request' : 'Submit Admin Request'}</span>
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
