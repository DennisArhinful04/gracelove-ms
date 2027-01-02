import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Toaster, toast } from 'sonner';
import { mapFirebaseAuthError, normalizeAuthEmail } from './lib/authUtils';
import { ALL_BRANCHES_ID } from './lib/constants';
import { auth, googleProvider, testConnection } from './lib/firebase';
import { triggerHaptic } from './lib/haptics';
import {
  InteractionPreferencesProvider,
  useInteractionPreferences,
} from './contexts/InteractionPreferencesContext';
import { SupabaseAuthProvider } from './contexts/SupabaseAuthContext';
import { getConfiguredAuthProvider } from './lib/supabase';
import { computeAttendanceSummary, computeFinanceSummary } from './lib/phase34Utils';
import {
  canManageUsers,
  canViewAllBranches,
  canViewDepartments,
  canViewFinance,
  getAccessibleBranches,
  getSelectableHeaderBranches,
  isActiveAccount,
  isHQAdmin,
} from './lib/rbac';
import {
  createBranch,
  deleteCustomBranch,
  ensureUserProfile,
  fetchAuditLogs,
  fetchChurchProfile,
  fetchUsers,
  initializeOrganization,
  setBranchStatus,
  subscribeBranches,
  subscribeCurrentUserProfile,
  updateBranch,
  updateChurchProfile,
  updateUserAccess,
} from './services/chmsService';
import {
  fetchAttendanceSessions,
  fetchDepartmentMemberships,
  fetchDepartments,
  fetchEvents,
  fetchFollowUps,
  fetchMembers,
  fetchVisitors,
} from './services/phase3Service';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import {
  fetchBudgets,
  fetchPledges,
  fetchTransactions,
} from './services/phase4Service';
import {
  fetchAnnouncements,
  fetchNotifications,
} from './services/phase5Service';
import type {
  AccountStatus,
  AdminAccessSessionState,
  Announcement,
  AppNotification,
  AttendanceSession,
  AuditLog,
  Branch,
  BranchFormValues,
  BranchStatus,
  Budget,
  Church,
  ChurchEvent,
  ChurchFormValues,
  Department,
  DepartmentMembership,
  FinanceTransaction,
  FollowUp,
  Member,
  ModuleId,
  PermissionKey,
  Pledge,
  UserProfile,
  UserRole,
  Visitor,
} from './types/chms';
import type { SettingsTabId } from './components/settings/SettingsView';
import {
  checkAdminAccessSessionStatus,
  lockAdminAccessSession,
} from './services/adminAccessService';
import { isSessionExpired } from './lib/adminAccessUtils';
import { LoginScreen } from './components/auth/LoginScreen';
import { PendingAccessScreen } from './components/auth/PendingAccessScreen';
import { SupabasePortalGate } from './components/auth/SupabasePortalGate';
import { VerifyEmailScreen } from './components/auth/VerifyEmailScreen';
import { LegalPage } from './components/legal/LegalPage';
import { DashboardView } from './components/dashboard/DashboardView';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { PageTransition, Skeleton } from './components/ui/MotionPrimitives';

const AnnouncementsView = lazy(() =>
  import('./components/announcements/AnnouncementsView').then((m) => ({
    default: m.AnnouncementsView,
  }))
);
const AttendanceView = lazy(() =>
  import('./components/attendance/AttendanceView').then((m) => ({
    default: m.AttendanceView,
  }))
);
const AuditLogView = lazy(() =>
  import('./components/audit/AuditLogView').then((m) => ({
    default: m.AuditLogView,
  }))
);
const BirthdaysView = lazy(() =>
  import('./components/birthdays/BirthdaysView').then((m) => ({
    default: m.BirthdaysView,
  }))
);
const BranchesView = lazy(() =>
  import('./components/branches/BranchesView').then((m) => ({
    default: m.BranchesView,
  }))
);
const DepartmentEmailSchedulerView = lazy(() =>
  import('./components/departments/DepartmentEmailSchedulerView').then((m) => ({
    default: m.DepartmentEmailSchedulerView,
  }))
);
const DepartmentsView = lazy(() =>
  import('./components/departments/DepartmentsView').then((m) => ({
    default: m.DepartmentsView,
  }))
);
const SpiritualPipelineView = lazy(() =>
  import('./components/departments/SpiritualPipelineView').then((m) => ({
    default: m.SpiritualPipelineView,
  }))
);
const EventPublicPortal = lazy(() =>
  import('./components/events/EventPublicPortal').then((m) => ({
    default: m.EventPublicPortal,
  }))
);
const EventsView = lazy(() =>
  import('./components/events/EventsView').then((m) => ({
    default: m.EventsView,
  }))
);
const FinanceWorkspaceView = lazy(() =>
  import('./components/finance/FinanceWorkspaceView').then((m) => ({
    default: m.FinanceWorkspaceView,
  }))
);
const MembersView = lazy(() =>
  import('./components/members/MembersView').then((m) => ({
    default: m.MembersView,
  }))
);
const PublicQrRegistrationPage = lazy(() =>
  import('./components/members/PublicQrRegistrationPage').then((m) => ({
    default: m.PublicQrRegistrationPage,
  }))
);
const QrRegistrationCenter = lazy(() =>
  import('./components/members/QrRegistrationCenter').then((m) => ({
    default: m.QrRegistrationCenter,
  }))
);
const ReportsView = lazy(() =>
  import('./components/reports/ReportsView').then((m) => ({
    default: m.ReportsView,
  }))
);
const SettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/ui/GlobalSearchModal').then((m) => ({
    default: m.GlobalSearchModal,
  }))
);
const UsersAccessView = lazy(() =>
  import('./components/users/UsersAccessView').then((m) => ({
    default: m.UsersAccessView,
  }))
);
const VisitorsView = lazy(() =>
  import('./components/visitors/VisitorsView').then((m) => ({
    default: m.VisitorsView,
  }))
);
const AdminAccessPage = lazy(() =>
  import('./components/admin-access/AdminAccessPage').then((m) => ({
    default: m.AdminAccessPage,
  }))
);

function ModuleLoadingFallback() {
  return (
    <div className="glc-card p-6 space-y-4" role="status" aria-label="Loading module">
      <div className="flex items-center gap-2">
        <span className="h-1 w-7 rounded-full bg-[#06602B]" />
        <span className="h-1 w-2.5 rounded-full bg-[#FEBF29]" />
      </div>
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    </div>
  );
}

function GraceLovePortal() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [church, setChurch] = useState<Church | null>(null);
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(ALL_BRANCHES_ID);
  const [activeModule, setActiveModuleState] = useState<ModuleId>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname === '/admin/members/new') {
        return 'members-new';
      }
      if (window.location.pathname === '/admin-access') {
        return 'admin-access';
      }
    }
    return 'dashboard';
  });
  const [adminSession, setAdminSession] = useState<AdminAccessSessionState | null>(null);
  const [qrCenterTab, setQrCenterTab] = useState<'batch' | 'single' | 'manual'>('batch');
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('profile');

  const setActiveModule = useCallback((next: ModuleId) => {
    if (next !== 'settings') {
      setSettingsTab('profile');
    }
    setActiveModuleState(next);
    if (typeof window !== 'undefined') {
      const targetPath =
        next === 'admin-access'
          ? '/admin-access'
          : next === 'members-new'
          ? '/admin/members/new'
          : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ module: next }, '', targetPath);
      }
    }
  }, []);

  const openAdminAccessSettings = useCallback(() => {
    setSettingsTab('admin-access');
    setActiveModule('settings');
  }, [setActiveModule]);

  // Browser back/forward navigation support for /admin-access
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/admin-access') {
        setActiveModuleState('admin-access');
      } else if (window.location.pathname === '/admin/members/new') {
        setActiveModuleState('members-new');
      } else {
        setActiveModuleState('dashboard');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleLockAdminAccess = useCallback(
    async (reason: 'manual' | 'expired' | 'revoked' = 'manual') => {
      const currentToken = adminSession?.sessionToken || '';
      setAdminSession(null);
      if (currentToken) {
        await lockAdminAccessSession(currentToken);
      }
      setActiveModule('dashboard');
      if (reason === 'expired') {
        toast.info('Your Admin Access session expired. Please unlock again to continue.');
      } else if (reason === 'revoked') {
        toast.info('Admin Access was locked or revoked by the administrator.');
      } else {
        toast.success('Admin Access locked.');
      }
    },
    [adminSession?.sessionToken, setActiveModule]
  );

  // Automatic client-side expiry timer synced with server-issued expiresAt
  useEffect(() => {
    if (!adminSession) return;
    if (isSessionExpired(adminSession.expiresAt)) {
      void handleLockAdminAccess('expired');
      return;
    }
    const msLeft = Math.max(0, Date.parse(adminSession.expiresAt) - Date.now());
    const timer = window.setTimeout(() => {
      void handleLockAdminAccess('expired');
    }, msLeft + 250);

    // Periodically re-verify live DB session so remote revocations take effect quickly
    const interval = window.setInterval(() => {
      void checkAdminAccessSessionStatus(adminSession.sessionToken).then((status) => {
        if (!status.unlocked) {
          void handleLockAdminAccess('revoked');
        }
      });
    }, 60_000);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [adminSession, handleLockAdminAccess]);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Phase 3 state
  const [members, setMembers] = useState<Member[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentMemberships, setDepartmentMemberships] = useState<DepartmentMembership[]>([]);
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSession[]>([]);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [events, setEvents] = useState<ChurchEvent[]>([]);
  const [loadingPhase3, setLoadingPhase3] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  // Phase 4 state
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loadingPhase4, setLoadingPhase4] = useState(false);

  // Phase 5 state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(new Set());
  const [loadingPhase5, setLoadingPhase5] = useState(false);

  // Phase 6 network resilience
  const isOnline = useNetworkStatus();

  const [initializing, setInitializing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickCreateTrigger, setQuickCreateTrigger] = useState(0);
  const [highlightMemberId, setHighlightMemberId] = useState<string | null>(null);

  // Startup Firestore connectivity check
  useEffect(() => {
    void testConnection();
  }, []);

  // Global keyboard shortcut (Cmd/Ctrl+K) for Command Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadAuthenticatedProfile = useCallback(async (user: User) => {
    setProfileLoading(true);
    try {
      const userProfile = await ensureUserProfile(user);
      setProfile(userProfile);
      setAuthError(null);
    } catch (err) {
      console.error('Failed to load user profile:', err);
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isOfflineError =
        msg.includes('client is offline') ||
        msg.includes('could not reach cloud firestore') ||
        msg.includes('unavailable');
      setAuthError(
        isOfflineError
          ? 'Could not reach the Cloud Firestore database (connection timed out or offline). Please check your internet connection and reload the page.'
          : 'Unable to verify your user profile. Please confirm your email is verified and try again.'
      );
      setProfile(null);
    } finally {
      setProfileLoading(false);
      setAuthReady(true);
    }
  }, []);

  // Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthError(null);
      if (!user) {
        setIsEmailVerified(false);
        setProfile(null);
        setChurch(null);
        setAllBranches([]);
        setUsers([]);
        setAuditLogs([]);
        setMembers([]);
        setDepartments([]);
        setDepartmentMemberships([]);
        setAttendanceSessions([]);
        setVisitors([]);
        setFollowUps([]);
        setEvents([]);
        setTransactions([]);
        setPledges([]);
        setBudgets([]);
        setAnnouncements([]);
        setNotifications([]);
        setReadNotificationIds(new Set());
        setAuthReady(true);
        return;
      }

      if (!user.emailVerified) {
        setIsEmailVerified(false);
        setProfile(null);
        setProfileLoading(false);
        setAuthReady(true);
        return;
      }

      setIsEmailVerified(true);
      await loadAuthenticatedProfile(user);
    });
    return unsubscribe;
  }, [loadAuthenticatedProfile]);

  // Live listener on current user profile so admin approval/rejection/suspension updates immediately
  useEffect(() => {
    if (!authUser || !isEmailVerified) return;
    const unsubscribe = subscribeCurrentUserProfile(authUser.uid, (liveProfile) => {
      if (liveProfile) {
        setProfile(liveProfile);
      }
    });
    return unsubscribe;
  }, [authUser, isEmailVerified]);

  // Load church organization profile once active user is ready
  const loadChurch = useCallback(async () => {
    if (!profile || !isActiveAccount(profile)) return;
    try {
      const data = await fetchChurchProfile();
      setChurch(data);
    } catch {
      // Initial uninitialized state may legitimately return null or permission-denied before init
      setChurch(null);
    }
  }, [profile]);

  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    void loadChurch();
  }, [authReady, profile, loadChurch]);

  // Live subscription to authorized branches from Firestore
  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    const unsubscribe = subscribeBranches(
      profile,
      (branches) => {
        setAllBranches(branches);
      },
      (err) => {
        toast.error('Failed to load branches from database.');
        console.error(err);
      }
    );
    return unsubscribe;
  }, [authReady, profile]);

  const accessibleBranches = useMemo(
    () => getAccessibleBranches(profile, allBranches),
    [profile, allBranches]
  );

  const selectableHeaderBranches = useMemo(
    () => getSelectableHeaderBranches(profile, allBranches),
    [profile, allBranches]
  );

  // Keep selectedBranchId valid as branches or permissions change
  useEffect(() => {
    if (!profile) return;
    const hqView = canViewAllBranches(profile);
    if (selectedBranchId === ALL_BRANCHES_ID) {
      if (!hqView && selectableHeaderBranches.length > 0) {
        setSelectedBranchId(selectableHeaderBranches[0].branchId);
      }
      return;
    }
    const stillValid = selectableHeaderBranches.some(
      (b) => b.branchId === selectedBranchId
    );
    if (!stillValid) {
      if (hqView) setSelectedBranchId(ALL_BRANCHES_ID);
      else if (selectableHeaderBranches.length > 0) {
        setSelectedBranchId(selectableHeaderBranches[0].branchId);
      } else {
        setSelectedBranchId(ALL_BRANCHES_ID);
      }
    }
  }, [profile, selectableHeaderBranches, selectedBranchId]);

  const loadAuditLogs = useCallback(async () => {
    if (!profile || !isActiveAccount(profile)) return;
    setLoadingAudit(true);
    try {
      const logs = await fetchAuditLogs(profile, selectedBranchId);
      setAuditLogs(logs);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
      toast.error('Unable to load audit log records.');
    } finally {
      setLoadingAudit(false);
    }
  }, [profile, selectedBranchId]);

  const loadUsers = useCallback(async () => {
    if (!profile || !canManageUsers(profile)) return;
    setLoadingUsers(true);
    try {
      const list = await fetchUsers(profile);
      setUsers(list);
    } catch (err) {
      console.error('Failed to load users:', err);
      toast.error('Unable to load user accounts.');
    } finally {
      setLoadingUsers(false);
    }
  }, [profile]);

  const loadPhase3Data = useCallback(async () => {
    if (!profile || !isActiveAccount(profile)) return;
    setLoadingPhase3(true);
    try {
      const allowDepts = canViewDepartments(profile);
      const [m, d, dm, att, v, f, ev] = await Promise.all([
        fetchMembers(profile),
        allowDepts ? fetchDepartments(profile) : Promise.resolve([]),
        allowDepts ? fetchDepartmentMemberships(profile) : Promise.resolve([]),
        fetchAttendanceSessions(profile),
        fetchVisitors(profile),
        fetchFollowUps(profile),
        fetchEvents(profile),
      ]);
      setMembers(m);
      setDepartments(d);
      setDepartmentMemberships(dm);
      setAttendanceSessions(att);
      setVisitors(v);
      setFollowUps(f);
      setEvents(ev);
    } catch (err) {
      console.error('Failed to load church management records:', err);
      toast.error('Unable to load some church management records.');
    } finally {
      setLoadingPhase3(false);
    }
  }, [profile]);

  const loadPhase4Data = useCallback(async () => {
    if (!profile || !isActiveAccount(profile) || !canViewFinance(profile)) {
      setTransactions([]);
      setPledges([]);
      setBudgets([]);
      return;
    }
    setLoadingPhase4(true);
    try {
      const [txns, plgs, bdgs] = await Promise.all([
        fetchTransactions(profile),
        fetchPledges(profile),
        fetchBudgets(profile),
      ]);
      setTransactions(txns);
      setPledges(plgs);
      setBudgets(bdgs);
    } catch (err) {
      console.error('Failed to load finance records:', err);
      toast.error('Unable to load financial records.');
    } finally {
      setLoadingPhase4(false);
    }
  }, [profile]);

  const loadPhase5Data = useCallback(async () => {
    if (!profile || !isActiveAccount(profile)) return;
    setLoadingPhase5(true);
    try {
      const [anns, ntfs] = await Promise.all([
        fetchAnnouncements(profile),
        fetchNotifications(profile),
      ]);
      setAnnouncements(anns);
      setNotifications(ntfs);
    } catch (err) {
      console.error('Failed to load announcements/notifications:', err);
    } finally {
      setLoadingPhase5(false);
    }
  }, [profile]);

  const refreshPhase3AndAudit = useCallback(async () => {
    await Promise.all([loadPhase3Data(), loadAuditLogs()]);
    setRefreshSignal((v) => v + 1);
  }, [loadPhase3Data, loadAuditLogs]);

  const refreshPhase4AndAudit = useCallback(async () => {
    await Promise.all([loadPhase4Data(), loadAuditLogs()]);
  }, [loadPhase4Data, loadAuditLogs]);

  const refreshPhase5AndAudit = useCallback(async () => {
    await Promise.all([loadPhase5Data(), loadAuditLogs()]);
  }, [loadPhase5Data, loadAuditLogs]);

  // Restore per-user read notifications from localStorage
  useEffect(() => {
    if (!profile) return;
    try {
      const raw = localStorage.getItem(`glc_read_notifications_${profile.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setReadNotificationIds(new Set(parsed.filter((x) => typeof x === 'string')));
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, [profile]);

  const handleMarkNotificationsRead = useCallback(() => {
    if (!profile) return;
    const next = new Set(notifications.map((n) => n.id));
    setReadNotificationIds(next);
    try {
      localStorage.setItem(
        `glc_read_notifications_${profile.uid}`,
        JSON.stringify(Array.from(next))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [profile, notifications]);

  const handleOpenMemberProfile = useCallback((memberId: string) => {
    setHighlightMemberId(memberId);
    setActiveModule('members');
  }, [setActiveModule]);

  const handleOpenNotification = useCallback(
    (ntf: AppNotification) => {
      if (profile) {
        setReadNotificationIds((prev) => {
          const next = new Set(prev);
          next.add(ntf.id);
          try {
            localStorage.setItem(
              `glc_read_notifications_${profile.uid}`,
              JSON.stringify(Array.from(next))
            );
          } catch {
            // Ignore storage quota errors
          }
          return next;
        });
      }
      if (ntf.memberId) {
        setHighlightMemberId(ntf.memberId);
        setActiveModule('members');
        return;
      }
      setActiveModule(ntf.targetModule);
    },
    [profile, setActiveModule]
  );

  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    void loadAuditLogs();
  }, [authReady, profile, selectedBranchId, loadAuditLogs]);

  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    void loadPhase3Data();
  }, [authReady, profile, loadPhase3Data]);

  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    void loadPhase4Data();
  }, [authReady, profile, loadPhase4Data]);

  useEffect(() => {
    if (!authReady || !profile || !isActiveAccount(profile)) return;
    void loadPhase5Data();
  }, [authReady, profile, loadPhase5Data]);

  useEffect(() => {
    if (!authReady || !profile || !canManageUsers(profile)) return;
    void loadUsers();
  }, [authReady, profile, loadUsers]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      if (!message) return;
      console.error('Google Sign-In failed:', err);
      setAuthError(message);
    }
  };

  const handleEmailSignIn = async (rawEmail: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, normalizeAuthEmail(rawEmail), password);
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      console.error('Email Sign-In failed:', err);
      setAuthError(message || 'Sign-in could not be completed. Please try again.');
    }
  };

  const handleEmailSignUp = async (rawEmail: string, password: string, displayName: string) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        normalizeAuthEmail(rawEmail),
        password
      );
      const trimmedName = displayName.trim();
      if (trimmedName) {
        await updateProfile(cred.user, { displayName: trimmedName });
      }
      await sendEmailVerification(cred.user);
      toast.success('Account created! Please verify your email address to continue.');
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      console.error('Email Sign-Up failed:', err);
      setAuthError(message || 'Account creation could not be completed. Please try again.');
    }
  };

  const handlePasswordReset = async (rawEmail: string): Promise<boolean> => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, normalizeAuthEmail(rawEmail));
      return true;
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      console.error('Password reset failed:', err);
      setAuthError(message || 'Could not send reset link. Please try again.');
      return false;
    }
  };

  const handleRefreshVerification = async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    if (!current.emailVerified) {
      return false;
    }
    await current.getIdToken(true);
    setAuthUser(current);
    setIsEmailVerified(true);
    await loadAuthenticatedProfile(current);
    toast.success('Email verified successfully!');
    return true;
  };

  const handleResendVerification = async () => {
    const current = auth.currentUser;
    if (!current) return;
    await sendEmailVerification(current);
  };

  const handleSignOut = async () => {
    if (adminSession?.sessionToken) {
      await lockAdminAccessSession(adminSession.sessionToken);
    }
    setAdminSession(null);
    await signOut(auth);
    setActiveModule('dashboard');
    setSelectedBranchId(ALL_BRANCHES_ID);
    toast.success('Signed out securely.');
  };

  const handleInitializeOrg = async () => {
    if (!profile) return;
    setInitializing(true);
    try {
      const { createdCount } = await initializeOrganization(profile);
      await Promise.all([loadChurch(), loadAuditLogs()]);
      if (createdCount === 0) {
        triggerHaptic('light');
        toast.info('GraceLove Chapel, Duase Branch, and KNUST Branch are already initialized.');
      } else {
        triggerHaptic('success');
        toast.success('GraceLove Chapel initialized with Duase Branch and KNUST Branch.');
      }
    } catch (err) {
      triggerHaptic('error');
      console.error(err);
      toast.error('Could not initialize organization. Ensure you are signed in as Super Administrator.');
    } finally {
      setInitializing(false);
    }
  };

  const handleCreateBranch = async (values: BranchFormValues) => {
    if (!profile) return;
    try {
      const created = await createBranch(
        profile,
        values,
        allBranches.map((b) => b.branchId)
      );
      if (canViewAllBranches(profile) && selectedBranchId !== ALL_BRANCHES_ID) {
        setSelectedBranchId(ALL_BRANCHES_ID);
      }
      await loadAuditLogs();
      triggerHaptic('success');
      toast.success(`Added ${created.name} (${created.code}).`);
    } catch (err) {
      triggerHaptic('error');
      throw err;
    }
  };

  const handleUpdateBranch = async (branch: Branch, values: BranchFormValues) => {
    if (!profile) return;
    try {
      await updateBranch(profile, branch, values, isHQAdmin(profile));
      await loadAuditLogs();
      triggerHaptic('success');
      toast.success(`Updated ${branch.name}.`);
    } catch (err) {
      triggerHaptic('error');
      throw err;
    }
  };

  const handleChangeBranchStatus = async (branch: Branch, nextStatus: BranchStatus) => {
    if (!profile) return;
    try {
      await setBranchStatus(profile, branch, nextStatus);
      await loadAuditLogs();
      triggerHaptic('medium');
      toast.success(`${branch.name} marked as ${nextStatus}.`);
    } catch (err) {
      triggerHaptic('error');
      throw err;
    }
  };

  const handleDeleteBranch = async (branch: Branch) => {
    if (!profile) return;
    try {
      await deleteCustomBranch(profile, branch);
      if (selectedBranchId === branch.branchId) {
        setSelectedBranchId(ALL_BRANCHES_ID);
      }
      await Promise.all([loadAuditLogs(), refreshPhase3AndAudit()]);
      triggerHaptic('success');
      toast.success(`Deleted ${branch.name} and all linked records.`);
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Failed to delete branch.');
      throw err;
    }
  };

  const handleSaveChurch = async (values: ChurchFormValues) => {
    if (!profile) return;
    try {
      await updateChurchProfile(profile, values);
      await Promise.all([loadChurch(), loadAuditLogs()]);
      triggerHaptic('success');
      toast.success('Organization profile updated.');
    } catch (err) {
      triggerHaptic('error');
      console.error(err);
      toast.error('Failed to update organization profile.');
    }
  };

  const handleSaveUserAccess = async (
    targetUser: UserProfile,
    updates: {
      role: UserRole;
      accountStatus: AccountStatus;
      branchIds: string[];
      departmentIds?: string[];
      reason?: string;
      branchNames?: string[];
    } & Record<PermissionKey, boolean>
  ) => {
    if (!profile) return;
    try {
      await updateUserAccess(profile, targetUser, updates);
      await Promise.all([loadUsers(), loadAuditLogs()]);
      if (targetUser.uid === profile.uid && auth.currentUser) {
        const refreshed = await ensureUserProfile(auth.currentUser);
        setProfile(refreshed);
      }
      triggerHaptic('success');
      toast.success(`Updated access for ${targetUser.displayName}.`);
    } catch (err) {
      triggerHaptic('error');
      throw err;
    }
  };

  const handleCheckApprovalStatus = async () => {
    if (!auth.currentUser) return;
    try {
      const refreshed = await ensureUserProfile(auth.currentUser);
      setProfile(refreshed);
      if (isActiveAccount(refreshed)) {
        toast.success('Your account has been approved! Loading workspace…');
      } else if (refreshed.accountStatus === 'rejected') {
        toast.error('Your access request has not been approved.');
      } else if (refreshed.accountStatus === 'suspended') {
        toast.error('Your account access is currently suspended.');
      } else {
        toast.info('Your account is still awaiting administrator approval.');
      }
    } catch {
      toast.error('Could not refresh account status right now. Please try again.');
    }
  };

  // Parse optional public RSVP, Preferences, or QR self-registration routes
  const publicRoute = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        rsvp: null as string | null,
        prefs: null as string | null,
        qrMode: null as 'batch' | 'single' | null,
        qrKey: '',
        legalPage: null as 'privacy' | 'terms' | null,
      };
    }
    const sp = new URLSearchParams(window.location.search);
    const pathname = window.location.pathname;
    const batchMatch = pathname.match(/^\/register\/batch(?:\/([^/?#]*))?\/?$/i);
    if (batchMatch) {
      return {
        rsvp: null,
        prefs: null,
        qrMode: 'batch' as const,
        qrKey: batchMatch[1] ? decodeURIComponent(batchMatch[1]) : '',
        legalPage: null as 'privacy' | 'terms' | null,
      };
    }
    if (/^\/register\/single\/?$/i.test(pathname)) {
      return {
        rsvp: null,
        prefs: null,
        qrMode: 'single' as const,
        qrKey: (sp.get('branch') || '').trim(),
        legalPage: null as 'privacy' | 'terms' | null,
      };
    }
    if (/^\/privacy\/?$/i.test(pathname)) {
      return {
        rsvp: null,
        prefs: null,
        qrMode: null,
        qrKey: '',
        legalPage: 'privacy' as const,
      };
    }
    if (/^\/terms\/?$/i.test(pathname)) {
      return {
        rsvp: null,
        prefs: null,
        qrMode: null,
        qrKey: '',
        legalPage: 'terms' as const,
      };
    }
    return {
      rsvp: sp.get('rsvp'),
      prefs: sp.get('prefs'),
      qrMode: null,
      qrKey: '',
      legalPage: null as 'privacy' | 'terms' | null,
    };
  }, []);
  const [dismissedPortal, setDismissedPortal] = useState(false);

  const branchScopedList = useMemo(
    () =>
      selectedBranchId === ALL_BRANCHES_ID
        ? accessibleBranches
        : accessibleBranches.filter((b) => b.branchId === selectedBranchId),
    [selectedBranchId, accessibleBranches]
  );

  const isAllScope = selectedBranchId === ALL_BRANCHES_ID;
  const scopedMembers = useMemo(
    () => members.filter((m) => isAllScope || m.branchId === selectedBranchId),
    [members, isAllScope, selectedBranchId]
  );
  const scopedVisitors = useMemo(
    () => visitors.filter((v) => isAllScope || v.branchId === selectedBranchId),
    [visitors, isAllScope, selectedBranchId]
  );
  const scopedAttendance = useMemo(
    () => attendanceSessions.filter((s) => isAllScope || s.branchId === selectedBranchId),
    [attendanceSessions, isAllScope, selectedBranchId]
  );
  const scopedAllEvents = useMemo(
    () => events.filter((e) => isAllScope || e.branchId === 'all' || e.branchId === selectedBranchId),
    [events, isAllScope, selectedBranchId]
  );
  const scopedEvents = useMemo(
    () => scopedAllEvents.filter((e) => e.status === 'upcoming'),
    [scopedAllEvents]
  );
  const scopedTransactions = useMemo(
    () => transactions.filter((t) => isAllScope || t.branchId === selectedBranchId),
    [transactions, isAllScope, selectedBranchId]
  );
  const scopedNotifications = useMemo(
    () => notifications.filter((n) => isAllScope || n.branchId === 'all' || n.branchId === selectedBranchId),
    [notifications, isAllScope, selectedBranchId]
  );
  const canFinance = canViewFinance(profile);
  const financeSummary = useMemo(
    () => (canFinance ? computeFinanceSummary(scopedTransactions) : null),
    [canFinance, scopedTransactions]
  );
  const attendanceSummary = useMemo(
    () => computeAttendanceSummary(scopedAttendance),
    [scopedAttendance]
  );

  // Public legal pages (/privacy and /terms — required for Google OAuth branding verification)
  if (publicRoute.legalPage) {
    return <LegalPage type={publicRoute.legalPage} />;
  }

  // Public self-registration QR route (100% unauthenticated — even missing/invalid tokens stay on Error Screen)
  if (publicRoute.qrMode) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <PublicQrRegistrationPage
          mode={publicRoute.qrMode}
          tokenOrBranchCode={publicRoute.qrKey}
        />
      </Suspense>
    );
  }

  // Loading state
  if (!authReady || profileLoading) {
    return <LoadingScreen />;
  }

  // Verified RSVP or Email Preferences portal route (?rsvp=... or ?prefs=...)
  if (!dismissedPortal && (publicRoute.rsvp || publicRoute.prefs)) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <EventPublicPortal
          rsvpToken={publicRoute.rsvp}
          prefsToken={publicRoute.prefs}
          authEmail={authUser?.email || null}
          authUid={authUser?.uid || null}
          profile={profile}
          onRequestGoogleSignIn={handleGoogleSignIn}
          onReturnHome={() => {
            setDismissedPortal(true);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
        />
      </Suspense>
    );
  }

  // Signed in via Email/Password but email not verified yet
  if (authUser && !isEmailVerified) {
    return (
      <VerifyEmailScreen
        email={authUser.email || ''}
        onRefreshVerification={handleRefreshVerification}
        onResendVerification={handleResendVerification}
        onSignOut={handleSignOut}
      />
    );
  }

  // Unauthenticated -> Official Sign-In Website Screen
  if (!authUser || !profile) {
    return (
      <LoginScreen
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onPasswordReset={handlePasswordReset}
        onClearError={() => setAuthError(null)}
        errorMessage={authError}
      />
    );
  }

  // Pending, Rejected, or Suspended user gate (strictly enforced across all routes)
  if (!isActiveAccount(profile)) {
    return (
      <PendingAccessScreen
        profile={profile}
        onSignOut={handleSignOut}
        onCheckStatus={handleCheckApprovalStatus}
      />
    );
  }

  const handleDashboardNavigate = (mod: ModuleId) => {
    if (mod === 'settings' && isHQAdmin(profile)) {
      openAdminAccessSettings();
      return;
    }
    setActiveModule(mod);
  };

  const renderActiveView = () => {
    switch (activeModule) {
      case 'dashboard':
        return (
          <DashboardView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            auditLogs={auditLogs}
            userCount={canManageUsers(profile) ? users.length : null}
            memberCount={scopedMembers.length}
            visitorCount={scopedVisitors.length}
            attendanceAvg={attendanceSummary.averageAttendance}
            upcomingEventsCount={scopedEvents.length}
            netBalanceGHS={financeSummary ? financeSummary.netBalance : null}
            pendingApprovals={financeSummary ? financeSummary.pendingCount : 0}
            members={scopedMembers}
            visitors={scopedVisitors}
            attendanceSessions={scopedAttendance}
            events={scopedAllEvents}
            transactions={canFinance ? scopedTransactions : []}
            notifications={scopedNotifications}
            memberships={departmentMemberships}
            loadingAudit={loadingAudit}
            initializing={initializing}
            adminSession={adminSession}
            onLockAdminAccess={() => handleLockAdminAccess('manual')}
            onInitializeOrg={handleInitializeOrg}
            onNavigate={handleDashboardNavigate}
            onOpenMemberProfile={handleOpenMemberProfile}
          />
        );
      case 'birthdays':
        return (
          <BirthdaysView
            profile={profile}
            branches={accessibleBranches}
            departments={departments}
            memberships={departmentMemberships}
            members={members}
            users={users}
            selectedBranchId={selectedBranchId}
            onOpenMemberProfile={handleOpenMemberProfile}
            onNotificationsGenerated={loadPhase5Data}
          />
        );
      case 'members':
        return (
          <MembersView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            allBranches={allBranches}
            selectedBranchId={selectedBranchId}
            members={members}
            loading={loadingPhase3}
            onRefresh={refreshPhase3AndAudit}
            initialMemberId={highlightMemberId}
            onClearInitialMemberId={() => setHighlightMemberId(null)}
            onOpenRegistrationCenter={(tab) => {
              setQrCenterTab(tab);
              setActiveModule('qr-registration');
            }}
          />
        );
      case 'qr-registration':
      case 'members-new':
        return (
          <QrRegistrationCenter
            church={church}
            profile={profile}
            branches={accessibleBranches}
            departments={departments}
            selectedBranchId={selectedBranchId}
            members={members}
            initialTab={activeModule === 'members-new' ? 'manual' : qrCenterTab}
            onMemberCreated={refreshPhase3AndAudit}
            onNavigateMembers={() => setActiveModule('members')}
          />
        );
      case 'departments':
        return (
          <DepartmentsView
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            departments={departments}
            memberships={departmentMemberships}
            members={members}
            loading={loadingPhase3}
            onRefresh={refreshPhase3AndAudit}
            onOpenScheduler={() => setActiveModule('email-scheduler')}
            onNavigatePipeline={() => setActiveModule('spiritual-pipeline')}
          />
        );
      case 'email-scheduler':
        return (
          <DepartmentEmailSchedulerView
            profile={profile}
            branches={accessibleBranches}
            departments={departments}
            memberships={departmentMemberships}
            members={members}
            selectedBranchId={selectedBranchId}
          />
        );
      case 'spiritual-pipeline':
        return (
          <SpiritualPipelineView
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            members={members}
            onRefresh={refreshPhase3AndAudit}
            refreshSignal={refreshSignal}
          />
        );
      case 'attendance':
        return (
          <AttendanceView
            profile={profile}
            branches={accessibleBranches}
            departments={departments}
            members={members}
            selectedBranchId={selectedBranchId}
            sessions={attendanceSessions}
            loading={loadingPhase3}
            onRefresh={refreshPhase3AndAudit}
          />
        );
      case 'visitors':
        return (
          <VisitorsView
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            visitors={visitors}
            followUps={followUps}
            members={members}
            loading={loadingPhase3}
            onRefresh={refreshPhase3AndAudit}
          />
        );
      case 'events':
        return (
          <EventsView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            departments={departments}
            departmentMemberships={departmentMemberships}
            members={members}
            selectedBranchId={selectedBranchId}
            events={events}
            loading={loadingPhase3}
            onRefresh={refreshPhase3AndAudit}
          />
        );
      case 'finance':
      case 'finance-income':
      case 'finance-expenditure':
      case 'finance-tithes':
      case 'finance-pledges':
      case 'finance-reports':
        return (
          <FinanceWorkspaceView
            mode={activeModule}
            onSelectMode={setActiveModule}
            church={church}
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            transactions={transactions}
            pledges={pledges}
            budgets={budgets}
            loading={loadingPhase4}
            onRefresh={refreshPhase4AndAudit}
          />
        );
      case 'branches':
        return (
          <BranchesView
            church={church}
            profile={profile}
            branches={branchScopedList}
            allBranchesForValidation={allBranches}
            initialized={Boolean(church?.initialized)}
            onInitializeOrg={handleInitializeOrg}
            onCreateBranch={handleCreateBranch}
            onUpdateBranch={handleUpdateBranch}
            onChangeStatus={handleChangeBranchStatus}
            onDeleteBranch={handleDeleteBranch}
            isFilteredByHeader={
              canViewAllBranches(profile) && selectedBranchId !== ALL_BRANCHES_ID
            }
            onShowAllBranches={() => setSelectedBranchId(ALL_BRANCHES_ID)}
            externalCreateTrigger={quickCreateTrigger}
          />
        );
      case 'users':
        return (
          <UsersAccessView
            profile={profile}
            users={users}
            branches={allBranches}
            departments={departments}
            loading={loadingUsers}
            onRefresh={loadUsers}
            onSaveUserAccess={handleSaveUserAccess}
          />
        );
      case 'audit':
        return (
          <AuditLogView
            logs={auditLogs}
            branches={allBranches}
            loading={loadingAudit}
            onRefresh={loadAuditLogs}
          />
        );
      case 'announcements':
        return (
          <AnnouncementsView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            allBranches={allBranches}
            departments={departments}
            selectedBranchId={selectedBranchId}
            announcements={announcements}
            members={members}
            memberships={departmentMemberships}
            users={users}
            loading={loadingPhase5}
            onRefresh={refreshPhase5AndAudit}
            onRefreshAll={refreshPhase3AndAudit}
          />
        );
      case 'reports':
        return (
          <ReportsView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            members={members}
            departments={departments}
            memberships={departmentMemberships}
            attendanceSessions={attendanceSessions}
            visitors={visitors}
            events={events}
            transactions={transactions}
            pledges={pledges}
            onExportLogged={loadAuditLogs}
          />
        );
      case 'admin-access':
        return (
          <AdminAccessPage
            church={church}
            profile={profile}
            session={adminSession}
            onUnlocked={(next) => setAdminSession(next)}
            onLock={handleLockAdminAccess}
            onReturnDashboard={() => setActiveModule('dashboard')}
            onOpenSettings={isHQAdmin(profile) ? openAdminAccessSettings : undefined}
          />
        );
      case 'settings':
        return (
          <SettingsView
            church={church}
            profile={profile}
            branchCount={accessibleBranches.length}
            auditCount={auditLogs.length}
            initialTab={settingsTab}
            onSaveChurch={handleSaveChurch}
            onProfileUpdated={(patch) =>
              setProfile((prev) => (prev ? { ...prev, ...patch } : prev))
            }
            onAdminSessionsRevoked={() => setAdminSession(null)}
          />
        );
      default:
        return (
          <DashboardView
            church={church}
            profile={profile}
            branches={accessibleBranches}
            selectedBranchId={selectedBranchId}
            auditLogs={auditLogs}
            userCount={canManageUsers(profile) ? users.length : null}
            memberCount={scopedMembers.length}
            visitorCount={scopedVisitors.length}
            attendanceAvg={attendanceSummary.averageAttendance}
            upcomingEventsCount={scopedEvents.length}
            netBalanceGHS={financeSummary ? financeSummary.netBalance : null}
            pendingApprovals={financeSummary ? financeSummary.pendingCount : 0}
            members={scopedMembers}
            visitors={scopedVisitors}
            attendanceSessions={scopedAttendance}
            events={scopedAllEvents}
            transactions={canFinance ? scopedTransactions : []}
            notifications={scopedNotifications}
            memberships={departmentMemberships}
            loadingAudit={loadingAudit}
            initializing={initializing}
            adminSession={adminSession}
            onLockAdminAccess={() => handleLockAdminAccess('manual')}
            onInitializeOrg={handleInitializeOrg}
            onNavigate={handleDashboardNavigate}
            onOpenMemberProfile={handleOpenMemberProfile}
          />
        );
    }
  };

  const handleQuickAction = (action: 'add-branch' | 'manage-users' | 'view-audit' | 'settings') => {
    if (action === 'add-branch') {
      setActiveModule('branches');
      setQuickCreateTrigger((n) => n + 1);
    } else if (action === 'manage-users') {
      setActiveModule('users');
    } else if (action === 'view-audit') {
      setActiveModule('audit');
    } else {
      setActiveModule('settings');
    }
  };

  return (
    <>
      <AppShell
        church={church}
        profile={profile}
        selectableBranches={selectableHeaderBranches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={setSelectedBranchId}
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        onOpenSearch={() => setSearchOpen(true)}
        auditLogs={auditLogs}
        notifications={notifications}
        readNotificationIds={readNotificationIds}
        onMarkNotificationsRead={handleMarkNotificationsRead}
        onOpenNotification={handleOpenNotification}
        isOnline={isOnline}
        adminSession={adminSession}
        onLockAdminAccess={() => handleLockAdminAccess('manual')}
        onQuickAction={handleQuickAction}
        onSignOut={handleSignOut}
      >
        <PageTransition transitionKey={`${activeModule}:${selectedBranchId}`}>
          <Suspense fallback={<ModuleLoadingFallback />}>
            {renderActiveView()}
          </Suspense>
        </PageTransition>
      </AppShell>

      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            branches={accessibleBranches}
            auditLogs={auditLogs}
            onNavigateModule={(mod) => {
              triggerHaptic('light');
              setActiveModule(mod);
            }}
            onSelectBranchAndView={(branchId) => {
              triggerHaptic('medium');
              setSelectedBranchId(branchId);
              setActiveModule('branches');
            }}
          />
        </Suspense>
      )}
    </>
  );
}

function ConfiguredMotionRoot() {
  const { effectiveReducedMotion, isDark } = useInteractionPreferences();
  const activeAuthProvider = getConfiguredAuthProvider();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
  const publicLegalType: 'privacy' | 'terms' | null = /^\/privacy\/?$/i.test(pathname)
    ? 'privacy'
    : /^\/terms\/?$/i.test(pathname)
    ? 'terms'
    : null;

  return (
    <MotionConfig reducedMotion={effectiveReducedMotion ? 'always' : 'never'}>
      <ErrorBoundary>
        {publicLegalType ? (
          <LegalPage type={publicLegalType} />
        ) : activeAuthProvider === 'supabase' ? (
          <SupabaseAuthProvider>
            <SupabasePortalGate />
          </SupabaseAuthProvider>
        ) : (
          <GraceLovePortal />
        )}
      </ErrorBoundary>
      <Toaster
        position="bottom-right"
        theme={isDark ? 'dark' : 'light'}
        toastOptions={{
          style: isDark
            ? {
                fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
                border: '1px solid rgba(254, 191, 41, 0.28)',
                color: '#EFF6F1',
                background: 'rgba(16, 28, 21, 0.92)',
                backdropFilter: 'blur(18px) saturate(160%)',
                boxShadow: '0 14px 34px -8px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255,255,255,0.08)',
              }
            : {
                fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
                border: '1px solid rgba(255, 255, 255, 0.85)',
                color: '#172B18',
                background: 'rgba(255, 255, 255, 0.86)',
                backdropFilter: 'blur(18px) saturate(160%)',
                boxShadow: '0 12px 32px -8px rgba(23, 43, 24, 0.16), inset 0 1px 0 rgba(255,255,255,0.9)',
              },
        }}
      />
    </MotionConfig>
  );
}

export default function App() {
  return (
    <InteractionPreferencesProvider>
      <ConfiguredMotionRoot />
    </InteractionPreferencesProvider>
  );
}
