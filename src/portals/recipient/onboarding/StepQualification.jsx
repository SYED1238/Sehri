import React from 'react';
import {
  BookOpen,
  Briefcase,
  Check,
  Cpu,
  GraduationCap,
  Library,
  Pill,
  Stethoscope,
  Wrench,
} from 'lucide-react';
import { QUALIFICATION_OPTIONS } from '../../../utils/studentUtils';

const QUALIFICATION_ICONS = {
  sslc: BookOpen,
  puc: Library,
  diploma: Wrench,
  pharmacy: Pill,
  engineering: Cpu,
  medical: Stethoscope,
  other: GraduationCap,
  non_student: Briefcase,
};

export function StepQualification({ selectedQualification, onSelectQualification }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
          Select Your Qualification or Status
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[#5C544D] sm:text-sm">
          Choose the option that matches you best. Next steps adjust automatically so you only see
          relevant fields.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Qualification or status"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
      >
        {QUALIFICATION_OPTIONS.map((opt) => {
          const Icon = QUALIFICATION_ICONS[opt.id] || GraduationCap;
          const active = selectedQualification === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelectQualification(opt.id)}
              className={`group flex cursor-pointer items-center justify-between gap-3 rounded-[20px] border p-4 text-left transition-all duration-150 ${
                active
                  ? 'border-[#E66B50] bg-[#FFF4F1] shadow-sm ring-2 ring-[#E66B50]/20'
                  : 'border-[#DFD5C5] bg-[#FFFFFF] hover:-translate-y-0.5 hover:border-[#E66B50]/55 hover:bg-[#FAF7F1]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition ${
                    active
                      ? 'bg-[#E66B50] text-[#FAF7F1]'
                      : 'bg-[#F5F0E7] text-[#191817] group-hover:bg-[#EDE5D8]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-extrabold text-[#191817]">{opt.label}</p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5C544D]">{opt.subtitle}</p>
                </div>
              </div>

              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                  active
                    ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1]'
                    : 'border-[#DFD5C5] bg-[#FAF7F1]'
                }`}
              >
                {active ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
