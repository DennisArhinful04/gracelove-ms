import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  Coins,
  FileBarChart2,
  HandCoins,
  History,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ALL_BRANCHES_ID,
  CHURCH_TAGLINE,
  ROLE_MAP,
  UPCOMING_MODULES,
} from '../../lib/constants';
import { countUnreadNotifications } from '../../lib/phase56Utils';
import { canCreateBranch, canManageUsers, canViewAllBranches } from '../../lib/rbac';
import { cn, formatTimestamp } from '../../lib/utils';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import type {
  AppNotification,
  AuditLog,
  Branch,
  Church,
  ModuleId,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface AppShellProps {
  church: Church | null;
  profile: UserProfile;
  selectableBranches: Branch[];
  selectedBranchId: string;
  onSelectBranch: (branchId: string) => void;
  activeModule: ModuleId;
  onSelectModule: (moduleId: ModuleId) => void;
  onOpenSearch: () => void;
  auditLogs: AuditLog[];
  notifications?: AppNotification[];
  readNotificationIds?: ReadonlySet<string>;
  onMarkNotificationsRead?: () => void;
  isOnline?: boolean;
  onQuickAction: (action: 'add-branch' | 'manage-users' | 'view-audit' | 'settings') => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

interface NavItemConfig {
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
  phaseHint?: string;
}

const NAV_GROUPS: Array<{ title: string; items: NavItemConfig[] }> = [
  {
    title: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Church Management',
    items: [
      { id: 'members', label: 'Members', icon: UsersRound },
      { id: 'visitors', label: 'Visitors', icon: UserPlus },
      { id: 'departments', label: 'Departments', icon: Building2 },
      { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
      { id: 'events', label: 'Events', icon: Calendar },
      { id: 'announcements', label: 'Announcements', icon: Megaphone },
    ],
  },
  {
    title: 'Finance',
    items: [
      { id: 'finance', label: 'Financial Overview', icon: Wallet },
      { id: 'finance-income', label: 'Income', icon: TrendingUp },
      { id: 'finance-expenditure', label: 'Expenditure', icon: TrendingDown },
      { id: 'finance-tithes', label: 'Tithes & Offerings', icon: Coins },
      { id: 'finance-pledges', label: 'Pledges', icon: HandCoins },
      { id: 'finance-reports', label: 'Financial Reports', icon: Receipt },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'branches', label: 'Branches', icon: Building2 },
      { id: 'users', label: 'Users & Permissions', icon: Users },
      { id: 'reports', label: 'Reports', icon: FileBarChart2 },
      { id: 'audit', label: 'Audit Logs', icon: History },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function getModuleInfo(moduleId: ModuleId): { title: string; group: string } {
  for (const group of NAV_GROUPS) {
    const match = group.items.find((i) => i.id === moduleId);
    if (match) return { title: match.label, group: group.title };
  }
  const upcoming = UPCOMING_MODULES.find((u) => u.id === moduleId);
  return { title: upcoming?.title || 'Dashboard', group: 'Overview' };
}

export function AppShell({
  church,
  profile,
  selectableBranches,
  selectedBranchId,
  onSelectBranch,
  activeModule,
  onSelectModule,
  onOpenSearch,
  auditLogs,
  notifications = [],
  readNotificationIds = new Set<string>(),
  onMarkNotificationsRead,
  isOnline = true,
  onQuickAction,
  onSignOut,
  children,
}: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const { effectiveReducedMotion, haptic } = useInteractionPreferences();
  const osReduced = useReducedMotion();
  const prefersReduced = effectiveReducedMotion || Boolean(osReduced);

  const headerMenusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (headerMenusRef.current && !headerMenusRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
        setQuickOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
        setQuickOpen(false);
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const showAllOption = canViewAllBranches(profile);
  const allowCreate = canCreateBranch(profile);
  const allowUsers = canManageUsers(profile);
  const roleLabel = ROLE_MAP[profile.role]?.label || profile.role;
  const selectedBranchObj = selectableBranches.find((b) => b.branchId === selectedBranchId);
  const scopeLabel =
    selectedBranchId === ALL_BRANCHES_ID
      ? 'All Branches'
      : selectedBranchObj?.name || 'Authorized Scope';
  const currentInfo = getModuleInfo(activeModule);

  const unreadCount = countUnreadNotifications(notifications, readNotificationIds);
  const notificationCount = (church?.initialized ? 0 : 1) + unreadCount;

  const handleNavClick = (id: ModuleId) => {
    haptic('light');
    onSelectModule(id);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isMobile: boolean) => {
    const collapsed = !isMobile && sidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-white border-r border-[#E2E8E2]">
        {/* Brand Lockup */}
        <div
          className={cn(
            'h-16 border-b border-[#E2E8E2] flex items-center shrink-0 px-4',
            collapsed ? 'justify-center px-2' : 'justify-between'
          )}
        >
          {collapsed ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="h-9 w-9 rounded-lg bg-[#06602B] text-[#FEBF29] font-bold text-xs tracking-wide flex items-center justify-center cursor-pointer transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/30"
            >
              GLC
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              className="flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/30 rounded-md -ml-1"
              aria-label="GraceLove Chapel Dashboard"
            >
              <BrandLogo src={church?.logoUrl} size="sm" />
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="h-10 w-10 rounded-lg flex items-center justify-center text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav
          className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
          aria-label="Main navigation"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed ? (
                <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">
                  {group.title}
                </p>
              ) : (
                <div className="mx-auto my-2 h-px w-6 bg-[#E2E8E2]" aria-hidden="true" />
              )}

              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  const isPlanned = Boolean(item.phaseHint);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      title={
                        collapsed
                          ? `${item.label}${item.phaseHint ? ` (${item.phaseHint})` : ''}`
                          : undefined
                      }
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative w-full flex items-center justify-between gap-2 rounded-lg px-2.5 h-9 text-[13px] transition-colors cursor-pointer whitespace-nowrap group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/25',
                        collapsed && 'justify-center px-0 h-10',
                        active
                          ? 'text-white font-semibold'
                          : isPlanned
                          ? 'text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] font-medium'
                          : 'text-[#172B18] hover:bg-[#ECF4EF] hover:text-[#06602B] font-medium'
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId={isMobile ? 'glc-nav-active-mobile' : 'glc-nav-active'}
                          transition={
                            prefersReduced
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 420, damping: 34 }
                          }
                          className="absolute inset-0 rounded-lg bg-[#06602B]"
                          aria-hidden="true"
                        />
                      )}

                      <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105',
                            active
                              ? 'text-[#FEBF29]'
                              : isPlanned
                              ? 'text-[#64748B] group-hover:text-[#06602B]'
                              : 'text-[#64748B] group-hover:text-[#06602B]'
                          )}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>

                      {!collapsed && item.phaseHint && (
                        <span
                          className={cn(
                            'relative z-10 text-[10px] font-medium shrink-0 tabular-nums',
                            active ? 'text-white/80' : 'text-[#94A3B8]'
                          )}
                        >
                          {item.phaseHint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom User Profile & Collapse Toggle */}
        <div className="border-t border-[#E2E8E2] p-3 shrink-0 space-y-2.5 bg-[#FAFBFA]">
          {!collapsed && (
            <div className="flex items-center gap-2.5 px-1.5 py-1">
              {profile.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-full border border-[#E2E8E2] object-cover shrink-0"
                />
              ) : (
                <div className="h-8 w-8 rounded-full bg-[#06602B] text-[#FEBF29] font-semibold text-xs flex items-center justify-center shrink-0">
                  {profile.displayName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#172B18] truncate">
                  {profile.displayName}
                </p>
                <p className="text-[11px] text-[#64748B] truncate">{roleLabel}</p>
              </div>
            </div>
          )}

          <div className={cn('flex items-center gap-1.5', collapsed && 'flex-col')}>
            <button
              type="button"
              onClick={() => void onSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className={cn(
                'flex items-center justify-center gap-2 h-9 rounded-lg border border-[#E2E8E2] bg-white text-xs font-medium text-[#172B18] hover:bg-[#F5F7F5] transition-colors cursor-pointer',
                collapsed ? 'w-9' : 'flex-1 px-3'
              )}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
              {!collapsed && <span>Sign out</span>}
            </button>

            {!isMobile && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="h-9 w-9 rounded-lg border border-[#E2E8E2] bg-white text-[#64748B] hover:text-[#172B18] hover:bg-[#F5F7F5] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const quickActionItems: Array<{
    id: 'add-branch' | 'manage-users' | 'view-audit' | 'settings';
    label: string;
    detail: string;
    visible: boolean;
  }> = [
    {
      id: 'add-branch',
      label: 'Add New Branch',
      detail: 'Register a church branch dynamically',
      visible: allowCreate,
    },
    {
      id: 'manage-users',
      label: 'Manage Users & Access',
      detail: 'Assign roles and branch permissions',
      visible: allowUsers,
    },
    {
      id: 'view-audit',
      label: 'Review Audit Logs',
      detail: 'Inspect immutable admin activity',
      visible: true,
    },
    {
      id: 'settings',
      label: 'Organization Settings',
      detail: 'Profile, contacts, and brand tokens',
      visible: true,
    },
  ];
  const quickActions = quickActionItems.filter((a) => a.visible);

  return (
    <div className="min-h-screen flex bg-[#F5F7F5] text-[#172B18]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out no-print',
          sidebarCollapsed ? 'w-[76px]' : 'w-[264px]'
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-drawer-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.18, ease: GLC_EASE }}
            className="fixed inset-0 z-50 lg:hidden flex no-print"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
          >
            <div
              className="fixed inset-0 bg-[#172B18]/45 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={prefersReduced ? false : { x: -288 }}
              animate={{ x: 0 }}
              exit={prefersReduced ? undefined : { x: -288 }}
              transition={{ duration: prefersReduced ? 0 : 0.24, ease: GLC_EASE }}
              drag={prefersReduced ? false : 'x'}
              dragConstraints={{ left: -288, right: 0 }}
              dragElastic={0.08}
              onDragEnd={(_, info) => {
                if (info.offset.x < -72 || info.velocity.x < -300) {
                  haptic('light');
                  setMobileMenuOpen(false);
                }
              }}
              className="relative w-[280px] max-w-[85vw] h-full z-10 shadow-2xl touch-pan-y"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Enterprise Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E2E8E2] px-4 sm:px-6 flex items-center justify-between gap-3 no-print">
          {/* Left: Mobile Menu + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setMobileMenuOpen(true);
              }}
              aria-label="Open navigation menu"
              className="lg:hidden h-10 w-10 rounded-lg border border-[#E2E8E2] bg-white text-[#172B18] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#F5F7F5]"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm text-[#64748B] truncate">
                <span className="hidden md:inline truncate">{currentInfo.group}</span>
                <span className="hidden md:inline text-[#CBD5E1]" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-[#172B18] truncate">
                  {currentInfo.title}
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-[#64748B] truncate">
                {scopeLabel} · {church?.tagline || CHURCH_TAGLINE}
              </p>
            </div>
          </div>

          {/* Right: Search, Branch Selector, Notifications, Quick Actions, User Menu */}
          <div ref={headerMenusRef} className="flex items-center gap-2 shrink-0">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => {
                haptic('light');
                onOpenSearch();
              }}
              aria-label="Open global search"
              className="h-9 rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] hover:bg-white hover:border-[#C6D2C6] text-[#64748B] hover:text-[#172B18] transition-colors flex items-center gap-2 px-2.5 xl:w-52 cursor-pointer shrink-0"
            >
              <Search className="h-4 w-4 text-[#06602B] shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline text-xs truncate">Search portal…</span>
              <kbd className="hidden xl:inline-flex ml-auto items-center px-1.5 py-0.5 rounded bg-white border border-[#E2E8E2] text-[10px] font-medium text-[#64748B]">
                ⌘K
              </kbd>
            </button>

            {/* Dynamic Branch Selector */}
            <div className="relative">
              <label htmlFor="glc-branch-selector" className="sr-only">
                Active branch selector
              </label>
              <Building2
                className="pointer-events-none h-3.5 w-3.5 text-[#06602B] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <select
                id="glc-branch-selector"
                value={selectedBranchId}
                onChange={(e) => {
                  haptic('medium');
                  onSelectBranch(e.target.value);
                }}
                disabled={!showAllOption && selectableBranches.length === 0}
                className="appearance-none h-9 pl-8 pr-7 rounded-lg border border-[#E2E8E2] bg-white hover:border-[#C6D2C6] text-xs font-semibold text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] transition-colors max-w-[140px] sm:max-w-[190px] truncate cursor-pointer disabled:opacity-60"
              >
                {showAllOption && <option value={ALL_BRANCHES_ID}>All Branches</option>}
                {selectableBranches.map((branch) => (
                  <option key={branch.branchId} value={branch.branchId}>
                    {branch.name}
                    {branch.status === 'inactive' ? ' (Inactive)' : ''}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none h-3.5 w-3.5 text-[#64748B] absolute right-2 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>

            {/* Quick Actions Dropdown */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setQuickOpen((v) => !v);
                  setNotificationsOpen(false);
                  setUserMenuOpen(false);
                }}
                aria-label="Quick actions"
                aria-expanded={quickOpen}
                className="h-9 px-3 rounded-lg bg-[#06602B] hover:bg-[#054E23] text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 text-[#FEBF29]" />
                <span className="hidden md:inline">Quick Action</span>
              </button>

              <AnimatePresence>
                {quickOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2 w-64 bg-white border border-[#E2E8E2] rounded-xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <p className="px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B] border-b border-[#E2E8E2] bg-[#FAFBFA]">
                      Quick Actions
                    </p>
                    <div className="p-1.5">
                      {quickActions.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            setQuickOpen(false);
                            onQuickAction(act.id);
                          }}
                          className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#ECF4EF] transition-colors cursor-pointer group"
                        >
                          <p className="text-xs font-semibold text-[#172B18] group-hover:text-[#06602B]">
                            {act.label}
                          </p>
                          <p className="text-[11px] text-[#64748B] mt-0.5">{act.detail}</p>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Notification Centre */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setNotificationsOpen((v) => !v);
                  setQuickOpen(false);
                  setUserMenuOpen(false);
                }}
                aria-label="Open notifications"
                aria-expanded={notificationsOpen}
                className="relative h-9 w-9 rounded-lg border border-[#E2E8E2] bg-white hover:bg-[#F5F7F5] text-[#172B18] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Bell className="h-4 w-4 text-[#64748B]" />
                {notificationCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#FEBF29] ring-2 ring-white"
                  />
                )}
              </button>

              <AnimatePresence>
                {notificationsOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white border border-[#E2E8E2] rounded-xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] bg-[#FAFBFA] flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#172B18]">Notifications</p>
                        <p className="text-[10px] text-[#64748B] tabular-nums">
                          {unreadCount} unread
                        </p>
                      </div>
                      {unreadCount > 0 && onMarkNotificationsRead && (
                        <button
                          type="button"
                          onClick={onMarkNotificationsRead}
                          className="text-[11px] font-semibold text-[#06602B] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8E2]">
                      {!church?.initialized && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            onSelectModule('dashboard');
                          }}
                          className="w-full text-left px-4 py-3 bg-[#FFF8E3]/60 hover:bg-[#FFF8E3] transition-colors cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-[#172B18]">
                            Organization setup pending
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#8A6100]">
                            Initialize GraceLove Chapel with Duase Branch and KNUST Branch from the dashboard.
                          </p>
                        </button>
                      )}

                      {notifications.slice(0, 6).map((ntf) => {
                        const isUnread = !readNotificationIds.has(ntf.id);
                        return (
                          <button
                            key={ntf.id}
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              onSelectModule(ntf.targetModule);
                            }}
                            className={cn(
                              'w-full text-left px-4 py-3 hover:bg-[#F5F7F5] transition-colors cursor-pointer',
                              isUnread && 'bg-[#ECF4EF]/45'
                            )}
                          >
                            <div className="flex items-start gap-2">
                              {isUnread && (
                                <span
                                  aria-hidden="true"
                                  className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#06602B] shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#172B18] truncate">
                                  {ntf.title}
                                </p>
                                <p className="mt-0.5 text-[11px] text-[#64748B] line-clamp-2">
                                  {ntf.message}
                                </p>
                                <p className="mt-1 text-[10px] text-[#94A3B8] tabular-nums">
                                  {formatTimestamp(ntf.createdAt)}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })}

                      {notifications.length === 0 && auditLogs.length === 0 ? (
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs font-medium text-[#172B18]">No recent activity</p>
                          <p className="mt-0.5 text-[11px] text-[#64748B]">
                            Published announcements and verified updates appear here.
                          </p>
                        </div>
                      ) : (
                        auditLogs.slice(0, 4).map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              onSelectModule('audit');
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-[#F5F7F5] transition-colors cursor-pointer"
                          >
                            <p className="text-xs text-[#172B18] leading-snug line-clamp-2">
                              {entry.summary}
                            </p>
                            <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                              {entry.actorName || entry.actorEmail} · {formatTimestamp(entry.createdAt)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        onSelectModule('announcements');
                      }}
                      className="w-full px-4 py-2.5 border-t border-[#E2E8E2] bg-[#FAFBFA] text-xs font-semibold text-[#06602B] hover:bg-[#ECF4EF] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Open Announcements</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* User Avatar Menu */}
            <div className="relative pl-1 border-l border-[#E2E8E2]">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setUserMenuOpen((v) => !v);
                  setNotificationsOpen(false);
                  setQuickOpen(false);
                }}
                aria-label="Open account menu"
                aria-expanded={userMenuOpen}
                className="flex items-center gap-2 rounded-lg p-1 hover:bg-[#F5F7F5] transition-colors cursor-pointer"
              >
                {profile.photoURL ? (
                  <img
                    src={profile.photoURL}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full border border-[#E2E8E2] object-cover shrink-0"
                  />
                ) : (
                  <div className="h-8 w-8 rounded-full bg-[#ECF4EF] text-[#06602B] font-semibold text-xs flex items-center justify-center shrink-0">
                    {profile.displayName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <ChevronDown className="hidden sm:block h-3.5 w-3.5 text-[#64748B]" />
              </button>

              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2 w-60 bg-white border border-[#E2E8E2] rounded-xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] bg-[#FAFBFA]">
                      <p className="text-xs font-semibold text-[#172B18] truncate">
                        {profile.displayName}
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">{profile.email}</p>
                      <p className="mt-1 text-[11px] font-medium text-[#06602B] truncate">
                        {roleLabel}
                      </p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onSelectModule('settings');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#172B18] hover:bg-[#F5F7F5] cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Organization Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          void onSignOut();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Phase 6 Offline Connectivity Banner */}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="bg-[#FFF8E3] border-b border-[#FEBF29]/45 px-4 sm:px-6 py-2 flex items-center gap-2 text-xs font-medium text-[#8A6100] no-print"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              You are currently offline. Changes cannot be verified with Cloud Firestore until connectivity is restored.
            </span>
          </div>
        )}

        {/* Scrollable Workspace Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-t border-[#E2E8E2] grid grid-cols-4 px-2 no-print"
        >
          {[
            { id: 'dashboard' as ModuleId, label: 'Dashboard', icon: LayoutDashboard },
            { id: 'branches' as ModuleId, label: 'Branches', icon: Building2 },
            { id: 'users' as ModuleId, label: 'Users', icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 rounded-lg min-h-[44px] transition-colors cursor-pointer',
                  active ? 'text-[#06602B]' : 'text-[#64748B]'
                )}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="h-4 w-4" />
                <span className="text-[11px] font-medium">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              haptic('light');
              setMobileMenuOpen(true);
            }}
            className="flex flex-col items-center justify-center gap-1 rounded-lg min-h-[44px] text-[#64748B] hover:text-[#06602B] cursor-pointer"
          >
            <Menu className="h-4 w-4" />
            <span className="text-[11px] font-medium">
              {ALL_NAV_ITEMS.find((n) => n.id === activeModule && !['dashboard', 'branches', 'users'].includes(n.id))
                ? 'Menu'
                : 'More'}
            </span>
          </button>
        </nav>
      </div>
    </div>
  );
}
