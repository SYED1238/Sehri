import React, { useState } from 'react';
import { Check, CheckCircle2, Info } from 'lucide-react';
import {
  CUSTOM_LEVEL_LABEL,
  DIPLOMA_BRANCHES,
  DIPLOMA_FLEXIBLE_LEVELS,
  DIPLOMA_PRIMARY_LEVELS,
  DIPLOMA_PROGRAMS,
  ENGINEERING_BRANCHES,
  ENGINEERING_LEVELS_BY_PROGRAM,
  ENGINEERING_PROGRAMS,
  getEducationValidationErrors,
  MEDICAL_LEVELS_BY_PROGRAM,
  MEDICAL_PROGRAMS,
  MPHARM_SPECIALIZATIONS,
  MSC_NURSING_SPECIALIZATIONS,
  OTHER_OPTION_LABEL,
  OTHER_SHORT_LABEL,
  OTHER_STUDENT_QUICK_LEVELS,
  PHARMACY_LEVELS_BY_PROGRAM,
  PHARMACY_PROGRAMS,
  PROFESSION_OPTIONS,
  PUC_COMBINATIONS_BY_STREAM,
  PUC_LEVEL_OPTIONS,
  PUC_STREAM_OPTIONS,
} from '../../../utils/studentUtils';
import { SearchableOptionPicker } from './SearchableOptionPicker';

function OptionPillGroup({ label, options, value, onSelect, required = false, columnsClass = 'flex flex-wrap gap-2', error = '' }) {
  return (
    <div className="space-y-2">
      <span className="block text-xs font-bold text-[#24211E]">
        {label}
        {required ? ' *' : ''}
      </span>
      <div className={columnsClass} role="group" aria-label={label}>
        {options.map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(opt)}
              className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[14px] border px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#24211E] hover:border-[#E66B50]/60 hover:bg-[#FAF7F1]'
              }`}
            >
              {active ? <Check className="h-3.5 w-3.5 shrink-0 text-[#F3B34F]" /> : null}
              <span>{opt}</span>
            </button>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="text-xs font-semibold text-[#B64D36]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CustomTextInput({ id, label, value, onChange, placeholder, required = false, error = '', onBlur }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-bold text-[#24211E]">
        {label}
        {required ? ' *' : ''}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`fb-input ${error ? 'border-[#E66B50]' : ''}`}
        aria-invalid={Boolean(error)}
      />
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-semibold text-[#B64D36]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function StepEducationDetails({
  form,
  onChangeField,
  onChangeNested,
  onBatchNested,
}) {
  const [touched, setTouched] = useState({});
  const markTouched = (key) => setTouched((prev) => ({ ...prev, [key]: true }));
  const validationErrors = getEducationValidationErrors(form);
  const fieldError = (key) => (touched[key] ? validationErrors[key] || '' : '');

  const qual = form.qualification;

  // A. SSLC / SLC
  if (qual === 'sslc') {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            SSLC / SLC Details
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Your school class level is automatically set below.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
            <p className="text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
              Qualification
            </p>
            <p className="mt-1 font-display text-base font-extrabold text-[#191817]">
              SSLC / SLC
            </p>
          </div>
          <div className="rounded-[20px] border border-[#B9DBC9] bg-[#EAF6EF] p-4">
            <p className="text-[10.5px] font-bold tracking-[0.12em] text-[#17593A] uppercase">
              Current Class
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-display text-base font-extrabold text-[#17593A]">
              <CheckCircle2 className="h-4 w-4" />
              <span>Class 10 / SSLC</span>
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] px-4 py-3 text-xs text-[#5C544D]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
          <span>
            No college branch or semester details are needed for SSLC / SLC. Click Continue to
            enter your school name.
          </span>
        </div>
      </div>
    );
  }

  // B. PUC
  if (qual === 'puc') {
    const combos = PUC_COMBINATIONS_BY_STREAM[form.puc.stream] || [];
    const comboRequired = form.puc.stream === 'Science' || form.puc.stream === 'Commerce';

    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            PUC Stream &amp; Combination
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Select your Pre-University stream, subject combination, and current year.
          </p>
        </div>

        <OptionPillGroup
          label="PUC Stream"
          required
          options={PUC_STREAM_OPTIONS}
          value={form.puc.stream}
          onSelect={(stream) => {
            const nextCombos = PUC_COMBINATIONS_BY_STREAM[stream] || [];
            const keepCombo = nextCombos.includes(form.puc.combination);
            onBatchNested('puc', {
              stream,
              combination: keepCombo ? form.puc.combination : '',
              customCombination: keepCombo ? form.puc.customCombination : '',
            });
            markTouched('stream');
          }}
          error={fieldError('stream')}
        />

        {form.puc.stream === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="puc-custom-stream"
            label="Specify Your Stream"
            required
            value={form.puc.customStream}
            onChange={(val) => {
              onChangeNested('puc', 'customStream', val);
              markTouched('customStream');
            }}
            onBlur={() => markTouched('customStream')}
            placeholder="e.g. Vocational, Integrated PUC"
            error={fieldError('customStream')}
          />
        ) : null}

        {form.puc.stream && combos.length > 0 ? (
          <div className="space-y-3 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
            <OptionPillGroup
              label={`${form.puc.stream} Subject Combination`}
              required={comboRequired}
              options={combos}
              value={form.puc.combination}
              onSelect={(combination) => {
                onChangeNested('puc', 'combination', combination);
                markTouched('combination');
              }}
              error={fieldError('combination')}
            />

            {form.puc.combination === OTHER_OPTION_LABEL ? (
              <CustomTextInput
                id="puc-custom-combination"
                label="Enter Your Subject Combination"
                required={comboRequired}
                value={form.puc.customCombination}
                onChange={(val) => {
                  onChangeNested('puc', 'customCombination', val);
                  markTouched('customCombination');
                }}
                onBlur={() => markTouched('customCombination')}
                placeholder="e.g. PCMH, ABMS, HEPG"
                error={fieldError('customCombination')}
              />
            ) : null}
          </div>
        ) : form.puc.stream === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="puc-other-combination"
            label="Subject Combination / Specialization (Optional)"
            value={form.puc.customCombination}
            onChange={(val) => onChangeNested('puc', 'customCombination', val)}
            placeholder="e.g. Computer Science, Electronics"
          />
        ) : null}

        <OptionPillGroup
          label="Current PUC Level"
          required
          options={PUC_LEVEL_OPTIONS}
          value={form.puc.level}
          columnsClass="grid grid-cols-2 gap-2.5"
          onSelect={(level) => {
            onChangeNested('puc', 'level', level);
            markTouched('level');
          }}
          error={fieldError('level')}
        />
      </div>
    );
  }

  // C. Diploma
  if (qual === 'diploma') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Diploma Program &amp; Semester
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Choose your diploma program, specialization, and current semester or year.
          </p>
        </div>

        <OptionPillGroup
          label="Diploma Program"
          required
          options={DIPLOMA_PROGRAMS}
          value={form.diploma.program}
          onSelect={(program) => {
            onChangeNested('diploma', 'program', program);
            markTouched('program');
          }}
          error={fieldError('program')}
        />

        {form.diploma.program === OTHER_OPTION_LABEL ? (
          <CustomTextInput
            id="diploma-custom-program"
            label="Enter Diploma Program Name"
            required
            value={form.diploma.customProgram}
            onChange={(val) => {
              onChangeNested('diploma', 'customProgram', val);
              markTouched('customProgram');
            }}
            onBlur={() => markTouched('customProgram')}
            placeholder="e.g. Post Diploma in Industrial Safety"
            error={fieldError('customProgram')}
          />
        ) : null}

        <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
          <SearchableOptionPicker
            id="diploma-branch-search"
            label="Branch / Specialization"
            required
            options={DIPLOMA_BRANCHES}
            value={form.diploma.branch}
            onChange={(branch) => {
              onChangeNested('diploma', 'branch', branch);
              markTouched('branch');
            }}
            placeholder="Search branch (e.g. Mechanical, CSE, DMLT)..."
            error={fieldError('branch')}
          />

          {form.diploma.branch === OTHER_OPTION_LABEL ? (
            <CustomTextInput
              id="diploma-custom-branch"
              label="Enter Your Diploma Branch / Specialization"
              required
              value={form.diploma.customBranch}
              onChange={(val) => {
                onChangeNested('diploma', 'customBranch', val);
                markTouched('customBranch');
              }}
              onBlur={() => markTouched('customBranch')}
              placeholder="e.g. Printing Technology, Ceramic Engineering"
              error={fieldError('customBranch')}
            />
          ) : null}
        </div>

        <div className="space-y-3">
          <OptionPillGroup
            label="Current Semester (Standard 3-Year Diploma)"
            required
            options={DIPLOMA_PRIMARY_LEVELS}
            value={form.diploma.level}
            columnsClass="grid grid-cols-2 gap-2 sm:grid-cols-3"
            onSelect={(level) => {
              onChangeNested('diploma', 'level', level);
              markTouched('level');
            }}
          />

          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 space-y-2">
            <span className="block text-[11px] font-bold tracking-[0.06em] text-[#5C544D] uppercase">
              Different Program Duration / Annual System?
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DIPLOMA_FLEXIBLE_LEVELS.map((opt) => {
                const active = form.diploma.level === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onChangeNested('diploma', 'level', opt);
                      markTouched('level');
                    }}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                      active
                        ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                        : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
            {fieldError('level') ? (
              <p role="alert" className="text-xs font-semibold text-[#B64D36]">
                {fieldError('level')}
              </p>
            ) : null}

            {form.diploma.level === CUSTOM_LEVEL_LABEL ? (
              <CustomTextInput
                id="diploma-custom-level"
                label="Specify Current Semester / Year"
                required
                value={form.diploma.customLevel}
                onChange={(val) => {
                  onChangeNested('diploma', 'customLevel', val);
                  markTouched('customLevel');
                }}
                onBlur={() => markTouched('customLevel')}
                placeholder="e.g. Semester 9, 4th Year, Internship"
                error={fieldError('customLevel')}
              />
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // D. Pharmacy
  if (qual === 'pharmacy') {
    const selectedProg = form.pharmacy.program;
    const availableLevels = PHARMACY_LEVELS_BY_PROGRAM[selectedProg] || [];

    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Pharmacy Program &amp; Level
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Select your pharmacy degree so we display the matching year or semester structure.
          </p>
        </div>

        <OptionPillGroup
          label="Pharmacy Program"
          required
          options={PHARMACY_PROGRAMS}
          value={selectedProg}
          columnsClass="grid grid-cols-2 gap-2 sm:grid-cols-3"
          onSelect={(program) => {
            const nextLevels = PHARMACY_LEVELS_BY_PROGRAM[program] || [];
            const keepLevel = nextLevels.includes(form.pharmacy.level);
            onBatchNested('pharmacy', {
              program,
              level: keepLevel ? form.pharmacy.level : '',
              customLevel: keepLevel ? form.pharmacy.customLevel : '',
            });
            markTouched('program');
          }}
          error={fieldError('program')}
        />

        {selectedProg === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="pharmacy-custom-program"
            label="Enter Pharmacy Program Name"
            required
            value={form.pharmacy.customProgram}
            onChange={(val) => {
              onChangeNested('pharmacy', 'customProgram', val);
              markTouched('customProgram');
            }}
            onBlur={() => markTouched('customProgram')}
            placeholder="e.g. Pharm.D (Post Baccalaureate), Ph.D Pharmacy"
            error={fieldError('customProgram')}
          />
        ) : null}

        {selectedProg === 'M.Pharm' ? (
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
            <SearchableOptionPicker
              id="mpharm-spec-search"
              label="M.Pharm Specialization (Postgraduate)"
              required
              options={MPHARM_SPECIALIZATIONS}
              value={form.pharmacy.specialization}
              onChange={(spec) => {
                onChangeNested('pharmacy', 'specialization', spec);
                markTouched('specialization');
              }}
              placeholder="Search specialization (e.g. Pharmaceutics, Pharmacology)..."
              error={fieldError('specialization')}
            />
            {form.pharmacy.specialization === OTHER_OPTION_LABEL ? (
              <CustomTextInput
                id="pharmacy-custom-spec"
                label="Enter M.Pharm Specialization"
                required
                value={form.pharmacy.customSpecialization}
                onChange={(val) => {
                  onChangeNested('pharmacy', 'customSpecialization', val);
                  markTouched('customSpecialization');
                }}
                onBlur={() => markTouched('customSpecialization')}
                placeholder="e.g. Phytopharmacy, Pharmacovigilance"
                error={fieldError('customSpecialization')}
              />
            ) : null}
          </div>
        ) : selectedProg === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="pharmacy-other-spec"
            label="Specialization / Branch (Optional)"
            value={form.pharmacy.customSpecialization}
            onChange={(val) => onChangeNested('pharmacy', 'customSpecialization', val)}
            placeholder="e.g. Clinical Pharmacy, Quality Control"
          />
        ) : null}

        {selectedProg && availableLevels.length > 0 ? (
          <div className="space-y-3">
            <OptionPillGroup
              label={
                selectedProg === 'D.Pharm'
                  ? 'Current Year (D.Pharm)'
                  : selectedProg === 'Pharm.D'
                    ? 'Current Year / Internship (Pharm.D)'
                    : `Current Semester / Year (${selectedProg})`
              }
              required
              options={availableLevels}
              value={form.pharmacy.level}
              onSelect={(level) => {
                onChangeNested('pharmacy', 'level', level);
                markTouched('level');
              }}
              error={fieldError('level')}
            />

            {form.pharmacy.level === CUSTOM_LEVEL_LABEL ? (
              <CustomTextInput
                id="pharmacy-custom-level"
                label="Specify Year / Semester / Stage"
                required
                value={form.pharmacy.customLevel}
                onChange={(val) => {
                  onChangeNested('pharmacy', 'customLevel', val);
                  markTouched('customLevel');
                }}
                onBlur={() => markTouched('customLevel')}
                placeholder="e.g. 2nd Year Research, Residency"
                error={fieldError('customLevel')}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  // E. Engineering
  if (qual === 'engineering') {
    const selectedProg = form.engineering.program;
    const availableLevels = ENGINEERING_LEVELS_BY_PROGRAM[selectedProg] || [];

    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Engineering Program, Branch &amp; Semester
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Choose your exact degree (B.E. and B.Tech are stored separately), branch, and level.
          </p>
        </div>

        <OptionPillGroup
          label="Engineering Degree / Program"
          required
          options={ENGINEERING_PROGRAMS}
          value={selectedProg}
          columnsClass="grid grid-cols-2 gap-2 sm:grid-cols-5"
          onSelect={(program) => {
            const nextLevels = ENGINEERING_LEVELS_BY_PROGRAM[program] || [];
            const keepLevel = nextLevels.includes(form.engineering.level);
            onBatchNested('engineering', {
              program,
              level: keepLevel ? form.engineering.level : '',
              customLevel: keepLevel ? form.engineering.customLevel : '',
            });
            markTouched('program');
          }}
          error={fieldError('program')}
        />

        {selectedProg === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="engineering-custom-program"
            label="Enter Engineering Program Name"
            required
            value={form.engineering.customProgram}
            onChange={(val) => {
              onChangeNested('engineering', 'customProgram', val);
              markTouched('customProgram');
            }}
            onBlur={() => markTouched('customProgram')}
            placeholder="e.g. Integrated M.Tech, B.Arch, B.Des"
            error={fieldError('customProgram')}
          />
        ) : null}

        {selectedProg ? (
          <>
            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
              <SearchableOptionPicker
                id="engineering-branch-search"
                label="Engineering Branch / Specialization"
                required
                options={ENGINEERING_BRANCHES}
                value={form.engineering.branch}
                onChange={(branch) => {
                  onChangeNested('engineering', 'branch', branch);
                  markTouched('branch');
                }}
                placeholder="Search 40 branches (e.g. CSE, AI, ECE, Mechanical, VLSI)..."
                error={fieldError('branch')}
              />

              {form.engineering.branch === OTHER_OPTION_LABEL ? (
                <CustomTextInput
                  id="engineering-custom-branch"
                  label="Enter Your Engineering Branch"
                  required
                  value={form.engineering.customBranch}
                  onChange={(val) => {
                    onChangeNested('engineering', 'customBranch', val);
                    markTouched('customBranch');
                  }}
                  onBlur={() => markTouched('customBranch')}
                  placeholder="e.g. Polymer Engineering, Nanotechnology"
                  error={fieldError('customBranch')}
                />
              ) : null}
            </div>

            {availableLevels.length > 0 ? (
              <div className="space-y-3">
                <OptionPillGroup
                  label={
                    selectedProg === 'M.E.' || selectedProg === 'M.Tech'
                      ? `Postgraduate Level (${selectedProg})`
                      : `Current Semester / Level (${
                          selectedProg === OTHER_SHORT_LABEL
                            ? form.engineering.customProgram.trim() || 'Engineering'
                            : selectedProg
                        })`
                  }
                  required
                  options={availableLevels}
                  value={form.engineering.level}
                  columnsClass="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  onSelect={(level) => {
                    onChangeNested('engineering', 'level', level);
                    markTouched('level');
                  }}
                  error={fieldError('level')}
                />

                {form.engineering.level === CUSTOM_LEVEL_LABEL ? (
                  <CustomTextInput
                    id="engineering-custom-level"
                    label="Specify Current Semester / Year"
                    required
                    value={form.engineering.customLevel}
                    onChange={(val) => {
                      onChangeNested('engineering', 'customLevel', val);
                      markTouched('customLevel');
                    }}
                    onBlur={() => markTouched('customLevel')}
                    placeholder="e.g. PhD Coursework, Final Project"
                    error={fieldError('customLevel')}
                  />
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    );
  }

  // F. Medical
  if (qual === 'medical') {
    const selectedProg = form.medical.program;
    const availableLevels = MEDICAL_LEVELS_BY_PROGRAM[selectedProg] || [];

    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Medical &amp; Allied Health Details
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Select your medical or nursing course to view the exact professional years or stages.
          </p>
        </div>

        <OptionPillGroup
          label="Medical / Healthcare Program"
          required
          options={MEDICAL_PROGRAMS}
          value={selectedProg}
          columnsClass="grid grid-cols-2 gap-2 sm:grid-cols-3"
          onSelect={(program) => {
            const nextLevels = MEDICAL_LEVELS_BY_PROGRAM[program] || [];
            const keepLevel = nextLevels.includes(form.medical.level);
            onBatchNested('medical', {
              program,
              level: keepLevel ? form.medical.level : '',
              customLevel: keepLevel ? form.medical.customLevel : '',
            });
            markTouched('program');
          }}
          error={fieldError('program')}
        />

        {selectedProg === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="medical-custom-program"
            label="Enter Medical / Allied Health Program Name"
            required
            value={form.medical.customProgram}
            onChange={(val) => {
              onChangeNested('medical', 'customProgram', val);
              markTouched('customProgram');
            }}
            onBlur={() => markTouched('customProgram')}
            placeholder="e.g. MD, MS, MDS, MPT, B.Sc MLT, Optometry"
            error={fieldError('customProgram')}
          />
        ) : null}

        {selectedProg === 'M.Sc Nursing' ? (
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
            <OptionPillGroup
              label="M.Sc Nursing Specialization"
              required
              options={MSC_NURSING_SPECIALIZATIONS}
              value={form.medical.specialization}
              onSelect={(spec) => {
                onChangeNested('medical', 'specialization', spec);
                markTouched('specialization');
              }}
              error={fieldError('specialization')}
            />
            {form.medical.specialization === OTHER_OPTION_LABEL ? (
              <CustomTextInput
                id="medical-custom-spec"
                label="Enter M.Sc Nursing Specialization"
                required
                value={form.medical.customSpecialization}
                onChange={(val) => {
                  onChangeNested('medical', 'customSpecialization', val);
                  markTouched('customSpecialization');
                }}
                onBlur={() => markTouched('customSpecialization')}
                placeholder="e.g. Critical Care Nursing"
                error={fieldError('customSpecialization')}
              />
            ) : null}
          </div>
        ) : selectedProg === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="medical-other-spec"
            label="Department / Specialization (Optional)"
            value={form.medical.customSpecialization}
            onChange={(val) => onChangeNested('medical', 'customSpecialization', val)}
            placeholder="e.g. General Medicine, Radiology, Physiotherapy"
          />
        ) : null}

        {selectedProg && availableLevels.length > 0 ? (
          <div className="space-y-3">
            <OptionPillGroup
              label={`Current Stage / Year (${
                selectedProg === OTHER_SHORT_LABEL
                  ? form.medical.customProgram.trim() || 'Medical'
                  : selectedProg
              })`}
              required
              options={availableLevels}
              value={form.medical.level}
              onSelect={(level) => {
                onChangeNested('medical', 'level', level);
                markTouched('level');
              }}
              error={fieldError('level')}
            />

            {form.medical.level === CUSTOM_LEVEL_LABEL ? (
              <CustomTextInput
                id="medical-custom-level"
                label="Specify Current Year / Stage / Residency"
                required
                value={form.medical.customLevel}
                onChange={(val) => {
                  onChangeNested('medical', 'customLevel', val);
                  markTouched('customLevel');
                }}
                onBlur={() => markTouched('customLevel')}
                placeholder="e.g. 2nd Year JR, Fellowship"
                error={fieldError('customLevel')}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  // G. Other Student Qualification
  if (qual === 'other') {
    const quickQuals = ['B.Com', 'BCA', 'BBA', 'B.Sc', 'BA', 'MCA', 'MBA', 'LLB'];

    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Other Qualification Details
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            Enter your degree, course, or program name along with your specialization and current
            level if applicable.
          </p>
        </div>

        <div className="space-y-2">
          <CustomTextInput
            id="other-qual-name"
            label="Qualification Name"
            required
            value={form.other.qualificationName}
            onChange={(val) => {
              onChangeNested('other', 'qualificationName', val);
              markTouched('qualificationName');
            }}
            onBlur={() => markTouched('qualificationName')}
            placeholder="e.g. B.Com, BCA, BBA, B.Sc, MBA, CA, ITI, Alim"
            error={fieldError('qualificationName')}
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-semibold text-[#82786F]">Quick fill:</span>
            {quickQuals.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  onChangeNested('other', 'qualificationName', q);
                  markTouched('qualificationName');
                }}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                  form.other.qualificationName.trim() === q
                    ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                    : 'border-[#DFD5C5] bg-[#FAF7F1] text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <CustomTextInput
          id="other-course-spec"
          label="Course / Specialization (Optional)"
          value={form.other.course}
          onChange={(val) => onChangeNested('other', 'course', val)}
          placeholder="e.g. Computer Applications, Accounting & Finance, Physics"
        />

        <div className="space-y-2">
          <CustomTextInput
            id="other-edu-level"
            label="Current Education Level (Optional, if applicable)"
            value={form.other.level}
            onChange={(val) => onChangeNested('other', 'level', val)}
            placeholder="e.g. 2nd Year, Semester 4, Final Year"
          />
          <div className="flex flex-wrap gap-1.5">
            {OTHER_STUDENT_QUICK_LEVELS.map((lvl) => {
              const active = form.other.level.trim() === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChangeNested('other', 'level', lvl)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                      : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50] hover:text-[#191817]'
                  }`}
                >
                  {lvl}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // H. Not a student / Working professional
  if (qual === 'non_student') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817]">
            Profession &amp; Occupation
          </h3>
          <p className="mt-1 text-xs text-[#5C544D] sm:text-sm">
            No school, college, branch, or semester is needed. Tell us your occupation and optional
            room/block details.
          </p>
        </div>

        <OptionPillGroup
          label="Profession / Occupation"
          required
          options={PROFESSION_OPTIONS}
          value={form.nonStudent.profession}
          onSelect={(profession) => {
            onChangeNested('nonStudent', 'profession', profession);
            markTouched('profession');
          }}
          error={fieldError('profession')}
        />

        {form.nonStudent.profession === OTHER_SHORT_LABEL ? (
          <CustomTextInput
            id="non-student-custom-profession"
            label="Specify Your Profession / Occupation"
            required
            value={form.nonStudent.customProfession}
            onChange={(val) => {
              onChangeNested('nonStudent', 'customProfession', val);
              markTouched('customProfession');
            }}
            onBlur={() => markTouched('customProfession')}
            placeholder="e.g. Accountant, Graphic Designer, Store Manager"
            error={fieldError('customProfession')}
          />
        ) : null}

        <CustomTextInput
          id="non-student-room"
          label="Room / Block / Floor (Optional)"
          value={form.roomNumber}
          onChange={(val) => onChangeField('roomNumber', val)}
          placeholder="e.g. Room 204, B-Block (if staying in a hostel / PG)"
        />
      </div>
    );
  }

  return null;
}
