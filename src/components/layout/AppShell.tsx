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
  FileBarChart2,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MoreHorizontal,
  QrCode,
  Search,
  Settings,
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
import {
  canManageRegistrationBatches,
  canManageUsers,
  canViewAllBranches,
  canViewDepartments,
  canViewFinance,
  isFinancialSecretary,
} from '../../lib/rbac';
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
  onQuickAction: (action: 'add-branch' | 'manage-users' | 'view-audit' | 'settings') => void;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

interface PillNavItem {
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
  matches?: ModuleId[];
}

const PRIMARY_NAV_ITEMS: PillNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'members', label: 'Members', icon: UsersRound },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
  {
    id: 'finance',
    label: 'Giving',
    icon: Wallet,
    matches: [
      'finance',
      'finance-income',
      'finance-expenditure',
      'finance-tithes',
      'finance-pledges',
      'finance-reports',
    ],
  },
  { id: 'events', label: 'Events', icon: Calendar },
  { id: 'departments', label: 'Groups', icon: Users },
  { id: 'branches', label: 'Locations', icon: MapPin },
];

const SECONDARY_NAV_ITEMS: Array<{
  id: ModuleId;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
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
    description: 'Broadcast notices and updates',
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
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const { effectiveReducedMotion, haptic } = useInteractionPreferences();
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

  const showAllOption = canViewAllBranches(profile);
  const roleLabel = ROLE_MAP[profile.role]?.label || profile.role;
  const unreadCount = countUnreadNotifications(notifications, readNotificationIds);
  const notificationCount = (church?.initialized ? 0 : 1) + unreadCount;

  const canShowNavItem = (id: ModuleId): boolean => {
    if (id === 'finance') return canViewFinance(profile);
    if (id === 'departments' || id === 'email-scheduler') return canViewDepartments(profile);
    if (id === 'birthdays') {
      return !isFinancialSecretary(profile) && profile.role !== 'general_member';
    }
    if (id === 'announcements') return !isFinancialSecretary(profile);
    if (id === 'qr-registration' || id === 'members-new') return canManageRegistrationBatches(profile);
    if (id === 'users') return canManageUsers(profile);
    return true;
  };

  const visiblePrimaryItems = PRIMARY_NAV_ITEMS.filter((i) => canShowNavItem(i.id));
  const visibleSecondaryItems = SECONDARY_NAV_ITEMS.filter((i) => canShowNavItem(i.id));
  const activeSecondary =
    activeModule === 'members-new'
      ? SECONDARY_NAV_ITEMS.find((i) => i.id === 'qr-registration') || null
      : visibleSecondaryItems.find((i) => i.id === activeModule) || null;

  const handleNavClick = (id: ModuleId) => {
    haptic('light');
    onSelectModule(id);
    setMoreMenuOpen(false);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F5] text-[#172B18]">
      {/* Floating Liquid-Glass Pill Top Navigation Bar */}
      <div className="sticky top-0 z-30 w-full pt-3 pb-2 px-3 sm:px-6 no-print">
        <header
          ref={navMenusRef}
          className="glc-liquid-taskbar max-w-[1380px] mx-auto h-[62px] rounded-full px-2.5 sm:px-3.5 flex items-center justify-between gap-2 lg:gap-3"
        >
          {/* Left: Official GraceLove Chapel Logo Pill */}
          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setMobileMenuOpen(true);
              }}
              aria-label="Open navigation menu"
              className="glc-liquid-chip lg:hidden h-10 w-10 rounded-full text-[#172B18] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              aria-label="GraceLove Chapel Dashboard"
              className="glc-liquid-chip h-10 sm:h-11 px-2.5 sm:px-3 rounded-full flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/30"
            >
              <BrandLogo src={church?.logoUrl} size="xs" className="w-[92px] sm:w-[104px]" />
            </button>
          </div>

          {/* Center: Single-Line Pill Navigation Items */}
          <nav
            aria-label="Main navigation"
            className="hidden lg:flex items-center justify-center gap-0.5 xl:gap-1 min-w-0 flex-1"
          >
            {visiblePrimaryItems.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item, activeModule);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative h-9 px-2.5 xl:px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/25',
                    active
                      ? 'text-[#06602B] font-semibold'
                      : 'text-[#475569] hover:text-[#172B18] font-medium'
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
                      'relative z-10 h-3.5 w-3.5 shrink-0',
                      active ? 'text-[#06602B]' : 'text-[#64748B]'
                    )}
                    aria-hidden="true"
                  />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}

            {/* More Dropdown (Communication, Visitors, Reports, Users, Audit, Settings) */}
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
                  activeSecondary
                    ? 'glc-liquid-active-pill text-[#06602B] font-semibold'
                    : 'text-[#475569] hover:text-[#172B18] font-medium'
                )}
              >
                {activeSecondary ? (
                  <>
                    <activeSecondary.icon className="h-3.5 w-3.5 text-[#06602B] shrink-0" />
                    <span>{activeSecondary.label.split(' ')[0]}</span>
                  </>
                ) : (
                  <>
                    <MoreHorizontal className="h-4 w-4 text-[#64748B] shrink-0" />
                    <span className="hidden xl:inline">More</span>
                  </>
                )}
                <ChevronDown
                  className={cn(
                    'h-3 w-3 text-[#64748B] transition-transform duration-150',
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
                    className="absolute right-0 mt-2.5 w-64 bg-white border border-[#E2E8E2] rounded-2xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="p-1.5 space-y-0.5">
                      {visibleSecondaryItems.map((sub) => {
                        const SubIcon = sub.icon;
                        const subActive = activeModule === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleNavClick(sub.id)}
                            className={cn(
                              'w-full flex items-start gap-2.5 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer',
                              subActive
                                ? 'bg-[#ECF4EF] text-[#06602B]'
                                : 'text-[#172B18] hover:bg-[#F5F7F5]'
                            )}
                          >
                            <SubIcon
                              className={cn(
                                'mt-0.5 h-4 w-4 shrink-0',
                                subActive ? 'text-[#06602B]' : 'text-[#64748B]'
                              )}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold">{sub.label}</p>
                              <p className="text-[11px] text-[#64748B] truncate">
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

          {/* Right: Branch Scope, Search, Notifications & Circular User Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Branch Selector Pill */}
            <div className="relative hidden sm:block">
              <label htmlFor="glc-branch-selector" className="sr-only">
                Active branch selector
              </label>
              <Building2
                className="pointer-events-none h-3.5 w-3.5 text-[#06602B] absolute left-3 top-1/2 -translate-y-1/2"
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
                className="glc-liquid-chip appearance-none h-9 pl-8 pr-7 rounded-full text-xs font-semibold text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 max-w-[148px] truncate cursor-pointer disabled:opacity-60"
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
                className="pointer-events-none h-3 w-3 text-[#64748B] absolute right-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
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
              className="glc-liquid-chip h-9 w-9 rounded-full text-[#64748B] hover:text-[#06602B] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Notifications Bell */}
            <div className="relative">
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
                className="glc-liquid-chip relative h-9 w-9 rounded-full text-[#64748B] hover:text-[#06602B] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Bell className="h-4 w-4" />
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
                    initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
                    className="absolute right-0 mt-2.5 w-80 max-w-[90vw] bg-white border border-[#E2E8E2] rounded-2xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] bg-[#F8FAF8] flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#172B18]">Notifications</p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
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
                              'w-full text-left px-4 py-3 hover:bg-[#F5F7F5] transition-colors cursor-pointer flex items-start gap-2.5',
                              isUnread && 'bg-[#ECF4EF]/45'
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
                                  <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[#06602B] text-[#FEBF29] flex items-center justify-center ring-1 ring-white">
                                    <Cake className="h-2 w-2" />
                                  </span>
                                )}
                              </div>
                            ) : null}
                            <div className="min-w-0 flex-1">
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
                      className="w-full px-4 py-2.5 border-t border-[#E2E8E2] bg-[#F8FAF8] text-xs font-semibold text-[#06602B] hover:bg-[#ECF4EF] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Open Communication</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Circular User Avatar Menu */}
            <div className="relative">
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
                className="h-10 w-10 rounded-full p-0.5 bg-white border-2 border-[#06602B]/20 hover:border-[#06602B] transition-colors cursor-pointer flex items-center justify-center shrink-0"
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
                    className="absolute right-0 mt-2.5 w-64 bg-white border border-[#E2E8E2] rounded-2xl overflow-hidden z-40"
                    style={{ boxShadow: 'var(--glc-shadow-popover)' }}
                  >
                    <div className="px-4 py-3 border-b border-[#E2E8E2] bg-[#F8FAF8]">
                      <p className="text-xs font-semibold text-[#172B18] truncate">
                        {profile.displayName}
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">{profile.email}</p>
                      <p className="mt-1 text-[11px] font-medium text-[#06602B] truncate">
                        {roleLabel}
                      </p>
                    </div>

                    {/* Mobile Branch Scope Switcher inside Account Menu */}
                    <div className="sm:hidden px-3 py-2.5 border-b border-[#E2E8E2]">
                      <label htmlFor="glc-branch-selector-mobile" className="block text-[11px] font-medium text-[#64748B] mb-1">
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
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] text-xs font-medium text-[#172B18]"
                      >
                        {showAllOption && <option value={ALL_BRANCHES_ID}>All Branches</option>}
                        {selectableBranches.map((branch) => (
                          <option key={branch.branchId} value={branch.branchId}>
                            {branch.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => handleNavClick('settings')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#172B18] hover:bg-[#F5F7F5] cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Organization Settings</span>
                      </button>
                      {canManageUsers(profile) && (
                        <button
                          type="button"
                          onClick={() => handleNavClick('users')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#172B18] hover:bg-[#F5F7F5] cursor-pointer"
                        >
                          <Users className="h-3.5 w-3.5 text-[#64748B]" />
                          <span>Users & Permissions</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          void onSignOut();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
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
          className="bg-[#FFF8E3] border-b border-[#FEBF29]/45 px-4 sm:px-6 py-2 flex items-center justify-center gap-2 text-xs font-medium text-[#8A6100] no-print"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            You are currently offline. Changes cannot be verified with Cloud Firestore until connectivity is restored.
          </span>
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
              className="fixed inset-0 bg-[#172B18]/45 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={prefersReduced ? false : { x: -290 }}
              animate={{ x: 0 }}
              exit={prefersReduced ? undefined : { x: -290 }}
              transition={{ duration: prefersReduced ? 0 : 0.24, ease: GLC_EASE }}
              className="relative w-[285px] max-w-[85vw] h-full z-10 bg-white shadow-2xl flex flex-col"
            >
              <div className="h-16 px-4 border-b border-[#E2E8E2] flex items-center justify-between">
                <BrandLogo src={church?.logoUrl} size="sm" />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="h-9 w-9 rounded-full flex items-center justify-center text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-[#E2E8E2] bg-[#F8FAF8]">
                <label htmlFor="glc-drawer-branch" className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Active Branch Scope
                </label>
                <select
                  id="glc-drawer-branch"
                  value={selectedBranchId}
                  onChange={(e) => {
                    haptic('medium');
                    onSelectBranch(e.target.value);
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs font-semibold text-[#172B18]"
                >
                  {showAllOption && <option value={ALL_BRANCHES_ID}>All Branches</option>}
                  {selectableBranches.map((branch) => (
                    <option key={branch.branchId} value={branch.branchId}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </div>

              <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Mobile menu">
                {MOBILE_DRAWER_GROUPS.map((group) => {
                  const groupItems = group.items.filter((i) => canShowNavItem(i.id));
                  if (groupItems.length === 0) return null;
                  return (
                  <div key={group.title}>
                    <p className="px-3 mb-1.5 text-[11px] font-semibold text-[#64748B]">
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
                                : 'text-[#172B18] hover:bg-[#ECF4EF] font-medium'
                            )}
                          >
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0',
                                active ? 'text-[#FEBF29]' : 'text-[#64748B]'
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

              <div className="p-4 border-t border-[#E2E8E2] bg-[#F8FAF8] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#172B18] truncate">
                    {profile.displayName}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate">{roleLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  aria-label="Sign out"
                  className="h-9 px-3 rounded-full border border-[#E2E8E2] bg-white text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] shrink-0 cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-24 lg:pb-12">
        {children}
      </main>

      {/* Quiet Footer */}
      <footer className="hidden lg:block max-w-[1380px] w-full mx-auto px-6 pb-6 pt-2 text-xs text-[#64748B] no-print">
        <div className="flex items-center justify-between border-t border-[#E2E8E2] pt-4">
          <span>{church?.name || 'GraceLove Chapel'} · {church?.tagline || CHURCH_TAGLINE}</span>
          <span>Multi-Branch Church Management System</span>
        </div>
      </footer>

      {/* Floating Mobile Liquid-Glass Bottom Quick Nav */}
      <nav
        aria-label="Mobile quick navigation"
        className="glc-liquid-mobile-bar lg:hidden fixed bottom-3 inset-x-3 z-30 h-[62px] rounded-full grid grid-cols-4 px-2 no-print"
      >
        {[
          { id: 'dashboard' as ModuleId, label: 'Dashboard', icon: LayoutDashboard },
          { id: 'members' as ModuleId, label: 'Members', icon: UsersRound },
          { id: 'branches' as ModuleId, label: 'Locations', icon: MapPin },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={cn(
                'flex flex-col items-center justify-center gap-1 rounded-xl min-h-[44px] transition-colors cursor-pointer',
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
          className="flex flex-col items-center justify-center gap-1 rounded-xl min-h-[44px] text-[#64748B] hover:text-[#06602B] cursor-pointer"
        >
          <Menu className="h-4 w-4" />
          <span className="text-[11px] font-medium">More</span>
        </button>
      </nav>
    </div>
  );
}
