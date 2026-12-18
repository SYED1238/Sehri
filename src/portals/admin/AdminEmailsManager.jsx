import React, { useState } from 'react';
import { MailPlus, ShieldCheck, Trash2, UserPlus } from 'lucide-react';

export function AdminEmailsManager({
  authorizedEmails = [],
  currentAdminEmail,
  onUpdateSettings,
  compact = false,
}) {
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [error, setError] = useState('');

  const handleAddAdminEmails = async (e) => {
    e.preventDefault();
    setError('');
    const candidates = newAdminEmail
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (candidates.length === 0) {
      setError('Please enter an email address.');
      return;
    }

    const invalid = candidates.filter((c) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c));
    if (invalid.length > 0) {
      setError(`Invalid email format: ${invalid.join(', ')}`);
      return;
    }

    const existingSet = new Set(authorizedEmails.map((em) => String(em || '').toLowerCase()));
    const fresh = candidates.filter((c) => !existingSet.has(c));

    if (fresh.length === 0) {
      setError('That email is already an authorized admin.');
      return;
    }

    const nextList = Array.from(
      new Set([...authorizedEmails.map((em) => String(em || '').toLowerCase()), ...fresh])
    );
    const saved = await onUpdateSettings(
      { authorized_admin_emails: nextList },
      `Added ${fresh.join(', ')} — they can now sign into Admin Portal`
    );
    if (saved !== false) {
      setNewAdminEmail('');
    }
  };

  const handleRemoveAdminEmail = (emailToRemove) => {
    if (authorizedEmails.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Remove admin portal access for ${emailToRemove}?`)
    ) {
      return;
    }
    const nextList = authorizedEmails.filter(
      (e) => String(e || '').toLowerCase() !== String(emailToRemove || '').toLowerCase()
    );
    onUpdateSettings({ authorized_admin_emails: nextList }, `Removed admin access for ${emailToRemove}`);
  };

  return (
    <div className="space-y-4">
      {!compact ? (
        <div>
          <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
            Authorized Admin Emails
          </h2>
          <p className="text-xs text-[#5C544D]">
            Add coordinator email addresses below. Any email on this list can sign in at{' '}
            <code className="rounded bg-[#EDE5D8] px-1.5 py-0.5 font-bold text-[#191817]">
              /admin
            </code>{' '}
            (via Google Sign-In, Magic Link, or demo login).
          </p>
        </div>
      ) : null}

      <form onSubmit={handleAddAdminEmails} className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={newAdminEmail}
            onChange={(e) => {
              setNewAdminEmail(e.target.value);
              if (error) setError('');
            }}
            placeholder="Add admin email(s), e.g. bilal@markaz.org"
            className="fb-input flex-1 text-xs font-medium"
            aria-label="New admin email"
          />
          <button type="submit" className="fb-btn-coral shrink-0 px-5 text-xs">
            <MailPlus className="h-4 w-4" />
            <span>Add Admin</span>
          </button>
        </div>
        {error ? <p className="text-xs font-semibold text-[#D4583D]">{error}</p> : null}
        <p className="text-[11px] text-[#82786F]">
          Tip: You can add one email or multiple comma-separated emails at once.
        </p>
      </form>

      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
          <ShieldCheck className="h-3.5 w-3.5 text-[#E66B50]" />
          <span>Active Admin Allowlist ({authorizedEmails.length})</span>
        </p>

        <ul className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
          {authorizedEmails.map((email) => {
            const isSelf =
              String(email || '').toLowerCase() === String(currentAdminEmail || '').toLowerCase();
            const isLast = authorizedEmails.length <= 1;
            return (
              <li
                key={email}
                className="flex items-center justify-between gap-2 rounded-[18px] border border-[#DFD5C5] bg-[#FFFFFF] px-4 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
                    <UserPlus className="h-3.5 w-3.5 text-[#E66B50]" />
                  </span>
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-bold text-[#191817]">{email}</span>
                    {isSelf ? (
                      <span className="text-[10px] font-bold text-[#E66B50]">
                        Signed in now
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-[#5C544D]">
                        Can sign into /admin
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isLast || isSelf}
                  onClick={() => handleRemoveAdminEmail(email)}
                  title={
                    isLast
                      ? 'At least one admin email is required'
                      : isSelf
                        ? 'Cannot remove your active session email'
                        : 'Remove admin email'
                  }
                  className="cursor-pointer rounded-full p-2 text-[#D4583D] transition hover:bg-[#FCEAE6] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label={`Remove ${email}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
