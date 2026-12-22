import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BellRing,
  ChevronRight,
  Crown,
  Loader2,
  LogOut,
  Menu,
  RefreshCw,
  ShieldAlert,
  UserCircle2,
} from 'lucide-react';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import { AuthLoadingCard, MobileBottomNav } from '../components/GlassUI';
import { useAdminNavBridge } from '../components/AdminNavBridge';
import { clearAllLiveNotifications } from '../services/liveNotificationService';
import {
  acceptMasterAdminInvitation,
  addFinanceContribution,
  adjustInventoryItemQuantity,
  approveAndPurgeDeletionRequest,
  approveGroupJoinRequest,
  approveGroupRequest,
  approveHostel,
  approveNormalAdmin,
  approveUser,
  assignStudentAdmin,
  bulkApproveUsers,
  cancelMasterAdminInvitation,
  createHostel,
  createInventoryCategory,
  createInventoryItem,
  deleteFinanceContribution,
  deleteFinanceFundSource,
  deleteFinancePurchase,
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
  getFinanceOverview,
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
  getStudentAdminAssignments,
  getStudentAdminAuditLogs,
  getUsers,
  inviteMasterAdmin,
  isAdminDataReady,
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
  removeStudentAdmin,
  reopenDeliveredDispatch,
  resetDemoData,
  revokeAccount,
  saveFinanceFundSource,
  saveFinancePurchase,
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
  cancelPendingAuthResolution,
  clearOAuthError,
  getActiveAdminSession,
  getAdminPortalAuthUser,
  retryAuthResolution,
  signInAdmin,
  signInAdminWithMagicLink,
  signInWithGoogleOAuth,
  signOutAdmin,
} from '../services/authService';
import {
  canAccessMasterAdminSection,
  canManageSettings,
  canRevokeAccounts,
  formatAdminRoleLabel,
  getVisibleAdminNavIds,
  getVisibleApprovalSubTabs,
  hasAdminPermission,
} from '../utils/adminPermissions';
import {
  AdminNavigationMenu,
  buildAdminMenuSections,
  findActiveAdminLocation,
} from './admin/AdminNavigationMenu';
import { AdminLoginGate } from './admin/AdminLoginGate';
import { AdminRegistrationFlow } from './admin/AdminRegistrationFlow';
import { AdminDashboardTab } from './admin/AdminDashboardTab';
import { AdminHostelsTab } from './admin/AdminHostelsTab';
import { AdminGroupsTab } from './admin/AdminGroupsTab';
import { AdminApprovalsTab } from './admin/AdminApprovalsTab';
import { AdminPeopleTab } from './admin/AdminPeopleTab';
import { AdminRidersTab } from './admin/AdminRidersTab';
import { AdminInventoryTab } from './admin/AdminInventoryTab';
import { AdminFinanceTab } from './admin/AdminFinanceTab';
import { AdminManagementTab } from './admin/AdminManagementTab';
import { AdminProfileTab } from './admin/AdminProfileTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';

const ADMIN_SECTION_ALIASES = Object.freeze({
  dashboard: 'dashboard',
  hostels: 'hostels',
  groups: 'groups',
  approvals: 'approvals',
  riders: 'riders',
  people: 'people',
  students: 'people',
  inventory: 'inventory',
  finance: 'finance',
  funds: 'finance',
  admin_management: 'admin_management',
  'admin-management': 'admin_management',
  adminmgmt: 'admin_management',
  'admin-mgmt': 'admin_management',
  profile: 'profile',
  settings: 'settings',
});

function resolveRequestedAdminSection(location) {
  const pathname = String(location?.pathname || '/admin');
  const suffix = pathname.replace(/^\/admin\/?/, '').split('/')[0]?.trim().toLowerCase() || '';
  if (suffix && ADMIN_SECTION_ALIASES[suffix]) {
    return ADMIN_SECTION_ALIASES[suffix];
  }
  const params = new URLSearchParams(location?.search || '');
  const paramVal = String(params.get('tab') || params.get('section') || '').trim().toLowerCase();
  if (paramVal && ADMIN_SECTION_ALIASES[paramVal]) {
    return ADMIN_SECTION_ALIASES[paramVal];
  }
  const hashVal = String(location?.hash || '').replace(/^#/, '').trim().toLowerCase();
  if (hashVal && ADMIN_SECTION_ALIASES[hashVal]) {
    return ADMIN_SECTION_ALIASES[hashVal];
  }
  return null;
}

function buildAdminSectionPath(tabId, currentSearch = '') {
  const segment = tabId === 'admin_management' ? 'admin-management' : tabId;
  const params = new URLSearchParams(currentSearch || '');
  params.delete('tab');
  params.delete('section');
  const qs = params.toString();
  return `/admin/${segment}${qs ? `?${qs}` : ''}`;
}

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
  const location = useLocation();
  const navigate = useNavigate();

  const adminSession = getActiveAdminSession();
  const adminAuthUser = !adminSession ? getAdminPortalAuthUser() : null;
  const accessState =
    adminSession?.accessState || (isUsingLiveSupabase() ? getAdminAccessState() : null);

  const isMasterAdmin = canAccessMasterAdminSection(accessState);
  const canRevoke = canRevokeAccounts(accessState);
  const canViewDashboard = hasAdminPermission(accessState, 'dashboard', 'view');
  const visibleNavIds = adminSession ? getVisibleAdminNavIds(accessState) : [];
  const allowedApprovalSubTabs = adminSession ? getVisibleApprovalSubTabs(accessState) : [];

  const requestedTab = resolveRequestedAdminSection(location);
  const defaultTab = visibleNavIds[0] || 'profile';
  const deniedTab =
    adminSession && requestedTab && !visibleNavIds.includes(requestedTab) ? requestedTab : null;
  const activeTab =
    deniedTab || (requestedTab && visibleNavIds.includes(requestedTab) ? requestedTab : defaultTab);

  const selectTab = (tabId) => {
    const nextPath = buildAdminSectionPath(tabId, location.search);
    if (`${location.pathname}${location.search}` !== nextPath || location.hash) {
      navigate(nextPath);
    }
  };

  const [approvalsSubTab, setApprovalsSubTab] = useState(null);
  const [dashboardSection, setDashboardSection] = useState('overview');
  const [inventoryStockFilter, setInventoryStockFilter] = useState('all');
  const [financeSection, setFinanceSection] = useState('funds');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState(Number(settings.current_ramadan_day) || 14);
  const [selectedCycleDate, setSelectedCycleDate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [acceptingBannerInvite, setAcceptingBannerInvite] = useState(false);
  const [bannerInviteToken, setBannerInviteToken] = useState('');
  const [clockTick, setClockTick] = useState(() => Date.now());

  const adminNavBridge = useAdminNavBridge();
  const registerMenuControl = adminNavBridge?.registerMenuControl;
  const toggleMenu = useCallback(() => setMenuOpen((prev) => !prev), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const canShowAdminMenu =
    Boolean(adminSession) &&
    !(isUsingLiveSupabase() && !isAdminDataReady()) &&
    visibleNavIds.length > 0;

  // Lightweight pending alert badge count for the top navbar hamburger trigger
  const menuAlertCount = useMemo(() => {
    if (!canShowAdminMenu) return 0;
    const hMap = new Map(db.hostels.map((h) => [h.id, h]));
    const usersCount = allowedApprovalSubTabs.includes('users')
      ? getUsers({ status: 'pending' }).filter((u) => {
          if (!u.hostel_id) return false;
          const h = hMap.get(u.hostel_id);
          return Boolean(
            h && h.status === 'approved' && (h.location_scope || 'directory') === 'directory'
          );
        }).length
      : 0;
    const placesCount = allowedApprovalSubTabs.includes('places')
      ? getHostels({ status: 'pending' }).length
      : 0;
    const groupsCount = allowedApprovalSubTabs.includes('groups')
      ? getStayGroups({ status: 'pending' }).length
      : 0;
    const joinsCount = allowedApprovalSubTabs.includes('joins')
      ? getGroupJoinRequests({ status: 'pending' }).length
      : 0;
    const deletionsCount =
      canRevoke && allowedApprovalSubTabs.includes('deletions')
        ? getDeletionRequests({ status: 'pending' }).length
        : 0;
    const ridersCount = visibleNavIds.includes('riders')
      ? getRiderProfiles({ status: 'pending' }).length
      : 0;
    const adminsCount = isMasterAdmin ? getAdminProfiles({ status: 'pending' }).length : 0;
    return (
      usersCount +
      placesCount +
      groupsCount +
      joinsCount +
      deletionsCount +
      ridersCount +
      adminsCount
    );
  }, [
    canShowAdminMenu,
    db,
    allowedApprovalSubTabs,
    visibleNavIds,
    canRevoke,
    isMasterAdmin,
  ]);

  useEffect(() => {
    if (!registerMenuControl) return;
    if (!canShowAdminMenu) {
      registerMenuControl(null);
      return;
    }
    registerMenuControl({
      open: menuOpen,
      alertCount: menuAlertCount,
      toggle: toggleMenu,
    });
  }, [registerMenuControl, canShowAdminMenu, menuOpen, menuAlertCount, toggleMenu]);

  useEffect(() => {
    if (!registerMenuControl) return undefined;
    return () => registerMenuControl(null);
  }, [registerMenuControl]);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Explicitly ensure no Student or Rider live order notifications ever remain on Admin Portal
  useEffect(() => {
    void clearAllLiveNotifications();
  }, []);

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
    if (adminSession && isUsingLiveSupabase() && canViewDashboard) {
      void ensureAdminDayLoaded(selectedDay);
      if (selectedCycleDate) {
        void fetchAdminDispatchBoard(selectedDay, selectedCycleDate);
      }
    }
  }, [adminSession?.email, canViewDashboard, selectedDay, selectedCycleDate]);

  const adminAccessFetchRef = useRef('');

  useEffect(() => {
    if (auth.oauthError) {
      showToast(auth.oauthError, { type: 'error' });
      clearOAuthError();
    }
  }, [auth.oauthError, showToast]);

  useEffect(() => {
    if (!adminAuthUser || !isUsingLiveSupabase() || auth.resolving) return;
    if (accessState?.is_authenticated) return;
    if (adminAccessFetchRef.current === adminAuthUser.authUserId) return;
    adminAccessFetchRef.current = adminAuthUser.authUserId;
    void refreshAdminAccessState().catch(() => {});
  }, [adminAuthUser?.authUserId, auth.resolving, accessState?.is_authenticated]);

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
      <AuthLoadingCard
        eyebrow="Markaz Admin"
        title="Verifying Coordinator Session..."
        subtitle="Checking your authorized Markaz role and module permissions."
        onRetry={() => void retryAuthResolution()}
        onCancel={cancelPendingAuthResolution}
      />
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

  if (isUsingLiveSupabase() && !isAdminDataReady()) {
    return (
      <AuthLoadingCard
        eyebrow="Markaz Admin"
        title="Loading Admin Dashboard..."
        subtitle="Syncing hostels, students, and today's dispatch board."
        onRetry={() => void manualRefreshData()}
        onCancel={handleSignOut}
        cancelLabel="Sign Out"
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
  const studentAdminAssignments = getStudentAdminAssignments();
  const studentAdminAuditLogs = getStudentAdminAuditLogs();
  const pendingGroups = stayGroups.filter((g) => g.status === 'pending');
  const pendingJoinRequests = getGroupJoinRequests({ status: 'pending' });
  const allDeletionRequests = canRevoke ? getDeletionRequests() : [];
  const pendingDeletionRequests = allDeletionRequests.filter((r) => r.status === 'pending');
  const completedDeletionRequests = allDeletionRequests.filter((r) => r.status === 'completed');
  const inventoryCategories = getInventoryCategories();
  const inventoryItems = getInventoryItems();
  const financeOverview = visibleNavIds.includes('finance') ? getFinanceOverview() : null;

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

  const preparingCount = summary.rows.filter((r) => r.dispatch.status === 'preparing').length;
  const readyCount = summary.rows.filter((r) => r.dispatch.status === 'ready').length;
  const onWayCount = summary.rows.filter((r) => r.dispatch.status === 'taken').length;
  const deliveredCount = summary.rows.filter(
    (r) => r.dispatch.status === 'delivered' || r.dispatch.status === 'completed'
  ).length;
  const inventoryInStockCount = inventoryItems.filter((item) => item.in_stock !== false).length;
  const inventoryOutOfStockCount = inventoryItems.length - inventoryInStockCount;

  const menuSections = buildAdminMenuSections({
    visibleNavIds,
    allowedApprovalSubTabs,
    isMasterAdmin,
    counts: {
      totalPackagesToCook: summary.totalPackagesToCook,
      preparingCount,
      readyCount,
      onWayCount,
      deliveredCount,
      activeHostelsCount: summary.activeHostelsCount,
      subLocationsCount: summary.activeSubLocationsCount,
      stayGroupsCount: stayGroups.length,
      approvedResidentsCount: summary.totalApprovedResidents,
      pendingRidersCount: summary.pendingRidersCount,
      pendingAdminRequestsCount: pendingAdminRequests.length,
      pendingUsersCount: pendingUsers.length,
      pendingHostelsCount: pendingHostels.length,
      pendingGroupsCount: pendingGroups.length,
      pendingJoinRequestsCount: pendingJoinRequests.length,
      pendingDeletionRequestsCount: pendingDeletionRequests.length,
      visibleApprovalsBadge,
      inventoryTotalCount: inventoryItems.length,
      inventoryInStockCount,
      inventoryOutOfStockCount,
      financeSourcesCount: financeOverview?.sources?.length || 0,
      financePurchasesCount: financeOverview?.purchases?.length || 0,
      financeLedgerCount:
        (financeOverview?.contributions?.length || 0) +
        (financeOverview?.purchases?.length || 0),
      financeOverBudget: Number(financeOverview?.summary?.remaining_balance || 0) < 0,
    },
  });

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

  const resolvedApprovalsSubTab =
    approvalsSubTab && allowedApprovalSubTabs.includes(approvalsSubTab)
      ? approvalsSubTab
      : pickNextAllowedApprovalSubTab();

  const activeLocation = findActiveAdminLocation(menuSections, {
    activeTab,
    deniedTab,
    dashboardSection,
    approvalsSubTab: resolvedApprovalsSubTab,
    inventoryFilter: inventoryStockFilter,
    financeSection,
  });

  const activeSectionObj =
    menuSections.find((s) => s.id === activeLocation.sectionId) || null;

  const isMenuItemActive = (item) => {
    if (deniedTab || !item || item.tabId !== activeTab) return false;
    if (item.tabId === 'dashboard') {
      return item.dashboardSection === (dashboardSection || 'overview');
    }
    if (item.tabId === 'approvals') {
      return Boolean(resolvedApprovalsSubTab) && item.approvalsSubTab === resolvedApprovalsSubTab;
    }
    if (item.tabId === 'inventory') {
      return item.inventoryFilter === (inventoryStockFilter || 'all');
    }
    if (item.tabId === 'finance') {
      return item.financeSection === (financeSection || 'funds');
    }
    return true;
  };

  const activeSectionBottomNavItems =
    !deniedTab && activeSectionObj && activeSectionObj.items.length > 1
      ? activeSectionObj.items.map((item) => ({
          id: item.key,
          label: item.shortLabel || item.label,
          icon: item.icon,
          badge: Number(item.count) || 0,
          _item: item,
        }))
      : [];

  const activeBottomNavId =
    activeSectionBottomNavItems.find((nav) => isMenuItemActive(nav._item))?.id || '';

  const showDesktopSectionPills =
    !deniedTab &&
    activeSectionObj &&
    (activeSectionObj.id === 'directory' || activeSectionObj.id === 'system') &&
    activeSectionObj.items.length > 1;

  const pendingInvite =
    !isMasterAdmin && accessState?.pending_master_invite ? accessState.pending_master_invite : null;

  const handleSelectSection = (section) => {
    if (!section?.items?.length) return;
    if (section.id === 'orders') {
      setDashboardSection('overview');
      selectTab('dashboard');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    if (section.id === 'approvals') {
      const nextSub = pickNextAllowedApprovalSubTab();
      if (nextSub) setApprovalsSubTab(nextSub);
      selectTab('approvals');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    if (section.id === 'stock') {
      setInventoryStockFilter('all');
      selectTab('inventory');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    if (section.id === 'finance') {
      setFinanceSection('funds');
      selectTab('finance');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    const existingInSection = section.items.find((i) => i.tabId === activeTab);
    const targetItem = existingInSection || section.items[0];
    selectTab(targetItem.tabId);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  const handleMenuNavigate = (item) => {
    if (!item?.tabId) return;
    if (item.tabId === 'dashboard') {
      const targetSection = item.dashboardSection || 'overview';
      setDashboardSection(targetSection);
      selectTab('dashboard');
      if (targetSection === 'overview') {
        window.scrollTo?.({ top: 0, behavior: 'smooth' });
      } else {
        window.setTimeout(() => {
          document
            .getElementById('kitchen-dispatch-board')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 90);
      }
      return;
    }
    if (item.tabId === 'approvals' && item.approvalsSubTab) {
      setApprovalsSubTab(item.approvalsSubTab);
      selectTab('approvals');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    if (item.tabId === 'inventory' && item.inventoryFilter) {
      setInventoryStockFilter(item.inventoryFilter);
      selectTab('inventory');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    if (item.tabId === 'finance' && item.financeSection) {
      setFinanceSection(item.financeSection);
      selectTab('finance');
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    selectTab(item.tabId);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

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
      const res = await revokeAccount({ targetType, targetId, reason });
      const notes = [];
      if (Number(res?.released_dispatches_count) > 0) {
        notes.push(`${res.released_dispatches_count} active dispatch(es) released`);
      }
      if (res?.removed_from_group) {
        notes.push('removed from active group');
      }
      const noteSuffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
      if (res?.authControl?.ok === false && res.authControl.warning) {
        showToast(
          `Account revoked in database${noteSuffix}, but Auth session ban failed: ${res.authControl.warning}. Please retry or check Auth settings.`,
          {
            type: 'amber',
            title: 'Partial Revocation — Action Needed',
          }
        );
      } else {
        showToast(`Account access revoked and recorded in audit log${noteSuffix}.`, {
          type: 'amber',
          title: 'Account Revoked',
        });
      }
      return true;
    } catch (err) {
      handleActionError(err, 'Failed to revoke account.');
      return false;
    }
  };

  const handleReinstateAccount = async ({ targetType, targetId, reason, permissions = null }) => {
    try {
      const res = await reinstateAccount({ targetType, targetId, reason, permissions });
      if (res?.authControl?.ok === false && res.authControl.warning) {
        showToast(
          `Account reinstated in database, but Auth unban failed: ${res.authControl.warning}. Please retry or unban in Auth settings.`,
          {
            type: 'amber',
            title: 'Partial Reinstatement — Action Needed',
          }
        );
      } else {
        showToast('Account reinstated and recorded in audit log.', {
          type: 'success',
          title: 'Account Reinstated',
        });
      }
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

  const handleAssignStudentAdmin = async ({ userId, scopeType, scopeId, notes }) => {
    return runAction(async () => {
      const res = await assignStudentAdmin({ userId, scopeType, scopeId, notes });
      if (res?.already_assigned) {
        showToast(`Already assigned as Student Admin for ${res.scope_name || scopeType}.`, {
          type: 'amber',
        });
      } else {
        showToast(`Assigned Student Admin for ${res?.scope_name || scopeType}!`, {
          type: 'success',
          title: 'Student Admin Added',
        });
      }
      return res;
    });
  };

  const handleRemoveStudentAdmin = async (assignment) => {
    return runAction(
      () => removeStudentAdmin(assignment.id, 'Removed from Admin Portal'),
      `Removed Student Admin access for ${assignment.student_name || 'student'}.`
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

  return (
    <div className="mx-auto max-w-[1220px] space-y-4 pb-28 sm:space-y-5 sm:pb-14">
      {/* Compact Active Section Bar (opens the 3-line organized menu drawer) */}
      {visibleNavIds.length > 0 ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-[22px] border border-[#DFD5C5] bg-[#FAF7F1]/90 px-3 py-2 shadow-xs backdrop-blur-sm sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="flex min-w-0 cursor-pointer items-center gap-2 rounded-full pr-2 text-left transition hover:opacity-80"
              aria-label="Switch Admin section"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
                <Menu className="h-3.5 w-3.5" />
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-xs">
                <span className="truncate font-bold text-[#82786F]">
                  {activeLocation.sectionTitle}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#C9B9A2]" />
                <span className="truncate font-display font-extrabold text-[#191817]">
                  {activeLocation.itemLabel}
                </span>
              </span>
            </button>

            {showDesktopSectionPills ? (
              <div className="hidden flex-wrap items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1 sm:flex">
                {activeSectionObj.items.map((item) => {
                  const ItemIcon = item.icon;
                  const isActive = isMenuItemActive(item);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleMenuNavigate(item)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        isActive
                          ? 'bg-[#E66B50] text-[#FAF7F1] shadow-xs'
                          : 'text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
                      }`}
                    >
                      <ItemIcon className="h-3.5 w-3.5" />
                      <span>{item.shortLabel || item.label}</span>
                      {item.count > 0 ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold tabular-nums ${
                            isActive ? 'bg-[#FAF7F1] text-[#191817]' : 'bg-[#F3B34F] text-[#191817]'
                          }`}
                        >
                          {item.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {activeTab !== 'approvals' &&
            visibleApprovalsBadge > 0 &&
            allowedApprovalSubTabs.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  const nextSub = pickNextAllowedApprovalSubTab();
                  if (nextSub) setApprovalsSubTab(nextSub);
                  selectTab('approvals');
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#F3B34F]/70 bg-[#FFF4DC] px-2.5 py-1 text-[11px] font-extrabold text-[#8B5A12] transition hover:bg-[#F3B34F]/30 tabular-nums"
              >
                <BellRing className="h-3 w-3 shrink-0 text-[#D9822B]" />
                <span>{visibleApprovalsBadge}</span>
                <span className="hidden sm:inline">pending</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Sync latest data"
              aria-label="Sync latest data"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] transition hover:bg-[#E5DAC8] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <span className="hidden rounded-full bg-[#191817] px-3 py-1 text-[10.5px] font-bold text-[#F3B34F] md:inline-flex">
              {formatAdminRoleLabel(accessState?.admin_role, accessState?.master_admin_position)}
            </span>
          </div>
        </div>
      ) : null}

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

      {visibleNavIds.length === 0 ? (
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

      {deniedTab ? (
        <section
          role="alert"
          data-testid="admin-access-denied"
          className="glass-card mx-auto max-w-lg rounded-[28px] p-8 text-center space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCEAE6] text-[#9E3520]">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
              Access Denied
            </p>
            <h2 className="font-display text-xl font-extrabold text-[#191817]">
              {deniedTab === 'settings'
                ? 'Unauthorized — Master Admins Only'
                : deniedTab === 'admin_management'
                  ? 'Admin Management Restricted'
                  : 'Unauthorized Section'}
            </h2>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              {deniedTab === 'settings'
                ? 'System Settings (Ramadan calendar, daily cutoff, kitchen buffer, delivery window, reset schedule, and platform controls) can only be accessed by the three authorized Master Admin accounts.'
                : deniedTab === 'admin_management'
                  ? 'Admin Management, Master Admin hierarchy controls, audit logs, and account revocation are restricted exclusively to Master Admin accounts.'
                  : 'Your current Admin account does not have permission to open this section.'}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {visibleNavIds.includes('profile') ? (
              <button
                type="button"
                onClick={() => selectTab('profile')}
                className="fb-btn-coral text-xs"
              >
                <UserCircle2 className="h-4 w-4" />
                <span>Open My Profile</span>
              </button>
            ) : null}
            {visibleNavIds.find((id) => id !== 'profile') ? (
              <button
                type="button"
                onClick={() => selectTab(visibleNavIds.find((id) => id !== 'profile'))}
                className="fb-btn-cream text-xs"
              >
                <span>Back to Portal</span>
              </button>
            ) : null}
            <button type="button" onClick={handleSignOut} className="fb-btn-cream text-xs">
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </section>
      ) : null}

      {!deniedTab && activeTab === 'dashboard' && visibleNavIds.includes('dashboard') && (
        <AdminDashboardTab
          selectedDay={selectedDay}
          selectedCycleDate={selectedCycleDate}
          cycleHistory={cycleInfo.cycleHistory}
          onSelectDay={setSelectedDay}
          onSelectCycleDate={setSelectedCycleDate}
          settings={settings}
          summary={summary}
          canManage={hasAdminPermission(accessState, 'dashboard', 'manage')}
          requestedSection={dashboardSection === 'overview' ? null : dashboardSection}
          onSectionChange={(nextSection) => setDashboardSection(nextSection)}
          onSendHostelToReady={handleSendHostelToReady}
          onReleaseDispatch={handleReleaseDispatch}
          onReopenDeliveredDispatch={handleReopenDeliveredDispatch}
          onOpenApprovals={
            allowedApprovalSubTabs.length > 0
              ? () => {
                  const nextSub = pickNextAllowedApprovalSubTab();
                  if (!nextSub) return;
                  setApprovalsSubTab(nextSub);
                  selectTab('approvals');
                }
              : undefined
          }
        />
      )}

      {!deniedTab && activeTab === 'hostels' && visibleNavIds.includes('hostels') && (
        <AdminHostelsTab
          summary={summary}
          users={db.users}
          studentAdminAssignments={studentAdminAssignments}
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

      {!deniedTab && activeTab === 'groups' && visibleNavIds.includes('groups') && (
        <AdminGroupsTab
          stayGroups={stayGroups}
          groupMemberships={groupMemberships}
          allHostels={db.hostels}
          allUsers={db.users}
          studentAdminAssignments={studentAdminAssignments}
          canManage={hasAdminPermission(accessState, 'groups', 'manage')}
          onSuspendGroup={handleSuspendGroup}
          onReinstateGroup={handleReinstateGroup}
          onRemoveMember={handleRemoveGroupMember}
          onTransferLeadership={handleTransferGroupLeadership}
          onNotify={(msg, type = 'success') => showToast(msg, { type })}
        />
      )}

      {!deniedTab && activeTab === 'approvals' && visibleNavIds.includes('approvals') && (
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

      {!deniedTab && activeTab === 'riders' && visibleNavIds.includes('riders') && (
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

      {!deniedTab && activeTab === 'people' && visibleNavIds.includes('people') && (
        <AdminPeopleTab
          users={db.users}
          hostels={db.hostels}
          stayGroups={stayGroups}
          groupMemberships={groupMemberships}
          studentAdminAssignments={studentAdminAssignments}
          studentAdminAuditLogs={studentAdminAuditLogs}
          settings={settings}
          pendingDeletionCount={canRevoke ? pendingDeletionRequests.length : 0}
          canManage={hasAdminPermission(accessState, 'students', 'manage')}
          canRevoke={canRevoke}
          onAssignStudentAdmin={handleAssignStudentAdmin}
          onRemoveStudentAdmin={handleRemoveStudentAdmin}
          onOpenDeletionQueue={
            canRevoke
              ? () => {
                  setApprovalsSubTab('deletions');
                  selectTab('approvals');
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

      {!deniedTab && activeTab === 'inventory' && visibleNavIds.includes('inventory') && (
        <AdminInventoryTab
          categories={inventoryCategories}
          items={inventoryItems}
          liveSupabase={isUsingLiveSupabase()}
          inventorySchemaReady={isInventorySchemaReady()}
          canManage={hasAdminPermission(accessState, 'inventory', 'manage')}
          requestedStockFilter={inventoryStockFilter}
          onStockFilterChange={setInventoryStockFilter}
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

      {!deniedTab && activeTab === 'finance' && visibleNavIds.includes('finance') && (
        <AdminFinanceTab
          overview={financeOverview}
          canManage={hasAdminPermission(accessState, 'finance', 'manage')}
          requestedSection={financeSection}
          onSectionChange={setFinanceSection}
          onSaveFundSource={(payload) =>
            runAction(
              () => saveFinanceFundSource(payload),
              payload.id
                ? `Updated ${payload.name}`
                : `Added ${payload.name} to Finance`
            )
          }
          onDeleteFundSource={(id) =>
            runAction(() => deleteFinanceFundSource(id), 'Fund source deleted')
          }
          onAddContribution={(payload) =>
            runAction(() => addFinanceContribution(payload), 'Payment recorded')
          }
          onDeleteContribution={(id) =>
            runAction(() => deleteFinanceContribution(id), 'Payment record removed')
          }
          onSavePurchase={(payload) =>
            runAction(
              () => saveFinancePurchase(payload),
              payload.id ? `Updated purchase: ${payload.title}` : `Logged purchase: ${payload.title}`
            )
          }
          onDeletePurchase={(id) =>
            runAction(() => deleteFinancePurchase(id), 'Purchase removed')
          }
        />
      )}

      {!deniedTab && activeTab === 'admin_management' && isMasterAdmin && (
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

      {!deniedTab && activeTab === 'profile' && visibleNavIds.includes('profile') && (
        <AdminProfileTab
          adminEmail={adminSession.email}
          accessState={accessState}
          masterOverview={masterOverview}
          modules={permissionModules}
          isMasterAdmin={isMasterAdmin}
          liveSupabase={isUsingLiveSupabase()}
          refreshing={refreshing}
          hydrating={backend.hydrating}
          pendingAdminRequestsCount={pendingAdminRequests.length}
          onRefresh={handleManualRefresh}
          onOpenAdminManagement={
            isMasterAdmin ? () => selectTab('admin_management') : undefined
          }
          onOpenSettings={isMasterAdmin ? () => selectTab('settings') : undefined}
          onSignOut={handleSignOut}
        />
      )}

      {!deniedTab && activeTab === 'settings' && isMasterAdmin && (
        <AdminSettingsTab
          settings={settings}
          currentAdminEmail={adminSession.email}
          accessState={accessState}
          liveSupabase={isUsingLiveSupabase()}
          canManage={canManageSettings(accessState)}
          isMasterAdmin={isMasterAdmin}
          refreshing={refreshing}
          hydrating={backend.hydrating}
          pendingAdminRequestsCount={pendingAdminRequests.length}
          onRefresh={handleManualRefresh}
          onSignOut={handleSignOut}
          onOpenAdminManagement={
            isMasterAdmin ? () => selectTab('admin_management') : undefined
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

      {activeSectionBottomNavItems.length > 1 ? (
        <MobileBottomNav
          items={activeSectionBottomNavItems}
          activeId={activeBottomNavId}
          onChange={(itemId) => {
            const found = activeSectionBottomNavItems.find((n) => n.id === itemId);
            if (found?._item) handleMenuNavigate(found._item);
          }}
        />
      ) : null}

      {menuSections.length > 0 ? (
        <AdminNavigationMenu
          open={menuOpen}
          onClose={closeMenu}
          sections={menuSections}
          activeTab={activeTab}
          deniedTab={deniedTab}
          dashboardSection={dashboardSection}
          approvalsSubTab={resolvedApprovalsSubTab}
          inventoryFilter={inventoryStockFilter}
          financeSection={financeSection}
          adminEmail={adminSession.email}
          accessState={accessState}
          refreshing={refreshing}
          onSelectSection={handleSelectSection}
          onRefresh={handleManualRefresh}
          onSignOut={handleSignOut}
        />
      ) : null}
    </div>
  );
}
