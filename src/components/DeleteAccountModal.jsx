import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { GlassModal } from './GlassUI';

export function DeleteAccountModal({ open, onClose, userRecord, onConfirmDelete }) {
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setConfirmText('');
      setError('');
      setDeleting(false);
    }
  }, [open]);

  const isConfirmed = confirmText.trim() === 'DELETE';

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!isConfirmed || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await onConfirmDelete();
    } catch (err) {
      setError(err?.message || 'Unable to delete account right now. Please try again.');
      setDeleting(false);
    }
  };

  return (
    <GlassModal
      open={open}
      onClose={deleting ? undefined : onClose}
      eyebrow="ACCOUNT & DATA REMOVAL"
      title="Delete Account Permanently"
      subtitle={userRecord ? `${userRecord.full_name} (${userRecord.email})` : undefined}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className="flex items-start gap-3 rounded-[20px] border border-[#DC2626]/35 bg-[#FEF2F2] p-4 text-xs leading-relaxed text-[#7F1D1D]">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div className="space-y-1.5">
            <p className="font-display text-sm font-extrabold text-[#991B1B]">
              This action is immediate and permanent
            </p>
            <p>
              Deleting your <strong>Markaz Sehri</strong> account permanently removes:
            </p>
            <ul className="list-disc space-y-1 pl-4 font-medium">
              <li>
                Your profile details (full name, Google email, phone number
                {userRecord?.college || userRecord?.qualification || userRecord?.profession
                  ? ', profile/academic details'
                  : ''})
              </li>
              <li>Your hostel assignment and approval status</li>
              <li>All 30-day Ramadan calendar availability records</li>
            </ul>
            <p className="pt-0.5 font-semibold">
              You will be signed out immediately and your session will be cleared. This cannot be
              undone.
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="delete-account-confirm-input"
            className="mb-1.5 block text-xs font-bold text-[#24211E]"
          >
            Type <span className="font-mono font-extrabold text-[#DC2626]">DELETE</span> to confirm
            permanent removal:
          </label>
          <input
            id="delete-account-confirm-input"
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Type DELETE"
            autoComplete="off"
            disabled={deleting}
            className="fb-input font-mono text-sm font-bold tracking-wider uppercase"
          />
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-[16px] border border-[#DC2626]/40 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
          >
            {error}
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="fb-btn-cream text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isConfirmed || deleting}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white shadow-[0_12px_24px_-12px_rgba(220,38,38,0.7)] transition hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {deleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            <span>
              {deleting ? 'Deleting Account...' : 'Permanently Delete My Account'}
            </span>
          </button>
        </div>
      </form>
    </GlassModal>
  );
}
