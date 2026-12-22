import React, { useEffect, useMemo, useState } from 'react';
import {
  Bike,
  Boxes,
  Building2,
  ChefHat,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Crown,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  PackageCheck,
  PackageX,
  RefreshCw,
  Settings,
  ShoppingBag,
  Trash2,
  Truck,
  UserCheck,
  UserCircle2,
  UserPlus,
  Users,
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
          hint: totalPackagesToCook > 0 ? `${totalPackagesToCook} packages today` : 'Daily plan & KPIs',
          icon: LayoutDashboard,
          count: totalPackagesToCook,
          countTone: 'muted',
        },
        {
          key: 'orders-preparing',
          tabId: 'dashboard',
          dashboardSection: 'preparing',
          label: 'Preparing',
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
      hint: subLocationsCount > 0 ? `${activeHostelsCount} main + ${subLocationsCount} sub` : 'Delivery locations',
      icon: Building2,
      count: activeHostelsCount,
      countTone: 'muted',
    });
  }
  if (navSet.has('groups')) {
    directoryItems.push({
      key: 'dir-groups',
      tabId: 'groups',
      label: 'Stay Groups',
      hint: 'Shared group locations',
      icon: Home,
      count: Number(counts.stayGroupsCount) || 0,
      countTone: 'muted',
    });
  }
  if (navSet.has('people')) {
    directoryItems.push({
      key: 'dir-people',
      tabId: 'people',
      label: 'Students & Guides',
      hint: 'Approved residents & meals',
      icon: Users,
      count: Number(counts.approvedResidentsCount) || 0,
      countTone: 'muted',
    });
  }
  if (navSet.has('riders')) {
    const pendingRidersCount = Number(counts.pendingRidersCount) || 0;
    directoryItems.push({
      key: 'dir-riders',
      tabId: 'riders',
      label: 'Riders',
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
          hint: 'Needs restocking',
          icon: PackageX,
          count: outOfStock,
          countTone: outOfStock > 0 ? 'red' : 'muted',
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
      hint: 'Account & permissions',
      icon: UserCircle2,
    });
  }
  if (isMasterAdmin && navSet.has('settings')) {
    systemItems.push({
      key: 'sys-settings',
      tabId: 'settings',
      label: 'System Settings',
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
  { activeTab, deniedTab, dashboardSection, approvalsSubTab, inventoryFilter }
) {
  if (deniedTab) {
    return { sectionTitle: 'Restricted', itemLabel: 'Access Denied' };
  }
  for (const section of sections) {
    for (const item of section.items) {
      if (item.tabId !== activeTab) continue;
      if (activeTab === 'dashboard') {
        const current = dashboardSection || 'preparing';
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
  adminEmail,
  accessState,
  refreshing = false,
  onNavigate,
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
      }),
    [sections, activeTab, deniedTab, dashboardSection, approvalsSubTab, inventoryFilter]
  );

  const firstSectionId = sections[0]?.id || '';
  const [expandedSectionId, setExpandedSectionId] = useState(
    () => activeLoc.sectionId || firstSectionId
  );

  // Sync the opened accordion section to the active route each time the drawer opens.
  useEffect(() => {
    if (!open) return;
    if (activeLoc.sectionId) {
      setExpandedSectionId(activeLoc.sectionId);
    } else if (firstSectionId) {
      setExpandedSectionId(firstSectionId);
    }
  }, [open, activeLoc.sectionId, firstSectionId]);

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

  const isItemActive = (item) => {
    if (deniedTab || item.tabId !== activeTab) return false;
    if (item.tabId === 'dashboard') {
      const current = dashboardSection || 'preparing';
      return item.dashboardSection === current;
    }
    if (item.tabId === 'approvals') {
      return Boolean(approvalsSubTab) && item.approvalsSubTab === approvalsSubTab;
    }
    if (item.tabId === 'inventory') {
      const current = inventoryFilter || 'all';
      return item.inventoryFilter === current;
    }
    return true;
  };

  const toggleSection = (sectionId) => {
    setExpandedSectionId((prev) => (prev === sectionId ? '' : sectionId));
  };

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

        {/* Organized Expandable Sections */}
        <nav
          aria-label="Admin Portal sections"
          className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-4"
        >
          {sections.map((section) => {
            const SectionIcon = section.icon;
            const expanded = expandedSectionId === section.id;
            const hasActiveChild = !deniedTab && section.items.some((i) => i.tabId === activeTab);

            return (
              <div
                key={section.id}
                className={`overflow-hidden rounded-[22px] border transition-colors ${
                  expanded
                    ? 'border-[#C9B9A2] bg-[#FFFFFF] shadow-[0_10px_26px_-18px_rgba(25,24,23,0.22)]'
                    : hasActiveChild
                      ? 'border-[#E66B50]/45 bg-[#FFF8F5]'
                      : 'border-[#DFD5C5] bg-[#F5F0E7]/75 hover:border-[#C9B9A2]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  aria-expanded={expanded}
                  className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-3 text-left transition hover:bg-[#EDE5D8]/45"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                        expanded || hasActiveChild
                          ? 'bg-[#191817] text-[#F3B34F]'
                          : 'bg-[#EDE5D8] text-[#5C544D]'
                      }`}
                    >
                      <SectionIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-[13.5px] leading-tight font-extrabold text-[#191817]">
                        {section.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[#82786F]">
                        {section.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <BadgePill count={section.badge} tone={section.badgeTone} />
                    <ChevronDown
                      className={`h-4 w-4 text-[#5C544D] transition-transform duration-200 ${
                        expanded ? 'rotate-180 text-[#E66B50]' : ''
                      }`}
                    />
                  </div>
                </button>

                {expanded ? (
                  <div className="border-t border-[#EDE5D8] bg-[#FAF7F1]/65 p-2 space-y-1">
                    {section.items.map((item) => {
                      const ItemIcon = item.icon;
                      const active = isItemActive(item);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            onNavigate?.(item);
                            onClose?.();
                          }}
                          className={`group flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[16px] px-3 py-2.5 text-left transition ${
                            active
                              ? 'bg-[#E66B50] text-[#FAF7F1] shadow-[0_8px_20px_-12px_rgba(230,107,80,0.85)]'
                              : 'text-[#24211E] hover:bg-[#EDE5D8]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ItemIcon
                              className={`h-4 w-4 shrink-0 ${
                                active
                                  ? 'text-[#FAF7F1]'
                                  : 'text-[#5C544D] group-hover:text-[#E66B50]'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[12.5px] leading-tight font-bold">
                                {item.label}
                              </p>
                              {item.hint ? (
                                <p
                                  className={`mt-0.5 truncate text-[10.5px] ${
                                    active ? 'text-[#FAF7F1]/85' : 'text-[#82786F]'
                                  }`}
                                >
                                  {item.hint}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {item.count > 0 ? (
                              active ? (
                                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#FAF7F1] px-1.5 text-[10px] font-extrabold text-[#191817] tabular-nums">
                                  {item.count > 99 ? '99+' : item.count}
                                </span>
                              ) : (
                                <BadgePill count={item.count} tone={item.countTone} />
                              )
                            ) : (
                              <ChevronRight
                                className={`h-3.5 w-3.5 ${
                                  active ? 'text-[#FAF7F1]/80' : 'text-[#C9B9A2]'
                                }`}
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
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
