import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  Building2,
  Cake,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  Compass,
  FileBarChart2,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  Moon,
  MoreHorizontal,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sun,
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
} from '../../lib/constants';
import { countUnreadNotifications } from '../../lib/phase56Utils';
import { formatRemainingTime } from '../../lib/adminAccessUtils';
import {
  canBypassAdminAccessPassword,
  canManageRegistrationBatches,
  canManageUsers,
  canOpenDepartmentsModule,
  canViewAllBranches,
  canViewDepartments,
  canViewFinance,
  isFinancialSecretary,
} from '../../lib/rbac';
import { cn, formatTimestamp } from '../../lib/utils';
import { triggerHapticDetailed, resolveElementHapticType } from '../../lib/haptics';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import type {
  AdminAccessSessionState,
  AppNotification,
  AuditLog,
  Branch,
  Church,
  ModuleId,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { GLC_EASE } from '../ui/MotionPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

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
  onOpenNotification?: (ntf: AppNotification) => void;
  isOnline?: boolean;
  adminSession?: AdminAccessSessionState | null;
  onLockAdminAccess?: () => Promise<void>;
  onQuickAction: (action: 'add-branch' | 'manage-users' | 'view-audit' | 'settings') => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

type NavRevealTier = 'lg' | 'xl' | '2xl';

interface PillNavItem {
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
  matches?: ModuleId[];
  /** Breakpoint where this item promotes out of the More dropdown into the top bar */
  tier?: NavRevealTier;
  /** Optional subtitle shown when the item is rendered inside the More dropdown */
  description?: string;
}

const PRIMARY_NAV_ITEMS: PillNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, tier: 'lg' },
  { id: 'members', label: 'Members', icon: UsersRound, tier: 'lg' },
  {
    id: 'spiritual-pipeline',
    label: 'Pipeline',
    description: '7-stage spiritual maturity & new convert milestones',
    icon: Compass,
    tier: '2xl',
  },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, tier: 'lg' },
  {
    id: 'finance',
    label: 'Giving',
    icon: Wallet,
    tier: 'lg',
    matches: [
      'finance',
      'finance-income',
      'finance-expenditure',
      'finance-tithes',
      'finance-pledges',
      'finance-reports',
    ],
  },
  {
    id: 'events',
    label: 'Events',
    description: 'Church calendar, programmes & invitations',
    icon: Calendar,
    tier: 'xl',
  },
  {
    id: 'departments',
    label: 'Groups',
    description: 'Ministries, departments & volunteer teams',
    icon: Users,
    tier: '2xl',
  },
];

const SECONDARY_NAV_ITEMS: Array<{
  id: ModuleId;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
  /** Hide in More dropdown at/above this breakpoint because it is shown in the top bar */
  hideInMoreAt?: 'xl' | '2xl';
}> = [
  {
    id: 'events',
    label: 'Events & Calendar',
    description: 'Church calendar, programmes & invitations',
    icon: Calendar,
    hideInMoreAt: 'xl',
  },
  {
    id: 'spiritual-pipeline',
    label: 'Spiritual Pipeline',
    description: '7-stage spiritual maturity & new convert milestones',
    icon: Compass,
    hideInMoreAt: '2xl',
  },
  {
    id: 'departments',
    label: 'Groups & Departments',
    description: 'Ministries, departments & volunteer teams',
    icon: Users,
    hideInMoreAt: '2xl',
  },
  {
    id: 'branches',
    label: 'Locations & Branches',
    description: 'Manage church branches and service hubs',
    icon: MapPin,
  },
  {
    id: 'admin-access',
    label: 'Admin Access',
    description: 'Temporary elevated administrative session',
    icon: KeyRound,
  },
  {
    id: 'qr-registration',
    label: 'QR Check-in',
    description: 'Batch QR, single branch QR & manual intake',
    icon: QrCode,
  },
  {
    id: 'email-scheduler',
    label: 'Email Scheduler',
    description: 'Automated department meeting reminders',
    icon: Mail,
  },
  {
    id: 'announcements',
    label: 'Communication',
    description: 'Push notifications & broadcast emails',
    icon: Megaphone,
  },
  {
    id: 'visitors',
    label: 'Visitors & Follow-ups',
    description: 'Track guests and pastoral follow-up',
    icon: UserPlus,
  },
  {
    id: 'birthdays',
    label: 'Birthdays',
    description: 'Celebrations calendar and leader reminders',
    icon: Cake,
  },
  {
    id: 'reports',
    label: 'Reports & Exports',
    description: 'Cross-branch executive analytics',
    icon: FileBarChart2,
  },
  {
    id: 'users',
    label: 'Users & Roles',
    description: 'Manage branch access permissions',
    icon: Users,
  },
  {
    id: 'audit',
    label: 'Audit Logs',
    description: 'Immutable activity history',
    icon: History,
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Church profile and preferences',
    icon: Settings,
  },
];

const MOBILE_DRAWER_GROUPS: Array<{ title: string; items: PillNavItem[] }> = [
  {
    title: 'Core Ministry',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'members', label: 'Members', icon: UsersRound },
      { id: 'spiritual-pipeline', label: 'Spiritual Pipeline', icon: Compass },
      { id: 'qr-registration', label: 'QR Check-in', icon: QrCode },
      { id: 'visitors', label: 'Visitors', icon: UserPlus },
      { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
      { id: 'events', label: 'Events', icon: Calendar },
      { id: 'birthdays', label: 'Birthdays', icon: Cake },
      { id: 'departments', label: 'Groups & Departments', icon: Users },
      { id: 'email-scheduler', label: 'Email Scheduler', icon: Mail },
    ],
  },
  {
    title: 'Stewardship & Growth',
    items: [
      { id: 'finance', label: 'Giving & Finance', icon: Wallet },
      { id: 'branches', label: 'Locations & Branches', icon: MapPin },
      { id: 'announcements', label: 'Communication', icon: Megaphone },
      { id: 'reports', label: 'Reports', icon: FileBarChart2 },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'admin-access', label: 'Admin Access', icon: KeyRound },
      { id: 'users', label: 'Users & Roles', icon: Users },
      { id: 'audit', label: 'Audit Logs', icon: History },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

function isNavItemActive(item: PillNavItem, activeModule: ModuleId): boolean {
  if (item.matches) return item.matches.includes(activeModule);
  return item.id === activeModule;
}

function AdminSessionCountdown({ expiresAt }: { expiresAt: string }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  return (
    <span className="font-semibold tabular-nums text-white">
      {formatRemainingTime(expiresAt, nowMs)}
    </span>
  );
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
  onOpenNotification,
  isOnline = true,
  adminSession = null,
  onLockAdminAccess,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const { effectiveReducedMotion, haptic, themeMode, setThemeMode } =
    useInteractionPreferences();
  const osReduced = useReducedMotion();
  const prefersReduced = effectiveReducedMotion || Boolean(osReduced);

  const navMenusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (navMenusRef.current && !navMenusRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
        setMoreMenuOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
        setMoreMenuOpen(false);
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

  // Global haptic feedback listener across all interactive UI controls
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const resolved = resolveElementHapticType(e.target as HTMLElement);
      if (resolved) {
        triggerHapticDetailed(resolved.type, { target: resolved.element, event: e });
      }
    };
    document.addEventListener('click', handleGlobalClick, { capture: true });
    return () => {
      document.removeEventListener('click', handleGlobalClick, { capture: true });
    };
  }, []);

  const showAllOption = canViewAllBranches(profile);
  const roleLabel = ROLE_MAP[profile.role]?.label || profile.role;
  const unreadCount = countUnreadNotifications(notifications, readNotificationIds);
  const notificationCount = (church?.initialized ? 0 : 1) + unreadCount;

  const showAdminAccessEntry = !canBypassAdminAccessPassword(profile);

  const canShowNavItem = (id: ModuleId): boolean => {
    if (id === 'finance') return canViewFinance(profile);
    if (id === 'departments') return canOpenDepartmentsModule(profile);
    if (id === 'email-scheduler') return canViewDepartments(profile);
    if (id === 'birthdays') {
      return !isFinancialSecretary(profile) && profile.role !== 'general_member';
    }
    if (id === 'announcements') return !isFinancialSecretary(profile);
    if (id === 'spiritual-pipeline') return !isFinancialSecretary(profile);
    if (id === 'qr-registration' || id === 'members-new') return canManageRegistrationBatches(profile);
    if (id === 'admin-access') return showAdminAccessEntry;
    if (id === 'users') return canManageUsers(profile);
    return true;
  };

  const visiblePrimaryItems = PRIMARY_NAV_ITEMS.filter((i) => canShowNavItem(i.id));
  const visibleSecondaryItems = SECONDARY_NAV_ITEMS.filter((i) => canShowNavItem(i.id));
  const activeSecondary =
    activeModule === 'members-new'
      ? SECONDARY_NAV_ITEMS.find((i) => i.id === 'qr-registration') || null
      : visibleSecondaryItems.find((i) => i.id === activeModule) || null;
  const activeSecondaryAlwaysInMore = Boolean(activeSecondary && !activeSecondary.hideInMoreAt);
  const activeSecondaryLabel = activeSecondary ? activeSecondary.label.split(' ')[0] : '';
  const activeSecondaryHideClass =
    activeSecondary?.hideInMoreAt === 'xl'
      ? 'xl:hidden'
      : activeSecondary?.hideInMoreAt === '2xl'
      ? '2xl:hidden'
      : '';

  const handleNavClick = (id: ModuleId) => {
    haptic('light');
    onSelectModule(id);
    setMoreMenuOpen(false);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F5] dark:bg-[#08100B] text-[#172B18] dark:text-[#EFF6F1]">
      {/* Official GraceLove Green & Gold Brand Trim */}
      <div className="h-[3px] w-full glc-brand-trim shrink-0 no-print" aria-hidden="true" />
      {/* Floating Liquid-Glass Pill Top Navigation Bar */}
      <div className="sticky top-0 z-30 w-full pt-3 pb-2 px-3 sm:px-6 lg:px-8 no-print">
        <header
          ref={navMenusRef}
          className="glc-liquid-taskbar max-w-[1440px] 2xl:max-w-[1520px] mx-auto h-[60px] sm:h-[64px] rounded-full px-2 sm:px-3.5 lg:px-4 flex items-center justify-between gap-2 sm:gap-3 lg:gap-4"
        >
          {/* Left: Mobile Menu Trigger + Official GraceLove Chapel Logo Pill */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setMobileMenuOpen(true);
              }}
              aria-label="Open navigation menu"
              className="glc-liquid-chip lg:hidden h-10 w-10 rounded-full text-[#172B18] dark:text-[#EFF6F1] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              aria-label="GraceLove Chapel Dashboard"
              className="glc-liquid-chip dark:bg-white/95 dark:hover:bg-white dark:border-[#FEBF29]/45 h-9 sm:h-10 px-2 sm:px-3 rounded-full flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/30"
            >
              <BrandLogo
                src={church?.logoUrl}
                size="xs"
                className="w-[74px] min-[360px]:w-[86px] sm:w-[96px] xl:w-[104px]"
              />
            </button>
          </div>

          {/* Center: Progressive Single-Line Pill Navigation (Zero Overlap across 1024px–1920px+) */}
          <nav
            aria-label="Main navigation"
            className="hidden lg:flex items-center justify-center gap-0.5 xl:gap-1 min-w-0 flex-1"
          >
            {visiblePrimaryItems.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item, activeModule);
              const tierVisibility =
                item.tier === '2xl'
                  ? 'hidden 2xl:inline-flex'
                  : item.tier === 'xl'
                  ? 'hidden xl:inline-flex'
                  : 'inline-flex';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative h-9 px-2.5 xl:px-3 rounded-full items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/25',
                    tierVisibility,
                    active
                      ? 'text-[#06602B] dark:text-[#FEBF29] font-semibold'
                      : 'text-[#475569] dark:text-[#B4C6BB] hover:text-[#172B18] dark:hover:text-[#EFF6F1] font-medium'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="glc-pill-nav-active"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 440, damping: 34 }
                      }
                      className="glc-liquid-active-pill absolute inset-0 rounded-full"
                      aria-hidden="true"
                    />
                  )}
                  <Icon
                    className={cn(
                      'relative z-10 hidden xl:block h-3.5 w-3.5 shrink-0',
                      active
                        ? 'text-[#06602B] dark:text-[#FEBF29]'
                        : 'text-[#64748B] dark:text-[#8DA396]'
                    )}
                    aria-hidden="true"
                  />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}

            {/* More Dropdown (dynamically holds overflow items + secondary modules with zero duplication) */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setMoreMenuOpen((v) => !v);
                  setNotificationsOpen(false);
                  setUserMenuOpen(false);
                }}
                aria-expanded={moreMenuOpen}
                aria-label="More navigation sections"
                className={cn(
                  'relative h-9 px-2.5 xl:px-3 rounded-full inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/25',
                  activeSecondaryAlwaysInMore
                    ? 'glc-liquid-active-pill text-[#06602B] dark:text-[#FEBF29] font-semibold'
                    : 'text-[#475569] dark:text-[#B4C6BB] hover:text-[#172B18] dark:hover:text-[#EFF6F1] font-medium'
                )}
              >
                {activeSecondary ? (
                  <>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 max-w-[112px] text-[#06602B] dark:text-[#FEBF29] font-semibold',
                        activeSecondaryHideClass
                      )}
                    >
                      <activeSecondary.icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{activeSecondaryLabel}</span>
                    </span>
                    {!activeSecondaryAlwaysInMore && (
                      <span
                        className={cn(
                          'hidden items-center gap-1.5',
                          activeSecondary.hideInMoreAt === 'xl' ? 'xl:inline-flex' : '2xl:inline-flex'
                        )}
                      >
                        <MoreHorizontal className="h-4 w-4 text-[#64748B] dark:text-[#8DA396] shrink-0" />
                        <span>More</span>
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <MoreHorizontal className="h-4 w-4 text-[#64748B] dark:text-[#8DA396] shrink-0" />
                    <span>More</span>
                  </>
                )}
                <ChevronDown
                  className={cn(
                    'h-3 w-3 text-[#64748B] dark:text-[#8DA396] transition-transform duration-150 shrink-0',
                    moreMenuOpen && 'rotate-180'
                  )}
                />
              </button>

              <AnimatePresence>
                {moreMenuOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2.5 w-72 max-w-[calc(100vw-24px)] bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden z-40 max-h-[75vh] overflow-y-auto"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="p-1.5 space-y-0.5">
                      {visibleSecondaryItems.map((sub) => {
                        const SubIcon = sub.icon;
                        const subActive = activeModule === sub.id;
                        const isAdminItem = sub.id === 'admin-access';
                        const isElevatedAdmin = isAdminItem && Boolean(adminSession);
                        const hideClass =
                          sub.hideInMoreAt === 'xl'
                            ? 'xl:hidden'
                            : sub.hideInMoreAt === '2xl'
                            ? '2xl:hidden'
                            : '';
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleNavClick(sub.id)}
                            className={cn(
                              'w-full flex items-start gap-2.5 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer',
                              hideClass,
                              isElevatedAdmin && !subActive
                                ? 'bg-[#06602B] text-white hover:bg-[#054F23]'
                                : subActive
                                ? 'bg-[#ECF4EF] dark:bg-[#183022] text-[#06602B] dark:text-[#FEBF29]'
                                : 'text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                            )}
                          >
                            <SubIcon
                              className={cn(
                                'mt-0.5 h-4 w-4 shrink-0',
                                isElevatedAdmin && !subActive
                                  ? 'text-[#FEBF29]'
                                  : subActive
                                  ? 'text-[#06602B] dark:text-[#FEBF29]'
                                  : isAdminItem
                                  ? 'text-[#06602B] dark:text-[#4ADE80]'
                                  : 'text-[#64748B] dark:text-[#9BB0A3]'
                              )}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold">
                                {isElevatedAdmin ? 'Admin Access Active' : sub.label}
                              </p>
                              <p
                                className={cn(
                                  'text-[11px] truncate',
                                  isElevatedAdmin && !subActive
                                    ? 'text-white/80'
                                    : 'text-[#64748B] dark:text-[#9BB0A3]'
                                )}
                              >
                                {sub.description}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </nav>

          {/* Right: Branch Scope, Light/Dark Switcher, Search, Notifications & User Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Branch Selector Pill */}
            <div className="relative hidden sm:block">
              <label htmlFor="glc-branch-selector" className="sr-only">
                Active branch selector
              </label>
              <Building2
                className="pointer-events-none z-10 h-3.5 w-3.5 text-[#06602B] dark:text-[#FEBF29] absolute left-3 top-1/2 -translate-y-1/2"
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
                className="glc-liquid-chip appearance-none h-9 pl-8 pr-7 rounded-full text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] dark:[&>option]:bg-[#101C15] dark:[&>option]:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 max-w-[140px] xl:max-w-[164px] 2xl:max-w-[184px] truncate cursor-pointer disabled:opacity-60"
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
                className="pointer-events-none z-10 h-3 w-3 text-[#64748B] dark:text-[#9BB0A3] absolute right-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>

            {/* Light / Dark Mode Dual Sun & Moon Switcher (Tablet & Desktop; moved into Drawer & Account menu on < sm for 320px breathing room) */}
            <div
              role="group"
              aria-label="Theme mode"
              className="glc-liquid-chip h-9 p-0.5 rounded-full hidden sm:inline-flex items-center gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setThemeMode('light');
                }}
                aria-label="Light mode"
                aria-pressed={themeMode === 'light'}
                title="Light mode"
                className={cn(
                  'h-8 w-8 rounded-full inline-flex items-center justify-center transition-all cursor-pointer',
                  themeMode === 'light'
                    ? 'bg-[#FEBF29] text-[#172B18] shadow-xs'
                    : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#FEBF29]'
                )}
              >
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setThemeMode('dark');
                }}
                aria-label="Dark mode"
                aria-pressed={themeMode === 'dark'}
                title="Dark mode"
                className={cn(
                  'h-8 w-8 rounded-full inline-flex items-center justify-center transition-all cursor-pointer',
                  themeMode === 'dark'
                    ? 'bg-[#06602B] text-[#FEBF29] ring-1 ring-[#FEBF29]/55 shadow-xs'
                    : 'text-[#64748B] hover:text-[#06602B]'
                )}
              >
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Search Icon Pill */}
            <button
              type="button"
              onClick={() => {
                haptic('light');
                onOpenSearch();
              }}
              aria-label="Open global search"
              title="Search portal (⌘K)"
              className="glc-liquid-chip h-9 w-9 min-[360px]:h-10 min-[360px]:w-10 sm:h-9 sm:w-9 rounded-full text-[#64748B] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#FEBF29] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Notifications Bell */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setNotificationsOpen((v) => !v);
                  setMoreMenuOpen(false);
                  setUserMenuOpen(false);
                }}
                aria-label="Open notifications"
                aria-expanded={notificationsOpen}
                className="glc-liquid-chip relative h-9 w-9 min-[360px]:h-10 min-[360px]:w-10 sm:h-9 sm:w-9 rounded-full text-[#64748B] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#FEBF29] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Bell className="h-4 w-4" />
                {notificationCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#FEBF29] ring-2 ring-white dark:ring-[#101C15]"
                  />
                )}
              </button>

              <AnimatePresence>
                {notificationsOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="fixed inset-x-3 top-[74px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2.5 sm:w-80 max-h-[75vh] flex flex-col bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">Notifications</p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {unreadCount} unread
                        </p>
                      </div>
                      {unreadCount > 0 && onMarkNotificationsRead && (
                        <button
                          type="button"
                          onClick={onMarkNotificationsRead}
                          className="text-[11px] font-semibold text-[#06602B] dark:text-[#4ADE80] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                      {!church?.initialized && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            onSelectModule('dashboard');
                          }}
                          className="w-full text-left px-4 py-3 bg-[#FFF8E3]/60 dark:bg-[#FEBF29]/12 hover:bg-[#FFF8E3] dark:hover:bg-[#FEBF29]/18 transition-colors cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                            Organization setup pending
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#8A6100] dark:text-[#FEBF29]">
                            Initialize GraceLove Chapel with Duase Branch and KNUST Branch from the dashboard.
                          </p>
                        </button>
                      )}

                      {notifications.slice(0, 6).map((ntf) => {
                        const isUnread = !readNotificationIds.has(ntf.id);
                        const isBirthday = ntf.category === 'birthday';
                        return (
                          <button
                            key={ntf.id}
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              if (onOpenNotification) {
                                onOpenNotification(ntf);
                              } else {
                                onSelectModule(ntf.targetModule);
                              }
                            }}
                            className={cn(
                              'w-full text-left px-4 py-3 hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] transition-colors cursor-pointer flex items-start gap-2.5',
                              isUnread && 'bg-[#ECF4EF]/45 dark:bg-[#06602B]/20'
                            )}
                          >
                            {isBirthday || ntf.imageUrl ? (
                              <div className="relative shrink-0 mt-0.5">
                                <UserAvatar
                                  src={ntf.imageUrl}
                                  name={ntf.title.replace(/.*:\s*/, '')}
                                  seed={ntf.memberId || ntf.id}
                                  size="sm"
                                  ring={isBirthday ? 'gold' : 'none'}
                                />
                                {isBirthday && (
                                  <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[#06602B] text-[#FEBF29] flex items-center justify-center ring-1 ring-white dark:ring-[#101C15]">
                                    <Cake className="h-2 w-2" />
                                  </span>
                                )}
                              </div>
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                                {ntf.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] line-clamp-2">
                                {ntf.message}
                              </p>
                              <p className="mt-1 text-[10px] text-[#94A3B8] dark:text-[#789082] tabular-nums">
                                {formatTimestamp(ntf.createdAt)}
                              </p>
                            </div>
                          </button>
                        );
                      })}

                      {notifications.length === 0 && auditLogs.length === 0 ? (
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]">No recent activity</p>
                          <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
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
                            className="w-full text-left px-4 py-3 hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] transition-colors cursor-pointer"
                          >
                            <p className="text-xs text-[#172B18] dark:text-[#EFF6F1] leading-snug line-clamp-2">
                              {entry.summary}
                            </p>
                            <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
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
                      className="w-full px-4 py-2.5 border-t border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#193022] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Open Communication</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Circular User Avatar Menu */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setUserMenuOpen((v) => !v);
                  setNotificationsOpen(false);
                  setMoreMenuOpen(false);
                }}
                aria-label="Open account menu"
                aria-expanded={userMenuOpen}
                className="h-9 w-9 min-[360px]:h-10 min-[360px]:w-10 sm:h-9 sm:w-9 rounded-full p-0.5 bg-white dark:bg-[#15241B] border-2 border-[#FEBF29]/75 hover:border-[#06602B] dark:hover:border-[#FEBF29] transition-colors cursor-pointer flex items-center justify-center shrink-0"
              >
                <UserAvatar
                  src={profile.photoURL}
                  name={profile.displayName}
                  seed={profile.uid}
                  size="sm"
                  className="h-full w-full"
                />
              </button>

              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2.5 w-64 max-w-[calc(100vw-24px)] bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B]">
                      <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                        {profile.displayName}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate">{profile.email}</p>
                      <p className="mt-1 text-[11px] font-medium text-[#06602B] dark:text-[#FEBF29] truncate">
                        {roleLabel}
                      </p>
                    </div>

                    {/* Mobile Branch Scope & Theme Switcher inside Account Menu */}
                    <div className="sm:hidden px-3 py-2.5 border-b border-[#E2E8E2] dark:border-[#20372A] space-y-2.5">
                      <div>
                        <label htmlFor="glc-branch-selector-mobile" className="block text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] mb-1">
                          Active Branch
                        </label>
                        <select
                          id="glc-branch-selector-mobile"
                          value={selectedBranchId}
                          onChange={(e) => {
                            haptic('medium');
                            onSelectBranch(e.target.value);
                            setUserMenuOpen(false);
                          }}
                          className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5] dark:bg-[#15241B] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]"
                        >
                          {showAllOption && <option value={ALL_BRANCHES_ID}>All Branches</option>}
                          {selectableBranches.map((branch) => (
                            <option key={branch.branchId} value={branch.branchId}>
                              {branch.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">
                          Theme
                        </span>
                        <div
                          role="group"
                          aria-label="Mobile account theme"
                          className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              haptic('light');
                              setThemeMode('light');
                            }}
                            aria-pressed={themeMode === 'light'}
                            className={cn(
                              'h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer',
                              themeMode === 'light'
                                ? 'bg-[#FEBF29] text-[#172B18] shadow-xs'
                                : 'text-[#64748B] dark:text-[#9BB0A3]'
                            )}
                          >
                            <Sun className="h-3 w-3" />
                            <span>Light</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              haptic('light');
                              setThemeMode('dark');
                            }}
                            aria-pressed={themeMode === 'dark'}
                            className={cn(
                              'h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer',
                              themeMode === 'dark'
                                ? 'bg-[#06602B] text-[#FEBF29] ring-1 ring-[#FEBF29]/50 shadow-xs'
                                : 'text-[#64748B] dark:text-[#9BB0A3]'
                            )}
                          >
                            <Moon className="h-3 w-3" />
                            <span>Dark</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="p-1.5 space-y-0.5">
                      {showAdminAccessEntry && (
                        <button
                          type="button"
                          onClick={() => handleNavClick('admin-access')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#06602B] dark:text-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#183022] cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-[#06602B] dark:text-[#FEBF29]" />
                          <span>{adminSession ? 'Admin Access Active' : 'Admin Access'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleNavClick('settings')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#64748B] dark:text-[#9BB0A3]" />
                        <span>Organization Settings</span>
                      </button>
                      {canManageUsers(profile) && (
                        <button
                          type="button"
                          onClick={() => handleNavClick('users')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] cursor-pointer"
                        >
                          <Users className="h-3.5 w-3.5 text-[#64748B] dark:text-[#9BB0A3]" />
                          <span>Users & Permissions</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          void onSignOut();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#991B1B]/25 cursor-pointer"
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
      </div>

      {/* Offline Connectivity Banner */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="bg-[#FFF8E3] dark:bg-[#2B220A] border-b border-[#FEBF29]/45 px-4 sm:px-6 py-2 flex items-center justify-center gap-2 text-xs font-medium text-[#8A6100] dark:text-[#FEBF29] no-print"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            You are currently offline. Changes cannot be verified with Cloud Firestore until connectivity is restored.
          </span>
        </div>
      )}

      {/* Active Elevated Admin Access Status Bar */}
      {adminSession && (
        <div
          role="status"
          aria-live="polite"
          className="bg-[#06602B] text-white border-b border-[#FEBF29]/40 px-4 sm:px-6 lg:px-8 py-2 no-print"
        >
          <div className="max-w-[1440px] 2xl:max-w-[1520px] mx-auto flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 text-[#FEBF29] shrink-0" aria-hidden="true" />
              <span className="font-bold text-[#FEBF29] whitespace-nowrap">
                Admin Access Active
              </span>
              <span className="text-white/85 truncate hidden sm:inline">
                Role preserved: {roleLabel} · Expires in{' '}
                <AdminSessionCountdown expiresAt={adminSession.expiresAt} />
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeModule !== 'admin-access' && (
                <button
                  type="button"
                  onClick={() => handleNavClick('admin-access')}
                  className="h-7 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold transition-colors cursor-pointer"
                >
                  Open Panel
                </button>
              )}
              {onLockAdminAccess && (
                <button
                  type="button"
                  onClick={() => void onLockAdminAccess()}
                  className="h-7 px-3 rounded-full bg-[#FEBF29] hover:bg-[#f0b31e] text-[#172B18] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Lock className="h-3 w-3" />
                  <span>Lock Admin Access</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation Slide-Over Drawer */}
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
              className="fixed inset-0 bg-[#172B18]/45 dark:bg-black/65 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={prefersReduced ? false : { x: -290 }}
              animate={{ x: 0 }}
              exit={prefersReduced ? undefined : { x: -290 }}
              transition={{ duration: prefersReduced ? 0 : 0.24, ease: GLC_EASE }}
              className="relative w-[285px] max-w-[85vw] h-full z-10 bg-white dark:bg-[#101C15] shadow-2xl flex flex-col border-r border-transparent dark:border-[#20372A]"
            >
              <div className="h-16 px-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between">
                <div className="rounded-lg dark:bg-white/95 dark:px-2 dark:py-0.5">
                  <BrandLogo src={church?.logoUrl} size="sm" />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="h-9 w-9 rounded-full flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] space-y-2.5">
                <div>
                  <label htmlFor="glc-drawer-branch" className="block text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] mb-1">
                    Active Branch Scope
                  </label>
                  <select
                    id="glc-drawer-branch"
                    value={selectedBranchId}
                    onChange={(e) => {
                      haptic('medium');
                      onSelectBranch(e.target.value);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]"
                  >
                    {showAllOption && <option value={ALL_BRANCHES_ID}>All Branches</option>}
                    {selectableBranches.map((branch) => (
                      <option key={branch.branchId} value={branch.branchId}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">
                    Night Reading Theme
                  </span>
                  <div
                    role="group"
                    aria-label="Mobile drawer theme"
                    className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        haptic('light');
                        setThemeMode('light');
                      }}
                      aria-pressed={themeMode === 'light'}
                      className={cn(
                        'h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer',
                        themeMode === 'light'
                          ? 'bg-[#FEBF29] text-[#172B18] shadow-xs'
                          : 'text-[#64748B] dark:text-[#9BB0A3]'
                      )}
                    >
                      <Sun className="h-3 w-3" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic('light');
                        setThemeMode('dark');
                      }}
                      aria-pressed={themeMode === 'dark'}
                      className={cn(
                        'h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer',
                        themeMode === 'dark'
                          ? 'bg-[#06602B] text-[#FEBF29] ring-1 ring-[#FEBF29]/50 shadow-xs'
                          : 'text-[#64748B] dark:text-[#9BB0A3]'
                      )}
                    >
                      <Moon className="h-3 w-3" />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>
              </div>

              <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Mobile menu">
                {MOBILE_DRAWER_GROUPS.map((group) => {
                  const groupItems = group.items.filter((i) => canShowNavItem(i.id));
                  if (groupItems.length === 0) return null;
                  return (
                  <div key={group.title}>
                    <p className="px-3 mb-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                      {group.title}
                    </p>
                    <div className="space-y-0.5">
                      {groupItems.map((item) => {
                        const Icon = item.icon;
                        const active = isNavItemActive(item, activeModule);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={cn(
                              'w-full flex items-center gap-3 px-3 h-10 rounded-full text-[13px] transition-colors cursor-pointer',
                              active
                                ? 'bg-[#06602B] text-white font-semibold'
                                : 'text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#ECF4EF] dark:hover:bg-[#182B20] font-medium'
                            )}
                          >
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0',
                                active ? 'text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]'
                              )}
                            />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                    {profile.displayName}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate">{roleLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  aria-label="Sign out"
                  className="h-9 px-3 rounded-full border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#991B1B]/25 shrink-0 cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1440px] 2xl:max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-5 pb-24 lg:pb-12">
        {children}
      </main>

      {/* Quiet Footer */}
      <footer className="hidden lg:block max-w-[1440px] 2xl:max-w-[1520px] w-full mx-auto px-6 lg:px-8 pb-6 pt-2 text-xs text-[#64748B] dark:text-[#9BB0A3] no-print">
        <div className="flex items-center justify-between gap-4 border-t border-[#E2E8E2] dark:border-[#20372A] pt-4">
          <span className="truncate">{church?.name || 'GraceLove Chapel'} · {church?.tagline || CHURCH_TAGLINE}</span>
          <span className="whitespace-nowrap shrink-0">Multi-Branch Church Management System</span>
        </div>
      </footer>

      {/* Floating Mobile Liquid-Glass Bottom Quick Nav */}
      <nav
        aria-label="Mobile quick navigation"
        className="glc-liquid-mobile-bar lg:hidden fixed bottom-3 inset-x-3 z-30 h-[62px] rounded-full grid grid-cols-5 px-1.5 no-print"
      >
        {[
          { id: 'dashboard' as ModuleId, label: 'Home', ariaLabel: 'Dashboard', icon: LayoutDashboard },
          { id: 'members' as ModuleId, label: 'Members', ariaLabel: 'Members', icon: UsersRound },
          showAdminAccessEntry
            ? { id: 'admin-access' as ModuleId, label: 'Access', ariaLabel: 'Admin Access', icon: KeyRound }
            : { id: 'settings' as ModuleId, label: 'Settings', ariaLabel: 'Settings', icon: Settings },
          { id: 'branches' as ModuleId, label: 'Locations', ariaLabel: 'Locations', icon: MapPin },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          const isElevated = item.id === 'admin-access' && Boolean(adminSession);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-label={item.ariaLabel}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 rounded-xl min-h-[44px] min-w-0 px-0.5 transition-colors cursor-pointer',
                active || isElevated ? 'text-[#06602B] dark:text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]'
              )}
              aria-current={active ? 'page' : undefined}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 h-0.5 w-6 rounded-full bg-[#FEBF29]"
                />
              )}
              <Icon className={cn('h-4 w-4 shrink-0', isElevated && 'text-[#06602B] dark:text-[#FEBF29]')} />
              <span className="text-[10px] sm:text-[11px] font-medium leading-none truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            haptic('light');
            setMobileMenuOpen(true);
          }}
          className="flex flex-col items-center justify-center gap-1 rounded-xl min-h-[44px] min-w-0 px-0.5 text-[#64748B] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#FEBF29] cursor-pointer"
        >
          <Menu className="h-4 w-4 shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-medium leading-none truncate max-w-full">
            More
          </span>
        </button>
      </nav>
    </div>
  );
}
