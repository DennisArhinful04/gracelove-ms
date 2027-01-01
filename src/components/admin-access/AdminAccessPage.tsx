import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  Shield,
  ShieldCheck,
  Unlock,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatRemainingTime,
  isSessionExpired,
} from '../../lib/adminAccessUtils';
import { ROLE_MAP } from '../../lib/constants';
import { canBypassAdminAccessPassword } from '../../lib/rbac';
import {
  fetchAdminAccessConfig,
  fetchAdminAccessPanelData,
  verifyAdminAccessCredentials,
} from '../../services/adminAccessService';
import type {
  AdminAccessPanelData,
  AdminAccessSessionState,
  Church,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { SoftStatusLabel } from '../ui/SaasPrimitives';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';

interface AdminAccessPageProps {
  church: Church | null;
  profile: UserProfile;
  session: AdminAccessSessionState | null;
  onUnlocked: (session: AdminAccessSessionState) => void;
  onLock: (reason?: 'manual' | 'expired' | 'revoked') => Promise<void>;
  onReturnDashboard: () => void;
  onOpenSettings?: () => void;
}

export function AdminAccessPage({
  church,
  profile,
  session,
  onUnlocked,
  onLock,
  onReturnDashboard,
  onOpenSettings,
}: AdminAccessPageProps) {
  const [emailInput, setEmailInput] = useState(profile.email || '');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [availabilityLoading, setAvailabilityLoading] = useState(true);
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [hasPasswordConfigured, setHasPasswordConfigured] = useState(true);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [isEligibleRole, setIsEligibleRole] = useState(true);

  const [panelData, setPanelData] = useState<AdminAccessPanelData | null>(null);
  const [panelLoading, setPanelLoading] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const roleLabel = ROLE_MAP[profile.role]?.label || profile.role;
  const isSuperAdmin = profile.role === 'super_admin';
  const bypassesPassword = canBypassAdminAccessPassword(profile);

  // Keep email synchronized with signed-in account
  useEffect(() => {
    if (profile.email) {
      setEmailInput(profile.email);
    }
  }, [profile.email]);

  // Check feature availability (non-sensitive metadata only)
  useEffect(() => {
    let active = true;
    setAvailabilityLoading(true);
    fetchAdminAccessConfig()
      .then((cfg) => {
        if (!active) return;
        setFeatureEnabled(cfg.enabled);
        setHasPasswordConfigured(cfg.hasPassword);
        setDurationMinutes(cfg.sessionDurationMinutes || 30);
        setIsEligibleRole(cfg.bypassRequired ? false : cfg.isEligible);
      })
      .catch(() => {
        if (!active) return;
        setFeatureEnabled(true);
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session?.sessionToken]);

  // Live countdown ticker while unlocked
  useEffect(() => {
    if (!session) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [session]);

  const loadPanel = useCallback(async () => {
    if (!session?.sessionToken) return;
    setPanelLoading(true);
    setPanelError(null);
    try {
      const res = await fetchAdminAccessPanelData(session.sessionToken);
      setPanelData(res.data);
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 401 || status === 403) {
        await onLock('revoked');
        return;
      }
      setPanelError(err instanceof Error ? err.message : 'Unable to load administrative panel.');
    } finally {
      setPanelLoading(false);
    }
  }, [session?.sessionToken, onLock]);

  useEffect(() => {
    if (session?.sessionToken) {
      void loadPanel();
    } else {
      setPanelData(null);
      setPanelError(null);
    }
  }, [session?.sessionToken, loadPanel]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!emailInput.trim() || !passwordInput.trim()) {
      setErrorMessage('Please enter both your registered email address and the Admin Access Password.');
      return;
    }

    setSubmitting(true);
    try {
      const nextSession = await verifyAdminAccessCredentials({
        email: emailInput.trim(),
        password: passwordInput,
      });
      setPasswordInput('');
      setShowPassword(false);
      onUnlocked(nextSession);
      toast.success(`Admin Access unlocked for ${nextSession.durationMinutes} minutes.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Incorrect credentials. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Direct-access roles (Super Administrator & Head Pastor) never need the password gate
  if (bypassesPassword) {
    return (
      <div className="max-w-xl mx-auto py-4 sm:py-8 space-y-5">
        <button
          type="button"
          onClick={onReturnDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Return to {roleLabel} Dashboard
        </button>

        <section className="bg-white dark:bg-[#101C15] border border-[#06602B]/25 dark:border-[#20372A] rounded-2xl shadow-[0_6px_24px_rgba(23,43,24,0.06)] dark:shadow-none overflow-hidden">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#06602B] via-[#06602B] to-[#FEBF29]" />
          <div className="p-6 sm:p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#DCE6DE] dark:border-[#264232] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#172B18] dark:text-[#EFF6F1]">
                Direct Dashboard Access Active
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto leading-relaxed">
                Your account is signed in as <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">{roleLabel}</span>. You do not need the Admin Access Password to reach your dashboard or church-wide oversight views.
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="primary" size="md" onClick={onReturnDashboard}>
                Go to {roleLabel} Dashboard
              </Button>
              {isSuperAdmin && onOpenSettings && (
                <Button type="button" variant="outline" size="md" onClick={onOpenSettings}>
                  <KeyRound className="h-4 w-4" />
                  Manage Admin Access Settings
                </Button>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Locked Gate Screen (/admin-access)
  if (!session || isSessionExpired(session.expiresAt, nowMs)) {
    return (
      <div className="max-w-xl mx-auto py-4 sm:py-8 space-y-5">
        <button
          type="button"
          onClick={onReturnDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dashboard
        </button>

        <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_6px_24px_rgba(23,43,24,0.06)] dark:shadow-none overflow-hidden">
          {/* Branded Top Accent Bar */}
          <div className="h-1.5 w-full bg-gradient-to-r from-[#06602B] via-[#06602B] to-[#FEBF29]" />

          <div className="p-6 sm:p-8 space-y-6">
            <div className="text-center space-y-3">
              <div className="flex justify-center">
                <div className="dark:bg-white/95 dark:px-3 dark:py-1.5 dark:rounded-xl">
                  <BrandLogo src={church?.logoUrl} size="md" />
                </div>
              </div>

              <div className="mx-auto h-12 w-12 rounded-2xl bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#DCE6DE] dark:border-[#264232] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
                <KeyRound className="h-6 w-6" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight text-[#172B18] dark:text-[#EFF6F1]">
                  Administrative Access
                </h1>
                <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto leading-relaxed">
                  Enter your authorised administrative credentials to access restricted church management information.
                </p>
              </div>
            </div>

            {!availabilityLoading && !isEligibleRole && (
              <div
                role="alert"
                className="rounded-xl border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] px-4 py-3 flex items-start gap-2.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Role not authorized for elevated access</p>
                  <p className="mt-0.5 leading-relaxed">
                    Your current role ({roleLabel}) is not enabled to request elevated Admin Access. Please contact the Super Administrator if you need authorization.
                  </p>
                </div>
              </div>
            )}

            {!availabilityLoading && isEligibleRole && !featureEnabled && (
              <div
                role="alert"
                className="rounded-xl border border-[#F5DF9A] dark:border-[#6B500D] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3 flex items-start gap-2.5 text-xs text-[#8A6100] dark:text-[#FEBF29]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Admin Access is currently disabled</p>
                  <p className="mt-0.5 leading-relaxed">
                    The Super Administrator has temporarily disabled central Admin Access. Please contact leadership if you need access.
                  </p>
                </div>
              </div>
            )}

            {!availabilityLoading && isEligibleRole && featureEnabled && !hasPasswordConfigured && (
              <div
                role="alert"
                className="rounded-xl border border-[#F5DF9A] dark:border-[#6B500D] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3 flex items-start gap-2.5 text-xs text-[#8A6100] dark:text-[#FEBF29]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Central password not configured yet</p>
                  <p className="mt-0.5 leading-relaxed">
                    The Super Administrator has not configured the central Admin Access Password yet.
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] px-4 py-3 flex items-start gap-2.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="admin-access-email"
                  className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                >
                  Registered Email Address
                </label>
                <input
                  id="admin-access-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@gracelovechapel.org"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#E2E8E2] dark:border-[#264232] bg-[#FBFCFB] dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:bg-white dark:focus:bg-[#182B20] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
                />
                <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Must match your signed-in account ({profile.email}) · Current role: <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{roleLabel}</span>
                </p>
              </div>

              <div>
                <label
                  htmlFor="admin-access-password"
                  className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                >
                  Admin Access Password
                </label>
                <div className="relative">
                  <input
                    id="admin-access-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter central Admin Access Password"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#1E3327] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                disabled={!availabilityLoading && (!isEligibleRole || !featureEnabled || !hasPasswordConfigured)}
                className="w-full justify-center h-11"
              >
                <Unlock className="h-4 w-4" />
                <span>Unlock Admin Panel</span>
              </Button>
            </form>

            <div className="pt-4 border-t border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-3 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                Server-verified temporary session
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#64748B] dark:text-[#9BB0A3]" />
                {durationMinutes} min limit
              </span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Unlocked Administrative Panel
  const remainingLabel = formatRemainingTime(session.expiresAt, nowMs);
  const overview = panelData?.overview;
  const directory = panelData?.directory;
  const activity = panelData?.activity;
  const audit = panelData?.audit;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#101C15] border border-[#06602B]/25 dark:border-[#20372A] rounded-2xl p-5 sm:p-6 shadow-[0_4px_16px_rgba(6,96,43,0.06)] dark:shadow-none">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-[#06602B] text-[#FEBF29] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#172B18] dark:text-[#EFF6F1]">
                  Administrative Panel
                </h1>
                <SoftStatusLabel tone="green">Admin Access Active</SoftStatusLabel>
              </div>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#9BB0A3]">
                Unlocked for <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">{profile.email}</span> · Your original role remains{' '}
                <span className="font-semibold text-[#06602B] dark:text-[#5EE094]">{roleLabel}</span>.
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] flex items-center gap-1.5 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#8A6100] dark:text-[#FEBF29]" />
                Session expires automatically in{' '}
                <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">{remainingLabel}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadPanel()}
              disabled={panelLoading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${panelLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onReturnDashboard}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </Button>
            <Button
              type="button"
              variant="gold"
              size="sm"
              onClick={() => void onLock('manual')}
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Admin Access
            </Button>
          </div>
        </div>
      </div>

      {panelError && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] px-4 py-3 text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          {panelError}
        </div>
      )}

      {panelLoading && !panelData ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Section 1: Executive Branch & Member Summary */}
          {overview && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                <h2 className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">
                  Executive Branch &amp; Member Summary
                </h2>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Church Branches</p>
                  <p className="mt-1.5 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                    {overview.totalBranches}
                  </p>
                  <p className="mt-1 text-[11px] text-[#06602B] dark:text-[#5EE094] font-medium">
                    {overview.activeBranches} active
                  </p>
                </div>
                <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Total Departments</p>
                  <p className="mt-1.5 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                    {overview.totalDepartments}
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">Across all locations</p>
                </div>
                <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Registered Members</p>
                  <p className="mt-1.5 text-2xl font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
                    {overview.totalMembers}
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                    {overview.activeMembers} currently active
                  </p>
                </div>
                <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Staff Accounts</p>
                  <p className="mt-1.5 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                    {overview.totalStaffAccounts}
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">Tracked leadership profiles</p>
                </div>
              </div>

              <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden">
                {overview.branches.length === 0 ? (
                  <p className="p-6 text-sm text-[#64748B] dark:text-[#9BB0A3] text-center">
                    No branch records synced in the database yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                          <th className="px-5 py-3">Branch</th>
                          <th className="px-4 py-3">Code</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Departments</th>
                          <th className="px-5 py-3 text-right">Members</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                        {overview.branches.map((b) => (
                          <tr key={b.branchId} className="hover:bg-[#F5F7F5]/65 dark:hover:bg-[#15241B]/70">
                            <td className="px-5 py-3.5 font-semibold text-[#172B18] dark:text-[#EFF6F1]">{b.name}</td>
                            <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{b.code}</td>
                            <td className="px-4 py-3.5">
                              <SoftStatusLabel tone={b.status === 'active' ? 'green' : 'gold'}>
                                {b.status}
                              </SoftStatusLabel>
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1]">
                              {b.departmentCount}
                            </td>
                            <td className="px-5 py-3.5 text-right tabular-nums font-semibold text-[#06602B] dark:text-[#5EE094]">
                              {b.memberCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Section 2: All-Branch Staff & Leadership Directory */}
          {directory && (
            <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                  <h2 className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">
                    All-Branch Staff &amp; Leadership Directory
                  </h2>
                </div>
                <span className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                  {directory.length} accounts
                </span>
              </div>

              {directory.length === 0 ? (
                <p className="p-6 text-sm text-[#64748B] dark:text-[#9BB0A3] text-center">
                  No staff accounts recorded in the directory yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                        <th className="px-5 py-3">Name</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Assigned Role</th>
                        <th className="px-5 py-3 text-right">Last Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                      {directory.map((u) => (
                        <tr key={u.uid} className="hover:bg-[#F5F7F5]/65 dark:hover:bg-[#15241B]/70">
                          <td className="px-5 py-3 font-medium text-[#172B18] dark:text-[#EFF6F1]">{u.displayName}</td>
                          <td className="px-4 py-3 text-xs text-[#64748B] dark:text-[#9BB0A3]">{u.email}</td>
                          <td className="px-4 py-3 text-xs font-medium text-[#06602B] dark:text-[#5EE094]">
                            {ROLE_MAP[u.role as keyof typeof ROLE_MAP]?.label || u.role}
                          </td>
                          <td className="px-5 py-3 text-right text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                            {new Date(u.updatedAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Section 3: Super Admin Only Collapsed Activity & Delivery Logs */}
          {activity && (
            <TechnicalDetailsAccordion
              profile={profile}
              title="Technical / Automation Details"
              subtitle="Super Administrator activity logs and email delivery diagnostics"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                    <h2 className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">Recent Activity Logs</h2>
                  </div>
                  {activity.activityLogs.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] py-4 text-center">
                      No activity logs recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                      {activity.activityLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3 text-xs"
                        >
                          <p className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{log.summary}</p>
                          <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                            {log.actorEmail || 'System'} · {log.branchId} ·{' '}
                            {new Date(log.createdAt).toLocaleString()}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                    <h2 className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">Email Delivery Records</h2>
                  </div>
                  {activity.emailDeliveries.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] py-4 text-center">
                      No email delivery records recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                      {activity.emailDeliveries.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">{item.subject}</p>
                            <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate">
                              {item.recipientEmail} · {item.provider}
                            </p>
                          </div>
                          <SoftStatusLabel
                            tone={item.status === 'sent' || item.status === 'delivered' ? 'green' : 'gold'}
                          >
                            {item.status}
                          </SoftStatusLabel>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </TechnicalDetailsAccordion>
          )}

          {/* Section 4: Admin Access Audit History */}
          {audit && (
            <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                <h2 className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">Admin Access Audit History</h2>
              </div>
              {audit.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] py-4 text-center">
                  No Admin Access events logged yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {audit.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                          {log.displayName || log.email}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate">
                          {log.reason || (log.success ? 'Access granted' : 'Access denied')}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <SoftStatusLabel tone={log.success ? 'green' : 'slate'}>
                          {log.success ? 'Granted' : 'Denied'}
                        </SoftStatusLabel>
                        <p className="mt-0.5 text-[10px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {panelData && panelData.enabledSections.length === 0 && (
            <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-8 text-center">
              <CheckCircle2 className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Admin Access Verified</p>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                No administrative sections are currently enabled for this panel. The Super Administrator can enable sections in Settings.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
