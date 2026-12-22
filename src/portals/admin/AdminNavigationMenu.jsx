import React, { useEffect, useMemo } from 'react';
import {
  Bike,
  Boxes,
  Building2,
  ChefHat,
  ChevronRight,
  ClipboardCheck,
  Crown,
  Home,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  PackageCheck,
  PackageX,
  Receipt,
  RefreshCw,
  ScrollText,
  Settings,
  ShoppingBag,
  Trash2,
  Truck,
  UserCheck,
  UserCircle2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatAdminRoleLabel } from '../../utils/adminPermissions';

function BadgePill({ count, tone = 'coral' }) {
  if (!count || count <= 0) return null;
  const styles =
    tone === 'dark'
      ? 'bg-[#191817] text-[#F3B34F]'
      : tone === 'amber'
        ? 'bg-[#F3B34F] text-[#191817]'
        : tone === 'green'
          ? 'bg-[#EAF6EF] text-[#17593A] border border-[#B9DBC9]'
          : tone === 'red'
            ? 'bg-[#DC2626] text-white'
            : tone === 'muted'
              ? 'bg-[#EDE5D8] text-[#5C544D]'
              : 'bg-[#E66B50] text-[#FAF7F1]';

  return (
    <span
      className={`inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold tabular-nums ${styles}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Builds the permission-scoped collapsible menu groups for the Admin Portal.
 * All visibility strictly follows visibleNavIds and allowedApprovalSubTabs.
 */
export function buildAdminMenuSections({
  visibleNavIds = [],
  allowedApprovalSubTabs = [],
  isMasterAdmin = false,
  counts = {},
}) {
  const navSet = new Set(visibleNavIds);
  const approvalSet = new Set(allowedApprovalSubTabs);
  const sections = [];

  if (navSet.has('dashboard')) {
    const preparingCount = Number(counts.preparingCount) || 0;
    const readyCount = Number(counts.readyCount) || 0;
    const onWayCount = Number(counts.onWayCount) || 0;
    const deliveredCount = Number(counts.deliveredCount) || 0;
    const totalPackagesToCook = Number(counts.totalPackagesToCook) || 0;

    sections.push({
      id: 'orders',
      title: 'Orders',
      subtitle: 'Kitchen plan & dispatch',
      icon: ShoppingBag,
      badge: readyCount + onWayCount > 0 ? readyCount + onWayCount : 0,
      badgeTone: onWayCount > 0 ? 'amber' : 'coral',
      items: [
        {
          key: 'orders-overview',
          tabId: 'dashboard',
          dashboardSection: 'overview',
          label: 'Kitchen Overview',
          shortLabel: 'Overview',
          hint: totalPackagesToCook > 0 ? `${totalPackagesToCook} packages today` : 'Daily plan & KPIs',
          icon: LayoutDashboard,
          count: 0,
          countTone: 'muted',
        },
        {
          key: 'orders-preparing',
          tabId: 'dashboard',
          dashboardSection: 'preparing',
          label: 'Preparing',
          shortLabel: 'Preparing',
          hint: 'Hostels being packed',
          icon: ChefHat,
          count: preparingCount,
          countTone: 'muted',
        },
        {
          key: 'orders-ready',
          tabId: 'dashboard',
          dashboardSection: 'ready',
          label: 'Ready to Dispatch',
          shortLabel: 'Ready',
          hint: onWayCount > 0 ? `${onWayCount} rider on the way` : 'Pickup & active rides',
          icon: Truck,
          count: readyCount + onWayCount,
          countTone: onWayCount > 0 ? 'amber' : readyCount > 0 ? 'coral' : 'muted',
        },
        {
          key: 'orders-delivered',
          tabId: 'dashboard',
          dashboardSection: 'delivered',
          label: 'Delivered',
          shortLabel: 'Delivered',
          hint: 'Completed this cycle',
          icon: PackageCheck,
          count: deliveredCount,
          countTone: deliveredCount > 0 ? 'green' : 'muted',
        },
      ],
    });
  }

  const directoryItems = [];
  if (navSet.has('hostels')) {
    const activeHostelsCount = Number(counts.activeHostelsCount) || 0;
    const subLocationsCount = Number(counts.subLocationsCount) || 0;
    directoryItems.push({
      key: 'dir-hostels',
      tabId: 'hostels',
      label: 'Hostels & Places',
      shortLabel: 'Hostels',
      hint: subLocationsCount > 0 ? `${activeHostelsCount} main + ${subLocationsCount} sub` : 'Delivery locations',
      icon: Building2,
      count: 0,
      countTone: 'muted',
    });
  }
  if (navSet.has('groups')) {
    directoryItems.push({
      key: 'dir-groups',
      tabId: 'groups',
      label: 'Stay Groups',
      shortLabel: 'Groups',
      hint: 'Shared group locations',
      icon: Home,
      count: 0,
      countTone: 'muted',
    });
  }
  if (navSet.has('people')) {
    directoryItems.push({
      key: 'dir-people',
      tabId: 'people',
      label: 'Students & Guides',
      shortLabel: 'Students',
      hint: 'Approved residents & meals',
      icon: Users,
      count: 0,
      countTone: 'muted',
    });
  }
  if (navSet.has('riders')) {
    const pendingRidersCount = Number(counts.pendingRidersCount) || 0;
    directoryItems.push({
      key: 'dir-riders',
      tabId: 'riders',
      label: 'Riders',
      shortLabel: 'Riders',
      hint: pendingRidersCount > 0 ? `${pendingRidersCount} awaiting approval` : 'Delivery partners',
      icon: Bike,
      count: pendingRidersCount,
      countTone: 'coral',
    });
  }
  if (isMasterAdmin && navSet.has('admin_management')) {
    const pendingAdminRequestsCount = Number(counts.pendingAdminRequestsCount) || 0;
    directoryItems.push({
      key: 'dir-admins',
      tabId: 'admin_management',
      label: 'Admins',
      shortLabel: 'Admins',
      hint:
        pendingAdminRequestsCount > 0
          ? `${pendingAdminRequestsCount} request(s) pending`
          : 'Master & normal admins',
      icon: Crown,
      count: pendingAdminRequestsCount,
      countTone: 'coral',
    });
  }

  if (directoryItems.length > 0) {
    const directoryPending =
      (navSet.has('riders') ? Number(counts.pendingRidersCount) || 0 : 0) +
      (isMasterAdmin && navSet.has('admin_management')
        ? Number(counts.pendingAdminRequestsCount) || 0
        : 0);

    sections.push({
      id: 'directory',
      title: 'Directory & Team',
      subtitle: 'Hostels, students, riders & admins',
      icon: Users,
      badge: directoryPending,
      badgeTone: 'coral',
      items: directoryItems,
    });
  }

  if (navSet.has('approvals')) {
    const approvalItems = [];
    if (approvalSet.has('users')) {
      approvalItems.push({
        key: 'appr-users',
        tabId: 'approvals',
        approvalsSubTab: 'users',
        label: 'Pending Users',
        shortLabel: 'Users',
        hint: 'Directory student signups',
        icon: UserCheck,
        count: Number(counts.pendingUsersCount) || 0,
        countTone: 'coral',
      });
    }
    if (approvalSet.has('places')) {
      approvalItems.push({
        key: 'appr-places',
        tabId: 'approvals',
        approvalsSubTab: 'places',
        label: 'New Places',
        shortLabel: 'Places',
        hint: 'Review map pins & requests',
        icon: MapPin,
        count: Number(counts.pendingHostelsCount) || 0,
        countTone: 'amber',
      });
    }
    if (approvalSet.has('groups')) {
      approvalItems.push({
        key: 'appr-groups',
        tabId: 'approvals',
        approvalsSubTab: 'groups',
        label: 'Pending Groups',
        shortLabel: 'Groups',
        hint: 'New Group Stay requests',
        icon: Home,
        count: Number(counts.pendingGroupsCount) || 0,
        countTone: 'dark',
      });
    }
    if (approvalSet.has('joins')) {
      approvalItems.push({
        key: 'appr-joins',
        tabId: 'approvals',
        approvalsSubTab: 'joins',
        label: 'Join Requests',
        shortLabel: 'Joins',
        hint: 'Members joining a group',
        icon: UserPlus,
        count: Number(counts.pendingJoinRequestsCount) || 0,
        countTone: 'green',
      });
    }
    if (approvalSet.has('deletions')) {
      approvalItems.push({
        key: 'appr-deletions',
        tabId: 'approvals',
        approvalsSubTab: 'deletions',
        label: 'Account Deletions',
        shortLabel: 'Deletions',
        hint: 'Purge requests queue',
        icon: Trash2,
        count: Number(counts.pendingDeletionRequestsCount) || 0,
        countTone: 'red',
      });
    }

    if (approvalItems.length > 0) {
      const totalPending = Number(counts.visibleApprovalsBadge) || 0;
      sections.push({
        id: 'approvals',
        title: 'Approvals',
        subtitle: totalPending > 0 ? `${totalPending} waiting for review` : 'All queues clear',
        icon: ClipboardCheck,
        badge: totalPending,
        badgeTone: 'coral',
        items: approvalItems,
      });
    }
  }

  if (navSet.has('inventory')) {
    const totalItems = Number(counts.inventoryTotalCount) || 0;
    const inStock = Number(counts.inventoryInStockCount) || 0;
    const outOfStock = Number(counts.inventoryOutOfStockCount) || 0;

    sections.push({
      id: 'stock',
      title: 'Stock',
      subtitle: outOfStock > 0 ? `${outOfStock} item(s) out of stock` : 'Kitchen inventory & supplies',
      icon: Package,
      badge: outOfStock,
      badgeTone: 'red',
      items: [
        {
          key: 'stock-all',
          tabId: 'inventory',
          inventoryFilter: 'all',
          label: 'All Stock',
          shortLabel: 'All',
          hint: 'Categories & all items',
          icon: Boxes,
          count: totalItems,
          countTone: 'muted',
        },
        {
          key: 'stock-in',
          tabId: 'inventory',
          inventoryFilter: 'in_stock',
          label: 'In Stock',
          shortLabel: 'In Stock',
          hint: 'Available in kitchen',
          icon: PackageCheck,
          count: inStock,
          countTone: 'green',
        },
        {
          key: 'stock-out',
          tabId: 'inventory',
          inventoryFilter: 'out_of_stock',
          label: 'Out of Stock',
          shortLabel: 'Out Stock',
          hint: 'Needs restocking',
          icon: PackageX,
          count: outOfStock,
          countTone: outOfStock > 0 ? 'red' : 'muted',
        },
      ],
    });
  }

  if (navSet.has('finance')) {
    const sourcesCount = Number(counts.financeSourcesCount) || 0;
    const purchasesCount = Number(counts.financePurchasesCount) || 0;
    const ledgerCount = Number(counts.financeLedgerCount) || 0;
    const overBudget = Boolean(counts.financeOverBudget);

    sections.push({
      id: 'finance',
      title: 'Finance',
      subtitle: overBudget ? 'Expenses exceed received funds' : 'Masjid funds, purchases & balance',
      icon: Wallet,
      badge: overBudget ? 1 : 0,
      badgeTone: 'red',
      items: [
        {
          key: 'fin-funds',
          tabId: 'finance',
          financeSection: 'funds',
          label: 'Funds & Donors',
          shortLabel: 'Funds',
          hint: 'Promised vs received funds',
          icon: Landmark,
          count: sourcesCount,
          countTone: 'green',
        },
        {
          key: 'fin-purchases',
          tabId: 'finance',
          financeSection: 'purchases',
          label: 'Purchases',
          shortLabel: 'Purchases',
          hint: 'Expenses & category totals',
          icon: Receipt,
          count: purchasesCount,
          countTone: 'muted',
        },
        {
          key: 'fin-ledger',
          tabId: 'finance',
          financeSection: 'ledger',
          label: 'Cash Ledger',
          shortLabel: 'Ledger',
          hint: 'Full in/out running balance',
          icon: ScrollText,
          count: ledgerCount,
          countTone: 'muted',
        },
      ],
    });
  }

  const systemItems = [];
  if (navSet.has('profile')) {
    systemItems.push({
      key: 'sys-profile',
      tabId: 'profile',
      label: 'My Profile',
      shortLabel: 'Profile',
      hint: 'Account & permissions',
      icon: UserCircle2,
    });
  }
  if (isMasterAdmin && navSet.has('settings')) {
    systemItems.push({
      key: 'sys-settings',
      tabId: 'settings',
      label: 'System Settings',
      shortLabel: 'Settings',
      hint: 'Dates, cutoffs & resets',
      icon: Settings,
    });
  }

  if (systemItems.length > 0) {
    sections.push({
      id: 'system',
      title: 'Account & System',
      subtitle: isMasterAdmin ? 'Profile & master settings' : 'Profile & access details',
      icon: Settings,
      badge: 0,
      badgeTone: 'muted',
      items: systemItems,
    });
  }

  return sections;
}

export function findActiveAdminLocation(
  sections,
  { activeTab, deniedTab, dashboardSection, approvalsSubTab, inventoryFilter, financeSection }
) {
  if (deniedTab) {
    return { sectionTitle: 'Restricted', itemLabel: 'Access Denied' };
  }
  for (const section of sections) {
    for (const item of section.items) {
      if (item.tabId !== activeTab) continue;
      if (activeTab === 'dashboard') {
        const current = dashboardSection || 'overview';
        if (item.dashboardSection === current) {
          return { sectionId: section.id, sectionTitle: section.title, itemLabel: item.label };
        }
        continue;
      }
      if (activeTab === 'approvals') {
        if (approvalsSubTab && item.approvalsSubTab === approvalsSubTab) {
          return { sectionId: section.id, sectionTitle: section.title, itemLabel: item.label };
        }
        continue;
      }
      if (activeTab === 'inventory') {
        const current = inventoryFilter || 'all';
        if (item.inventoryFilter === current) {
          return { sectionId: section.id, sectionTitle: section.title, itemLabel: item.label };
        }
        continue;
      }
      if (activeTab === 'finance') {
        const current = financeSection || 'funds';
        if (item.financeSection === current) {
          return { sectionId: section.id, sectionTitle: section.title, itemLabel: item.label };
        }
        continue;
      }
      return { sectionId: section.id, sectionTitle: section.title, itemLabel: item.label };
    }
    if (section.items.some((i) => i.tabId === activeTab)) {
      const fallback = section.items[0];
      return { sectionId: section.id, sectionTitle: section.title, itemLabel: fallback.label };
    }
  }
  return { sectionId: sections[0]?.id || '', sectionTitle: 'Admin', itemLabel: 'Portal' };
}

export function AdminNavigationMenu({
  open,
  onClose,
  sections = [],
  activeTab,
  deniedTab,
  dashboardSection,
  approvalsSubTab,
  inventoryFilter,
  financeSection,
  adminEmail,
  accessState,
  refreshing = false,
  onSelectSection,
  onRefresh,
  onSignOut,
}) {
  const activeLoc = useMemo(
    () =>
      findActiveAdminLocation(sections, {
        activeTab,
        deniedTab,
        dashboardSection,
        approvalsSubTab,
        inventoryFilter,
        financeSection,
      }),
    [sections, activeTab, deniedTab, dashboardSection, approvalsSubTab, inventoryFilter, financeSection]
  );

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-fullscreen-map-overlay="true"]')) return;
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const roleLabel = formatAdminRoleLabel(
    accessState?.admin_role,
    accessState?.master_admin_position
  );

  return (
    <div
      className="no-print fixed inset-0 z-[950] flex"
      role="dialog"
      aria-modal="true"
      aria-label="Admin navigation menu"
      id="admin-nav-drawer"
    >
      {/* Backdrop */}
      <div
        className="admin-backdrop-in fixed inset-0 bg-[#191817]/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <aside className="admin-drawer-in relative z-10 flex h-full w-[86vw] max-w-[344px] flex-col border-r border-[#DFD5C5] bg-[#FAF7F1] shadow-[0_24px_60px_-16px_rgba(25,24,23,0.45)]">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#DFD5C5] bg-[#F5F0E7] px-5 pt-5 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt=""
              aria-hidden="true"
              width={40}
              height={40}
              className="h-10 w-10 shrink-0 object-contain drop-shadow-[0_4px_10px_rgba(25,24,23,0.16)]"
            />
            <div className="min-w-0">
              <p className="font-display text-[18px] leading-tight font-extrabold tracking-[-0.03em] text-[#191817]">
                Markaz<span className="text-[#E66B50]">Sehri</span>
              </p>
              <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-bold text-[#F3B34F]">
                <span className="truncate">{roleLabel}</span>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin menu"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] transition hover:bg-[#EDE5D8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean Direct-Tap Section List (sub-items show in the floating bottom pill bar) */}
        <nav
          aria-label="Admin Portal sections"
          className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-4"
        >
          {sections.map((section) => {
            const SectionIcon = section.icon;
            const isActive = !deniedTab && activeLoc.sectionId === section.id;

            return (
              <button
                key={section.id}
                type="button"
                onClick={() => {
                  onSelectSection?.(section);
                  onClose?.();
                }}
                className={`group flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[22px] border px-3.5 py-3.5 text-left transition ${
                  isActive
                    ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1] shadow-[0_12px_26px_-14px_rgba(230,107,80,0.85)]'
                    : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#C9B9A2] hover:bg-[#F5F0E7]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                      isActive
                        ? 'bg-[#FAF7F1]/20 text-[#FAF7F1]'
                        : 'bg-[#191817] text-[#F3B34F]'
                    }`}
                  >
                    <SectionIcon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-display text-[14px] leading-tight font-extrabold">
                      {section.title}
                    </p>
                    <p
                      className={`mt-0.5 truncate text-[11px] font-medium ${
                        isActive ? 'text-[#FAF7F1]/85' : 'text-[#82786F]'
                      }`}
                    >
                      {section.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {section.badge > 0 ? (
                    isActive ? (
                      <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#FAF7F1] px-1.5 text-[10px] font-extrabold text-[#191817] tabular-nums">
                        {section.badge > 99 ? '99+' : section.badge}
                      </span>
                    ) : (
                      <BadgePill count={section.badge} tone={section.badgeTone} />
                    )
                  ) : null}
                  <ChevronRight
                    className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${
                      isActive ? 'text-[#FAF7F1]' : 'text-[#B5A590]'
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </nav>

        {/* Drawer Footer */}
        <div className="border-t border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-2.5 pb-safe">
          {adminEmail ? (
            <p className="truncate px-1 text-[11px] font-semibold text-[#5C544D]" title={adminEmail}>
              {adminEmail}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-2 text-xs font-bold text-[#191817] transition hover:bg-[#EDE5D8] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onSignOut?.();
              }}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E66B50]/35 bg-[#FCEAE6] px-3 py-2 text-xs font-bold text-[#9E3520] transition hover:bg-[#F8D8D1]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
