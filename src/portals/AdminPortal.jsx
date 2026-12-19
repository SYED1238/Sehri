import React, { useEffect, useState } from 'react';
import {
  Bike,
  Building2,
  ClipboardCheck,
  Home,
  LayoutDashboard,
  Loader2,
  LogOut,
  MailPlus,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import { GlassModal, MobileBottomNav } from '../components/GlassUI';
import {
  adjustInventoryItemQuantity,
  approveAndPurgeDeletionRequest,
  approveGroupJoinRequest,
  approveGroupRequest,
  approveHostel,
  approveUser,
  bulkApproveUsers,
  createHostel,
  createInventoryCategory,
  createInventoryItem,
  deleteHostel,
  deleteInventoryCategory,
  deleteInventoryItem,
  deleteUser,
  dismissDeletionRequest,
  ensureAdminDayLoaded,
  fetchAdminDispatchBoard,
  getDeletionRequests,
  getDispatchCycleInfo,
  getGroupJoinRequests,
  getGroupMemberships,
  getHostels,
  getInventoryCategories,
  getInventoryItems,
  getKitchenSummaryForDay,
  getRiderAuditLogs,
  getRiderProfiles,
  getStayGroups,
  getUsers,
  isInventorySchemaReady,
  isUsingLiveSupabase,
  manualRefreshData,
  markLocationReviewed,
  reinstateGroup,
  rejectGroupJoinRequest,
  rejectGroupRequest,
  rejectHostel,
  rejectUser,
  releaseDispatchToAvailable,
  removeGroupMember,
  reopenDeliveredDispatch,
  resetDemoData,
  sendHostelToReady,
  setInventoryItemStock,
  setRiderApprovalStatus,
  setUserDayAvailability,
  suspendGroup,
  transferGroupLeadership,
  updateHostel,
  updateInventoryCategory,
  updateInventoryItem,
  updateSettings,
  updateUser,
} from '../services/dataService';
import {
  clearOAuthError,
  getActiveAdminSession,
  signInAdmin,
  signInAdminWithMagicLink,
  signInWithGoogleOAuth,
  signOutAdmin,
} from '../services/authService';
import { AdminLoginGate } from './admin/AdminLoginGate';
import { AdminDashboardTab } from './admin/AdminDashboardTab';
import { AdminHostelsTab } from './admin/AdminHostelsTab';
import { AdminGroupsTab } from './admin/AdminGroupsTab';
import { AdminApprovalsTab } from './admin/AdminApprovalsTab';
import { AdminPeopleTab } from './admin/AdminPeopleTab';
import { AdminRidersTab } from './admin/AdminRidersTab';
import { AdminInventoryTab } from './admin/AdminInventoryTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';
import { AdminEmailsManager } from './admin/AdminEmailsManager';

export function AdminPortal() {
  const { auth, backend, db, settings } = useMarkazState();
  const { showToast } = useToast();

  const adminSession = getActiveAdminSession();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [approvalsSubTab, setApprovalsSubTab] = useState(null);
  const [selectedDay, setSelectedDay] = useState(Number(settings.current_ramadan_day) || 14);
  const [selectedCycleDate, setSelectedCycleDate] = useState(null);
  const [adminsModalOpen, setAdminsModalOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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

  useEffect(() => {
    if (adminSession && isUsingLiveSupabase()) {
      void ensureAdminDayLoaded(selectedDay);
      if (selectedCycleDate) {
        void fetchAdminDispatchBoard(selectedDay, selectedCycleDate);
      }
    }
  }, [adminSession?.email, selectedDay, selectedCycleDate]);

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
      await manualRefreshData();
      await ensureAdminDayLoaded(selectedDay);
      showToast('Synced latest approvals, people & kitchen dispatches', { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Unable to refresh right now.', { type: 'error' });
    } finally {
      setRefreshing(false);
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
              Checking your authorized Markaz coordinator credentials.
            </p>
          </div>
        </div>
      </div>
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
  const allDeletionRequests = getDeletionRequests();
  const pendingDeletionRequests = allDeletionRequests.filter((r) => r.status === 'pending');
  const completedDeletionRequests = allDeletionRequests.filter((r) => r.status === 'completed');
  const inventoryCategories = getInventoryCategories();
  const inventoryItems = getInventoryItems();

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'hostels', label: 'Hostels', icon: Building2 },
    { id: 'groups', label: 'Groups', icon: Home },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: ClipboardCheck,
      badge: summary.totalPendingApprovals,
    },
    {
      id: 'riders',
      label: 'Riders',
      icon: Bike,
      badge: summary.pendingRidersCount,
    },
    { id: 'people', label: 'People', icon: Users },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const runAction = async (fn, successMsg) => {
    try {
      const result = await fn();
      if (successMsg) showToast(successMsg, { type: 'success' });
      return result === undefined ? true : result;
    } catch (err) {
      showToast(err?.message || 'Action failed. Check admin permissions.', { type: 'error' });
      return false;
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
      showToast(err?.message || 'Failed to send hostel to Ready to Dispatch.', { type: 'error' });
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
      showToast(err?.message || 'Failed to release dispatch.', { type: 'error' });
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
      showToast(err?.message || 'Failed to reopen dispatch.', { type: 'error' });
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
      showToast(err?.message || 'Failed to update rider status.', { type: 'error' });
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
      showToast(err?.message || 'Failed to reject user.', { type: 'error' });
    }
  };

  const handleMarkLocationReviewed = async (hostel) => {
    try {
      await markLocationReviewed(hostel.id, adminSession.email);
      showToast(`Location reviewed: ${hostel.name}`, { type: 'success' });
    } catch (err) {
      showToast(err?.message || 'Failed to mark location reviewed.', { type: 'error' });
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
      showToast(err?.message || 'Failed to approve hostel.', { type: 'error' });
    }
  };

  const handleRejectHostel = async (hostel, reason = '') => {
    try {
      await rejectHostel(hostel.id, reason);
      showToast(`Rejected new place request: ${hostel.name}`, { type: 'amber' });
    } catch (err) {
      showToast(err?.message || 'Failed to reject hostel.', { type: 'error' });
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
      showToast(err?.message || 'Failed to approve group.', { type: 'error' });
    }
  };

  const handleRejectGroup = async (group, reason) => {
    try {
      await rejectGroupRequest(group.id, reason);
      showToast(`Rejected group request: ${group.group_name}`, { type: 'amber' });
    } catch (err) {
      showToast(err?.message || 'Failed to reject group.', { type: 'error' });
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
      showToast(err?.message || 'Failed to approve join request.', { type: 'error' });
    }
  };

  const handleRejectJoinRequest = async (req, reason) => {
    try {
      await rejectGroupJoinRequest(req.id, reason);
      showToast('Rejected group join request', { type: 'amber' });
    } catch (err) {
      showToast(err?.message || 'Failed to reject join request.', { type: 'error' });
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
      showToast(err?.message || 'Failed to purge user data.', { type: 'error' });
    }
  };

  const handleDismissDeletionRequest = async (reqItem) => {
    await runAction(
      () => dismissDeletionRequest(reqItem.id),
      `Removed deletion request log for ${reqItem.email}`
    );
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-5 pb-32 sm:pb-14">
      {/* FoodBliz Dark Charcoal Admin Command Header */}
      <section className="no-print rounded-[28px] border border-[#2C2824] bg-[#191817] p-5 text-[#FAF7F1] shadow-[0_24px_48px_-22px_rgba(25,24,23,0.45)] sm:px-7 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E66B50] text-[#FAF7F1] shadow-[0_10px_22px_-10px_rgba(230,107,80,0.75)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base font-extrabold text-[#FAF7F1] sm:text-lg">
                  Markaz Coordinator Control
                </h1>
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
              title="Sync latest approvals, people & dispatches"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#F3B34F] ${
                  refreshing || backend.hydrating ? 'animate-spin' : ''
                }`}
              />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAdminsModalOpen(true)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#E66B50]/50 bg-[#E66B50]/18 px-4 py-2 text-xs font-bold text-[#FAF7F1] transition hover:bg-[#E66B50]"
            >
              <MailPlus className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Admins ({(settings.authorized_admin_emails || []).length})</span>
            </button>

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
      </section>

      {activeTab === 'dashboard' && (
        <AdminDashboardTab
          selectedDay={selectedDay}
          selectedCycleDate={selectedCycleDate}
          cycleHistory={cycleInfo.cycleHistory}
          onSelectDay={setSelectedDay}
          onSelectCycleDate={setSelectedCycleDate}
          settings={settings}
          summary={summary}
          onSendHostelToReady={handleSendHostelToReady}
          onReleaseDispatch={handleReleaseDispatch}
          onReopenDeliveredDispatch={handleReopenDeliveredDispatch}
          onOpenApprovals={() => {
            const nextSub =
              pendingUsers.length > 0
                ? 'users'
                : pendingHostels.length > 0
                  ? 'places'
                  : pendingGroups.length > 0
                    ? 'groups'
                    : pendingJoinRequests.length > 0
                      ? 'joins'
                      : pendingDeletionRequests.length > 0
                        ? 'deletions'
                        : 'users';
            setApprovalsSubTab(nextSub);
            setActiveTab('approvals');
          }}
        />
      )}

      {activeTab === 'hostels' && (
        <AdminHostelsTab
          summary={summary}
          users={db.users}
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

      {activeTab === 'groups' && (
        <AdminGroupsTab
          stayGroups={stayGroups}
          groupMemberships={groupMemberships}
          allHostels={db.hostels}
          allUsers={db.users}
          onSuspendGroup={handleSuspendGroup}
          onReinstateGroup={handleReinstateGroup}
          onRemoveMember={handleRemoveGroupMember}
          onTransferLeadership={handleTransferGroupLeadership}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      )}

      {activeTab === 'approvals' && (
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

      {activeTab === 'riders' && (
        <AdminRidersTab
          riderProfiles={riderProfiles}
          auditLogs={riderAuditLogs}
          onSetRiderStatus={handleSetRiderStatus}
        />
      )}

      {activeTab === 'people' && (
        <AdminPeopleTab
          users={db.users}
          hostels={db.hostels}
          settings={settings}
          pendingDeletionCount={pendingDeletionRequests.length}
          onOpenDeletionQueue={() => {
            setApprovalsSubTab('deletions');
            setActiveTab('approvals');
          }}
          onUpdateUser={(id, updates) =>
            void runAction(async () => {
              const u = await updateUser(id, updates);
              showToast(`Updated ${u?.full_name || 'user'}`, { type: 'success' });
            })
          }
          onDeleteUser={(u) =>
            void runAction(async () => {
              await deleteUser(u.id);
              showToast(`Removed ${u.full_name}`, { type: 'amber' });
            })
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

      {activeTab === 'inventory' && (
        <AdminInventoryTab
          categories={inventoryCategories}
          items={inventoryItems}
          liveSupabase={isUsingLiveSupabase()}
          inventorySchemaReady={isInventorySchemaReady()}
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

      {activeTab === 'settings' && (
        <AdminSettingsTab
          settings={settings}
          currentAdminEmail={adminSession.email}
          liveSupabase={isUsingLiveSupabase()}
          onUpdateSettings={(partial, msg) =>
            runAction(
              () => updateSettings(partial),
              msg || 'System settings updated'
            )
          }
          onResetDemoData={() =>
            void runAction(
              () => resetDemoData(),
              'Demo data restored (~540 meals across 6 hostels)'
            )
          }
        />
      )}

      <GlassModal
        open={adminsModalOpen}
        onClose={() => setAdminsModalOpen(false)}
        eyebrow="ADMIN ACCESS CONTROL"
        title="Manage Authorized Admin Emails"
        subtitle="Any email added here can log in as an Admin at /admin."
      >
        <AdminEmailsManager
          authorizedEmails={settings.authorized_admin_emails || []}
          currentAdminEmail={adminSession.email}
          compact={true}
          onUpdateSettings={(partial, msg) =>
            runAction(
              () => updateSettings(partial),
              msg || 'Authorized admin emails updated'
            )
          }
        />
      </GlassModal>

      <MobileBottomNav items={navItems} activeId={activeTab} onChange={setActiveTab} />
    </div>
  );
}
