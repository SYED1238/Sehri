import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, Sparkles } from 'lucide-react';
import { GoogleLogoIcon } from './GlassUI';

/**
 * Shared animated Google OAuth button used on both the Recipient landing page
 * and the Admin login gate. Preserves the primary Google CTA label while
 * playing a smooth morphing shimmer animation into a contextual prompt.
 */
export function AnimatedGoogleButton({
  loading = false,
  loadingLabel = 'Redirecting to Google...',
  primaryLabel = 'Continue with Google',
  secondaryPrefix = 'Start registration for',
  secondaryHighlight = 'your Sehri',
  fullWidth = false,
  onClick,
}) {
  const [showSecondaryPrompt, setShowSecondaryPrompt] = useState(false);
  const [shimmerRun, setShimmerRun] = useState(0);

  useEffect(() => {
    if (loading) return undefined;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
      setShowSecondaryPrompt(false);
      return undefined;
    }

    const delayMs = showSecondaryPrompt ? 3200 : 2300;
    const timer = window.setTimeout(() => {
      setShowSecondaryPrompt((prev) => !prev);
      setShimmerRun((n) => n + 1);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [showSecondaryPrompt, loading]);

  const activeSecondary = !loading && showSecondaryPrompt;

  return (
    <div
      className={`group relative max-w-full rounded-full p-[1.5px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.985] ${
        fullWidth ? 'flex w-full' : 'inline-flex'
      }`}
    >
      {/* Soft breathing pre-dawn coral & amber halo */}
      <span
        aria-hidden="true"
        className={`sehri-cta-glow pointer-events-none absolute -inset-1 rounded-full transition-opacity duration-700 ${
          activeSecondary ? 'opacity-90' : 'opacity-45'
        }`}
      />

      {/* Revolving luminous coral-amber comet border */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
      >
        <span className="sehri-cta-border-spin" />
      </span>

      <button
        type="button"
        disabled={loading}
        onClick={onClick}
        aria-label={
          loading ? loadingLabel : `${primaryLabel} — ${secondaryPrefix} ${secondaryHighlight}`
        }
        className={`relative z-10 inline-flex min-h-[48px] max-w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full bg-[#FFFFFF] px-3.5 py-2.5 text-[11.5px] font-semibold text-[#191817] transition-all duration-300 hover:bg-[#FFFDF9] disabled:cursor-not-allowed disabled:opacity-75 min-[360px]:text-[12px] min-[390px]:px-4 min-[390px]:text-[13px] sm:min-h-[52px] sm:gap-3 sm:px-6 sm:text-[14.5px] ${
          fullWidth ? 'w-full' : ''
        } ${
          activeSecondary
            ? 'shadow-[0_14px_30px_-14px_rgba(230,107,80,0.42)]'
            : 'shadow-[0_10px_24px_-12px_rgba(25,24,23,0.22)]'
        }`}
      >
        {/* Silky diagonal pearl-gold shimmer sweep synced with transitions */}
        {!loading && shimmerRun > 0 ? (
          <span
            key={shimmerRun}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
          >
            <span className="sehri-cta-shimmer" />
          </span>
        ) : null}

        {/* Anchored Google icon well */}
        <span
          className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-all duration-500 sm:h-8 sm:w-8 ${
            activeSecondary
              ? 'scale-105 bg-[#FFF3EC] ring-1 ring-[#E66B50]/25'
              : 'bg-[#FAF7F1] ring-1 ring-[#EDE5D8]'
          }`}
        >
          {loading ? (
            <Loader2 className="h-4.5 w-4.5 animate-spin text-[#E66B50] sm:h-5 sm:w-5" />
          ) : (
            <GoogleLogoIcon className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5" />
          )}
        </span>

        {/* Kinetic label slot with fixed footprint via CSS Grid overlap */}
        {loading ? (
          <span className="relative z-10 font-display font-bold tracking-[-0.015em] text-[#191817]">
            {loadingLabel}
          </span>
        ) : (
          <span className="relative z-10 inline-grid min-w-0 items-center overflow-hidden py-0.5">
            {/* Phase 0: Primary Google label */}
            <span
              aria-hidden={activeSecondary}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                activeSecondary
                  ? 'pointer-events-none -translate-y-3 scale-[0.96] opacity-0 blur-[3px]'
                  : 'translate-y-0 scale-100 opacity-100 blur-0'
              }`}
            >
              <span className="font-display font-bold tracking-[-0.015em] text-[#191817]">
                {primaryLabel}
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-[#82786F] transition-transform duration-300 group-hover:translate-x-0.5 sm:h-4 sm:w-4"
                aria-hidden="true"
              />
            </span>

            {/* Phase 1: Animated contextual prompt */}
            <span
              aria-hidden={!activeSecondary}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:gap-2 ${
                activeSecondary
                  ? 'translate-y-0 scale-100 opacity-100 blur-0'
                  : 'pointer-events-none translate-y-3 scale-[0.96] opacity-0 blur-[3px]'
              }`}
            >
              <span className="font-display font-bold tracking-[-0.015em] text-[#191817]">
                {secondaryPrefix}{' '}
                <span className="sehri-gradient-text font-extrabold">{secondaryHighlight}</span>
              </span>
              <Sparkles
                className={`h-3.5 w-3.5 shrink-0 text-[#E66B50] transition-transform duration-700 sm:h-4 sm:w-4 ${
                  activeSecondary
                    ? 'sehri-sparkle-twinkle opacity-100'
                    : '-rotate-45 scale-75 opacity-0'
                }`}
                aria-hidden="true"
              />
            </span>
          </span>
        )}
      </button>
    </div>
  );
}
