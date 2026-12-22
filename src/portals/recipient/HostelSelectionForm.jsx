import React, { useMemo, useState } from 'react';
import {
  encodeHostelNotes,
  isValidLatLng,
  parseHostelMeta,
  validateExactLocationPin,
} from '../../utils/hostelUtils';
import { StepHostelSelection } from './onboarding/StepHostelSelection';

export function HostelSelectionForm({
  googleSession,
  profileUser,
  approvedHostels,
  groupState = null,
  initialMode = 'existing',
  initialHostel = null,
  isResubmitting = false,
  onEditProfile,
  onSubmit,
  onCreateGroup,
  onLookupGroup,
  onRequestJoin,
  onRefreshGroup,
  onNotify,
  onCancelResubmit,
}) {
  const mainApprovedHostels = useMemo(
    () =>
      approvedHostels.filter(
        (h) => !h.parent_hostel_id && (h.location_scope || 'directory') === 'directory'
      ),
    [approvedHostels]
  );

  const initialHostelMeta = useMemo(
    () => (initialHostel ? parseHostelMeta(initialHostel) : null),
    [initialHostel]
  );

  const [hostelState, setHostelState] = useState(() => {
    const isRejectedHostel =
      initialHostel?.status === 'rejected' &&
      (initialHostel.location_scope || 'directory') === 'directory';
    const isRejectedBesideHostel = Boolean(isRejectedHostel && initialHostel.parent_hostel_id);
    const hasRejectedGroup = groupState?.group?.status === 'rejected';
    const hasRejectedJoin = groupState?.latest_join_request?.status === 'rejected';

    let startMode = 'existing';
    let startSingleLocationType = 'independent';

    if (initialMode === 'beside') {
      startMode = 'new';
      startSingleLocationType = 'beside';
    } else if (initialMode === 'new') {
      startMode = 'new';
    } else if (initialMode === 'create_group') {
      startMode = 'create_group';
    } else if (initialMode === 'join_group') {
      startMode = 'join_group';
    } else if (initialMode === 'group') {
      startMode = hasRejectedGroup ? 'create_group' : hasRejectedJoin ? 'join_group' : 'join_group';
    } else if (isRejectedHostel) {
      startMode = 'new';
      startSingleLocationType = isRejectedBesideHostel ? 'beside' : 'independent';
    }

    const hasInitialRejectedCoords =
      initialHostel?.status === 'rejected' &&
      isValidLatLng(initialHostel.lat, initialHostel.lng);

    return {
      hostelMode: startMode, // 'existing' | 'join_group' | 'create_group' | 'new'
      singleLocationType: startSingleLocationType, // 'independent' | 'beside'
      searchQuery: '',
      selectedHostelId:
        profileUser?.hostel_id && approvedHostels.some((h) => h.id === profileUser.hostel_id)
          ? profileUser.hostel_id
          : '',
      focusTrigger: 0,
      parentHostelId:
        initialHostel?.parent_hostel_id || mainApprovedHostels[0]?.id || '',
      locationCategory: initialHostelMeta?.categoryId || 'hostel',
      customLocationType: initialHostelMeta?.customType || '',
      newHostelName: initialHostel?.status === 'rejected' ? initialHostel.name || '' : '',
      newHostelAddress: initialHostel?.status === 'rejected' ? initialHostel.address || '' : '',
      newHostelLandmark: initialHostel?.status === 'rejected' ? initialHostel.landmark || '' : '',
      newHostelPhone: initialHostel?.status === 'rejected' ? initialHostel.pickup_phone || '' : '',
      newHostelPhone2:
        initialHostel?.status === 'rejected' ? initialHostel.pickup_phone_2 || '' : '',
      newHostelNotes: initialHostel?.status === 'rejected' ? initialHostelMeta?.cleanNotes || '' : '',
      // Start with NO silently confirmed default coordinates!
      coords: hasInitialRejectedCoords
        ? { lat: Number(initialHostel.lat), lng: Number(initialHostel.lng) }
        : null,
      pinConfirmed: false,
      pickerFullscreenTrigger: 0,
      tappedMapSpot: null,
    };
  });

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

    // Group creation & join handle their own validated submit actions
    if (
      hostelState.hostelMode === 'join_group' ||
      hostelState.hostelMode === 'create_group'
    ) {
      return;
    }

    if (hostelState.hostelMode === 'existing') {
      if (!hostelState.selectedHostelId) {
        setHostelError(
          'Please select an approved hostel from the list or map, or switch to Join Group / Create.'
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

    const isSingleBeside =
      hostelState.hostelMode === 'new' && hostelState.singleLocationType === 'beside';
    if (isSingleBeside && !hostelState.parentHostelId) {
      setHostelError('Please choose which approved hostel you stay beside.');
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

    // Mandatory exact map pin validation for Single Person & Beside Individual
    const pinCheck = validateExactLocationPin({
      coords: hostelState.coords,
      pinConfirmed: hostelState.pinConfirmed,
    });
    if (!pinCheck.ok) {
      setHostelError(pinCheck.error);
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
          parent_hostel_id: isSingleBeside ? hostelState.parentHostelId : null,
          notes: encodeHostelNotes(
            hostelState.locationCategory,
            hostelState.customLocationType,
            hostelState.newHostelNotes
          ),
          lat: pinCheck.coords.lat,
          lng: pinCheck.coords.lng,
          location_confirmed: true,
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
        groupState={groupState}
        hostelState={hostelState}
        onUpdateHostelState={updateHostelState}
        hostelTouched={hostelTouched}
        onMarkHostelTouched={(field) =>
          setHostelTouched((prev) => ({ ...prev, [field]: true }))
        }
        onEditProfile={onEditProfile}
        onCancelResubmit={onCancelResubmit}
        onCreateGroup={onCreateGroup}
        onLookupGroup={onLookupGroup}
        onRequestJoin={onRequestJoin}
        onRefreshGroup={onRefreshGroup}
        onNotify={onNotify}
        isResubmitting={isResubmitting}
        isSubmitting={isSubmitting}
        error={hostelError}
        onClearError={() => hostelError && setHostelError('')}
      />
    </form>
  );
}
