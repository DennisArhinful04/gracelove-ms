import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ADMIN_ACCESS_SECTIONS,
  DEFAULT_ELIGIBLE_ROLES,
  DEFAULT_ENABLED_SECTIONS,
  ELIGIBLE_ROLE_OPTIONS,
  SESSION_DURATION_OPTIONS,
  validateNewAdminPassword,
} from '../../lib/adminAccessUtils';
import { ROLE_MAP } from '../../lib/constants';
import {
  deleteAdminAccessPassword,
  fetchAdminAccessAuditLogs,
  fetchAdminAccessConfig,
  revokeAllAdminAccessSessions,
  updateAdminAccessConfig,
} from '../../services/adminAccessService';
import type { AdminAccessAuditLog, AdminAccessSectionId, UserRole } from '../../types/chms';
import { Button } from '../ui/Button';
import { SoftStatusLabel } from '../ui/SaasPrimitives';

interface AdminAccessSettingsCardProps {
  onSessionsRevoked?: () => void;
}

interface PasswordFeedbackBanner {
  tone: 'success' | 'neutral';
  title: string;
  detail: string;
}

export function AdminAccessSettingsCard({ onSessionsRevoked }: AdminAccessSettingsCardProps) {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);
  const [hasDbPassword, setHasDbPassword] = useState(false);
  const [usesEnvPassword, setUsesEnvPassword] = useState(false);
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState(30);
  const [enabledSections, setEnabledSections] = useState<AdminAccessSectionId[]>([
    ...DEFAULT_ENABLED_SECTIONS,
  ]);
  const [eligibleRoles, setEligibleRoles] = useState<UserRole[]>([
    ...DEFAULT_ELIGIBLE_ROLES,
  ]);
  const [activeSessionCount, setActiveSessionCount] = useState(0);
  const [updatedAt, setUpdatedAt] = useState('');
  const [updatedByName, setUpdatedByName] = useState('');

  // Dedicated password lifecycle state
  const [isEditingPassword, setIsEditingPassword] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [deletingPassword, setDeletingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<PasswordFeedbackBanner | null>(null);

  const [savingPolicy, setSavingPolicy] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AdminAccessAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const applyConfigState = useCallback(
    (cfg: {
      enabled: boolean;
      hasPassword: boolean;
      hasDbPassword?: boolean;
      usesEnvPassword?: boolean;
      sessionDurationMinutes: number;
      enabledSections?: AdminAccessSectionId[];
      eligibleRoles?: UserRole[];
      activeSessionCount?: number;
      updatedAt?: string;
      updatedByName?: string;
    }) => {
      setEnabled(cfg.enabled);
      setHasPassword(cfg.hasPassword);
      setHasDbPassword(Boolean(cfg.hasDbPassword));
      setUsesEnvPassword(Boolean(cfg.usesEnvPassword));
      setSessionDurationMinutes(cfg.sessionDurationMinutes || 30);
      setEnabledSections(cfg.enabledSections || [...DEFAULT_ENABLED_SECTIONS]);
      setEligibleRoles(cfg.eligibleRoles || [...DEFAULT_ELIGIBLE_ROLES]);
      setActiveSessionCount(cfg.activeSessionCount || 0);
      setUpdatedAt(cfg.updatedAt || '');
      setUpdatedByName(cfg.updatedByName || '');
    },
    []
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await fetchAdminAccessConfig();
      applyConfigState(cfg);
      setIsEditingPassword(!cfg.hasPassword);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load Admin Access settings.');
    } finally {
      setLoading(false);
    }
  }, [applyConfigState]);

  const loadAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const logs = await fetchAdminAccessAuditLogs();
      setAuditLogs(logs);
    } catch {
      // Non-fatal
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
    void loadAudit();
  }, [loadConfig, loadAudit]);

  const toggleSection = (id: AdminAccessSectionId) => {
    setEnabledSections((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleEligibleRole = (role: UserRole) => {
    setEligibleRoles((prev) =>
      prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role]
    );
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateNewAdminPassword(newPassword, confirmPassword);
    if (!check.valid) {
      toast.error(check.error || 'Please check the password fields.');
      return;
    }

    const wasReplacing = hasPassword;
    setSavingPassword(true);
    try {
      const updated = await updateAdminAccessConfig({
        enabled,
        sessionDurationMinutes,
        enabledSections,
        eligibleRoles,
        newPassword,
        confirmPassword,
      });
      applyConfigState(updated);
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswords(false);
      setIsEditingPassword(false);
      setConfirmDeleteOpen(false);
      onSessionsRevoked?.();
      void loadAudit();

      const msg = wasReplacing
        ? 'Admin Access password updated. All previous elevated sessions have been locked.'
        : 'Admin Access password created and active. Authorised leaders can now unlock Admin Access.';
      setPasswordFeedback({
        tone: 'success',
        title: wasReplacing ? 'Password Updated' : 'Password Created & Active',
        detail: msg,
      });
      toast.success(msg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save Admin Access password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeletePassword = async () => {
    setDeletingPassword(true);
    try {
      const result = await deleteAdminAccessPassword();
      applyConfigState(result.config);
      setNewPassword('');
      setConfirmPassword('');
      setConfirmDeleteOpen(false);
      setIsEditingPassword(!result.config.hasPassword);
      onSessionsRevoked?.();
      void loadAudit();

      setPasswordFeedback({
        tone: 'neutral',
        title: 'Password Deleted',
        detail: result.message,
      });
      toast.success(result.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete Admin Access password.');
    } finally {
      setDeletingPassword(false);
    }
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const updated = await updateAdminAccessConfig({
        enabled,
        sessionDurationMinutes,
        enabledSections,
        eligibleRoles,
      });
      applyConfigState(updated);
      void loadAudit();
      if (!updated.enabled) {
        onSessionsRevoked?.();
      }
      toast.success('Admin Access policy settings saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleRevokeAll = async () => {
    setRevoking(true);
    try {
      const count = await revokeAllAdminAccessSessions();
      setActiveSessionCount(0);
      onSessionsRevoked?.();
      void loadAudit();
      toast.success(`Revoked ${count} active Admin Access session${count === 1 ? '' : 's'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not revoke active sessions.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <section
      id="admin-access-settings"
      className="glc-card p-6 space-y-6 border-[#06602B]/20 dark:border-[#20372A]"
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E2E8E2] dark:border-[#20372A]">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#06602B] text-[#FEBF29] flex items-center justify-center shrink-0 shadow-xs">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Central Admin Access Configuration
              </h2>
              <SoftStatusLabel tone={enabled ? 'green' : 'slate'}>
                {enabled ? 'Portal Enabled' : 'Portal Disabled'}
              </SoftStatusLabel>
              <SoftStatusLabel tone={hasPassword ? 'gold' : 'slate'}>
                {loading ? 'Checking…' : hasPassword ? 'Password Active' : 'No Password Set'}
              </SoftStatusLabel>
            </div>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-2xl leading-relaxed">
              Manage the central password and permissions for the standalone{' '}
              <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">Admin Access</span> page. Setting,
              changing, or deleting the password immediately locks any active elevated sessions.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={revoking}
          onClick={() => void handleRevokeAll()}
        >
          <ShieldOff className="h-3.5 w-3.5 text-[#B91C1C] dark:text-[#FCA5A5]" />
          <span>Revoke Active Sessions ({activeSessionCount})</span>
        </Button>
      </div>

      {/* Dedicated Password Management Block */}
      <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-5 space-y-4">
        {passwordFeedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-xs ${
              passwordFeedback.tone === 'success'
                ? 'border-[#06602B]/30 dark:border-[#22C55E]/40 bg-[#ECF4EF] dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094]'
                : 'border-[#F5DF9A] dark:border-[#FEBF29]/45 bg-[#FFF8E3] dark:bg-[#2B220A] text-[#8A6100] dark:text-[#FDE68A]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{passwordFeedback.title}</p>
                <p className="mt-0.5 opacity-90">{passwordFeedback.detail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPasswordFeedback(null)}
              aria-label="Dismiss password confirmation"
              className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="h-24 rounded-xl bg-[#F0F4F1] dark:bg-[#1A2E22] animate-pulse" />
        ) : hasPassword && !isEditingPassword ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#ECF4EF] dark:bg-[#06602B]/35 border border-[#C9E2D2] dark:border-[#2E4F3D] text-[#06602B] dark:text-[#FEBF29] flex items-center justify-center shrink-0">
                  <Lock className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                      Admin Access Password Is Set
                    </h3>
                    <SoftStatusLabel tone="green">Active</SoftStatusLabel>
                  </div>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                    {usesEnvPassword && !hasDbPassword
                      ? 'Configured via server environment configuration.'
                      : updatedAt
                      ? `Saved on ${new Date(updatedAt).toLocaleString()}${
                          updatedByName ? ` by ${updatedByName}` : ''
                        }.`
                      : 'A central Admin Access password is stored securely on the server.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConfirmDeleteOpen(false);
                    setNewPassword('');
                    setConfirmPassword('');
                    setIsEditingPassword(true);
                  }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Replace Password
                </Button>

                {hasDbPassword && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirmDeleteOpen((v) => !v)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Password
                  </Button>
                )}
              </div>
            </div>

            {usesEnvPassword && (
              <div className="rounded-xl border border-[#F5DF9A] dark:border-[#FEBF29]/45 bg-[#FFF8E3] dark:bg-[#2B220A] px-4 py-2.5 text-xs text-[#8A6100] dark:text-[#FDE68A]">
                A server-level Admin Access password configuration is active and takes priority over a saved database password.
              </div>
            )}

            {confirmDeleteOpen && (
              <div className="rounded-xl border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Delete the Admin Access Password?</p>
                    <p className="mt-0.5 leading-relaxed">
                      All currently unlocked elevated sessions will be locked immediately, and
                      authorised staff will not be able to unlock Admin Access until you create a
                      new password.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={deletingPassword}
                    onClick={() => setConfirmDeleteOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    loading={deletingPassword}
                    onClick={() => void handleDeletePassword()}
                  >
                    Confirm Delete
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleSavePassword(e)} className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  {hasPassword ? 'Replace Admin Access Password' : 'Create Admin Access Password'}
                </h3>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                  {hasPassword
                    ? 'Enter a new password (minimum 8 characters) to replace the existing password and lock current sessions.'
                    : 'No password is currently set. Create a strong password (minimum 8 characters) so authorised leaders can unlock Admin Access.'}
                </p>
              </div>
              {hasPassword && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIsEditingPassword(false);
                    setNewPassword('');
                    setConfirmPassword('');
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="super-admin-new-password"
                  className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                >
                  {hasPassword ? 'New Admin Access Password' : 'Create Admin Access Password'}
                </label>
                <div className="relative">
                  <input
                    id="super-admin-new-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#FEBF29]/25 focus:border-[#06602B] dark:focus:border-[#FEBF29]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] p-1 cursor-pointer"
                  >
                    {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="super-admin-confirm-password"
                  className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="super-admin-confirm-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#FEBF29]/25 focus:border-[#06602B] dark:focus:border-[#FEBF29]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="submit" variant="primary" size="sm" loading={savingPassword}>
                <KeyRound className="h-3.5 w-3.5 text-[#FEBF29]" />
                {hasPassword ? 'Update Password' : 'Set Admin Access Password'}
              </Button>
            </div>
          </form>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Policy & Permissions Form */}
        <form
          onSubmit={(e) => void handleSavePolicy(e)}
          className="xl:col-span-7 space-y-5 bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-5"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
            <div>
              <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">Enable Admin Access Portal</p>
              <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                When disabled, users cannot unlock the Administrative Panel from the dashboard.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={enabled}
                disabled={loading}
                onChange={(e) => setEnabled(e.target.checked)}
                className="sr-only peer"
                aria-label="Enable Admin Access Portal"
              />
              <div className="w-10 h-6 bg-[#CDD7CD] dark:bg-[#243E2F] rounded-full peer peer-checked:bg-[#06602B] after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
            </label>
          </div>

          <div>
            <label
              htmlFor="admin-access-duration"
              className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
            >
              Session Timeout Duration
            </label>
            <select
              id="admin-access-duration"
              value={sessionDurationMinutes}
              onChange={(e) => setSessionDurationMinutes(Number(e.target.value))}
              className="w-full sm:w-56 h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
            >
              {SESSION_DURATION_OPTIONS.map((mins) => (
                <option key={mins} value={mins}>
                  {mins} minutes{mins === 30 ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              Authorised Sections Visible When Unlocked
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ADMIN_ACCESS_SECTIONS.map((sec) => {
                const checked = enabledSections.includes(sec.id);
                return (
                  <label
                    key={sec.id}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#06602B] dark:border-[#22C55E]/55 bg-[#ECF4EF] dark:bg-[#06602B]/25'
                        : 'border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] hover:bg-[#F5F7F5] dark:hover:bg-[#192C21]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(sec.id)}
                      className="mt-0.5 h-4 w-4 accent-[#06602B] dark:accent-[#FEBF29] shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold text-[#172B18] dark:text-[#EFF6F1]">{sec.label}</span>
                      <span className="block mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-snug">
                        {sec.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
            <div>
              <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Roles Allowed to Request Elevated Access
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                Super Administrator and Head Pastor bypass the Admin Access Password automatically and never appear here.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ELIGIBLE_ROLE_OPTIONS.map((roleOpt) => {
                const checked = eligibleRoles.includes(roleOpt.id);
                return (
                  <label
                    key={roleOpt.id}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#06602B] dark:border-[#22C55E]/55 bg-[#ECF4EF] dark:bg-[#06602B]/25'
                        : 'border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] hover:bg-[#F5F7F5] dark:hover:bg-[#192C21]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEligibleRole(roleOpt.id)}
                      className="mt-0.5 h-4 w-4 accent-[#06602B] dark:accent-[#FEBF29] shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold text-[#172B18] dark:text-[#EFF6F1]">{roleOpt.label}</span>
                      <span className="block mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-snug">
                        {roleOpt.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
              {updatedAt
                ? `Last updated ${new Date(updatedAt).toLocaleString()}${updatedByName ? ` by ${updatedByName}` : ''}`
                : 'No configuration saved yet.'}
            </p>
            <Button type="submit" variant="primary" size="sm" loading={savingPolicy} disabled={loading}>
              <ShieldCheck className="h-4 w-4" />
              Save Policy Settings
            </Button>
          </div>
        </form>

        {/* Audit Trail */}
        <div className="xl:col-span-5 bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#06602B] dark:text-[#FEBF29]" />
              <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Access Audit Trail</h3>
            </div>
            <button
              type="button"
              onClick={() => void loadAudit()}
              aria-label="Refresh admin access audit logs"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#06602B] dark:text-[#FEBF29] hover:bg-[#ECF4EF] dark:hover:bg-[#193022] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
            Tracks every unlock attempt, manual lock, password update or deletion, and session revocation.
          </p>

          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] text-center py-6">
                No access logs recorded yet.
              </p>
            ) : (
              auditLogs.map((log) => {
                const statusLabel = (log.elevatedStatus || (log.success ? 'granted' : 'denied')).replace(/_/g, ' ');
                const origRoleLabel = log.originalRole
                  ? ROLE_MAP[log.originalRole as keyof typeof ROLE_MAP]?.label || log.originalRole
                  : 'Unspecified';
                return (
                  <div
                    key={log.id}
                    className="rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] p-3 flex items-start justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                        {log.displayName || log.email}
                      </p>
                      <p className="mt-0.5 text-[10.5px] font-medium text-[#06602B] dark:text-[#5EE094]">
                        Original role: {origRoleLabel}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-snug">
                        {log.reason || (log.success ? 'Success' : 'Failed')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <SoftStatusLabel tone={log.success ? 'green' : 'slate'}>
                        <span className="capitalize">{statusLabel}</span>
                      </SoftStatusLabel>
                      <p className="mt-1 text-[10px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                        {new Date(log.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
