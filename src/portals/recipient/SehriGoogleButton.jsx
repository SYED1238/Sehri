import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, Sparkles } from 'lucide-react';
import { GoogleLogoIcon } from '../../components/GlassUI';

/**
 * Primary Google CTA button that stays visually anchored as "Continue with Google"
 * while playing a smooth morphing shimmer animation inviting users to
 * "Start registration for your Sehri".
 */
export function SehriGoogleButton({ oauthStarting, onClick }) {
  const [showSehriPrompt, setShowSehriPrompt] = useState(false);
  const [shimmerRun, setShimmerRun] = useState(0);

  useEffect(() => {
    if (oauthStarting) return undefined;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
      setShowSehriPrompt(false);
      return undefined;
    }

    const delayMs = showSehriPrompt ? 3200 : 2300;
    const timer = window.setTimeout(() => {
      setShowSehriPrompt((prev) => !prev);
      setShimmerRun((n) => n + 1);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [showSehriPrompt, oauthStarting]);

  const activeSehri = !oauthStarting && showSehriPrompt;

  return (
    <div className="group relative inline-flex max-w-full rounded-full p-[1.5px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.985]">
      {/* Soft breathing pre-dawn coral & amber halo */}
      <span
        aria-hidden="true"
        className={`sehri-cta-glow pointer-events-none absolute -inset-1 rounded-full transition-opacity duration-700 ${
          activeSehri ? 'opacity-90' : 'opacity-45'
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
        disabled={oauthStarting}
        onClick={onClick}
        aria-label={
          oauthStarting
            ? 'Redirecting to Google'
            : 'Continue with Google — Start registration for your Sehri'
        }
        className={`relative z-10 inline-flex min-h-[48px] max-w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full bg-[#FFFFFF] px-3.5 py-2.5 text-[11.5px] font-semibold text-[#191817] transition-all duration-300 hover:bg-[#FFFDF9] disabled:cursor-not-allowed disabled:opacity-75 min-[360px]:text-[12px] min-[390px]:px-4 min-[390px]:text-[13px] sm:min-h-[52px] sm:gap-3 sm:px-6 sm:text-[14.5px] ${
          activeSehri
            ? 'shadow-[0_14px_30px_-14px_rgba(230,107,80,0.42)]'
            : 'shadow-[0_10px_24px_-12px_rgba(25,24,23,0.22)]'
        }`}
      >
        {/* Silky diagonal pearl-gold shimmer sweep synced with transitions */}
        {!oauthStarting && shimmerRun > 0 ? (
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
            activeSehri
              ? 'scale-105 bg-[#FFF3EC] ring-1 ring-[#E66B50]/25'
              : 'bg-[#FAF7F1] ring-1 ring-[#EDE5D8]'
          }`}
        >
          {oauthStarting ? (
            <Loader2 className="h-4.5 w-4.5 animate-spin text-[#E66B50] sm:h-5 sm:w-5" />
          ) : (
            <GoogleLogoIcon className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5" />
          )}
        </span>

        {/* Kinetic label slot with fixed footprint via CSS Grid overlap */}
        {oauthStarting ? (
          <span className="relative z-10 font-display font-bold tracking-[-0.015em] text-[#191817]">
            Redirecting to Google...
          </span>
        ) : (
          <span className="relative z-10 inline-grid min-w-0 items-center overflow-hidden py-0.5">
            {/* Phase 0: Continue with Google */}
            <span
              aria-hidden={activeSehri}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                activeSehri
                  ? 'pointer-events-none -translate-y-3 scale-[0.96] opacity-0 blur-[3px]'
                  : 'translate-y-0 scale-100 opacity-100 blur-0'
              }`}
            >
              <span className="font-display font-bold tracking-[-0.015em] text-[#191817]">
                Continue with Google
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-[#82786F] transition-transform duration-300 group-hover:translate-x-0.5 sm:h-4 sm:w-4"
                aria-hidden="true"
              />
            </span>

            {/* Phase 1: Start registration for your Sehri */}
            <span
              aria-hidden={!activeSehri}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:gap-2 ${
                activeSehri
                  ? 'translate-y-0 scale-100 opacity-100 blur-0'
                  : 'pointer-events-none translate-y-3 scale-[0.96] opacity-0 blur-[3px]'
              }`}
            >
              <span className="font-display font-bold tracking-[-0.015em] text-[#191817]">
                Start registration for{' '}
                <span className="sehri-gradient-text font-extrabold">your Sehri</span>
              </span>
              <Sparkles
                className={`h-3.5 w-3.5 shrink-0 text-[#E66B50] transition-transform duration-700 sm:h-4 sm:w-4 ${
                  activeSehri ? 'sehri-sparkle-twinkle opacity-100' : '-rotate-45 scale-75 opacity-0'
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
