import React, { useState } from 'react';
import { Building2, Hash, DoorOpen } from 'lucide-react';
import { getQualificationOption } from '../../../utils/studentUtils';

export function StepInstitution({ form, onChangeField }) {
  const [touched, setTouched] = useState(false);
  const qualOpt = getQualificationOption(form.qualification);
  const isSchool = qualOpt?.id === 'sslc';
  const isPuc = qualOpt?.id === 'puc';

  const institutionError =
    touched && !String(form.institutionName || '').trim()
      ? 'Please enter your school, college, university, or institution name.'
      : '';

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
          {isSchool ? 'School / Institution Information' : 'Institution Information'}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[#5C544D] sm:text-sm">
          Type your full {isSchool ? 'school' : isPuc ? 'PU college' : 'college or university'} name
          below. Any institution is accepted — you are not restricted to a preset list.
        </p>
      </div>

      <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 sm:p-5 space-y-4">
        <div>
          <label
            htmlFor="onboarding-institution-name"
            className="mb-1.5 block text-xs font-bold text-[#24211E]"
          >
            School / College / University / Institution Name *
          </label>
          <div className="relative">
            <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              id="onboarding-institution-name"
              type="text"
              value={form.institutionName}
              onChange={(e) => {
                onChangeField('institutionName', e.target.value);
                if (!touched) setTouched(true);
              }}
              onBlur={() => setTouched(true)}
              placeholder={
                isSchool
                  ? 'e.g. National Public School, Al-Ameen High School'
                  : isPuc
                    ? 'e.g. St. Josephs Pre-University College, Mount Carmel PU'
                    : "e.g. BMS College of Engineering, St. John's Medical, Christ University"
              }
              className={`fb-input pl-10 ${institutionError ? 'border-[#E66B50]' : ''}`}
              aria-invalid={Boolean(institutionError)}
              required
            />
          </div>
          {institutionError ? (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-[#B64D36]">
              {institutionError}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="onboarding-student-id"
              className="mb-1.5 block text-xs font-bold text-[#24211E]"
            >
              Student ID / USN / Roll Number (Optional)
            </label>
            <div className="relative">
              <Hash className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                id="onboarding-student-id"
                type="text"
                value={form.studentId}
                onChange={(e) => onChangeField('studentId', e.target.value)}
                placeholder="e.g. 1BM24CS045"
                className="fb-input pl-10"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="onboarding-room-number"
              className="mb-1.5 block text-xs font-bold text-[#24211E]"
            >
              Room / Block / Floor (Optional)
            </label>
            <div className="relative">
              <DoorOpen className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                id="onboarding-room-number"
                type="text"
                value={form.roomNumber}
                onChange={(e) => onChangeField('roomNumber', e.target.value)}
                placeholder="e.g. Room 204, B-Block"
                className="fb-input pl-10"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
