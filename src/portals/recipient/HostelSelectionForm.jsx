import React, { useMemo, useState } from 'react';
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
        : '',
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
        setHostelError(
          'Please select an approved hostel from the list or map, or switch to Beside / New Pin.'
        );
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
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
        onCancelResubmit={onCancelResubmit}
        isResubmitting={isResubmitting}
        isSubmitting={isSubmitting}
        error={hostelError}
        onClearError={() => hostelError && setHostelError('')}
      />
    </form>
  );
}
