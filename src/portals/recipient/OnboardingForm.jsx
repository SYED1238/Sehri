import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, UserCheck } from 'lucide-react';
import {
  buildAcademicStorageFields,
  createEmptyOnboardingForm,
  getEducationValidationErrors,
  getFullNameValidationError,
  getPhoneValidationError,
  isStudentQualification,
} from '../../utils/studentUtils';
import { OnboardingProgress } from './onboarding/OnboardingProgress';
import { StepPersonalDetails } from './onboarding/StepPersonalDetails';
import { StepQualification } from './onboarding/StepQualification';
import { StepEducationDetails } from './onboarding/StepEducationDetails';
import { StepInstitution } from './onboarding/StepInstitution';

const PROFILE_STEPS = [
  { id: 'personal', label: 'Personal Details', shortLabel: 'Personal' },
  { id: 'qualification', label: 'Qualification', shortLabel: 'Qualif.' },
  { id: 'education', label: 'Education Details', shortLabel: 'Details' },
  { id: 'institution', label: 'Institution Details', shortLabel: 'Institution' },
];

export function OnboardingForm({
  googleSession,
  initialUser = null,
  submitLabel = '',
  onSubmitProfile,
  onCancel,
}) {
  const formTopRef = useRef(null);

  const [form, setForm] = useState(() => createEmptyOnboardingForm(initialUser, googleSession));
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isStudent = isStudentQualification(form.qualification);

  // Non-students skip Institution Details cleanly while keeping any earlier values intact
  const activeSteps = useMemo(() => {
    if (!isStudent) {
      return PROFILE_STEPS.filter((s) => s.id !== 'institution').map((s) =>
        s.id === 'education' ? { ...s, label: 'Profession Details', shortLabel: 'Profession' } : s
      );
    }
    return PROFILE_STEPS;
  }, [isStudent]);

  const [currentStepId, setCurrentStepId] = useState('personal');
  const [furthestStepIndex, setFurthestStepIndex] = useState(initialUser ? activeSteps.length - 1 : 0);

  const currentStepIndex = Math.max(
    0,
    activeSteps.findIndex((s) => s.id === currentStepId)
  );
  const currentStep = activeSteps[currentStepIndex] || activeSteps[0];
  const isLastProfileStep = currentStepIndex === activeSteps.length - 1;

  const scrollFormTop = () => {
    if (typeof window === 'undefined') return;
    const el = formTopRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.top < 64 || rect.top > 240) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handleFieldChange = (field, value) => {
    setSubmitError('');
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleNestedChange = (section, field, value) => {
    setSubmitError('');
    setForm((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [field]: value,
      },
    }));
  };

  const handleBatchNestedChange = (section, patch) => {
    setSubmitError('');
    setForm((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        ...patch,
      },
    }));
  };

  const stepValidity = useMemo(() => {
    const personalValid =
      !getFullNameValidationError(form.fullName) &&
      !getPhoneValidationError(form.phone) &&
      (form.gender === 'male' || form.gender === 'female');

    const qualificationValid = Boolean(form.qualification);
    const eduErrors = getEducationValidationErrors(form);
    const educationValid = qualificationValid && Object.keys(eduErrors).length === 0;
    const institutionValid = !isStudent || Boolean(String(form.institutionName || '').trim());

    return {
      personal: personalValid,
      qualification: qualificationValid,
      education: educationValid,
      institution: institutionValid,
    };
  }, [form, isStudent]);

  const canContinue = Boolean(stepValidity[currentStep.id]);

  const goToStepIndex = (nextIndex) => {
    const bounded = Math.max(0, Math.min(activeSteps.length - 1, nextIndex));
    const target = activeSteps[bounded];
    if (!target) return;
    setCurrentStepId(target.id);
    setFurthestStepIndex((prev) => Math.max(prev, bounded));
    setSubmitError('');
    scrollFormTop();
  };

  const handleBack = () => {
    if (currentStepIndex <= 0) return;
    const prevStep = activeSteps[currentStepIndex - 1];
    if (prevStep) {
      setCurrentStepId(prevStep.id);
      setSubmitError('');
      scrollFormTop();
    }
  };

  const handleContinue = () => {
    if (!canContinue) return;
    if (currentStepIndex < activeSteps.length - 1) {
      goToStepIndex(currentStepIndex + 1);
    }
  };

  const handleSaveProfile = async () => {
    if (isSubmitting) return;
    if (
      !stepValidity.personal ||
      !stepValidity.qualification ||
      !stepValidity.education ||
      !stepValidity.institution
    ) {
      setSubmitError('Please complete all required profile details before saving.');
      return;
    }

    const academicFields = buildAcademicStorageFields(form);
    const profilePayload = {
      email: googleSession.email,
      full_name: form.fullName.trim(),
      phone: form.phone.trim(),
      gender: form.gender,
      ...academicFields,
    };

    setSubmitError('');
    setIsSubmitting(true);
    try {
      await onSubmitProfile(profilePayload);
    } catch (err) {
      setSubmitError(err?.message || 'Could not save your profile. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (isLastProfileStep) {
      void handleSaveProfile();
    } else if (canContinue) {
      handleContinue();
    }
  };

  const resolvedSubmitLabel =
    submitLabel || (initialUser ? 'Save Profile Changes' : 'Create Profile');

  return (
    <form
      ref={formTopRef}
      onSubmit={handleFormSubmit}
      noValidate
      className="glass-card rounded-[28px] p-5 sm:p-8 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DFD5C5] pb-5">
        <div>
          <span className="inline-flex items-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
            {initialUser ? 'Edit Profile' : 'Profile Setup • Next: Hostel Selection'}
          </span>
          <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            {initialUser ? 'Update Your Sehri Profile' : 'Create Your Sehri Profile'}
          </h2>
          <p className="mt-1 text-sm text-[#5C544D]">
            Signed in as <span className="font-semibold text-[#191817]">{googleSession.email}</span>
          </p>
        </div>
        {onCancel ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="fb-btn-cream text-xs"
          >
            Cancel
          </button>
        ) : null}
      </div>

      <OnboardingProgress
        steps={activeSteps}
        currentStepIndex={currentStepIndex}
        furthestReachableIndex={furthestStepIndex}
        stepValidity={stepValidity}
        onSelectStep={goToStepIndex}
      />

      <div className="min-h-[260px]">
        {currentStep.id === 'personal' ? (
          <StepPersonalDetails
            form={form}
            googleEmail={googleSession.email}
            isResubmitting={Boolean(initialUser)}
            onChangeField={handleFieldChange}
          />
        ) : null}

        {currentStep.id === 'qualification' ? (
          <StepQualification
            selectedQualification={form.qualification}
            onSelectQualification={(qualId) => {
              if (qualId !== form.qualification) {
                setFurthestStepIndex((prev) => Math.min(prev, currentStepIndex));
              }
              handleFieldChange('qualification', qualId);
            }}
          />
        ) : null}

        {currentStep.id === 'education' ? (
          <StepEducationDetails
            form={form}
            onChangeField={handleFieldChange}
            onChangeNested={handleNestedChange}
            onBatchNested={handleBatchNestedChange}
          />
        ) : null}

        {currentStep.id === 'institution' ? (
          <StepInstitution form={form} onChangeField={handleFieldChange} />
        ) : null}
      </div>

      {submitError ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]"
        >
          {submitError}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-t border-[#DFD5C5] pt-5 sm:flex-row sm:items-center sm:justify-between">
        {currentStepIndex > 0 ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleBack}
            className="fb-btn-cream w-full sm:w-auto"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
        ) : (
          <span className="hidden text-xs font-medium text-[#82786F] sm:inline">
            Your progress is saved as you move through the steps.
          </span>
        )}

        <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
          {isLastProfileStep ? (
            <button
              type="button"
              disabled={!canContinue || isSubmitting}
              onClick={() => void handleSaveProfile()}
              className="fb-btn-coral w-full sm:w-auto sm:min-w-[196px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving Profile...</span>
                </>
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  <span>{resolvedSubmitLabel}</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={!canContinue}
              onClick={handleContinue}
              className="fb-btn-coral w-full sm:w-auto sm:min-w-[168px]"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {!canContinue ? (
            <span className="text-center text-[11px] font-medium text-[#82786F] sm:text-right">
              Complete the required fields above to continue.
            </span>
          ) : null}
        </div>
      </div>
    </form>
  );
}
