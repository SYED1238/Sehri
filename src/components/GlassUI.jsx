import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Megaphone, RefreshCw, X } from 'lucide-react';

export function GoogleLogoIcon({ className = 'h-5 w-5 shrink-0' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

const BADGE_STYLES = {
  approved: 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]',
  ready: 'border-[#E66B50]/45 bg-[#E66B50]/14 text-[#B64D36]',
  taken: 'border-[#D9822B]/45 bg-[#FFF4E2] text-[#9A5810]',
  delivered: 'border-[#DFD5C5] bg-[#191817] text-[#FAF7F1]',
  completed: 'border-[#DFD5C5] bg-[#191817] text-[#FAF7F1]',
  pending: 'border-[#F3B34F]/55 bg-[#F3B34F]/18 text-[#8B5A12]',
  preparing: 'border-[#DFD5C5] bg-[#EDE5D8] text-[#5C544D]',
  rejected: 'border-[#E66B50]/45 bg-[#FCEAE6] text-[#9E3520]',
  suspended: 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]',
  revoked: 'border-[#DC2626]/45 bg-[#FEF2F2] text-[#991B1B]',
  student: 'border-[#DFD5C5] bg-[#FAF7F1] text-[#24211E]',
  guide: 'border-[#E66B50]/35 bg-[#FFF2EE] text-[#B64D36]',
};

const BADGE_LABELS = {
  approved: 'Approved',
  ready: 'Available for Pickup',
  taken: 'On the Way',
  delivered: 'Delivered',
  completed: 'Delivered',
  pending: 'Pending Approval',
  preparing: 'Preparing',
  rejected: 'Not Approved',
  suspended: 'Suspended',
  revoked: 'Revoked',
  student: 'Student',
  guide: 'Guide',
};

export function StatusBadge({ status, label, className = '' }) {
  const key = String(status || '').toLowerCase();
  const style = BADGE_STYLES[key] || 'border-[#DFD5C5] bg-[#FAF7F1] text-[#24211E]';
  const text = label || BADGE_LABELS[key] || status;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-0.5 text-[11px] font-bold tracking-[0.01em] ${style} ${className}`}
    >
      {key === 'ready' || key === 'pending' || key === 'taken' ? (
        <span
          className={`fb-pulse-dot h-1.5 w-1.5 shrink-0 rounded-full ${
            key === 'ready' ? 'bg-[#E66B50]' : 'bg-[#D9822B]'
          }`}
        />
      ) : null}
      {text}
    </span>
  );
}

/**
 * Thumb-friendly FoodBliz-styled mobile bottom pill navigation bar.
 */
export function MobileBottomNav({ items, activeId, onChange }) {
  const compact = items.length > 5;
  const scrollable = items.length > 6;
  const activeBtnRef = useRef(null);

  useEffect(() => {
    if (scrollable && activeBtnRef.current) {
      activeBtnRef.current.scrollIntoView?.({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [activeId, scrollable]);

  return (
    <nav
      aria-label="Portal sections"
      className="no-print fixed right-3 bottom-3 left-3 z-40 sm:hidden pb-safe"
    >
      <div className="relative mx-auto max-w-lg">
        <div
          className={`flex items-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1]/95 shadow-[0_18px_40px_-14px_rgba(25,24,23,0.28)] backdrop-blur-md ${
            scrollable
              ? 'justify-start gap-0.5 overflow-x-auto p-1 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
              : compact
                ? 'justify-around gap-0.5 p-1'
                : 'mx-auto max-w-md justify-around gap-1 p-1.5'
          }`}
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                ref={active && scrollable ? activeBtnRef : undefined}
                onClick={() => onChange(item.id)}
                className={`relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-full py-1 font-bold transition-all duration-200 ${
                  scrollable
                    ? 'min-w-[60px] shrink-0 px-1.5 text-[9.5px]'
                    : compact
                      ? 'min-w-0 flex-1 px-1 text-[9.5px]'
                      : 'min-w-0 flex-1 px-2 text-[11px]'
                } ${
                  active
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-[0_10px_20px_-10px_rgba(25,24,23,0.55)]'
                    : 'text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#F3B34F]' : ''}`} />
                <span className="max-w-full truncate">{item.label}</span>
                {item.badge > 0 ? (
                  <span
                    className={`absolute top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E66B50] px-1 text-[10px] font-extrabold text-[#FAF7F1] ${
                      compact ? 'right-1' : 'right-2.5'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {scrollable ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-px right-px bottom-px w-8 rounded-r-full bg-gradient-to-l from-[#FAF7F1] via-[#FAF7F1]/80 to-transparent"
          />
        ) : null}
      </div>
    </nav>
  );
}

export function GlassModal({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  maxWidth = 'max-w-lg',
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-fullscreen-map-overlay="true"]')) return;
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-[#191817]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[30px] border border-[#DFD5C5] bg-[#FAF7F1] shadow-2xl sm:rounded-[30px] ${maxWidth}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DFD5C5] px-6 py-5">
          <div>
            {eyebrow ? (
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#E66B50]">
                {eyebrow}
              </p>
            ) : null}
            <h3 className="font-display text-[20px] font-extrabold tracking-[-0.025em] text-[#191817]">
              {title}
            </h3>
            {subtitle ? <p className="mt-0.5 text-[13px] text-[#5C544D]">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7] text-[#191817] transition-colors hover:bg-[#EDE5D8]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

/**
 * High-visibility Markaz Coordinator broadcast banner for Recipients & Riders.
 */
export function AnnouncementBanner({ notice, className = '' }) {
  const text = String(notice || '').trim();
  if (!text) return null;

  return (
    <div
      role="status"
      className={`flex items-start gap-3 rounded-[22px] border border-[#E66B50]/40 bg-[#FFF2EE] px-4 py-3 text-[#191817] shadow-sm ${className}`}
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E66B50] text-[#FAF7F1]">
        <Megaphone className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-extrabold tracking-[0.12em] text-[#B64D36] uppercase">
          Markaz Kitchen Notice
        </p>
        <p className="mt-0.5 text-xs font-semibold leading-relaxed text-[#24211E] sm:text-sm">
          {text}
        </p>
      </div>
    </div>
  );
}

/**
 * Auth / hydration loading card with delayed Retry & Back-to-Sign-In escape hatch
 * so users on slow mobile links are never trapped on a spinner indefinitely.
 */
export function AuthLoadingCard({
  eyebrow = 'Markaz Sehri',
  title = 'Completing Google Sign-In...',
  subtitle = 'Verifying your account and hostel registration.',
  onRetry,
  onCancel,
  cancelLabel = 'Back to Sign-In',
  slowAfterMs = 5000,
}) {
  const [slow, setSlow] = useState(false);

  const hasActions = Boolean(onRetry || onCancel);

  useEffect(() => {
    setSlow(false);
    if (!hasActions) return undefined;
    const timer = window.setTimeout(() => setSlow(true), slowAfterMs);
    return () => window.clearTimeout(timer);
  }, [title, slowAfterMs, hasActions]);

  return (
    <div className="mx-auto max-w-md py-12 sm:py-20">
      <div className="glass-card-strong rounded-[32px] p-8 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7]">
          <Loader2 className="h-6 w-6 animate-spin text-[#E66B50]" />
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
            {eyebrow}
          </p>
          <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#191817]">
            {title}
          </h2>
          {subtitle ? (
            <p className="text-xs leading-relaxed text-[#5C544D]">{subtitle}</p>
          ) : null}
        </div>
        {slow && (onRetry || onCancel) ? (
          <div className="space-y-3 border-t border-[#DFD5C5] pt-4">
            <p className="text-[11.5px] font-medium text-[#8B5A12]">
              Taking longer than usual — your connection looks slow.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="fb-btn-coral inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
              ) : null}
              {onCancel ? (
                <button
                  type="button"
                  onClick={onCancel}
                  className="fb-btn-cream min-h-[40px] px-4 py-2 text-xs"
                >
                  {cancelLabel}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
