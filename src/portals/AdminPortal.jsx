import React, { useEffect, useState } from 'react';
import {
  Bike,
  Building2,
  ClipboardCheck,
  Crown,
  Home,
  LayoutDashboard,
  Loader2,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import { MobileBottomNav } from '../components/GlassUI';
import {
  acceptMasterAdminInvitation,
  adjustInventoryItemQuantity,
  approveAndPurgeDeletionRequest,
  approveGroupJoinRequest,
  approveGroupRequest,
  approveHostel,
  approveNormalAdmin,
  approveUser,
  bulkApproveUsers,
  cancelMasterAdminInvitation,
  createHostel,
  createInventoryCategory,
  createInventoryItem,
  deleteHostel,
  deleteInventoryCategory,
  deleteInventoryItem,
  dismissDeletionRequest,
  ensureAdminDayLoaded,
  fetchAdminDispatchBoard,
  getAdminAccessState,
  getAdminAuditLogs,
  getAdminPermissionModules,
  getAdminPermissionsMap,
  getAdminProfiles,
  getDeletionRequests,
  getDispatchCycleInfo,
  getGroupJoinRequests,
  getGroupMemberships,
  getHostels,
  getInventoryCategories,
  getInventoryItems,
  getKitchenSummaryForDay,
  getMasterAdminOverview,
  getRiderAuditLogs,
  getRiderProfiles,
  getStayGroups,
  getUsers,
  inviteMasterAdmin,
  isInventorySchemaReady,
  isUsingLiveSupabase,
  manualRefreshData,
  markLocationReviewed,
  refreshAdminAccessState,
  reinstateAccount,
  reinstateGroup,
  rejectGroupJoinRequest,
  rejectGroupRequest,
  rejectHostel,
  rejectNormalAdmin,
  rejectUser,
  releaseDispatchToAvailable,
  removeGroupMember,
  removeMasterAdmin,
  reopenDeliveredDispatch,
  resetDemoData,
  revokeAccount,
  sendHostelToReady,
  setInventoryItemStock,
  setRiderApprovalStatus,
  setUserDayAvailability,
  submitAdminRegistration,
  suspendGroup,
  transferGroupLeadership,
  updateHostel,
  updateInventoryCategory,
  updateInventoryItem,
  updateMasterInviteExpiryHours,
  updateNormalAdminPermissions,
  updateSettings,
  updateUser,
} from '../services/dataService';
import {
  clearOAuthError,
  getActiveAdminSession,
  getAdminPortalAuthUser,
  signInAdmin,
  signInAdminWithMagicLink,
  signInWithGoogleOAuth,
  signOutAdmin,
} from '../services/authService';
import {
  canAccessMasterAdminSection,
  canRevokeAccounts,
  formatAdminRoleLabel,
  getVisibleAdminNavIds,
  getVisibleApprovalSubTabs,
  hasAdminPermission,
} from '../utils/adminPermissions';
import { AdminLoginGate } from './admin/AdminLoginGate';
import { AdminRegistrationFlow } from './admin/AdminRegistrationFlow';
import { AdminDashboardTab } from './admin/AdminDashboardTab';
import { AdminHostelsTab } from './admin/AdminHostelsTab';
import { AdminGroupsTab } from './admin/AdminGroupsTab';
import { AdminApprovalsTab } from './admin/AdminApprovalsTab';
import { AdminPeopleTab } from './admin/AdminPeopleTab';
import { AdminRidersTab } from './admin/AdminRidersTab';
import { AdminInventoryTab } from './admin/AdminInventoryTab';
import { AdminManagementTab } from './admin/AdminManagementTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';

function isAuthDeniedError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === '42501' ||
    code === '28000' ||
    /permission denied|unauthorized|master admin|revoked|insufficient privilege/i.test(msg)
  );
}

export function AdminPortal() {
  const { auth, backend, db, settings } = useMarkazState();
  const { showToast } = useToast();

  const adminSession = getActiveAdminSession();
  const adminAuthUser = !adminSession ? getAdminPortalAuthUser() : null;
  const accessState =
    adminSession?.accessState || (isUsingLiveSupabase() ? getAdminAccessState() : null);

  const isMasterAdmin = canAccessMasterAdminSection(accessState);
  const canRevoke = canRevokeAccounts(accessState);
  const canViewDashboard = hasAdminPermission(accessState, 'dashboard', 'view');
  const visibleNavIds = adminSession ? getVisibleAdminNavIds(accessState) : [];
  const allowedApprovalSubTabs = adminSession ? getVisibleApprovalSubTabs(accessState) : [];

  const [activeTab, setActiveTab] = useState('dashboard');
  const [approvalsSubTab, setApprovalsSubTab] = useState(null);
  const [selectedDay, setSelectedDay] = useState(Number(settings.current_ramadan_day) || 14);
  const [selectedCycleDate, setSelectedCycleDate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [acceptingBannerInvite, setAcceptingBannerInvite] = useState(false);
  const [bannerInviteToken, setBannerInviteToken] = useState('');
  const [clockTick, setClockTick] = useState(() => Date.now());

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
    setSelectedDay(Number(settings.current_ramadan_day) || 14);
    setSelectedCycleDate(null);
  }, [settings.current_ramadan_day]);

  // Keep active tab strictly inside permitted navigation whenever permissions change mid-session
  useEffect(() => {
    if (!adminSession) return;
    if (visibleNavIds.length > 0 && !visibleNavIds.includes(activeTab)) {
      setActiveTab(visibleNavIds[0]);
    }
  }, [adminSession?.email, activeTab, visibleNavIds.join(',')]);

  useEffect(() => {
    if (adminSession && isUsingLiveSupabase() && canViewDashboard) {
      void ensureAdminDayLoaded(selectedDay);
      if (selectedCycleDate) {
        void fetchAdminDispatchBoard(selectedDay, selectedCycleDate);
      }
    }
  }, [adminSession?.email, canViewDashboard, selectedDay, selectedCycleDate]);

  useEffect(() => {
    if (auth.oauthError) {
      showToast(auth.oauthError, { type: 'error' });
      clearOAuthError();
    }
  }, [auth.oauthError, showToast]);

  const handleLogin = (email) => {
    const res = signInAdmin(email);
    if (res.ok) {
      showToast(`Admin signed in: ${res.session.email}`, { type: 'success' });
    } else {
      showToast(res.error, { type: 'error' });
    }
    return res;
  };

  const handleSignOut = async () => {
    try {
      await signOutAdmin();
      showToast('Signed out of Admin Portal', { type: 'amber' });
    } catch (err) {
      showToast(err?.message || 'Unable to sign out right now.', { type: 'error' });
    }
  };

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshAdminAccessState();
      await manualRefreshData();
      if (canViewDashboard) {
        await ensureAdminDayLoaded(selectedDay);
      }
      showToast('Synced latest permissions, approvals & kitchen dispatches', { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Unable to refresh right now.', { type: 'error' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleActionError = (err, fallbackMsg) => {
    showToast(err?.message || fallbackMsg, { type: 'error' });
    if (isUsingLiveSupabase() && isAuthDeniedError(err)) {
      void refreshAdminAccessState();
    }
  };

  if (!adminSession && (auth.resolving || (isUsingLiveSupabase() && backend.mode === 'checking'))) {
    return (
      <div className="mx-auto max-w-md py-12 sm:py-20">
        <div className="glass-card-strong rounded-[32px] p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7]">
            <Loader2 className="h-6 w-6 animate-spin text-[#E66B50]" />
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
              Markaz Admin
            </p>
            <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#191817]">
              Verifying Coordinator Session...
            </h2>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Checking your authorized Markaz role and module permissions.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Google user who is not yet an active Admin (pending invite, applicant, rejected, revoked)
  if (!adminSession && adminAuthUser && isUsingLiveSupabase()) {
    return (
      <AdminRegistrationFlow
        authUser={adminAuthUser}
        accessState={accessState}
        onSubmitRegistration={async (payload) => {
          const res = await submitAdminRegistration(payload);
          showToast('Admin registration request submitted for Master Admin review.', {
            type: 'success',
          });
          return res;
        }}
        onAcceptMasterInvite={async (payload) => {
          const res = await acceptMasterAdminInvitation(payload);
          showToast(
            `Welcome! You are now active as Master Admin ${res?.position || ''}.`.trim(),
            { type: 'success', title: 'Master Admin Activated' }
          );
          return res;
        }}
        onRefreshStatus={async () => {
          await refreshAdminAccessState();
          showToast('Checked latest authorization status.', { type: 'amber' });
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!adminSession) {
    return (
      <AdminLoginGate
        backend={backend}
        oauthError={auth.oauthError}
        demoAuthorizedEmails={
          backend.mode === 'local_fallback'
            ? settings.authorized_admin_emails || ['admin@markaz.org']
            : []
        }
        onLogin={handleLogin}
        onGoogleLogin={() => signInWithGoogleOAuth('admin')}
        onMagicLinkLogin={signInAdminWithMagicLink}
      />
    );
  }

  const summary = getKitchenSummaryForDay(selectedDay, new Date(clockTick), selectedCycleDate);
  const cycleInfo = getDispatchCycleInfo();
  const riderProfiles = getRiderProfiles();
  const riderAuditLogs = getRiderAuditLogs();
  const hostelByIdMap = new Map(db.hostels.map((h) => [h.id, h]));

  // Deduplicate: Pending Users only lists users in already-approved directory hostels
  const pendingUsers = getUsers({ status: 'pending' }).filter((u) => {
    if (!u.hostel_id) return false;
    const h = hostelByIdMap.get(u.hostel_id);
    return Boolean(h && h.status === 'approved' && (h.location_scope || 'directory') === 'directory');
  });
  const pendingHostels = getHostels({ status: 'pending' });
  const stayGroups = getStayGroups();
  const groupMemberships = getGroupMemberships();
  const pendingGroups = stayGroups.filter((g) => g.status === 'pending');
  const pendingJoinRequests = getGroupJoinRequests({ status: 'pending' });
  const allDeletionRequests = canRevoke ? getDeletionRequests() : [];
  const pendingDeletionRequests = allDeletionRequests.filter((r) => r.status === 'pending');
  const completedDeletionRequests = allDeletionRequests.filter((r) => r.status === 'completed');
  const inventoryCategories = getInventoryCategories();
  const inventoryItems = getInventoryItems();

  // Master Admin governance state (loaded only for Master Admins)
  const adminProfiles = isMasterAdmin ? getAdminProfiles() : [];
  const pendingAdminRequests = adminProfiles.filter((a) => a.status === 'pending');
  const masterOverview = isMasterAdmin ? getMasterAdminOverview() : null;
  const adminAuditLogs = isMasterAdmin ? getAdminAuditLogs() : [];
  const permissionModules = getAdminPermissionModules();

  // Count only approval queues this admin is authorized to see
  const visibleApprovalsBadge =
    (allowedApprovalSubTabs.includes('users') ? pendingUsers.length : 0) +
    (allowedApprovalSubTabs.includes('places') ? pendingHostels.length : 0) +
    (allowedApprovalSubTabs.includes('groups') ? pendingGroups.length : 0) +
    (allowedApprovalSubTabs.includes('joins') ? pendingJoinRequests.length : 0) +
    (allowedApprovalSubTabs.includes('deletions') ? pendingDeletionRequests.length : 0);

  const allNavItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'hostels', label: 'Hostels', icon: Building2 },
    { id: 'groups', label: 'Groups', icon: Home },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: ClipboardCheck,
      badge: visibleApprovalsBadge,
    },
    {
      id: 'riders',
      label: 'Riders',
      icon: Bike,
      badge: summary.pendingRidersCount,
    },
    { id: 'people', label: 'People', icon: Users },
    { id: 'inventory', label: 'Inventory', icon: Package },
    {
      id: 'admin_management',
      label: 'Admin Mgmt',
      icon: Crown,
      badge: pendingAdminRequests.length,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const navItems = allNavItems.filter((item) => visibleNavIds.includes(item.id));
  const roleLabel = formatAdminRoleLabel(
    accessState?.admin_role,
    accessState?.master_admin_position
  );
  const pendingInvite =
    !isMasterAdmin && accessState?.pending_master_invite ? accessState.pending_master_invite : null;

  const runAction = async (fn, successMsg) => {
    try {
      const result = await fn();
      if (successMsg) showToast(successMsg, { type: 'success' });
      return result === undefined ? true : result;
    } catch (err) {
      handleActionError(err, 'Action failed. Check admin permissions.');
      return false;
    }
  };

  const handleAcceptBannerInvite = async (e) => {
    e.preventDefault();
    if (!pendingInvite || acceptingBannerInvite) return;
    setAcceptingBannerInvite(true);
    try {
      const res = await acceptMasterAdminInvitation({
        invitationId: pendingInvite.id,
        token: bannerInviteToken.trim() || null,
      });
      setBannerInviteToken('');
      showToast(
        `Master Admin ${res?.position || pendingInvite.position} activated! Existing profile preserved.`,
        { type: 'success', title: 'Appointment Active' }
      );
    } catch (err) {
      handleActionError(err, 'Unable to accept Master Admin invitation.');
    } finally {
      setAcceptingBannerInvite(false);
    }
  };

  const handleSendHostelToReady = async (hostelId) => {
    try {
      const disp = await sendHostelToReady(hostelId);
      const hostelName = db.hostels.find((h) => h.id === hostelId)?.name || 'Hostel';
      showToast(
        `${hostelName} sent to Ready to Dispatch (${disp.meal_count_snapshot} packages locked).`,
        { type: 'success', title: 'Ready to Dispatch' }
      );
      return disp;
    } catch (err) {
      handleActionError(err, 'Failed to send hostel to Ready to Dispatch.');
      return false;
    }
  };

  const handleReleaseDispatch = async (dispatchId, reason) => {
    try {
      await releaseDispatchToAvailable(dispatchId, reason);
      showToast('Dispatch released back to Available for Pickup.', {
        type: 'amber',
        title: 'Assignment Released',
      });
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to release dispatch.');
      return false;
    }
  };

  const handleReopenDeliveredDispatch = async (dispatchId, reason) => {
    try {
      await reopenDeliveredDispatch(dispatchId, reason);
      showToast('Delivered dispatch reopened and logged in audit trail.', {
        type: 'amber',
        title: 'Dispatch Reopened',
      });
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to reopen dispatch.');
      return false;
    }
  };

  const handleSetRiderStatus = async (riderProfileId, newStatus, reason) => {
    try {
      const updated = await setRiderApprovalStatus(riderProfileId, newStatus, reason);
      const labelMap = {
        approved: 'Approved',
        rejected: 'Rejected',
        suspended: 'Suspended',
      };
      showToast(
        `${updated?.full_name || 'Rider'} status set to ${labelMap[newStatus] || newStatus}.`,
        { type: newStatus === 'approved' ? 'success' : 'amber' }
      );
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to update rider status.');
      return false;
    }
  };

  const handleRevokeAccount = async ({ targetType, targetId, reason }) => {
    try {
      await revokeAccount({ targetType, targetId, reason });
      showToast('Account access revoked and recorded in audit log.', {
        type: 'amber',
        title: 'Account Revoked',
      });
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to revoke account.');
      return false;
    }
  };

  const handleReinstateAccount = async ({ targetType, targetId, reason, permissions = null }) => {
    try {
      await reinstateAccount({ targetType, targetId, reason, permissions });
      showToast('Account reinstated and recorded in audit log.', {
        type: 'success',
        title: 'Account Reinstated',
      });
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to reinstate account.');
      return false;
    }
  };

  const handleApproveUser = async (user, hasPendingHostel) => {
    await runAction(
      () => approveUser(user.id),
      hasPendingHostel
        ? `Approved ${user.full_name} and published their new hostel!`
        : `Approved ${user.full_name}`
    );
  };

  const handleBulkApproveUsers = async (userIds) => {
    await runAction(
      () => bulkApproveUsers(userIds),
      `Approved ${userIds.length} selected registration(s)!`
    );
  };

  const handleRejectUser = async (user) => {
    try {
      await rejectUser(user.id);
      showToast(`Marked ${user.full_name} as Not Approved`, { type: 'amber' });
    } catch (err) {
      handleActionError(err, 'Failed to reject user.');
    }
  };

  const handleMarkLocationReviewed = async (hostel) => {
    try {
      await markLocationReviewed(hostel.id, adminSession.email);
      showToast(`Location reviewed: ${hostel.name}`, { type: 'success' });
    } catch (err) {
      handleActionError(err, 'Failed to mark location reviewed.');
    }
  };

  const handleApproveHostel = async (hostel) => {
    try {
      const { approvedUsersCount } = await approveHostel(hostel.id);
      showToast(
        `Published ${hostel.name}${approvedUsersCount ? ` & approved ${approvedUsersCount} linked request(s)` : ''}!`,
        { type: 'success' }
      );
    } catch (err) {
      handleActionError(err, 'Failed to approve hostel.');
    }
  };

  const handleRejectHostel = async (hostel, reason = '') => {
    try {
      await rejectHostel(hostel.id, reason);
      showToast(`Rejected new place request: ${hostel.name}`, { type: 'amber' });
    } catch (err) {
      handleActionError(err, 'Failed to reject hostel.');
    }
  };

  const handleApproveGroup = async (group) => {
    try {
      const res = await approveGroupRequest(group.id);
      const code = res?.group?.group_code || '';
      showToast(
        `Approved "${group.group_name}"${code ? ` — Group ID: ${code}` : ''}!`,
        { type: 'success', title: 'Group Approved' }
      );
    } catch (err) {
      handleActionError(err, 'Failed to approve group.');
    }
  };

  const handleRejectGroup = async (group, reason) => {
    try {
      await rejectGroupRequest(group.id, reason);
      showToast(`Rejected group request: ${group.group_name}`, { type: 'amber' });
    } catch (err) {
      handleActionError(err, 'Failed to reject group.');
    }
  };

  const handleApproveJoinRequest = async (req) => {
    try {
      await approveGroupJoinRequest(req.id);
      showToast('Approved group join request and assigned shared location!', {
        type: 'success',
        title: 'Member Added',
      });
    } catch (err) {
      handleActionError(err, 'Failed to approve join request.');
    }
  };

  const handleRejectJoinRequest = async (req, reason) => {
    try {
      await rejectGroupJoinRequest(req.id, reason);
      showToast('Rejected group join request', { type: 'amber' });
    } catch (err) {
      handleActionError(err, 'Failed to reject join request.');
    }
  };

  const handleSuspendGroup = async (group, reason) => {
    await runAction(
      () => suspendGroup(group.id, reason),
      `Suspended group "${group.group_name}". Deliveries and joins paused.`
    );
  };

  const handleReinstateGroup = async (group) => {
    await runAction(
      () => reinstateGroup(group.id),
      `Reinstated group "${group.group_name}".`
    );
  };

  const handleRemoveGroupMember = async (group, userId) => {
    await runAction(
      () => removeGroupMember(group.id, userId),
      `Removed member from "${group.group_name}".`
    );
  };

  const handleTransferGroupLeadership = async (group, newLeaderUserId) => {
    await runAction(
      () => transferGroupLeadership(group.id, newLeaderUserId),
      `Transferred leadership for "${group.group_name}".`
    );
  };

  const handleApproveAndPurgeDeletion = async (reqItem) => {
    try {
      const res = await approveAndPurgeDeletionRequest(reqItem.id, adminSession.email);
      const found = Boolean(res?.purgedUser || res?.purged_user_found);
      showToast(
        found
          ? `Purged account & availability records for ${reqItem.email}`
          : `Completed deletion request for ${reqItem.email} (no active profile found)`,
        { type: 'success', title: 'User Data Purged' }
      );
    } catch (err) {
      handleActionError(err, 'Failed to purge user data.');
    }
  };

  const handleDismissDeletionRequest = async (reqItem) => {
    await runAction(
      () => dismissDeletionRequest(reqItem.id),
      `Removed deletion request log for ${reqItem.email}`
    );
  };

  const pickNextAllowedApprovalSubTab = () => {
    const ordered = [
      { id: 'users', count: pendingUsers.length },
      { id: 'places', count: pendingHostels.length },
      { id: 'groups', count: pendingGroups.length },
      { id: 'joins', count: pendingJoinRequests.length },
      { id: 'deletions', count: pendingDeletionRequests.length },
    ].filter((q) => allowedApprovalSubTabs.includes(q.id));
    if (ordered.length === 0) return null;
    const withPending = ordered.find((q) => q.count > 0);
    return withPending ? withPending.id : ordered[0].id;
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-5 pb-32 sm:pb-14">
      {/* FoodBliz Dark Charcoal Admin Command Header */}
      <section className="no-print rounded-[28px] border border-[#2C2824] bg-[#191817] p-5 text-[#FAF7F1] shadow-[0_24px_48px_-22px_rgba(25,24,23,0.45)] sm:px-7 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-[0_10px_22px_-10px_rgba(230,107,80,0.75)] ${
                isMasterAdmin ? 'bg-[#F3B34F] text-[#191817]' : 'bg-[#E66B50] text-[#FAF7F1]'
              }`}
            >
              {isMasterAdmin ? <Crown className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base font-extrabold text-[#FAF7F1] sm:text-lg">
                  Markaz Coordinator Control
                </h1>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-[0.1em] uppercase ${
                    accessState?.is_primary_master_admin
                      ? 'bg-[#F3B34F] text-[#191817]'
                      : isMasterAdmin
                        ? 'bg-[#F3B34F]/25 text-[#F3B34F]'
                        : 'bg-white/12 text-[#FAF7F1]/85'
                  }`}
                >
                  {roleLabel}
                </span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E66B50]/20 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
                  {isUsingLiveSupabase() ? 'Live DB' : 'Demo'}
                </span>
              </div>
              <p className="break-all text-xs text-[#FAF7F1]/65">
                Signed in as{' '}
                <span className="font-semibold text-[#FAF7F1]">{adminSession.email}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshing || backend.hydrating}
              onClick={handleManualRefresh}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14 disabled:opacity-60"
              title="Sync latest permissions, approvals & dispatches"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#F3B34F] ${
                  refreshing || backend.hydrating ? 'animate-spin' : ''
                }`}
              />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            {isMasterAdmin ? (
              <button
                type="button"
                onClick={() => setActiveTab('admin_management')}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#F3B34F]/50 bg-[#F3B34F]/15 px-4 py-2 text-xs font-bold text-[#F3B34F] transition hover:bg-[#F3B34F] hover:text-[#191817]"
              >
                <Crown className="h-3.5 w-3.5" />
                <span>
                  Admin Management
                  {pendingAdminRequests.length > 0 ? ` (${pendingAdminRequests.length})` : ''}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
            >
              <LogOut className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {navItems.length > 0 ? (
          <div className="mt-4 hidden flex-wrap items-center gap-2 border-t border-white/10 pt-3.5 sm:flex">
            {navItems.map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                  activeTab === id
                    ? 'bg-[#E66B50] text-[#FAF7F1] shadow-[0_10px_24px_-12px_rgba(230,107,80,0.85)]'
                    : 'text-[#FAF7F1]/75 hover:bg-white/10 hover:text-[#FAF7F1]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                {badge > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                      activeTab === id
                        ? 'bg-[#FAF7F1] text-[#191817]'
                        : 'bg-[#F3B34F] text-[#191817]'
                    }`}
                  >
                    {badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {/* Pending Master Admin Appointment Banner (for existing approved Normal Admins) */}
      {pendingInvite ? (
        <section className="rounded-[24px] border border-[#F3B34F] bg-[#FFF8E6] p-4 sm:p-5 shadow-xs">
          <form
            onSubmit={handleAcceptBannerInvite}
            className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
                <Crown className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-sm font-extrabold text-[#191817]">
                  Pending Master Admin {pendingInvite.position} Invitation
                </p>
                <p className="text-xs text-[#5C544D]">
                  The Primary Master Admin invited your Google account ({adminSession.email}) to
                  Position {pendingInvite.position}. Accepting preserves your existing profile and
                  history.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={bannerInviteToken}
                onChange={(e) => setBannerInviteToken(e.target.value)}
                placeholder="Optional invitation token"
                className="fb-input min-w-[200px] bg-white text-xs font-mono"
              />
              <button
                type="submit"
                disabled={acceptingBannerInvite}
                className="fb-btn-coral min-h-[40px] px-4 py-2 text-xs disabled:opacity-60"
              >
                {acceptingBannerInvite ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Crown className="h-3.5 w-3.5" />
                )}
                <span>Verify &amp; Accept</span>
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {navItems.length === 0 ? (
        <section className="glass-card rounded-[28px] p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FCEAE6] text-[#9E3520]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-extrabold text-[#191817]">
            No Active Module Permissions
          </h2>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-[#5C544D]">
            Your Normal Admin account is approved, but no Admin Portal modules are currently
            assigned. Contact a Master Admin to grant module permissions, then refresh.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="fb-btn-coral text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Check Permissions</span>
            </button>
            <button type="button" onClick={handleSignOut} className="fb-btn-cream text-xs">
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </section>
      ) : null}

      {activeTab === 'dashboard' && visibleNavIds.includes('dashboard') && (
        <AdminDashboardTab
          selectedDay={selectedDay}
          selectedCycleDate={selectedCycleDate}
          cycleHistory={cycleInfo.cycleHistory}
          onSelectDay={setSelectedDay}
          onSelectCycleDate={setSelectedCycleDate}
          settings={settings}
          summary={summary}
          canManage={hasAdminPermission(accessState, 'dashboard', 'manage')}
          onSendHostelToReady={handleSendHostelToReady}
          onReleaseDispatch={handleReleaseDispatch}
          onReopenDeliveredDispatch={handleReopenDeliveredDispatch}
          onOpenApprovals={
            allowedApprovalSubTabs.length > 0
              ? () => {
                  const nextSub = pickNextAllowedApprovalSubTab();
                  if (!nextSub) return;
                  setApprovalsSubTab(nextSub);
                  setActiveTab('approvals');
                }
              : undefined
          }
        />
      )}

      {activeTab === 'hostels' && visibleNavIds.includes('hostels') && (
        <AdminHostelsTab
          summary={summary}
          users={db.users}
          canManage={hasAdminPermission(accessState, 'hostels', 'manage')}
          onCreateHostel={(data) =>
            runAction(async () => {
              const h = await createHostel(data);
              showToast(`Added hostel: ${h.name}`, { type: 'success' });
              return h;
            })
          }
          onUpdateHostel={(id, updates) =>
            runAction(async () => {
              const h = await updateHostel(id, updates);
              showToast(`Updated ${h?.name || 'hostel'}`, { type: 'success' });
              return h;
            })
          }
          onDeleteHostel={(id) =>
            runAction(async () => {
              await deleteHostel(id);
              showToast('Hostel removed', { type: 'amber' });
            })
          }
        />
      )}

      {activeTab === 'groups' && visibleNavIds.includes('groups') && (
        <AdminGroupsTab
          stayGroups={stayGroups}
          groupMemberships={groupMemberships}
          allHostels={db.hostels}
          allUsers={db.users}
          canManage={hasAdminPermission(accessState, 'groups', 'manage')}
          onSuspendGroup={handleSuspendGroup}
          onReinstateGroup={handleReinstateGroup}
          onRemoveMember={handleRemoveGroupMember}
          onTransferLeadership={handleTransferGroupLeadership}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      )}

      {activeTab === 'approvals' && visibleNavIds.includes('approvals') && (
        <AdminApprovalsTab
          pendingUsers={pendingUsers}
          pendingHostels={pendingHostels}
          pendingGroups={pendingGroups}
          pendingJoinRequests={pendingJoinRequests}
          pendingDeletionRequests={pendingDeletionRequests}
          completedDeletionRequests={completedDeletionRequests}
          stayGroups={stayGroups}
          allHostels={db.hostels}
          allUsers={db.users}
          allowedSubTabs={allowedApprovalSubTabs}
          requestedSubTab={approvalsSubTab}
          onSubTabChange={setApprovalsSubTab}
          onApproveUser={handleApproveUser}
          onBulkApproveUsers={handleBulkApproveUsers}
          onRejectUser={handleRejectUser}
          onMarkLocationReviewed={handleMarkLocationReviewed}
          onApproveHostel={handleApproveHostel}
          onRejectHostel={handleRejectHostel}
          onApproveGroup={handleApproveGroup}
          onRejectGroup={handleRejectGroup}
          onApproveJoinRequest={handleApproveJoinRequest}
          onRejectJoinRequest={handleRejectJoinRequest}
          onApproveAndPurgeDeletion={handleApproveAndPurgeDeletion}
          onDismissDeletionRequest={handleDismissDeletionRequest}
        />
      )}

      {activeTab === 'riders' && visibleNavIds.includes('riders') && (
        <AdminRidersTab
          riderProfiles={riderProfiles}
          auditLogs={riderAuditLogs}
          canApprove={hasAdminPermission(accessState, 'riders', 'approve')}
          canRevoke={canRevoke}
          onSetRiderStatus={handleSetRiderStatus}
          onRevokeRider={(targetId, reason) =>
            handleRevokeAccount({ targetType: 'rider', targetId, reason })
          }
          onReinstateRider={(targetId, reason) =>
            handleReinstateAccount({ targetType: 'rider', targetId, reason })
          }
        />
      )}

      {activeTab === 'people' && visibleNavIds.includes('people') && (
        <AdminPeopleTab
          users={db.users}
          hostels={db.hostels}
          settings={settings}
          pendingDeletionCount={canRevoke ? pendingDeletionRequests.length : 0}
          canManage={hasAdminPermission(accessState, 'students', 'manage')}
          canRevoke={canRevoke}
          onOpenDeletionQueue={
            canRevoke
              ? () => {
                  setApprovalsSubTab('deletions');
                  setActiveTab('approvals');
                }
              : undefined
          }
          onUpdateUser={(id, updates) =>
            void runAction(async () => {
              const u = await updateUser(id, updates);
              showToast(`Updated ${u?.full_name || 'user'}`, { type: 'success' });
            })
          }
          onRevokeUser={(targetId, reason) =>
            handleRevokeAccount({ targetType: 'student', targetId, reason })
          }
          onReinstateUser={(targetId, reason) =>
            handleReinstateAccount({ targetType: 'student', targetId, reason })
          }
          onSetUserDayAvailability={(u, day, nextVal) =>
            void runAction(async () => {
              await setUserDayAvailability(u.id, day, nextVal);
              showToast(
                `${u.full_name} — Day ${day} set to ${nextVal ? 'ON (Need Sehri)' : 'OFF (Skip)'}`,
                { type: nextVal ? 'success' : 'amber' }
              );
            })
          }
        />
      )}

      {activeTab === 'inventory' && visibleNavIds.includes('inventory') && (
        <AdminInventoryTab
          categories={inventoryCategories}
          items={inventoryItems}
          liveSupabase={isUsingLiveSupabase()}
          inventorySchemaReady={isInventorySchemaReady()}
          canManage={hasAdminPermission(accessState, 'inventory', 'manage')}
          onCreateCategory={async (payload) => {
            const created = await createInventoryCategory(payload);
            showToast(`Added category: ${created.name}`, { type: 'success' });
            return created;
          }}
          onUpdateCategory={async (id, payload) => {
            const updated = await updateInventoryCategory(id, payload);
            if (updated) {
              showToast(`Renamed category to ${updated.name}`, { type: 'success' });
            }
            return updated;
          }}
          onDeleteCategory={(id) =>
            runAction(async () => {
              await deleteInventoryCategory(id);
              showToast('Category removed', { type: 'amber' });
            })
          }
          onCreateItem={async (payload) => {
            const created = await createInventoryItem(payload);
            showToast(`Added ${created.name} (${created.quantity} ${created.unit})`, {
              type: 'success',
            });
            return created;
          }}
          onUpdateItem={async (id, payload) => {
            const updated = await updateInventoryItem(id, payload);
            showToast(`Updated ${updated?.name || 'item'}`, { type: 'success' });
            return updated;
          }}
          onSetItemStock={(item, inStock) =>
            runAction(async () => {
              await setInventoryItemStock(item.id, inStock);
              showToast(
                `${item.name} marked ${inStock ? 'In Stock' : 'Out of Stock'}`,
                { type: inStock ? 'success' : 'amber' }
              );
            })
          }
          onAdjustItemQuantity={(item, delta) =>
            runAction(async () => {
              const updated = await adjustInventoryItemQuantity(item.id, delta);
              if (updated) {
                showToast(`${item.name}: ${updated.quantity} ${updated.unit}`, {
                  type: 'success',
                });
              }
            })
          }
          onDeleteItem={(id) =>
            runAction(async () => {
              await deleteInventoryItem(id);
              showToast('Inventory item removed', { type: 'amber' });
            })
          }
        />
      )}

      {activeTab === 'admin_management' && isMasterAdmin && (
        <AdminManagementTab
          accessState={accessState}
          masterOverview={masterOverview}
          adminProfiles={adminProfiles}
          modules={permissionModules}
          getPermissionsMap={getAdminPermissionsMap}
          auditLogs={adminAuditLogs}
          onInviteMasterAdmin={async (payload) => {
            try {
              const res = await inviteMasterAdmin(payload);
              showToast(
                `Invitation created for Master Admin ${payload.position} (${payload.email}).`,
                { type: 'success', title: 'Invitation Sent' }
              );
              return res;
            } catch (err) {
              handleActionError(err, 'Unable to create Master Admin invitation.');
              throw err;
            }
          }}
          onCancelMasterInvite={(invitationId, reason) =>
            runAction(
              () => cancelMasterAdminInvitation(invitationId, reason),
              'Master Admin invitation cancelled.'
            )
          }
          onRemoveMasterAdmin={async (position, reason) => {
            try {
              await removeMasterAdmin(position, reason);
              showToast(`Removed Master Admin ${position} appointment.`, {
                type: 'amber',
                title: 'Master Admin Removed',
              });
              return true;
            } catch (err) {
              handleActionError(err, 'Unable to remove Master Admin.');
              throw err;
            }
          }}
          onUpdateInviteExpiry={(hours) =>
            runAction(
              () => updateMasterInviteExpiryHours(hours),
              `Invitation expiry updated to ${hours} hours.`
            )
          }
          onApproveAdmin={(adminProfileId, permissions) =>
            runAction(
              () => approveNormalAdmin(adminProfileId, permissions),
              'Normal Admin approved with selected permissions.'
            )
          }
          onRejectAdmin={(adminProfileId, reason) =>
            runAction(
              () => rejectNormalAdmin(adminProfileId, reason),
              'Admin registration request rejected.'
            )
          }
          onUpdateAdminPermissions={(adminProfileId, permissions, reason) =>
            runAction(
              () => updateNormalAdminPermissions(adminProfileId, permissions, reason),
              'Admin permissions updated and applied immediately.'
            )
          }
          onRevokeAccount={handleRevokeAccount}
          onReinstateAccount={handleReinstateAccount}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      )}

      {activeTab === 'settings' && visibleNavIds.includes('settings') && (
        <AdminSettingsTab
          settings={settings}
          currentAdminEmail={adminSession.email}
          liveSupabase={isUsingLiveSupabase()}
          canManage={hasAdminPermission(accessState, 'settings', 'manage')}
          isMasterAdmin={isMasterAdmin}
          onOpenAdminManagement={
            isMasterAdmin ? () => setActiveTab('admin_management') : undefined
          }
          onUpdateSettings={(partial, msg) =>
            runAction(() => updateSettings(partial), msg || 'System settings updated')
          }
          onResetDemoData={() =>
            void runAction(
              () => resetDemoData(),
              'Demo data restored (~540 meals across 6 hostels)'
            )
          }
        />
      )}

      {navItems.length > 0 ? (
        <MobileBottomNav items={navItems} activeId={activeTab} onChange={setActiveTab} />
      ) : null}
    </div>
  );
}
