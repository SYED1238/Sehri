import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BellOff,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  FileCheck2,
  Loader2,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  User,
  Users,
} from 'lucide-react';
import {
  getGoogleMapsDirectionsUrl,
  getGoogleMapsSearchUrl,
} from '../services/mapsService';
import { parseHostelMeta } from '../utils/hostelUtils';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import {
  createGroupRequest,
  fetchMyHostelDispatchStatus,
  getDispatchForHostelDay,
  getHostelById,
  getHostels,
  getMyGroupState,
  getMyStudentAdminScopes,
  getUserByEmail,
  getUserCalendarAvailability,
  getUserCalendarDetails,
  isUsingLiveSupabase,
  lookupApprovedGroup,
  manualRefreshData,
  registerRecipient,
  requestGroupJoin,
  saveRecipientProfile,
  setUserDayAvailability,
  setUserDaysAvailability,
} from '../services/dataService';
import {
  cancelPendingAuthResolution,
  clearOAuthError,
  deleteMyAccount,
  retryAuthResolution,
  signInWithGoogle,
  signInWithGoogleOAuth,
  signOutRecipient,
} from '../services/authService';
import {
  formatTime12h,
  formatTimestampTime,
  getDeliveryWindowStatus,
  getGregorianDateForRamadanDay,
} from '../utils/dateUtils';
import {
  formatGenderLabel,
  formatRoomLabel,
  formatStudentAcademicLine,
  isNonStudentRecord,
} from '../utils/studentUtils';
import {
  AnnouncementBanner,
  AuthLoadingCard,
  MobileBottomNav,
  StatusBadge,
} from '../components/GlassUI';
import { HiddenPortalsModal } from '../components/HiddenPortalsModal';
import { DeleteAccountModal } from '../components/DeleteAccountModal';
import { HostelsOverviewMap } from '../components/MapComponents';
import { LiveProgressBar } from '../components/LiveProgressBar';
import {
  computeStudentLiveProgress,
  disableLiveNotifications,
  enableLiveNotifications,
  getLiveNotificationStatus,
  syncStudentLiveNotification,
} from '../services/liveNotificationService';
import { AnimatedGoogleButton } from '../components/AnimatedGoogleButton';
import { GoogleSignInModal } from './recipient/GoogleSignInModal';
import { GroupStayPanel } from './recipient/GroupStayPanel';
import { HostelSelectionForm } from './recipient/HostelSelectionForm';
import { OnboardingForm } from './recipient/OnboardingForm';
import { RecipientCalendar } from './recipient/RecipientCalendar';
import { StudentAdminPanel } from './recipient/StudentAdminPanel';

function RiderChipAvatar({ src, name }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || 'Assigned rider'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-9 w-9 shrink-0 rounded-full border border-white/25 object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E66B50] font-display text-xs font-extrabold text-[#FAF7F1]"
    >
      {String(name || 'R').trim().charAt(0).toUpperCase()}
    </span>
  );
}

function OnboardingAccountBar({ email, onSignOut }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <div className="flex min-w-0 items-center gap-2 text-xs text-[#5C544D]">
        <span className="h-2 w-2 shrink-0 rounded-full bg-[#17593A]" aria-hidden="true" />
        <span className="truncate font-semibold text-[#191817]">{email}</span>
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-1.5 text-[11px] font-bold text-[#191817] shadow-xs transition hover:bg-[#EDE5D8]"
      >
        <LogOut className="h-3 w-3 text-[#E66B50]" />
        <span>Sign Out</span>
      </button>
    </div>
  );
}

export function RecipientPortal() {
  const { auth, backend, settings } = useMarkazState();
  const { showToast } = useToast();

  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [hiddenPortalsOpen, setHiddenPortalsOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [oauthStarting, setOauthStarting] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [resubmitStage, setResubmitStage] = useState(null); // null | 'profile' | 'hostel'
  const [resubmitDraftProfile, setResubmitDraftProfile] = useState(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [activeTab, setActiveTab] = useState('calendar');
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [liveNotifState, setLiveNotifState] = useState(() =>
    getLiveNotificationStatus('recipient')
  );

  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setClockTick(Date.now());
    };
    const timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => {
    if (auth.oauthError) {
      showToast(auth.oauthError, { type: 'error' });
      clearOAuthError();
    }
  }, [auth.oauthError, showToast]);

  const recipientSession = auth.recipientSession;
  const userRecord = recipientSession ? getUserByEmail(recipientSession.email) : null;
  const groupState = recipientSession ? getMyGroupState(recipientSession.email) : null;
  const studentAdminScopes =
    recipientSession && userRecord?.status === 'approved'
      ? getMyStudentAdminScopes(recipientSession.email)
      : [];
  const approvedHostels = getHostels({ status: 'approved' });
  const assignedHostel = userRecord?.hostel_id ? getHostelById(userRecord.hostel_id) : null;
  const parentHostel = assignedHostel?.parent_hostel_id
    ? getHostelById(assignedHostel.parent_hostel_id)
    : null;
  const isActiveGroupMember = Boolean(groupState?.active_membership && groupState?.group);
  const isGroupSuspended = Boolean(isActiveGroupMember && groupState?.group?.status === 'suspended');
  const hasPendingGroupRequest = groupState?.group?.status === 'pending';
  const hasPendingJoinRequest = groupState?.latest_join_request?.status === 'pending';
  const hasRejectedGroupRequest =
    !isActiveGroupMember && groupState?.group?.status === 'rejected' && !userRecord?.hostel_id;
  const hasRejectedJoinRequest =
    !isActiveGroupMember &&
    !hasPendingGroupRequest &&
    groupState?.latest_join_request?.status === 'rejected' &&
    !userRecord?.hostel_id;
  const wasRemovedFromGroup =
    !isActiveGroupMember &&
    groupState?.past_membership?.status === 'removed' &&
    !userRecord?.hostel_id;

  const currentDay = Number(settings.current_ramadan_day) || 14;
  const todayDate = getGregorianDateForRamadanDay(settings.ramadan_start_date, currentDay);
  const nowDate = new Date(clockTick);
  const todayDispatch = assignedHostel
    ? getDispatchForHostelDay(currentDay, assignedHostel.id, nowDate)
    : null;
  const deliveryWindow = getDeliveryWindowStatus(
    settings.delivery_start_time || '03:30',
    settings.dispatch_reset_time || '06:00',
    nowDate
  );
  const rawDispatchStatus = String(todayDispatch?.status || 'preparing').toLowerCase();
  const normalizedDispatchStatus =
    rawDispatchStatus === 'completed' ? 'delivered' : rawDispatchStatus;
  const studentLiveRider =
    (normalizedDispatchStatus === 'taken' || normalizedDispatchStatus === 'delivered') &&
    todayDispatch?.assigned_rider
      ? todayDispatch.assigned_rider
      : null;
  const studentLiveAvailability =
    userRecord?.status === 'approved' ? getUserCalendarAvailability(userRecord.id) : null;
  const studentLiveDayDetails =
    userRecord?.status === 'approved' ? getUserCalendarDetails(userRecord.id) : null;
  const studentAvailableToday = studentLiveAvailability
    ? studentLiveAvailability[currentDay] !== false
    : false;
  const studentTodayDetail = studentLiveDayDetails?.[currentDay] || {};
  const studentEffectiveCountToday =
    studentAvailableToday &&
    studentTodayDetail.requestedCount !== null &&
    studentTodayDetail.requestedCount !== undefined
      ? studentTodayDetail.requestedCount
      : userRecord?.people_count || 0;
  const studentLiveEligible = Boolean(
    userRecord?.status === 'approved' &&
      assignedHostel?.id &&
      studentAvailableToday &&
      !(userRecord.role === 'guide' && studentEffectiveCountToday === 0)
  );
  const studentLiveProgress = computeStudentLiveProgress(normalizedDispatchStatus);

  // Sync live Sehri delivery bar notification (Recipient only; cleared if skipped/unapproved/signed out)
  useEffect(() => {
    if (auth.resolving) return;
    if (!userRecord || userRecord.status !== 'approved') {
      void syncStudentLiveNotification({ eligible: false });
      return;
    }
    void syncStudentLiveNotification({
      hostel: assignedHostel,
      dispatch: todayDispatch,
      deliveryStartTime: settings.delivery_start_time || '03:30',
      assignedRider: studentLiveRider,
      eligible: studentLiveEligible,
    });
  }, [
    auth.resolving,
    userRecord?.id,
    userRecord?.status,
    assignedHostel?.id,
    assignedHostel?.name,
    normalizedDispatchStatus,
    settings.delivery_start_time,
    studentLiveRider?.full_name,
    studentLiveEligible,
    liveNotifState.active,
  ]);

  const handleToggleLiveBar = async () => {
    if (liveNotifState.active) {
      await disableLiveNotifications('recipient');
      setLiveNotifState(getLiveNotificationStatus('recipient'));
      showToast('Live status notification bar turned off.', { type: 'amber' });
      return;
    }
    const res = await enableLiveNotifications('recipient');
    const nextState = getLiveNotificationStatus('recipient');
    setLiveNotifState(nextState);
    if (!res.ok) {
      showToast(res.error || 'Could not enable live notifications.', { type: 'amber' });
      return;
    }
    await syncStudentLiveNotification({
      hostel: assignedHostel,
      dispatch: todayDispatch,
      deliveryStartTime: settings.delivery_start_time || '03:30',
      assignedRider: studentLiveRider,
      eligible: studentLiveEligible,
      force: true,
    });
    showToast('Live Sehri notification bar enabled!', { type: 'success' });
  };

  useEffect(() => {
    if (activeTab === 'manage' && studentAdminScopes.length === 0 && !auth.resolving) {
      setActiveTab('calendar');
    }
  }, [activeTab, studentAdminScopes.length, auth.resolving]);

  // Fallback visibility-aware poll so students always receive dispatch updates without manual refresh
  useEffect(() => {
    if (!userRecord || userRecord.status !== 'approved' || !assignedHostel) return undefined;
    if (!isUsingLiveSupabase()) return undefined;
    if (normalizedDispatchStatus === 'delivered') return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchMyHostelDispatchStatus();
    }, 25_000);
    return () => clearInterval(timer);
  }, [userRecord?.id, userRecord?.status, assignedHostel?.id, normalizedDispatchStatus]);

  const handlePrimaryGoogleClick = async () => {
    // If live Supabase schema is ready and Google provider isn't explicitly disabled, redirect directly to Google OAuth
    if (backend.schemaReady && backend.googleOAuthEnabled !== false) {
      setOauthStarting(true);
      const res = await signInWithGoogleOAuth('recipient');
      if (!res.ok) {
        setOauthStarting(false);
        showToast(res.error, { type: 'error' });
        setGoogleModalOpen(true);
      } else {
        window.setTimeout(() => setOauthStarting(false), 5000);
      }
      return;
    }
    setGoogleModalOpen(true);
  };

  const handleGoogleSelect = ({ email, full_name }) => {
    const res = signInWithGoogle({ email, full_name });
    if (!res.ok) {
      showToast(res.error, { type: 'error' });
      return;
    }
    setGoogleModalOpen(false);
    setEditingProfile(false);
    setResubmitStage(null);
    setResubmitDraftProfile(null);
    if (res.userRecord) {
      showToast(`Signed in as ${res.userRecord.full_name}`, { type: 'success' });
    } else {
      showToast('Google account connected. Create your profile below.', { type: 'amber' });
    }
  };

  const handleCreateProfile = async (profilePayload) => {
    try {
      await saveRecipientProfile(profilePayload);
      setEditingProfile(false);
      showToast('Profile created! Now select your hostel or delivery location.', {
        type: 'success',
      });
    } catch (err) {
      showToast(err?.message || 'Could not save your profile.', { type: 'error' });
      throw err;
    }
  };

  const handleUpdateSavedProfile = async (profilePayload) => {
    try {
      await saveRecipientProfile(profilePayload);
      setEditingProfile(false);
      showToast('Profile updated! Choose your hostel below to submit.', { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Could not update your profile.', { type: 'error' });
      throw err;
    }
  };

  const handleResubmitProfileStep = async (profilePayload) => {
    if (userRecord?.status === 'approved') {
      setResubmitDraftProfile({ ...userRecord, ...profilePayload });
      setResubmitStage('hostel');
      return;
    }
    try {
      await saveRecipientProfile(profilePayload);
      setResubmitDraftProfile(null);
      setResubmitStage('hostel');
      showToast('Profile updated! Confirm or select your hostel below.', { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Could not update your profile.', { type: 'error' });
      throw err;
    }
  };

  const handleOnboardingSubmit = async (payload) => {
    try {
      await registerRecipient(payload);
      setEditingProfile(false);
      setResubmitStage(null);
      setResubmitDraftProfile(null);
      showToast(
        payload.newHostel
          ? 'Registration & exact location pin submitted for Markaz approval!'
          : 'Registration submitted! Awaiting Markaz Admin approval.',
        { type: 'success' }
      );
    } catch (err) {
      showToast(err?.message || 'Could not submit registration.', { type: 'error' });
      throw err;
    }
  };

  const handleCreateGroupSubmit = async ({ groupName, location, resubmitGroupId }) => {
    if (!recipientSession) return;
    try {
      await createGroupRequest({
        userEmail: recipientSession.email,
        groupName,
        location,
        resubmitGroupId,
      });
      setEditingProfile(false);
      setResubmitStage(null);
      setResubmitDraftProfile(null);
      showToast(
        'Your group request has been submitted. The Markaz administration team will review your group details and delivery location.',
        { type: 'success', title: 'Group Request Submitted' }
      );
    } catch (err) {
      showToast(err?.message || 'Could not submit group request.', { type: 'error' });
      throw err;
    }
  };

  const handleLookupGroup = async (groupCode) => lookupApprovedGroup(groupCode);

  const handleRequestGroupJoin = async (groupCode) => {
    if (!recipientSession) return;
    try {
      await requestGroupJoin({
        groupCode,
        userEmail: recipientSession.email,
      });
      setEditingProfile(false);
      setResubmitStage(null);
      setResubmitDraftProfile(null);
      showToast('Join request submitted! Awaiting Markaz Admin approval.', {
        type: 'success',
        title: 'Join Request Sent',
      });
    } catch (err) {
      showToast(err?.message || 'Could not submit join request.', { type: 'error' });
      throw err;
    }
  };

  const handleToggleDay = async (day, nextAvailable, eligibility) => {
    if (!userRecord || !eligibility.allowed) return;
    try {
      await setUserDayAvailability(userRecord.id, day, nextAvailable);
      showToast(
        nextAvailable
          ? `Ramadan Day ${day}: Marked ON (Need Sehri)`
          : `Ramadan Day ${day}: Marked OFF (Skipped)`,
        { type: nextAvailable ? 'success' : 'amber' }
      );
    } catch (err) {
      showToast(err?.message || 'Failed to save availability change.', { type: 'error' });
    }
  };

  const handleBulkSetDays = async (days, nextAvailable, label) => {
    if (!userRecord || !Array.isArray(days) || days.length === 0) return;
    try {
      await setUserDaysAvailability(userRecord.id, days, nextAvailable);
      showToast(label || `Updated ${days.length} Ramadan days`, {
        type: nextAvailable ? 'success' : 'amber',
      });
    } catch (err) {
      showToast(err?.message || 'Failed to update multiple days.', { type: 'error' });
    }
  };

  const handleSetGuideCount = async (day, countOrNull) => {
    if (!userRecord) return;
    try {
      await setUserDayAvailability(userRecord.id, day, true, countOrNull);
      showToast(
        countOrNull === null
          ? `Day ${day}: Reset to full group (${userRecord.people_count} meals)`
          : `Day ${day}: Set group headcount to ${countOrNull} of ${userRecord.people_count} meals`,
        { type: 'success' }
      );
    } catch (err) {
      showToast(err?.message || 'Failed to update group meal count.', { type: 'error' });
    }
  };

  const handleSignOut = async () => {
    await signOutRecipient();
    setEditingProfile(false);
    setResubmitStage(null);
    setResubmitDraftProfile(null);
    setActiveTab('calendar');
    showToast('Signed out of Recipient Portal', { type: 'amber' });
  };

  const handleRefreshApprovalStatus = async () => {
    if (refreshingStatus) return;
    setRefreshingStatus(true);
    try {
      await manualRefreshData();
      const latest = recipientSession ? getUserByEmail(recipientSession.email) : null;
      const latestGroupState = recipientSession ? getMyGroupState(recipientSession.email) : null;
      if (latest?.status === 'approved') {
        showToast(
          latestGroupState?.active_membership
            ? 'Your group stay is approved! Your Group ID & Sehri calendar are ready.'
            : 'Your account is approved! Unlocking your Sehri calendar.',
          { type: 'success' }
        );
      } else if (latestGroupState?.group?.status === 'rejected') {
        showToast('Your group request needs updates — please check the coordinator feedback.', {
          type: 'amber',
        });
      } else if (latestGroupState?.latest_join_request?.status === 'rejected') {
        showToast('Your join request was not approved — please review the feedback.', {
          type: 'amber',
        });
      } else if (latest?.status === 'rejected') {
        showToast('Registration status updated — please review your details.', { type: 'amber' });
      } else {
        showToast('Still pending Markaz Admin approval. Please check again shortly.', {
          type: 'amber',
        });
      }
    } catch (err) {
      showToast(err?.message || 'Unable to check status right now.', { type: 'error' });
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleRefreshDashboard = async () => {
    if (refreshingDashboard) return;
    setRefreshingDashboard(true);
    try {
      await manualRefreshData();
      showToast('Updated today\'s dispatch & calendar status', { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Unable to refresh right now.', { type: 'error' });
    } finally {
      setRefreshingDashboard(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!userRecord) return;
    await deleteMyAccount(userRecord.id);
    setDeleteModalOpen(false);
    setEditingProfile(false);
    setResubmitStage(null);
    setResubmitDraftProfile(null);
    setActiveTab('calendar');
    showToast('Your account and all personal data have been permanently deleted.', {
      type: 'success',
      title: 'Account Deleted',
    });
  };

  // 0. OAUTH CALLBACK / SESSION HYDRATION GUARD (never flash landing page or wrong form while loading)
  const waitingForAccountHydration =
    Boolean(auth.resolving) ||
    (recipientSession?.provider === 'google_supabase' && backend.mode === 'checking');

  if (waitingForAccountHydration) {
    return (
      <AuthLoadingCard
        eyebrow="Markaz Sehri"
        title={
          recipientSession
            ? 'Loading your Sehri status...'
            : auth.oauthCallbackPending
              ? 'Completing Google Sign-In...'
              : 'Restoring your session...'
        }
        subtitle="Verifying your account and hostel registration."
        onRetry={() => void retryAuthResolution()}
        onCancel={cancelPendingAuthResolution}
      />
    );
  }

  // 1. UNAUTHENTICATED VIEW
  if (!recipientSession) {
    return (
      <div className="mx-auto max-w-[1160px] space-y-6 pb-14">
        <AnnouncementBanner notice={settings.announcement} />
        <section className="glass-card rounded-[32px] p-6 sm:p-10 lg:p-12">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#5C544D] uppercase">
              <Sparkles className="h-3.5 w-3.5 text-[#E66B50]" aria-hidden="true" />
              <span>
                Ramadan Day {currentDay} • {todayDate.fullLabel}
              </span>
            </div>

            <h1 className="font-display text-[34px] font-extrabold uppercase leading-[1.03] tracking-[-0.035em] text-[#191817] sm:text-[48px] lg:text-[54px]">
              YOUR SEHRI.
              <br />
              YOUR HOSTEL.
              <br />
              EVERY{' '}
              <span className="bg-gradient-to-r from-[#E66B50] to-[#D9822B] bg-clip-text text-transparent">
                PRE-DAWN.
              </span>
            </h1>

            <p className="max-w-[560px] text-[15.5px] leading-[1.68] text-[#5C544D] sm:text-[17px]">
              Sign in with Google to register your hostel or room, manage your 30-day Ramadan
              availability before {formatTime12h(settings.daily_cutoff_time)}, and track deliveries
              starting at {formatTime12h(settings.delivery_start_time || '03:30')}.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <AnimatedGoogleButton
                loading={oauthStarting}
                primaryLabel="Continue with Google"
                secondaryPrefix="Start registration for"
                secondaryHighlight="your Sehri"
                onClick={handlePrimaryGoogleClick}
              />

              {backend.mode !== 'checking' &&
              (!backend.schemaReady || backend.googleOAuthEnabled === false) ? (
                <button
                  type="button"
                  onClick={() => setGoogleModalOpen(true)}
                  className="fb-btn-coral"
                >
                  <span>Demo &amp; Setup Options</span>
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {/* Signature FoodBliz Gradient Value Strip */}
        <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-r from-[#191817] via-[#3A221A] via-55% to-[#C8533B] p-4 shadow-[0_24px_48px_-24px_rgba(25,24,23,0.38)] sm:rounded-[28px] sm:px-7 sm:py-5 lg:rounded-full">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-1/3 bg-gradient-to-l from-[#F3B34F]/55 via-[#E66B50]/25 to-transparent"
          />
          <div className="relative z-10 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
            {[
              {
                icon: Building2,
                title: `${approvedHostels.length} Approved Hostels`,
                subtitle: 'Verified Markaz delivery stops',
                highlight: true,
              },
              {
                icon: Clock,
                title: `${formatTime12h(settings.daily_cutoff_time)} Cutoff`,
                subtitle: 'Confirm or skip tonight',
                highlight: true,
              },
              {
                icon: CalendarDays,
                title: '30-Day Calendar',
                subtitle: 'Zero waste meal planning',
                highlight: false,
              },
              {
                icon: Truck,
                title: `${formatTime12h(settings.delivery_start_time || '03:30')} Delivery`,
                subtitle: `Status renews ${formatTime12h(settings.dispatch_reset_time || '06:00')} IST`,
                highlight: false,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
                      item.highlight
                        ? 'border-[#F3B34F]/40 bg-[#FAF7F1]/10 text-[#F3B34F]'
                        : 'border-[#FAF7F1]/35 bg-[#191817]/40 text-[#FAF7F1]'
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-xs font-bold text-[#FAF7F1] sm:text-sm">
                      {item.title}
                    </p>
                    <p className="hidden text-[11.5px] text-[#FAF7F1]/78 sm:block">
                      {item.subtitle}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Public Approved Delivery Locations Map (for all students & visitors) */}
        <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#191817]">
                Active Markaz Delivery Map
              </h2>
              <p className="text-xs text-[#5C544D]">
                Search your area to check nearby Markaz hostels, or sign in with Google above to
                choose on map or request a beside-hostel pin.
              </p>
            </div>
            <span className="rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold text-[#191817]">
              {approvedHostels.length} Locations
            </span>
          </div>

          <HostelsOverviewMap
            showSearch={true}
            markers={approvedHostels.map((h) => {
              const meta = parseHostelMeta(h);
              return {
                id: h.id,
                name: h.name,
                shortLabel: h.name,
                address: h.address,
                landmark: h.landmark,
                lat: h.lat,
                lng: h.lng,
                badgeText: h.parent_hostel_id ? 'Beside' : meta.badgeLabel,
                color: h.parent_hostel_id ? 'amber' : 'charcoal',
              };
            })}
            heightClass="h-64 sm:h-72"
          />
        </section>

        <GoogleSignInModal
          open={googleModalOpen}
          onClose={() => setGoogleModalOpen(false)}
          backend={backend}
          onRealGoogleOAuth={() => signInWithGoogleOAuth('recipient')}
          onSelectAccount={handleGoogleSelect}
        />

        <HiddenPortalsModal
          open={hiddenPortalsOpen}
          onClose={() => setHiddenPortalsOpen(false)}
        />

        {/* Discreet plain-text footer; tapping brand text opens hidden portal chooser */}
        <footer className="space-y-2 pt-2 text-center text-xs text-[#82786F]">
          <div>
            <button
              type="button"
              onClick={() => setHiddenPortalsOpen(true)}
              className="font-display font-semibold text-[#5C544D] transition-colors hover:text-[#191817] focus:outline-none"
            >
              Markaz Sehri Distribution
            </button>
            <span className="hidden sm:inline"> • Ramadan Hostel Meal Coordination</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-medium text-[#82786F]">
            <Link to="/privacy-policy" className="transition hover:text-[#191817] hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/delete-account" className="transition hover:text-[#E66B50] hover:underline">
              Delete Account
            </Link>
          </div>
        </footer>
      </div>
    );
  }

  // 2A. STAGE 1 — CREATE PROFILE (before hostel selection)
  if (!userRecord) {
    return (
      <div className="mx-auto max-w-3xl space-y-3.5 pb-16">
        <OnboardingAccountBar email={recipientSession.email} onSignOut={handleSignOut} />

        <OnboardingForm
          googleSession={recipientSession}
          onSubmitProfile={handleCreateProfile}
        />
      </div>
    );
  }

  // 2B. PENDING GROUP CREATION OR PENDING GROUP JOIN REQUEST
  if (
    !isActiveGroupMember &&
    (hasPendingGroupRequest || hasPendingJoinRequest) &&
    userRecord.status !== 'approved'
  ) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 pb-16">
        <OnboardingAccountBar email={recipientSession.email} onSignOut={handleSignOut} />

        <GroupStayPanel
          groupState={groupState}
          approvedHostels={approvedHostels}
          profilePreview={userRecord}
          refreshing={refreshingStatus || backend.hydrating}
          onCreateGroup={handleCreateGroupSubmit}
          onLookupGroup={handleLookupGroup}
          onRequestJoin={handleRequestGroupJoin}
          onRefresh={handleRefreshApprovalStatus}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button type="button" onClick={handleSignOut} className="fb-btn-cream text-xs">
            <LogOut className="h-4 w-4" />
            <span>Switch Account / Sign Out</span>
          </button>
          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-5 py-2.5 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626] hover:text-white"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete Account</span>
          </button>
        </div>

        <DeleteAccountModal
          open={deleteModalOpen}
          onClose={() => setDeleteModalOpen(false)}
          userRecord={userRecord}
          onConfirmDelete={handleConfirmDeleteAccount}
        />
      </div>
    );
  }

  // 2C. STAGE 2 — SELECT HOSTEL / BESIDE / SINGLE PERSON / GROUP STAY (after profile creation)
  if (userRecord.status === 'pending' && !userRecord.hostel_id) {
    return (
      <div className="mx-auto max-w-3xl space-y-3.5 pb-16">
        <OnboardingAccountBar email={recipientSession.email} onSignOut={handleSignOut} />

        {editingProfile ? (
          <OnboardingForm
            googleSession={recipientSession}
            initialUser={userRecord}
            submitLabel="Save Profile Changes"
            onSubmitProfile={handleUpdateSavedProfile}
            onCancel={() => setEditingProfile(false)}
          />
        ) : (
          <HostelSelectionForm
            googleSession={recipientSession}
            profileUser={userRecord}
            approvedHostels={approvedHostels}
            groupState={groupState}
            initialMode={
              hasRejectedGroupRequest || hasRejectedJoinRequest || wasRemovedFromGroup
                ? 'group'
                : 'existing'
            }
            onEditProfile={() => setEditingProfile(true)}
            onSubmit={handleOnboardingSubmit}
            onCreateGroup={handleCreateGroupSubmit}
            onLookupGroup={handleLookupGroup}
            onRequestJoin={handleRequestGroupJoin}
            onRefreshGroup={handleRefreshApprovalStatus}
            onNotify={(msg, type = 'success') => showToast(msg, { type })}
          />
        )}
      </div>
    );
  }

  // 2D. UPDATE / RESUBMIT DETAILS OR HOSTEL (from Rejected or Approved non-group portal)
  if (resubmitStage) {
    const activeResubmitProfile = resubmitDraftProfile || userRecord;
    return (
      <div className="mx-auto max-w-3xl space-y-3.5 pb-16">
        <OnboardingAccountBar email={recipientSession.email} onSignOut={handleSignOut} />

        {resubmitStage === 'profile' ? (
          <OnboardingForm
            googleSession={recipientSession}
            initialUser={activeResubmitProfile}
            submitLabel="Save & Continue to Location"
            onSubmitProfile={handleResubmitProfileStep}
            onCancel={() => {
              setResubmitStage(null);
              setResubmitDraftProfile(null);
            }}
          />
        ) : (
          <HostelSelectionForm
            googleSession={recipientSession}
            profileUser={activeResubmitProfile}
            approvedHostels={approvedHostels}
            groupState={groupState}
            initialHostel={assignedHostel?.status === 'rejected' ? assignedHostel : null}
            isResubmitting={true}
            onEditProfile={() => setResubmitStage('profile')}
            onSubmit={handleOnboardingSubmit}
            onCreateGroup={handleCreateGroupSubmit}
            onLookupGroup={handleLookupGroup}
            onRequestJoin={handleRequestGroupJoin}
            onRefreshGroup={handleRefreshApprovalStatus}
            onNotify={(msg, type = 'success') => showToast(msg, { type })}
            onCancelResubmit={() => {
              setResubmitStage(null);
              setResubmitDraftProfile(null);
            }}
          />
        )}
      </div>
    );
  }

  // 3. PENDING ADMIN APPROVAL STATE
  if (userRecord.status === 'pending') {
    const hostelPending = assignedHostel?.status === 'pending';
    return (
      <div className="mx-auto max-w-2xl space-y-4 pb-16">
        <div className="glass-card rounded-[32px] p-6 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#F3B34F]/55 bg-[#F3B34F]/18 text-[#8B5A12]">
            <Clock className="h-8 w-8 animate-pulse" />
          </div>

          <div className="space-y-2">
            <StatusBadge status="pending" label="Pending Admin Approval" />
            <h2 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
              Assalamu Alaikum, {userRecord.full_name}
            </h2>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5C544D]">
              Your Sehri recipient request has been received by the Markaz team. Once an Admin
              approves your registration, your 30-day Sehri calendar will unlock automatically.
            </p>
          </div>

          <div className="mx-auto max-w-md rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#5C544D]">Registered Role</span>
              <StatusBadge
                status={userRecord.role}
                label={
                  userRecord.role === 'guide'
                    ? `Guide (${userRecord.people_count} meals)`
                    : isNonStudentRecord(userRecord)
                      ? 'Working Professional (1 meal)'
                      : 'Student (1 meal)'
                }
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#5C544D]">Phone</span>
              <span className="font-bold text-[#191817]">{userRecord.phone}</span>
            </div>
            {userRecord.gender ? (
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#5C544D]">Gender</span>
                <span className="font-bold text-[#191817]">
                  {formatGenderLabel(userRecord.gender)}
                </span>
              </div>
            ) : null}
            {formatStudentAcademicLine(userRecord) ||
            userRecord.student_id ||
            userRecord.room_number ? (
              <div className="flex items-start justify-between gap-2 text-xs">
                <span className="font-semibold text-[#5C544D]">
                  {isNonStudentRecord(userRecord) ? 'Profile Info' : 'Education'}
                </span>
                <span className="text-right font-bold text-[#191817]">
                  {[
                    formatStudentAcademicLine(userRecord),
                    userRecord.student_id ? `ID: ${userRecord.student_id}` : '',
                    formatRoomLabel(userRecord.room_number),
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-2 text-xs">
              <span className="font-semibold text-[#5C544D]">Requested Hostel</span>
              <div className="text-right">
                <span className="block font-bold text-[#191817]">
                  {assignedHostel?.name || 'Pending assignment'}
                </span>
                {hostelPending ? (
                  <span className="mt-0.5 inline-block text-[11px] font-bold text-[#B64D36]">
                    New place map pin under Admin review
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={refreshingStatus || backend.hydrating}
              onClick={handleRefreshApprovalStatus}
              className="fb-btn-coral"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshingStatus || backend.hydrating ? 'animate-spin' : ''}`}
              />
              <span>{refreshingStatus ? 'Checking...' : 'Refresh Status'}</span>
            </button>
            <button type="button" onClick={handleSignOut} className="fb-btn-cream">
              <LogOut className="h-4 w-4" />
              <span>Switch Account / Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-5 py-2.5 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626] hover:text-white"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete Account</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[#DFD5C5] pt-4 text-[11px] font-medium text-[#82786F]">
            <Link to="/privacy-policy" className="transition hover:text-[#191817] hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/delete-account" className="transition hover:text-[#E66B50] hover:underline">
              Account Deletion Info
            </Link>
          </div>
        </div>

        <DeleteAccountModal
          open={deleteModalOpen}
          onClose={() => setDeleteModalOpen(false)}
          userRecord={userRecord}
          onConfirmDelete={handleConfirmDeleteAccount}
        />
      </div>
    );
  }

  // 4. REVOKED STATE (Exclusive Master Admin revocation — cannot self-resubmit)
  if (userRecord.status === 'revoked') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 pb-16">
        <div className="glass-card rounded-[32px] p-6 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#DC2626]/40 bg-[#FEF2F2] text-[#DC2626]">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <StatusBadge status="rejected" label="Account Revoked" />
            <h2 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
              Your Account Access Has Been Revoked
            </h2>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5C544D]">
              A Markaz Master Admin has revoked operational access for this account. Your
              historical records remain preserved. Only a Master Admin can reinstate access.
            </p>
            {userRecord.revocation_reason ? (
              <div className="mx-auto max-w-md rounded-[18px] border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-left text-xs font-semibold text-[#7F1D1D]">
                <span className="block text-[10px] font-extrabold tracking-[0.08em] uppercase">
                  Revocation Reason
                </span>
                <span className="mt-0.5 block leading-relaxed">
                  {userRecord.revocation_reason}
                </span>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={handleSignOut} className="fb-btn-cream">
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. REJECTED STATE
  if (userRecord.status === 'rejected') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 pb-16">
        <div className="glass-card rounded-[32px] p-6 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#E66B50]/45 bg-[#FCEAE6] text-[#D4583D]">
            <ShieldAlert className="h-8 w-8" />
          </div>

          <div className="space-y-2">
            <StatusBadge status="rejected" label="Registration Not Approved" />
            <h2 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
              Unable to Verify Your Submission
            </h2>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5C544D]">
              The Markaz coordinator could not approve your registration as submitted (this usually
              happens if the exact location pin or phone number needs correction).
            </p>
            {assignedHostel?.rejection_reason ? (
              <div className="mx-auto max-w-md rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-left text-xs font-semibold text-[#9E3520]">
                <span className="block text-[10px] font-extrabold tracking-[0.08em] uppercase">
                  Coordinator Reason
                </span>
                <span className="mt-0.5 block leading-relaxed">
                  {assignedHostel.rejection_reason}
                </span>
              </div>
            ) : null}
          </div>

          <div className="mx-auto max-w-md rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left space-y-1.5 text-xs">
            <p className="font-bold text-[#191817]">Need help from Markaz Coordinator?</p>
            <p className="flex items-center gap-2 text-[#5C544D]">
              <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>
                Markaz Sehri Helpline:{' '}
                <a
                  href="tel:+917676753683"
                  className="font-bold text-[#191817] underline tabular-nums"
                >
                  +91 76767 53683
                </a>
              </span>
            </p>
            <p className="text-[#5C544D]">
              Email:{' '}
              <a
                href="mailto:syedhamza1238@gmail.com"
                className="font-bold text-[#E66B50] underline"
              >
                syedhamza1238@gmail.com
              </a>
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setResubmitDraftProfile(null);
                setResubmitStage('profile');
              }}
              className="fb-btn-coral"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Update &amp; Resubmit Details</span>
            </button>
            <button type="button" onClick={handleSignOut} className="fb-btn-cream">
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-5 py-2.5 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626] hover:text-white"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete Account</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[#DFD5C5] pt-4 text-[11px] font-medium text-[#82786F]">
            <Link to="/privacy-policy" className="transition hover:text-[#191817] hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">•</span>
            <Link to="/delete-account" className="transition hover:text-[#E66B50] hover:underline">
              Account Deletion Info
            </Link>
          </div>
        </div>

        <DeleteAccountModal
          open={deleteModalOpen}
          onClose={() => setDeleteModalOpen(false)}
          userRecord={userRecord}
          onConfirmDelete={handleConfirmDeleteAccount}
        />
      </div>
    );
  }

  // 5. APPROVED RECIPIENT PORTAL
  const availabilityMap = getUserCalendarAvailability(userRecord.id);
  const calendarDetails = getUserCalendarDetails(userRecord.id);
  const todayDetail = calendarDetails[currentDay] || {};
  const userAvailableToday = availabilityMap[currentDay] !== false;
  const todayEffectiveCount =
    userAvailableToday &&
    todayDetail.requestedCount !== null &&
    todayDetail.requestedCount !== undefined
      ? todayDetail.requestedCount
      : userRecord.people_count;
  const dispatchStatus = normalizedDispatchStatus;
  const assignedRider =
    (dispatchStatus === 'taken' || dispatchStatus === 'delivered') && todayDispatch?.assigned_rider
      ? todayDispatch.assigned_rider
      : null;

  const navItems = [
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    ...(studentAdminScopes.length > 0
      ? [{ id: 'manage', label: 'Manage', icon: ShieldCheck }]
      : []),
    ...(isActiveGroupMember
      ? [{ id: 'group', label: 'Group Stay', icon: Users }]
      : [{ id: 'hostel', label: 'My Hostel', icon: Building2 }]),
    { id: 'profile', label: 'Account', icon: User },
  ];

  return (
    <div className="mx-auto max-w-[1160px] space-y-5 pb-32 sm:pb-14">
      <AnnouncementBanner notice={settings.announcement} />
      {isGroupSuspended ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[22px] border border-[#DC2626]/40 bg-[#FEF2F2] px-4 py-3.5 text-xs text-[#7F1D1D]"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
          <div>
            <p className="font-display font-extrabold text-[#991B1B]">
              Group Stay Suspended — Operations Restricted
            </p>
            <p className="mt-0.5 leading-relaxed">
              Your group <strong>{groupState.group.group_name}</strong> is currently suspended. New
              memberships and meal deliveries are paused until Markaz Admin reinstates the group.
              {groupState.group.rejection_reason ? ` Reason: ${groupState.group.rejection_reason}` : ''}
            </p>
          </div>
        </div>
      ) : null}
      <section className="glass-card rounded-[28px] p-5 sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status="approved" />
                <StatusBadge
                  status={userRecord.role}
                  label={
                    userRecord.role === 'guide'
                      ? `Guide • ${userRecord.people_count} meals`
                      : isNonStudentRecord(userRecord)
                        ? 'Resident • 1 meal'
                        : 'Student • 1 meal'
                  }
                />
                {studentAdminScopes.length > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#17593A]">
                    <ShieldCheck className="h-3 w-3" />
                    <span>
                      Student Admin
                      {studentAdminScopes.length === 1
                        ? ` • ${studentAdminScopes[0].scope_name}`
                        : ` • ${studentAdminScopes.length} scopes`}
                    </span>
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
                <button
                  type="button"
                  disabled={refreshingDashboard || backend.hydrating}
                  onClick={handleRefreshDashboard}
                  aria-label="Refresh status"
                  title="Refresh dispatch & calendar status"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] transition hover:bg-[#EDE5D8] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-[#E66B50] ${
                      refreshingDashboard || backend.hydrating ? 'animate-spin' : ''
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            <h1 className="font-display text-xl font-extrabold tracking-[-0.025em] text-[#191817] sm:text-2xl">
              Assalamu Alaikum, {userRecord.full_name}
            </h1>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold text-[#5C544D]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
              <span>{assignedHostel ? assignedHostel.name : 'No hostel assigned'}</span>
              {parentHostel ? (
                <span className="rounded-full bg-[#F3B34F]/25 px-2 py-0.5 text-[10px] font-bold text-[#8B5A12]">
                  Beside {parentHostel.name}
                </span>
              ) : null}
              {assignedHostel?.landmark ? (
                <span className="text-[#82786F]">• {assignedHostel.landmark}</span>
              ) : null}
            </p>
          </div>

          <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
            <div className="flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1">
              {navItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                    activeTab === id
                      ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                      : 'text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={refreshingDashboard || backend.hydrating}
              onClick={handleRefreshDashboard}
              title="Refresh dispatch & calendar status"
              className="fb-btn-cream py-2 text-xs disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#E66B50] ${
                  refreshingDashboard || backend.hydrating ? 'animate-spin' : ''
                }`}
              />
              <span>{refreshingDashboard ? 'Syncing...' : 'Refresh'}</span>
            </button>

            <button type="button" onClick={handleSignOut} className="fb-btn-cream py-2 text-xs">
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div
            className={`flex items-center justify-between gap-3 rounded-[22px] border p-4 ${
              userAvailableToday
                ? 'border-[#DFD5C5] bg-[#F5F0E7]'
                : 'border-[#DFD5C5] bg-[#EDE5D8]/80'
            }`}
          >
            <div>
              <p className="text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                Today&apos;s Sehri • Day {currentDay} ({todayDate.shortLabel})
              </p>
              <p className="mt-1 font-display text-base font-extrabold text-[#191817]">
                {userAvailableToday
                  ? userRecord.role === 'guide' && todayEffectiveCount === 0
                    ? 'Marked OFF (0 meals requested)'
                    : userRecord.role === 'guide' && todayEffectiveCount !== userRecord.people_count
                      ? `Marked ON (${todayEffectiveCount} of ${userRecord.people_count} meals)`
                      : 'Marked ON (Receiving Sehri)'
                  : 'Marked OFF (Skipped Today)'}
              </p>
            </div>
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                userAvailableToday
                  ? 'bg-[#191817] text-[#F3B34F]'
                  : 'bg-[#DFD5C5] text-[#5C544D]'
              }`}
            >
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>

          <div
            className={`rounded-[22px] p-4 text-[#FAF7F1] space-y-3 ${
              dispatchStatus === 'ready'
                ? 'fb-dark-coral-gradient shadow-[0_16px_32px_-16px_rgba(230,107,80,0.6)]'
                : dispatchStatus === 'taken'
                  ? 'bg-gradient-to-br from-[#191817] via-[#2B2014] to-[#7A4A10] shadow-[0_16px_32px_-16px_rgba(217,130,43,0.45)]'
                  : dispatchStatus === 'delivered'
                    ? 'bg-gradient-to-br from-[#191817] to-[#17593A]'
                    : 'bg-[#191817]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[10.5px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
                    Hostel Delivery Status
                  </p>
                  {dispatchStatus === 'taken' ? (
                    <span className="rounded-full bg-[#F3B34F] px-2 py-0.5 text-[9.5px] font-extrabold text-[#191817] uppercase">
                      On the Way
                    </span>
                  ) : dispatchStatus === 'delivered' ? (
                    <span className="rounded-full bg-[#B9DBC9] px-2 py-0.5 text-[9.5px] font-extrabold text-[#17593A] uppercase">
                      Delivered
                    </span>
                  ) : null}
                  {liveNotifState.supported ? (
                    <button
                      type="button"
                      onClick={handleToggleLiveBar}
                      title={
                        liveNotifState.active
                          ? 'Turn off live notification bar'
                          : 'Show live Sehri status in notification bar'
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase transition ${
                        liveNotifState.active
                          ? 'bg-[#10B981]/25 text-[#A7F3D0] ring-1 ring-[#34D399]/50 hover:bg-[#10B981]/35'
                          : 'bg-white/12 text-[#FAF7F1]/85 ring-1 ring-white/20 hover:bg-white/20'
                      }`}
                    >
                      {liveNotifState.active ? (
                        <Bell className="h-2.5 w-2.5" />
                      ) : (
                        <BellOff className="h-2.5 w-2.5" />
                      )}
                      <span>{liveNotifState.active ? 'Live Bar On' : 'Live Bar'}</span>
                    </button>
                  ) : null}
                </div>
                <p className="font-display text-base font-extrabold leading-snug text-[#FAF7F1]">
                  {dispatchStatus === 'delivered'
                    ? 'Your Sehri packages have been delivered.'
                    : dispatchStatus === 'taken'
                      ? 'Your packages have been picked up by your assigned rider. The rider is on the way.'
                      : dispatchStatus === 'ready'
                        ? 'Your Sehri packages are ready for rider pickup.'
                        : 'Your Sehri packages are being prepared.'}
                </p>
                {dispatchStatus === 'delivered' && (todayDispatch?.delivered_at || todayDispatch?.completed_at) ? (
                  <p className="text-[11px] font-medium text-[#FAF7F1]/85">
                    Delivered at {formatTimestampTime(todayDispatch.delivered_at || todayDispatch.completed_at)}
                    {assignedRider?.full_name ? ` by ${assignedRider.full_name}` : ''}
                    {` • Resets ${deliveryWindow.resetLabel} IST`}
                  </p>
                ) : dispatchStatus === 'taken' && todayDispatch?.claimed_at ? (
                  <p className="text-[11px] font-medium text-[#FAF7F1]/85">
                    Picked up at {formatTimestampTime(todayDispatch.claimed_at)}
                  </p>
                ) : dispatchStatus === 'ready' && todayDispatch?.marked_ready_at ? (
                  <p className="text-[11px] font-medium text-[#FAF7F1]/85">
                    Ready since {formatTimestampTime(todayDispatch.marked_ready_at)} • Waiting for rider pickup
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-[#FAF7F1]/75">
                    {deliveryWindow.active
                      ? `Delivery window active (started ${deliveryWindow.startLabel}) • Resets ${deliveryWindow.resetLabel} IST`
                      : `Delivery starts ${deliveryWindow.startLabel} • Resets ${deliveryWindow.resetLabel} IST`}
                  </p>
                )}
              </div>
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                  dispatchStatus === 'ready'
                    ? 'bg-[#FAF7F1] text-[#E66B50]'
                    : dispatchStatus === 'taken'
                      ? 'bg-[#F3B34F] text-[#191817]'
                      : dispatchStatus === 'delivered'
                        ? 'bg-[#B9DBC9] text-[#17593A]'
                        : 'border border-white/15 bg-white/10 text-[#F3B34F]'
                }`}
              >
                {dispatchStatus === 'ready' || dispatchStatus === 'taken' ? (
                  <Truck className="h-5 w-5" />
                ) : dispatchStatus === 'delivered' ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <ChefHat className="h-5 w-5" />
                )}
              </span>
            </div>

            <LiveProgressBar progress={studentLiveProgress} dark={true} compact={true} />

            {assignedRider ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[16px] border border-white/15 bg-white/10 p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <RiderChipAvatar
                    src={assignedRider.profile_photo_url}
                    name={assignedRider.full_name}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-[#FAF7F1]">
                      {assignedRider.full_name}
                    </p>
                    {assignedRider.mobile_number ? (
                      <p className="text-[11px] font-semibold text-[#FAF7F1]/80 tabular-nums">
                        {assignedRider.mobile_number}
                      </p>
                    ) : null}
                  </div>
                </div>

                {dispatchStatus === 'taken' && assignedRider.mobile_number ? (
                  <a
                    href={`tel:${String(assignedRider.mobile_number).replace(/[^+\d]/g, '')}`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#FAF7F1] px-3.5 py-1.5 text-xs font-extrabold text-[#191817] transition hover:bg-[#F3B34F]"
                  >
                    <Phone className="h-3.5 w-3.5 text-[#E66B50]" />
                    <span>Call Rider</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {activeTab === 'calendar' && (
        <RecipientCalendar
          user={userRecord}
          settings={settings}
          todayDispatch={todayDispatch}
          availabilityMap={availabilityMap}
          calendarDetails={calendarDetails}
          onToggleDay={handleToggleDay}
          onBulkSetDays={handleBulkSetDays}
          onSetGuideCount={handleSetGuideCount}
        />
      )}

      {activeTab === 'manage' && studentAdminScopes.length > 0 ? (
        <StudentAdminPanel
          scopes={studentAdminScopes}
          settings={settings}
          userEmail={recipientSession.email}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      ) : null}

      {activeTab === 'group' && isActiveGroupMember ? (
        <GroupStayPanel
          groupState={groupState}
          approvedHostels={approvedHostels}
          profilePreview={userRecord}
          refreshing={refreshingDashboard || backend.hydrating}
          onCreateGroup={handleCreateGroupSubmit}
          onLookupGroup={handleLookupGroup}
          onRequestJoin={handleRequestGroupJoin}
          onRefresh={handleRefreshDashboard}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      ) : null}

      {activeTab === 'hostel' && !isActiveGroupMember && (
        <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-extrabold text-[#191817]">
                {assignedHostel ? assignedHostel.name : 'No Hostel Assigned'}
              </h2>
              {parentHostel ? (
                <p className="mt-0.5 text-xs font-bold text-[#8B5A12]">
                  Sub-location under: {parentHostel.name}
                </p>
              ) : null}
              {assignedHostel ? (
                <div className="mt-1.5 space-y-1 text-sm text-[#5C544D]">
                  <p className="flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-[#E66B50]" />
                    <span>{assignedHostel.address}</span>
                  </p>
                  <p className="text-xs font-semibold text-[#B64D36]">
                    Landmark: {assignedHostel.landmark}
                  </p>
                  {parseHostelMeta(assignedHostel).cleanNotes ? (
                    <p className="text-xs text-[#5C544D]">
                      Delivery Note: {parseHostelMeta(assignedHostel).cleanNotes}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <StatusBadge
              status={dispatchStatus}
              label={
                dispatchStatus === 'taken'
                  ? 'On the Way'
                  : dispatchStatus === 'delivered'
                    ? 'Delivered'
                    : dispatchStatus === 'ready'
                      ? 'Ready for Pickup'
                      : 'Preparing'
              }
            />
          </div>

          {assignedHostel ? (
            <>
              <HostelsOverviewMap
                markers={[
                  {
                    id: assignedHostel.id,
                    name: assignedHostel.name,
                    address: assignedHostel.address,
                    landmark: assignedHostel.landmark,
                    parentName: parentHostel?.name || '',
                    lat: assignedHostel.lat,
                    lng: assignedHostel.lng,
                    color: dispatchStatus === 'ready' ? 'coral' : 'charcoal',
                    pulse: dispatchStatus === 'ready',
                  },
                ]}
                heightClass="h-72"
              />

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href={getGoogleMapsSearchUrl(assignedHostel.lat, assignedHostel.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fb-btn-charcoal text-xs"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#F3B34F]" />
                  <span>Open in Google Maps</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                </a>

                <a
                  href={getGoogleMapsDirectionsUrl(assignedHostel.lat, assignedHostel.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fb-btn-cream text-xs"
                >
                  <Navigation className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Directions</span>
                </a>

                {!isActiveGroupMember ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResubmitDraftProfile(null);
                      setResubmitStage('hostel');
                    }}
                    className="fb-btn-cream text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#E66B50]" />
                    <span>Change Hostel / Request Pin</span>
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </section>
      )}

      {activeTab === 'profile' && (
        <div className="space-y-5">
          <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-4">
            <h2 className="font-display text-xl font-extrabold text-[#191817]">
              Recipient Account Details
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                  Full Name
                </p>
                <p className="mt-1 font-display text-sm font-extrabold text-[#191817]">
                  {userRecord.full_name}
                </p>
              </div>
              <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                  Google Email
                </p>
                <p className="mt-1 text-sm font-bold text-[#191817]">{userRecord.email}</p>
              </div>
              <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                  Phone
                </p>
                <p className="mt-1 text-sm font-bold text-[#191817]">{userRecord.phone}</p>
              </div>
              <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                  Meal Allocation
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-extrabold text-[#B64D36]">
                  <Users className="h-4 w-4 text-[#E66B50]" />
                  <span>
                    {userRecord.role === 'guide'
                      ? `Guide (${userRecord.people_count} people/day)`
                      : isNonStudentRecord(userRecord)
                        ? 'Working Professional (1 meal/day)'
                        : 'Student (1 meal/day)'}
                  </span>
                </p>
              </div>
              {userRecord.gender ? (
                <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                  <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                    Gender
                  </p>
                  <p className="mt-1 text-sm font-bold text-[#191817]">
                    {formatGenderLabel(userRecord.gender)}
                  </p>
                </div>
              ) : null}
              {isNonStudentRecord(userRecord) ? (
                <>
                  <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                    <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                      Profile Category
                    </p>
                    <p className="mt-1 text-sm font-bold text-[#191817]">
                      Working Professional / Non-Student
                    </p>
                  </div>
                  {userRecord.profession ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        Profession / Occupation
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {userRecord.profession}
                      </p>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  {userRecord.qualification || userRecord.program ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        Qualification &amp; Program
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {[
                          userRecord.qualification,
                          userRecord.program &&
                          userRecord.program !== userRecord.qualification
                            ? userRecord.program
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    </div>
                  ) : null}
                  {userRecord.stream || userRecord.branch ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        Stream / Branch / Specialization
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {[userRecord.stream, userRecord.branch].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                  ) : null}
                  {userRecord.academic_level ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        Current Class / Semester / Stage
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {userRecord.academic_level}
                      </p>
                    </div>
                  ) : null}
                  {userRecord.college ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        School / College / Institution
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {userRecord.college}
                      </p>
                    </div>
                  ) : null}
                  {!userRecord.qualification &&
                  (userRecord.course || userRecord.semester) ? (
                    <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                      <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                        Course &amp; Semester
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#191817]">
                        {[userRecord.course, userRecord.semester].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                  ) : null}
                </>
              )}
              {userRecord.student_id || userRecord.room_number ? (
                <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
                  <p className="text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                    ID &amp; Room
                  </p>
                  <p className="mt-1 text-sm font-bold text-[#191817]">
                    {[
                      userRecord.student_id ? `ID: ${userRecord.student_id}` : '',
                      formatRoomLabel(userRecord.room_number),
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              {!isActiveGroupMember ? (
                <button
                  type="button"
                  onClick={() => {
                    setResubmitDraftProfile(null);
                    setResubmitStage('profile');
                  }}
                  className="fb-btn-cream text-xs"
                >
                  <RefreshCw className="h-4 w-4 text-[#E66B50]" />
                  <span>Update Details / Hostel</span>
                </button>
              ) : (
                <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-2 text-[11px] font-semibold text-[#5C544D]">
                  Active Group Stay member — contact Markaz Admin to change location
                </span>
              )}
              <button type="button" onClick={handleSignOut} className="fb-btn-charcoal">
                <LogOut className="h-4 w-4 text-[#F3B34F]" />
                <span>Sign Out of Google Session</span>
              </button>
            </div>
          </section>

          {/* Account & Privacy Section (Play Store Data Compliance) */}
          <section className="glass-card rounded-[28px] p-5 sm:p-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[#E66B50]" />
                  <h2 className="font-display text-xl font-extrabold text-[#191817]">
                    Account &amp; Privacy
                  </h2>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#5C544D]">
                  Markaz Sehri by <strong>FoodBliz</strong> uses your details strictly for Ramadan
                  Sehri meal coordination. Zero ad tracking or third-party data sharing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to="/privacy-policy" className="fb-btn-cream min-h-[38px] px-4 py-1.5 text-xs">
                  <FileCheck2 className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Privacy Policy</span>
                </Link>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-[22px] border border-[#DC2626]/30 bg-[#FEF2F2] p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="space-y-1">
                <p className="font-display text-sm font-extrabold text-[#991B1B]">
                  Permanently Delete Account &amp; Data
                </p>
                <p className="text-xs leading-relaxed text-[#7F1D1D]">
                  Immediately deletes your profile (name, email, phone), hostel assignment, and all
                  30-day Ramadan calendar availability records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(true)}
                className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white shadow-[0_12px_24px_-12px_rgba(220,38,38,0.75)] transition hover:-translate-y-0.5 hover:bg-[#B91C1C]"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete Account</span>
              </button>
            </div>
          </section>
        </div>
      )}

      <DeleteAccountModal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        userRecord={userRecord}
        onConfirmDelete={handleConfirmDeleteAccount}
      />

      <MobileBottomNav items={navItems} activeId={activeTab} onChange={setActiveTab} />
    </div>
  );
}
