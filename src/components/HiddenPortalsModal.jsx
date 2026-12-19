import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bike, ShieldCheck } from 'lucide-react';
import { GlassModal } from './GlassUI';

export function HiddenPortalsModal({ open, onClose }) {
  const navigate = useNavigate();

  const goToPortal = (path) => {
    onClose?.();
    navigate(path);
  };

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      eyebrow="MARKAZ ACCESS"
      title="Select Portal"
      subtitle="Restricted access for volunteer riders and Markaz coordinators."
      maxWidth="max-w-md"
    >
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => goToPortal('/rider')}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[20px] border border-[#DFD5C5] bg-[#FFFFFF] p-4 text-left transition hover:border-[#E66B50] hover:bg-[#FFF4F1]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
              <Bike className="h-5 w-5 text-[#E66B50]" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold text-[#191817]">
                Rider Sign In
              </p>
              <p className="text-xs text-[#5C544D]">Google Sign-In volunteer rider portal</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#82786F]" />
        </button>

        <button
          type="button"
          onClick={() => goToPortal('/admin')}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[20px] border border-[#2C2824] bg-[#191817] p-4 text-left transition hover:bg-[#2E2A27]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E66B50] text-[#FAF7F1]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold text-[#FAF7F1]">
                Admin Sign In
              </p>
              <p className="text-xs text-[#FAF7F1]/70">Registered coordinator portal</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#F3B34F]" />
        </button>
      </div>
    </GlassModal>
  );
}
