import { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from './lib/constants';
import { auth, googleProvider, testConnection } from './lib/firebase';
import { triggerHaptic } from './lib/haptics';
import {
  InteractionPreferencesProvider,
  useInteractionPreferences,
} from './contexts/InteractionPreferencesContext';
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
import { AnnouncementsView } from './components/announcements/AnnouncementsView';
import { AttendanceView } from './components/attendance/AttendanceView';
import { AuditLogView } from './components/audit/AuditLogView';
import { LoginScreen } from './components/auth/LoginScreen';
import { PendingAccessScreen } from './components/auth/PendingAccessScreen';
import { BirthdaysView } from './components/birthdays/BirthdaysView';
import { BranchesView } from './components/branches/BranchesView';
import { DashboardView } from './components/dashboard/DashboardView';
import { DepartmentEmailSchedulerView } from './components/departments/DepartmentEmailSchedulerView';
import { DepartmentsView } from './components/departments/DepartmentsView';
import { EventPublicPortal } from './components/events/EventPublicPortal';
import { EventsView } from './components/events/EventsView';
import { FinanceWorkspaceView } from './components/finance/FinanceWorkspaceView';
import { AppShell } from './components/layout/AppShell';
import { MembersView } from './components/members/MembersView';
import { PublicQrRegistrationPage } from './components/members/PublicQrRegistrationPage';
import { QrRegistrationCenter } from './components/members/QrRegistrationCenter';
import { ReportsView } from './components/reports/ReportsView';
import { SettingsView } from './components/settings/SettingsView';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { GlobalSearchModal } from './components/ui/GlobalSearchModal';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { PageTransition } from './components/ui/MotionPrimitives';
import { UsersAccessView } from './components/users/UsersAccessView';
import { VisitorsView } from './components/visitors/VisitorsView';

function GraceLovePortal() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [church, setChurch] = useState<Church | null>(null);
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(ALL_BRANCHES_ID);
  const [activeModule, setActiveModule] = useState<ModuleId>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/members/new') {
      return 'members-new';
    }
    return 'dashboard';
  });
  const [qrCenterTab, setQrCenterTab] = useState<'batch' | 'single' | 'manual'>('batch');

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

  // Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthError(null);
      if (!user) {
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

      setProfileLoading(true);
      try {
        const userProfile = await ensureUserProfile(user);
        setProfile(userProfile);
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
    });
    return unsubscribe;
  }, []);

  // Live listener on current user profile so admin approval/rejection/suspension updates immediately
  useEffect(() => {
    if (!authUser) return;
    const unsubscribe = subscribeCurrentUserProfile(authUser.uid, (liveProfile) => {
      if (liveProfile) {
        setProfile(liveProfile);
      }
    });
    return unsubscribe;
  }, [authUser]);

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
  }, []);

  const handleOpenNotification = useCallback(
    (ntf: AppNotification) => {
      if (profile) {
        const next = new Set(readNotificationIds);
        next.add(ntf.id);
        setReadNotificationIds(next);
        try {
          localStorage.setItem(
            `glc_read_notifications_${profile.uid}`,
            JSON.stringify(Array.from(next))
          );
        } catch {
          // Ignore storage quota errors
        }
      }
      if (ntf.memberId) {
        setHighlightMemberId(ntf.memberId);
        setActiveModule('members');
        return;
      }
      setActiveModule(ntf.targetModule);
    },
    [profile, readNotificationIds]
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
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') return;
      console.error('Google Sign-In failed:', err);
      setAuthError('Sign-in could not be completed. Please allow popups and try again.');
    }
  };

  const handleSignOut = async () => {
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
      };
    }
    if (/^\/register\/single\/?$/i.test(pathname)) {
      return {
        rsvp: null,
        prefs: null,
        qrMode: 'single' as const,
        qrKey: (sp.get('branch') || '').trim(),
      };
    }
    return {
      rsvp: sp.get('rsvp'),
      prefs: sp.get('prefs'),
      qrMode: null,
      qrKey: '',
    };
  }, []);
  const [dismissedPortal, setDismissedPortal] = useState(false);

  // Public self-registration QR route (100% unauthenticated — even missing/invalid tokens stay on Error Screen)
  if (publicRoute.qrMode) {
    return (
      <PublicQrRegistrationPage
        mode={publicRoute.qrMode}
        tokenOrBranchCode={publicRoute.qrKey}
      />
    );
  }

  // Loading state
  if (!authReady || profileLoading) {
    return <LoadingScreen />;
  }

  // Verified RSVP or Email Preferences portal route (?rsvp=... or ?prefs=...)
  if (!dismissedPortal && (publicRoute.rsvp || publicRoute.prefs)) {
    return (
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
    );
  }

  // Unauthenticated -> Official Sign-In Website Screen
  if (!authUser || !profile) {
    return (
      <LoginScreen
        onGoogleSignIn={handleGoogleSignIn}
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

  const branchScopedList =
    selectedBranchId === ALL_BRANCHES_ID
      ? accessibleBranches
      : accessibleBranches.filter((b) => b.branchId === selectedBranchId);

  const isAllScope = selectedBranchId === ALL_BRANCHES_ID;
  const scopedMembers = members.filter((m) => isAllScope || m.branchId === selectedBranchId);
  const scopedVisitors = visitors.filter((v) => isAllScope || v.branchId === selectedBranchId);
  const scopedAttendance = attendanceSessions.filter((s) => isAllScope || s.branchId === selectedBranchId);
  const scopedEvents = events.filter(
    (e) => e.status === 'upcoming' && (isAllScope || e.branchId === 'all' || e.branchId === selectedBranchId)
  );
  const scopedTransactions = transactions.filter((t) => isAllScope || t.branchId === selectedBranchId);
  const scopedNotifications = notifications.filter(
    (n) => isAllScope || n.branchId === 'all' || n.branchId === selectedBranchId
  );
  const financeSummary = canViewFinance(profile) ? computeFinanceSummary(scopedTransactions) : null;
  const attendanceSummary = computeAttendanceSummary(scopedAttendance);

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
            events={events.filter((e) => isAllScope || e.branchId === 'all' || e.branchId === selectedBranchId)}
            transactions={canViewFinance(profile) ? scopedTransactions : []}
            notifications={scopedNotifications}
            memberships={departmentMemberships}
            loadingAudit={loadingAudit}
            initializing={initializing}
            onInitializeOrg={handleInitializeOrg}
            onNavigate={setActiveModule}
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
      case 'settings':
        return (
          <SettingsView
            church={church}
            profile={profile}
            branchCount={accessibleBranches.length}
            auditCount={auditLogs.length}
            onSaveChurch={handleSaveChurch}
            onProfileUpdated={(patch) =>
              setProfile((prev) => (prev ? { ...prev, ...patch } : prev))
            }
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
            events={events.filter((e) => isAllScope || e.branchId === 'all' || e.branchId === selectedBranchId)}
            transactions={canViewFinance(profile) ? scopedTransactions : []}
            notifications={scopedNotifications}
            memberships={departmentMemberships}
            loadingAudit={loadingAudit}
            initializing={initializing}
            onInitializeOrg={handleInitializeOrg}
            onNavigate={setActiveModule}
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
        onQuickAction={handleQuickAction}
        onSignOut={handleSignOut}
      >
        <PageTransition transitionKey={`${activeModule}:${selectedBranchId}`}>
          {renderActiveView()}
        </PageTransition>
      </AppShell>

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
    </>
  );
}

function ConfiguredMotionRoot() {
  const { effectiveReducedMotion } = useInteractionPreferences();
  return (
    <MotionConfig reducedMotion={effectiveReducedMotion ? 'always' : 'never'}>
      <ErrorBoundary>
        <GraceLovePortal />
      </ErrorBoundary>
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
