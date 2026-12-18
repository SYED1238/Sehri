import React from 'react';
import { Check } from 'lucide-react';

export function OnboardingProgress({
  steps,
  currentStepIndex,
  furthestReachableIndex,
  stepValidity = {},
  onSelectStep,
}) {
  const activeStep = steps[currentStepIndex] || steps[0];
  const progressPct =
    steps.length > 1 ? Math.round((currentStepIndex / (steps.length - 1)) * 100) : 100;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-1 text-[10.5px] font-extrabold tracking-[0.1em] text-[#F3B34F] uppercase tabular-nums">
            Step {currentStepIndex + 1} of {steps.length}
          </span>
          <span className="font-display text-xs font-extrabold text-[#191817] sm:text-sm">
            {activeStep?.label}
          </span>
        </div>
        <span className="text-[11px] font-bold text-[#82786F] tabular-nums">
          {progressPct}% complete
        </span>
      </div>

      {/* Slim track bar for mobile & desktop */}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDE5D8]"
        role="progressbar"
        aria-valuenow={currentStepIndex + 1}
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-label={`Onboarding progress: Step ${currentStepIndex + 1} of ${steps.length}`}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#E66B50] to-[#F3B34F] transition-all duration-300 ease-out"
          style={{ width: `${Math.max(12, ((currentStepIndex + 1) / steps.length) * 100)}%` }}
        />
      </div>

      {/* Step pills */}
      <nav
        aria-label="Onboarding steps"
        className={`grid gap-1.5 sm:flex sm:items-center sm:justify-between sm:gap-2 ${
          steps.length <= 3 ? 'grid-cols-3' : 'grid-cols-4'
        }`}
      >
        {steps.map((step, idx) => {
          const isCurrent = idx === currentStepIndex;
          const isCompleted = idx < currentStepIndex;
          const priorsValid = steps
            .slice(0, idx)
            .every((prior) => stepValidity[prior.id] !== false);
          const canJump = idx <= furthestReachableIndex && idx !== currentStepIndex && priorsValid;

          return (
            <button
              key={step.id}
              type="button"
              disabled={!canJump}
              onClick={() => canJump && onSelectStep(idx)}
              aria-current={isCurrent ? 'step' : undefined}
              className={`flex min-w-0 items-center justify-center gap-1.5 rounded-full border px-2 py-1.5 text-[10.5px] font-bold transition sm:flex-1 sm:px-3 sm:py-2 sm:text-xs ${
                isCurrent
                  ? 'border-[#E66B50] bg-[#FFF4F1] text-[#191817] shadow-sm ring-2 ring-[#E66B50]/18'
                  : isCompleted
                    ? 'cursor-pointer border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A] hover:bg-[#DCF0E5]'
                    : canJump
                      ? 'cursor-pointer border-[#DFD5C5] bg-[#FAF7F1] text-[#5C544D] hover:bg-[#EDE5D8]'
                      : 'cursor-default border-[#DFD5C5]/80 bg-[#F5F0E7] text-[#82786F]'
              }`}
            >
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-extrabold tabular-nums sm:h-5 sm:w-5 sm:text-[10px] ${
                  isCurrent
                    ? 'bg-[#E66B50] text-[#FAF7F1]'
                    : isCompleted
                      ? 'bg-[#17593A] text-white'
                      : 'bg-[#EDE5D8] text-[#5C544D]'
                }`}
              >
                {isCompleted ? <Check className="h-2.5 w-2.5 sm:h-3 sm:w-3" /> : idx + 1}
              </span>
              <span className="truncate">{step.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
