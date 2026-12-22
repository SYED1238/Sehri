import React from 'react';

/**
 * Divided 3-segment live progress bar matching the Android notification bar:
 *   Segment 1 — Orange (#F97316): Preparing (Student) / Pickup (Rider)
 *   Segment 2 — Amber  (#F59E0B): Dispatch / On the Way
 *   Segment 3 — Green  (#10B981): Delivered
 */
export function LiveProgressBar({
  progress,
  dark = true,
  compact = false,
  className = '',
}) {
  if (!progress) return null;

  const seg1 = Math.max(0, Math.min(100, Number(progress.segPreparing) || 0));
  const seg2 = Math.max(0, Math.min(100, Number(progress.segDispatch) || 0));
  const seg3 = Math.max(0, Math.min(100, Number(progress.segDelivered) || 0));
  const [label1 = 'Preparing', label2 = 'Dispatch', label3 = 'Delivered'] =
    Array.isArray(progress.labels) ? progress.labels : [];

  const trackBg = dark ? 'bg-white/15' : 'bg-[#E5DFD6]';
  const mutedText = dark ? 'text-[#FAF7F1]/50' : 'text-[#82786F]';
  const barHeight = compact ? 'h-1.5' : 'h-2';

  return (
    <div
      className={`w-full ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.max(0, Math.min(100, Number(progress.totalProgress) || 0))}
      aria-label={progress.label || 'Delivery progress'}
    >
      <div className="grid grid-cols-3 gap-1.5">
        <div className={`${barHeight} overflow-hidden rounded-full ${trackBg}`}>
          <div
            className="h-full rounded-full bg-[#F97316] transition-all duration-500 ease-out"
            style={{ width: `${seg1}%` }}
          />
        </div>
        <div className={`${barHeight} overflow-hidden rounded-full ${trackBg}`}>
          <div
            className="h-full rounded-full bg-[#F59E0B] transition-all duration-500 ease-out"
            style={{ width: `${seg2}%` }}
          />
        </div>
        <div className={`${barHeight} overflow-hidden rounded-full ${trackBg}`}>
          <div
            className="h-full rounded-full bg-[#10B981] transition-all duration-500 ease-out"
            style={{ width: `${seg3}%` }}
          />
        </div>
      </div>

      <div className={`mt-1.5 grid grid-cols-3 gap-1.5 ${compact ? 'text-[9.5px]' : 'text-[10px]'} font-bold tracking-[0.04em]`}>
        <span className={`truncate text-left ${seg1 > 0 ? (dark ? 'text-[#FB923C]' : 'text-[#EA580C]') : mutedText}`}>
          {label1}
        </span>
        <span className={`truncate text-center ${seg2 > 0 ? (dark ? 'text-[#FBBF24]' : 'text-[#D97706]') : mutedText}`}>
          {label2}
        </span>
        <span className={`truncate text-right ${seg3 > 0 ? (dark ? 'text-[#34D399]' : 'text-[#059669]') : mutedText}`}>
          {label3}
        </span>
      </div>
    </div>
  );
}
