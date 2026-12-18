import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3 } from 'lucide-react';
import { encodeHostelNotes } from '../../utils/hostelUtils';
import { StepHostelSelection } from './onboarding/StepHostelSelection';

export function HostelSelectionForm({
  googleSession,
  profileUser,
  approvedHostels,
  isResubmitting = false,
  onEditProfile,
  onSubmit,
  onCancelResubmit,
}) {
  const mainApprovedHostels = useMemo(
    () => approvedHostels.filter((h) => !h.parent_hostel_id),
    [approvedHostels]
  );

  const [hostelState, setHostelState] = useState(() => ({
    hostelMode: 'existing',
    searchQuery: '',
    selectedHostelId:
      profileUser?.hostel_id && approvedHostels.some((h) => h.id === profileUser.hostel_id)
        ? profileUser.hostel_id
        : approvedHostels[0]?.id || '',
    focusTrigger: 0,
    parentHostelId: mainApprovedHostels[0]?.id || '',
    locationCategory: 'hostel',
    customLocationType: '',
    newHostelName: '',
    newHostelAddress: '',
    newHostelLandmark: '',
    newHostelPhone: '',
    newHostelPhone2: '',
    newHostelNotes: '',
    coords: {
      lat: mainApprovedHostels[0]?.lat || 12.9716,
      lng: mainApprovedHostels[0]?.lng || 77.6095,
    },
    pickerFullscreenTrigger: 0,
    tappedMapSpot: null,
  }));

  const [hostelTouched, setHostelTouched] = useState({
    newHostelName: false,
    newHostelAddress: false,
    newHostelLandmark: false,
  });
  const [hostelError, setHostelError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateHostelState = (patchOrUpdater) => {
    setHostelState((prev) => {
      const patch =
        typeof patchOrUpdater === 'function' ? patchOrUpdater(prev) : patchOrUpdater;
      return { ...prev, ...patch };
    });
  };

  const baseProfile = useMemo(
    () => ({
      email: googleSession.email,
      full_name: String(profileUser?.full_name || '').trim(),
      phone: String(profileUser?.phone || '').trim(),
      gender: profileUser?.gender || '',
      college: String(profileUser?.college || '').trim(),
      course: String(profileUser?.course || '').trim(),
      semester: String(profileUser?.semester || '').trim(),
      student_id: String(profileUser?.student_id || '').trim(),
      room_number: String(profileUser?.room_number || '').trim(),
      qualification: String(profileUser?.qualification || '').trim(),
      program: String(profileUser?.program || '').trim(),
      branch: String(profileUser?.branch || '').trim(),
      stream: String(profileUser?.stream || '').trim(),
      academic_level: String(profileUser?.academic_level || '').trim(),
      profession: String(profileUser?.profession || '').trim(),
      role: 'student',
      people_count: 1,
    }),
    [googleSession.email, profileUser]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (hostelState.hostelMode === 'existing') {
      if (!hostelState.selectedHostelId) {
        setHostelError('Please tap a pin on the map or choose an approved hostel/location.');
        return;
      }
      setHostelError('');
      setIsSubmitting(true);
      try {
        await onSubmit({
          ...baseProfile,
          hostel_id: hostelState.selectedHostelId,
          newHostel: null,
        });
      } catch (err) {
        setHostelError(err?.message || 'Could not submit registration. Please try again.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setHostelTouched({
      newHostelName: true,
      newHostelAddress: true,
      newHostelLandmark: true,
    });

    if (hostelState.hostelMode === 'beside' && !hostelState.parentHostelId) {
      setHostelError('Please choose which hostel you live beside.');
      return;
    }
    if (
      !hostelState.newHostelName.trim() ||
      !hostelState.newHostelAddress.trim() ||
      !hostelState.newHostelLandmark.trim()
    ) {
      setHostelError('Please provide the place name, address, and nearby landmark.');
      return;
    }

    setHostelError('');
    setIsSubmitting(true);
    try {
      await onSubmit({
        ...baseProfile,
        hostel_id: null,
        newHostel: {
          name: hostelState.newHostelName.trim(),
          address: hostelState.newHostelAddress.trim(),
          landmark: hostelState.newHostelLandmark.trim(),
          pickup_phone: hostelState.newHostelPhone.trim() || baseProfile.phone,
          pickup_phone_2: hostelState.newHostelPhone2.trim(),
          parent_hostel_id:
            hostelState.hostelMode === 'beside' ? hostelState.parentHostelId : null,
          notes: encodeHostelNotes(
            hostelState.locationCategory,
            hostelState.customLocationType,
            hostelState.newHostelNotes
          ),
          lat: hostelState.coords.lat,
          lng: hostelState.coords.lng,
        },
      });
    } catch (err) {
      setHostelError(err?.message || 'Could not submit registration. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="glass-card rounded-[28px] p-5 sm:p-8 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DFD5C5] pb-5">
        <div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold tracking-[0.12em] uppercase ${
              isResubmitting
                ? 'border-[#DFD5C5] bg-[#EDE5D8] text-[#5C544D]'
                : 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]'
            }`}
          >
            {!isResubmitting ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
            <span>
              {isResubmitting
                ? 'Update Delivery Hostel'
                : 'Profile Created • Select Hostel & Submit'}
            </span>
          </span>
          <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            {isResubmitting
              ? 'Choose Your Updated Hostel or Location'
              : 'Select Your Delivery Hostel or Location'}
          </h2>
          <p className="mt-1 text-sm text-[#5C544D]">
            Choose an approved hostel, register beside an existing hostel, or pin any delivery
            location to submit your Sehri request.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onEditProfile ? (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onEditProfile}
              className="fb-btn-cream text-xs"
            >
              <Edit3 className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>Edit Profile</span>
            </button>
          ) : null}
          {onCancelResubmit ? (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancelResubmit}
              className="fb-btn-cream text-xs"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      <StepHostelSelection
        approvedHostels={approvedHostels}
        profilePreview={baseProfile}
        hostelState={hostelState}
        onUpdateHostelState={updateHostelState}
        hostelTouched={hostelTouched}
        onMarkHostelTouched={(field) =>
          setHostelTouched((prev) => ({ ...prev, [field]: true }))
        }
        onEditProfile={onEditProfile}
        showSectionHeading={false}
        isSubmitting={isSubmitting}
        error={hostelError}
        onClearError={() => hostelError && setHostelError('')}
      />
    </form>
  );
}
