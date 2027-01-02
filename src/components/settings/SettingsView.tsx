import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  Building2,
  CheckCircle2,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  UserCircle2,
  Vibrate,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BRAND_COLORS,
  CHURCH_NAME,
  CHURCH_TAGLINE,
  OFFICIAL_LOGO_PATH,
} from '../../lib/constants';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import type { HapticIntensity, MotionMode } from '../../lib/haptics';
import { canEditChurchSettings, isSuperAdmin } from '../../lib/rbac';
import { validateChurchForm, type FieldErrors } from '../../lib/validation';
import {
  defaultNotificationPreferences,
  fetchBirthdaySettings,
  fetchMyDeviceTokens,
  fetchMyNotificationPreferences,
  fetchNotificationPublicConfig,
  getPushConfigurationStatus,
  registerCurrentDevicePushToken,
  removeDevicePushToken,
  saveBirthdaySettings,
  saveMyNotificationPreferences,
  sendTestBirthdayEmail,
  sendTestPushNotification,
  unsubscribeCurrentDevicePush,
  type DeviceSubscriptionRecord,
  type NotificationPublicConfig,
  type PushRegistrationStatus,
} from '../../services/birthdayNotificationService';
import {
  fetchImageKitUsageReport,
  removeUserProfilePhoto,
  saveUserProfilePhoto,
  type ImageKitUsageReport,
} from '../../services/profilePhotoService';
import type {
  BirthdaySettings,
  Church,
  ChurchFormValues,
  UserNotificationPreferences,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { ProfilePhotoUploader } from '../ui/ProfilePhotoUploader';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';
import { AdminAccessSettingsCard } from './AdminAccessSettingsCard';

export type SettingsTabId = 'profile' | 'notifications' | 'organization' | 'admin-access';

interface SettingsViewProps {
  church: Church | null;
  profile: UserProfile;
  branchCount?: number;
  auditCount?: number;
  initialTab?: SettingsTabId;
  onSaveChurch: (values: ChurchFormValues) => Promise<void>;
  onProfileUpdated?: (patch: Partial<UserProfile>) => void;
  onAdminSessionsRevoked?: () => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#789082] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#FEBF29]/25 focus:border-[#06602B] dark:focus:border-[#FEBF29] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B] disabled:text-[#64748B] dark:disabled:text-[#9BB0A3]';

export function SettingsView({
  church,
  profile,
  branchCount = 0,
  auditCount = 0,
  initialTab = 'profile',
  onSaveChurch,
  onProfileUpdated,
  onAdminSessionsRevoked,
}: SettingsViewProps) {
  const {
    prefs,
    themeMode,
    setThemeMode,
    systemPrefersReduced,
    effectiveReducedMotion,
    effectiveHapticsEnabled,
    hapticCapabilities,
    setHapticsEnabled,
    setHapticIntensity,
    setMotionMode,
    testHaptic,
  } = useInteractionPreferences();

  const superAdmin = isSuperAdmin(profile);
  const [activeTab, setActiveTab] = useState<SettingsTabId>(
    initialTab === 'admin-access' && !superAdmin ? 'profile' : initialTab
  );

  useEffect(() => {
    if (initialTab === 'admin-access' && !superAdmin) return;
    setActiveTab(initialTab);
  }, [initialTab, superAdmin]);

  const canEdit = canEditChurchSettings(profile) && Boolean(church?.initialized);
  const [values, setValues] = useState<ChurchFormValues>({
    name: CHURCH_NAME,
    tagline: CHURCH_TAGLINE,
    headquartersLocation: '',
    contactEmail: '',
    contactPhone: '',
    website: '',
    logoUrl: OFFICIAL_LOGO_PATH,
  });
  const [errors, setErrors] = useState<FieldErrors<keyof ChurchFormValues>>({});
  const [saving, setSaving] = useState(false);

  // Personal Notification Preferences & OneSignal Web Push state
  const [ntfPrefs, setNtfPrefs] = useState<UserNotificationPreferences>(() => ({
    ...defaultNotificationPreferences(),
    ...(profile.notificationPreferences || {}),
  }));
  const [savingNtfPrefs, setSavingNtfPrefs] = useState(false);
  const [pushConfig, setPushConfig] = useState<NotificationPublicConfig | null>(null);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>(() =>
    getPushConfigurationStatus()
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [disablingPush, setDisablingPush] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [deviceTokens, setDeviceTokens] = useState<DeviceSubscriptionRecord[]>([]);
  const [birthdaySettings, setBirthdaySettings] = useState<BirthdaySettings | null>(null);
  const [savingBirthdayEmail, setSavingBirthdayEmail] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const canManageBirthdayEmails =
    superAdmin || profile.role === 'general_secretary';
  const canSendTestEmail =
    superAdmin || profile.role === 'head_pastor';

  const isImageAdmin = superAdmin;
  const [imagekitUsage, setImagekitUsage] = useState<ImageKitUsageReport | null>(null);
  const [loadingImagekit, setLoadingImagekit] = useState(false);

  const loadImagekitUsage = useCallback(async () => {
    if (!isImageAdmin) return;
    setLoadingImagekit(true);
    try {
      const report = await fetchImageKitUsageReport();
      setImagekitUsage(report);
    } catch {
      // Non-fatal if user lacks admin permissions or server unavailable
    } finally {
      setLoadingImagekit(false);
    }
  }, [isImageAdmin]);

  // Lazy-load notification config only when notifications tab is visited
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  useEffect(() => {
    if (activeTab !== 'notifications' || notificationsLoaded) return;
    let active = true;
    void (async () => {
      const [loadedConfig, loadedPrefs, tokens, loadedBdaySettings] = await Promise.all([
        fetchNotificationPublicConfig(),
        fetchMyNotificationPreferences(),
        fetchMyDeviceTokens(),
        canManageBirthdayEmails ? fetchBirthdaySettings().catch(() => null) : Promise.resolve(null),
      ]);
      if (!active) return;
      setPushConfig(loadedConfig);
      setNtfPrefs(loadedPrefs);
      setDeviceTokens(tokens);
      setBirthdaySettings(loadedBdaySettings);
      const nextStatus = getPushConfigurationStatus(loadedConfig);
      setPushStatus({
        ...nextStatus,
        tokenRegistered: tokens.some((t) => t.active),
      });
      setNotificationsLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [activeTab, notificationsLoaded, canManageBirthdayEmails]);

  // Lazy-load ImageKit report only for Super Admin when opening Admin Access tab
  useEffect(() => {
    if (!isImageAdmin || activeTab !== 'admin-access' || imagekitUsage !== null) return;
    void loadImagekitUsage();
  }, [isImageAdmin, activeTab, imagekitUsage, loadImagekitUsage]);

  const handleSaveNtfPrefs = async (next: UserNotificationPreferences) => {
    setNtfPrefs(next);
    setSavingNtfPrefs(true);
    try {
      const saved = await saveMyNotificationPreferences(profile, next);
      onProfileUpdated?.({ notificationPreferences: saved });
      toast.success('Notification preferences updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save notification preferences.');
    } finally {
      setSavingNtfPrefs(false);
    }
  };

  const handleEnablePush = async () => {
    setEnablingPush(true);
    try {
      const status = await registerCurrentDevicePushToken(profile, pushConfig);
      setPushStatus(status);
      if (status.tokenRegistered) {
        toast.success(status.message);
        const tokens = await fetchMyDeviceTokens();
        setDeviceTokens(tokens);
      } else {
        toast.info(status.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not enable push notifications.');
    } finally {
      setEnablingPush(false);
    }
  };

  const handleDisablePush = async () => {
    setDisablingPush(true);
    try {
      await unsubscribeCurrentDevicePush(pushConfig?.appId || '', pushStatus.subscriptionId);
      const tokens = await fetchMyDeviceTokens();
      setDeviceTokens(tokens);
      const base = getPushConfigurationStatus(pushConfig);
      setPushStatus({
        ...base,
        tokenRegistered: tokens.some((t) => t.active),
        message: 'This device has been unsubscribed from push notifications.',
      });
      toast.success('Push notifications disabled on this device.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not disable push notifications.');
    } finally {
      setDisablingPush(false);
    }
  };

  const handleSendTestPush = async () => {
    setSendingTestPush(true);
    try {
      const res = await sendTestPushNotification({
        category: 'church_announcement',
        subscriptionId: pushStatus.subscriptionId,
      });
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.info(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test notification failed.');
    } finally {
      setSendingTestPush(false);
    }
  };

  const handleToggleBirthdayEmails = async (enabled: boolean) => {
    if (!canManageBirthdayEmails || !birthdaySettings) return;
    setSavingBirthdayEmail(true);
    const previous = birthdaySettings;
    setBirthdaySettings({ ...birthdaySettings, enabled });
    try {
      const saved = await saveBirthdaySettings(profile, {
        enabled,
        reminderDaysBefore: birthdaySettings.reminderDaysBefore,
        sendHourAccra: birthdaySettings.sendHourAccra,
        includeAge: birthdaySettings.includeAge,
      });
      setBirthdaySettings(saved);
      toast.success(
        enabled
          ? 'Automatic birthday emails enabled (6:00 AM Africa/Accra).'
          : 'Automatic birthday emails paused.'
      );
    } catch (err) {
      setBirthdaySettings(previous);
      toast.error(err instanceof Error ? err.message : 'Could not update birthday email setting.');
    } finally {
      setSavingBirthdayEmail(false);
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    try {
      const res = await sendTestBirthdayEmail();
      if (res.ok) {
        toast.success(res.message || 'Test email sent to your inbox.');
      } else {
        toast.error(res.message || 'Could not send test email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send test email.');
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleRemoveDevicePreview = async (tokenPreview: string) => {
    const confirmTarget = pushStatus.subscriptionId || tokenPreview;
    try {
      await removeDevicePushToken(confirmTarget);
      const tokens = await fetchMyDeviceTokens();
      setDeviceTokens(tokens);
      toast.success('Device subscription updated.');
    } catch {
      toast.error('Could not deactivate device subscription.');
    }
  };

  useEffect(() => {
    if (!church) return;
    setValues({
      name: church.name,
      tagline: church.tagline,
      headquartersLocation: church.headquartersLocation || '',
      contactEmail: church.contactEmail || '',
      contactPhone: church.contactPhone || '',
      website: church.website || '',
      logoUrl: church.logoUrl || OFFICIAL_LOGO_PATH,
    });
  }, [church]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validationErrors = validateChurchForm(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await onSaveChurch(values);
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{
    id: SettingsTabId;
    label: string;
    icon: typeof UserCircle2;
  }> = [
    { id: 'profile', label: 'Profile & Experience', icon: UserCircle2 },
    { id: 'notifications', label: 'Notifications', icon: BellRing },
    { id: 'organization', label: 'Organization & Brand', icon: Building2 },
    ...(superAdmin
      ? [{ id: 'admin-access' as SettingsTabId, label: 'Admin Access', icon: KeyRound }]
      : []),
  ];

  const isDesktopAutoDisabled = hapticCapabilities.autoDisabledOnDesktop;

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Settings' },
        ]}
        title="Settings"
        description="Organize your profile, notification alerts, GraceLove Chapel brand settings, and administrative controls."
      />

      {/* Focused Section Tabs with GraceLove Green + Gold Highlights */}
      <nav
        aria-label="Settings sections"
        className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] shadow-[0_1px_2px_rgba(23,43,24,0.03)] w-fit max-w-full"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`h-9 px-3.5 rounded-xl inline-flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#06602B] text-white shadow-xs ring-1 ring-[#FEBF29]/60'
                  : 'text-[#475569] dark:text-[#B4C6BB] hover:text-[#172B18] dark:hover:text-[#EFF6F1] hover:bg-[#ECF4EF]/60 dark:hover:bg-[#183022]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* TAB 1: Profile & Experience */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-6 glc-card p-4 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                My Profile &amp; Photograph
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Signed in as <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{profile.displayName}</span> ({profile.email}).
              </p>
            </div>
            <ProfilePhotoUploader
              name={profile.displayName}
              currentPhotoURL={profile.photoURL}
              currentStoragePath={profile.photoStoragePath}
              size="xl"
              ownerType="user"
              ownerId={profile.uid}
              onUploaded={async ({ photoURL, photoStoragePath }) => {
                await saveUserProfilePhoto({
                  actor: profile,
                  targetUser: profile,
                  photoURL,
                  photoStoragePath,
                });
                onProfileUpdated?.({ photoURL, photoStoragePath });
                toast.success('Profile photograph updated.');
              }}
              onRemoved={async () => {
                await removeUserProfilePhoto({
                  actor: profile,
                  targetUser: profile,
                });
                onProfileUpdated?.({ photoURL: '', photoStoragePath: '' });
                toast.success('Profile photograph removed.');
              }}
            />

            {/* Theme / Night Reading Mode Selector */}
            <div className="pt-4 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    Portal Theme (Light / Dark Mode)
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                    Switch to Night Reading mode with GraceLove green &amp; gold accents.
                  </p>
                </div>
                <SoftStatusLabel tone={themeMode === 'dark' ? 'gold' : 'green'}>
                  {themeMode === 'dark' ? 'Dark Mode' : 'Light Mode'}
                </SoftStatusLabel>
              </div>
              <div
                role="group"
                aria-label="Portal color theme"
                className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A]"
              >
                <button
                  type="button"
                  onClick={() => setThemeMode('light')}
                  aria-pressed={themeMode === 'light'}
                  className={`h-9 px-3 rounded-lg inline-flex items-center justify-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                    themeMode === 'light'
                      ? 'bg-white text-[#06602B] shadow-xs ring-1 ring-[#FEBF29]/70'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  <Sun className={`h-4 w-4 ${themeMode === 'light' ? 'text-[#E5AA1E]' : ''}`} />
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setThemeMode('dark')}
                  aria-pressed={themeMode === 'dark'}
                  className={`h-9 px-3 rounded-lg inline-flex items-center justify-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                    themeMode === 'dark'
                      ? 'bg-[#06602B] text-[#FEBF29] shadow-xs ring-1 ring-[#FEBF29]/60'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  <Moon className="h-4 w-4" />
                  <span>Dark Mode</span>
                </button>
              </div>
            </div>
          </section>

          <section className="xl:col-span-6 glc-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <SlidersHorizontal className="h-5 w-5 text-[#06602B] dark:text-[#FEBF29] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    Motion &amp; Haptic Experience
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                    Personalize interface animations and tactile feedback on supported mobile devices.
                  </p>
                </div>
              </div>
              {isDesktopAutoDisabled && (
                <SoftStatusLabel tone="gold">Auto-disabled on Desktop</SoftStatusLabel>
              )}
            </div>

            <div className="space-y-4 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
              <div>
                <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">Animation Preference</p>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A]">
                  {([
                    { id: 'system', label: 'Match Device' },
                    { id: 'full', label: 'Full Motion' },
                    { id: 'reduced', label: 'Reduced' },
                  ] as Array<{ id: MotionMode; label: string }>).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setMotionMode(option.id)}
                      aria-pressed={prefs.motionMode === option.id}
                      className={`h-8 px-2 rounded-md text-xs font-medium transition-all cursor-pointer ${
                        prefs.motionMode === option.id
                          ? 'bg-white dark:bg-[#06602B] text-[#06602B] dark:text-[#FEBF29] shadow-xs ring-1 ring-[#06602B]/15 dark:ring-[#FEBF29]/45'
                          : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Active mode: {effectiveReducedMotion ? 'Reduced motion' : 'Standard fluid motion'}
                  {systemPrefersReduced && prefs.motionMode === 'system' ? ' (from device settings)' : ''}
                </p>
              </div>

              <div className="pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] flex items-center gap-1.5">
                    <Vibrate className="h-3.5 w-3.5 text-[#06602B] dark:text-[#FEBF29]" />
                    Haptic Feedback
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                    {hapticCapabilities.summary}
                  </p>
                </div>

                <label
                  className={`relative inline-flex items-center shrink-0 ${
                    isDesktopAutoDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={effectiveHapticsEnabled}
                    disabled={isDesktopAutoDisabled}
                    onChange={(e) => setHapticsEnabled(e.target.checked)}
                    className="sr-only peer"
                    aria-label="Enable haptic feedback"
                  />
                  <div className="w-10 h-6 bg-[#CDD7CD] dark:bg-[#243E2F] rounded-full peer peer-checked:bg-[#06602B] peer-focus-visible:ring-2 peer-focus-visible:ring-[#06602B]/30 after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
                </label>
              </div>

              <div>
                <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">Haptic Intensity</p>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A]">
                  {([
                    { id: 'subtle', label: 'Subtle' },
                    { id: 'standard', label: 'Standard' },
                    { id: 'firm', label: 'Firm' },
                  ] as Array<{ id: HapticIntensity; label: string }>).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      disabled={!effectiveHapticsEnabled || isDesktopAutoDisabled}
                      onClick={() => setHapticIntensity(option.id)}
                      aria-pressed={prefs.hapticIntensity === option.id}
                      className={`h-9 px-2 rounded-md text-xs font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        prefs.hapticIntensity === option.id
                          ? 'bg-white dark:bg-[#06602B] text-[#06602B] dark:text-[#FEBF29] shadow-xs'
                          : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Platform:{' '}
                  <span className="font-medium text-[#172B18] dark:text-[#EFF6F1] capitalize">
                    {hapticCapabilities.platform}
                  </span>{' '}
                  · Status:{' '}
                  <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">
                    {isDesktopAutoDisabled
                      ? 'Automatically disabled'
                      : hapticCapabilities.hasNativeBridge
                      ? 'Native bridge'
                      : hapticCapabilities.hasVibrationApi
                      ? 'Vibration API'
                      : 'Visual pulse only'}
                  </span>
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  haptic={false}
                  disabled={isDesktopAutoDisabled}
                  onClick={(e) => {
                    const res = testHaptic('success', e.currentTarget);
                    toast.info(res.message);
                  }}
                >
                  Test Feedback
                </Button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Notifications */}
      {activeTab === 'notifications' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-6 glc-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <BellRing className="h-5 w-5 text-[#06602B] dark:text-[#FEBF29] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    Device Web Push Notifications
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                    Receive instant church alerts, birthday reminders, and programme updates on this browser.
                  </p>
                </div>
              </div>
              <SoftStatusLabel
                tone={pushStatus.tokenRegistered ? 'green' : pushStatus.configured ? 'gold' : 'slate'}
              >
                {pushStatus.tokenRegistered
                  ? 'Push active'
                  : pushStatus.configured
                  ? 'Ready'
                  : 'In-app only'}
              </SoftStatusLabel>
            </div>

            {pushStatus.platformGuide.needsIosHomeScreenInstall && (
              <div className="rounded-xl border border-[#FEBF29] dark:border-[#FEBF29]/45 bg-[#FFFDF2] dark:bg-[#2B220A] p-3.5 space-y-1.5 text-xs text-[#5C4100] dark:text-[#FDE68A]">
                <p className="font-semibold flex items-center gap-1.5 text-[#172B18] dark:text-[#FEBF29]">
                  <Share2 className="h-3.5 w-3.5 text-[#8A6100] dark:text-[#FEBF29]" />
                  {pushStatus.platformGuide.guidanceTitle}
                </p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
                  <li>Tap the <strong>Share</strong> icon in Safari on your iPhone or iPad.</li>
                  <li>Choose <strong>Add to Home Screen</strong> and confirm <strong>Add</strong>.</li>
                  <li>Open GraceLove Chapel from your Home Screen, then tap <strong>Enable Push Notifications</strong>.</li>
                </ol>
              </div>
            )}

            {pushStatus.platformGuide.browserPermission === 'denied' && (
              <div className="rounded-xl border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 p-3.5 text-[11px] text-[#991B1B] dark:text-[#FCA5A5] leading-relaxed">
                <strong className="font-semibold block mb-0.5">Browser notifications are blocked</strong>
                We will not prompt you again. To turn them back on, open your browser’s site permissions and allow Notifications for GraceLove Chapel.
              </div>
            )}

            <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  <Smartphone className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                  <span>
                    Device Subscription (
                    {pushStatus.platformGuide.platform === 'ios'
                      ? 'iOS'
                      : pushStatus.platformGuide.platform === 'android'
                      ? 'Android'
                      : 'Web'}
                    )
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pushStatus.tokenRegistered && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={disablingPush}
                      onClick={() => void handleDisablePush()}
                    >
                      Disable Push
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={pushStatus.tokenRegistered ? 'outline' : 'primary'}
                    size="sm"
                    loading={enablingPush}
                    disabled={
                      !pushStatus.supported ||
                      !pushStatus.configured ||
                      pushStatus.platformGuide.browserPermission === 'denied'
                    }
                    onClick={() => void handleEnablePush()}
                  >
                    {pushStatus.tokenRegistered ? 'Sync Device' : 'Enable Push Notifications'}
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">{pushStatus.message}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
                <span className="text-[11px] text-[#475569] dark:text-[#B4C6BB]">
                  Verify push delivery to your account.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={sendingTestPush}
                  onClick={() => void handleSendTestPush()}
                >
                  <Send className="h-3.5 w-3.5" />
                  Send Test Notification
                </Button>
              </div>

              {deviceTokens.length > 0 && (
                <ul className="pt-2 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-1.5 text-[11px] text-[#475569] dark:text-[#B4C6BB]">
                  {deviceTokens.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{t.deviceLabel}</span>
                        <span className="ml-1.5 text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{t.tokenPreview}</span>
                      </div>
                      {pushStatus.subscriptionId && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveDevicePreview(t.tokenPreview)}
                          className="p-1 text-[#64748B] dark:text-[#9BB0A3] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer"
                          aria-label={`Remove ${t.deviceLabel}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-2 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[#06602B] dark:text-[#FEBF29] shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                      Automated Birthday Emails
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                      Sent daily at 6:00 AM Africa/Accra to celebrating members.
                    </p>
                  </div>
                </div>
                <SoftStatusLabel tone={pushConfig?.brevoConfigured ? 'green' : 'slate'}>
                  {pushConfig?.brevoConfigured ? 'Connected' : 'Not Configured'}
                </SoftStatusLabel>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] px-3.5 py-3">
                {canManageBirthdayEmails && birthdaySettings ? (
                  <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                    <span className="relative inline-flex items-center shrink-0">
                      <input
                        type="checkbox"
                        checked={birthdaySettings.enabled}
                        disabled={savingBirthdayEmail}
                        onChange={(e) => void handleToggleBirthdayEmails(e.target.checked)}
                        className="sr-only peer"
                        aria-label="Enable automatic birthday emails"
                      />
                      <span className="w-9 h-5 bg-[#CDD7CD] dark:bg-[#243E2F] rounded-full peer peer-checked:bg-[#06602B] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
                    </span>
                    <span>
                      {birthdaySettings.enabled ? 'Automatic emails enabled' : 'Automatic emails paused'}
                    </span>
                  </label>
                ) : (
                  <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                    Managed by leadership.
                  </span>
                )}

                {canSendTestEmail && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={sendingTestEmail}
                    disabled={!pushConfig?.brevoConfigured}
                    onClick={() => void handleSendTestEmail()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send Test Email
                  </Button>
                )}
              </div>
            </div>
          </section>

          <section className="xl:col-span-6 glc-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Notification Channels &amp; Categories
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Choose which reminders and leadership announcements trigger alerts for your account.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
              {(
                [
                  {
                    key: 'inAppRemindersEnabled' as const,
                    title: 'In-app bell alerts',
                    desc: 'Show reminders in the top navigation bell.',
                  },
                  {
                    key: 'pushNotificationsEnabled' as const,
                    title: 'Web push delivery',
                    desc: 'Allow instant push alerts on subscribed devices.',
                  },
                  {
                    key: 'birthdayRemindersEnabled' as const,
                    title: 'Birthday reminders',
                    desc: 'Daily 6:00 AM Africa/Accra alerts for your scope.',
                  },
                  {
                    key: 'churchAnnouncementsEnabled' as const,
                    title: 'Church announcements',
                    desc: 'Church-wide notices from leadership.',
                  },
                  {
                    key: 'departmentAnnouncementsEnabled' as const,
                    title: 'Department announcements',
                    desc: 'Updates for your ministry department(s).',
                  },
                  {
                    key: 'meetingRemindersEnabled' as const,
                    title: 'Meeting reminders',
                    desc: 'Alerts ahead of scheduled meetings.',
                  },
                  {
                    key: 'eventRemindersEnabled' as const,
                    title: 'Event reminders',
                    desc: 'Upcoming services and special events.',
                  },
                  {
                    key: 'adminAlertsEnabled' as const,
                    title: 'Administrative alerts',
                    desc: 'Priority leadership oversight notices.',
                  },
                  {
                    key: 'memberAdminAlertsEnabled' as const,
                    title: 'Member admin alerts',
                    desc: 'Registrations, follow-ups, and profile notices.',
                  },
                ]
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] hover:border-[#06602B]/30 dark:hover:border-[#FEBF29]/40 cursor-pointer min-h-[54px]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] leading-tight">{item.title}</p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-snug mt-0.5">{item.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingNtfPrefs}
                    checked={ntfPrefs[item.key] !== false}
                    onChange={(e) =>
                      void handleSaveNtfPrefs({ ...ntfPrefs, [item.key]: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#06602B] dark:accent-[#FEBF29] shrink-0 cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Organization & Brand */}
      {activeTab === 'organization' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="xl:col-span-7 glc-card p-6 space-y-5"
            noValidate
          >
            <div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Church Organization Profile
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                {canEdit
                  ? 'Fields left blank remain unconfigured until provided by an administrator.'
                  : 'Initialize the organization first or sign in as a headquarters administrator to edit.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="church-name" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Church Name
                </label>
                <input
                  id="church-name"
                  type="text"
                  disabled={!canEdit}
                  value={values.name}
                  onChange={(e) => setValues((p) => ({ ...p, name: e.target.value }))}
                  className={inputClass}
                />
                {errors.name && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.name}</p>}
              </div>

              <div>
                <label htmlFor="church-tagline" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Tagline
                </label>
                <input
                  id="church-tagline"
                  type="text"
                  disabled={!canEdit}
                  value={values.tagline}
                  onChange={(e) => setValues((p) => ({ ...p, tagline: e.target.value }))}
                  className={inputClass}
                />
                {errors.tagline && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.tagline}</p>}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="church-hq" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Headquarters Location
                </label>
                <input
                  id="church-hq"
                  type="text"
                  disabled={!canEdit}
                  value={values.headquartersLocation}
                  onChange={(e) =>
                    setValues((p) => ({ ...p, headquartersLocation: e.target.value }))
                  }
                  placeholder="City / address (optional)"
                  className={inputClass}
                />
                {errors.headquartersLocation && (
                  <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.headquartersLocation}</p>
                )}
              </div>

              <div>
                <label htmlFor="church-email" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Official Email
                </label>
                <input
                  id="church-email"
                  type="email"
                  disabled={!canEdit}
                  value={values.contactEmail}
                  onChange={(e) => setValues((p) => ({ ...p, contactEmail: e.target.value }))}
                  placeholder="office@example.org"
                  className={inputClass}
                />
                {errors.contactEmail && (
                  <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.contactEmail}</p>
                )}
              </div>

              <div>
                <label htmlFor="church-phone" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Official Telephone
                </label>
                <input
                  id="church-phone"
                  type="tel"
                  disabled={!canEdit}
                  value={values.contactPhone}
                  onChange={(e) => setValues((p) => ({ ...p, contactPhone: e.target.value }))}
                  placeholder="+233 ..."
                  className={inputClass}
                />
                {errors.contactPhone && (
                  <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.contactPhone}</p>
                )}
              </div>

              <div>
                <label htmlFor="church-website" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Website URL
                </label>
                <input
                  id="church-website"
                  type="url"
                  disabled={!canEdit}
                  value={values.website}
                  onChange={(e) => setValues((p) => ({ ...p, website: e.target.value }))}
                  placeholder="https://..."
                  className={inputClass}
                />
                {errors.website && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.website}</p>}
              </div>

              <div>
                <label htmlFor="church-logo" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Official Logo Path / URL
                </label>
                <input
                  id="church-logo"
                  type="text"
                  disabled={!canEdit}
                  value={values.logoUrl}
                  onChange={(e) => setValues((p) => ({ ...p, logoUrl: e.target.value }))}
                  className={inputClass}
                />
                {errors.logoUrl && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.logoUrl}</p>}
              </div>
            </div>

            {canEdit && (
              <div className="pt-2 flex justify-end">
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving…' : 'Save Organization Profile'}
                </Button>
              </div>
            )}
          </form>

          <div className="xl:col-span-5 space-y-5">
            <section className="glc-card p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Official Brand Identity
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
                  <Lock className="h-3.5 w-3.5" />
                  Locked
                </span>
              </div>

              <div className="rounded-lg border border-[#FEBF29]/45 bg-[#F5F7F5] dark:bg-white/95 p-5 flex items-center justify-center">
                <BrandLogo src={values.logoUrl} size="lg" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-[#E2E8E2] dark:border-[#20372A] rounded-lg p-3">
                  <div
                    className="h-8 w-full rounded-md mb-2"
                    style={{ backgroundColor: BRAND_COLORS.green }}
                  />
                  <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Primary Green</p>
                  <p className="text-[#64748B] dark:text-[#9BB0A3] tabular-nums">#06602B · 6, 96, 43</p>
                </div>
                <div className="border border-[#E2E8E2] dark:border-[#20372A] rounded-lg p-3">
                  <div
                    className="h-8 w-full rounded-md mb-2"
                    style={{ backgroundColor: BRAND_COLORS.gold }}
                  />
                  <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Primary Gold</p>
                  <p className="text-[#64748B] dark:text-[#9BB0A3] tabular-nums">#FEBF29 · 254, 191, 41</p>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-[#64748B] dark:text-[#9BB0A3]">Brand Typeface</p>
                  <p className="mt-0.5 font-semibold text-[#172B18] dark:text-[#EFF6F1]">Plus Jakarta Sans</p>
                </div>
                <div>
                  <p className="text-[#64748B] dark:text-[#9BB0A3]">Default Currency</p>
                  <p className="mt-0.5 font-semibold text-[#172B18] dark:text-[#EFF6F1]">Ghana Cedi (GH₵)</p>
                </div>
              </div>
            </section>

            <section className="glc-card p-4 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    Data Protection &amp; Governance
                  </h2>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                    Aligned with Ghana’s Data Protection Act, 2012 (Act 843). Sensitive records
                    remain isolated per branch via server-side security controls.
                  </p>
                </div>
              </div>

              <ul className="space-y-2.5 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A] text-xs text-[#172B18] dark:text-[#EFF6F1]">
                {[
                  `Dynamic branches loaded: ${branchCount} authorized`,
                  'Email verification enforced on privileged writes',
                  'Segregation of duties enforced on finance approvals',
                  'No hard deletes on member, branch, or ledger records',
                  'CSV exports neutralized against formula injection',
                  `Immutable audit entries recorded in scope: ${auditCount}`,
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094] shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: Super Admin Only — Admin Access & Technical Infrastructure */}
      {activeTab === 'admin-access' && superAdmin && (
        <div className="space-y-6">
          <AdminAccessSettingsCard onSessionsRevoked={onAdminSessionsRevoked} />

          <TechnicalDetailsAccordion profile={profile}>
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-4 space-y-2 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Notification &amp; Email Automation</p>
                <p>
                  Birthday cron endpoint:{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] text-[#172B18] dark:text-[#EFF6F1] font-mono">
                    POST /api/cron/birthdays
                  </code>{' '}
                  (protected by <code>CRON_SECRET</code>, daily 6:00 AM Africa/Accra).
                </p>
                <p>
                  Transactional email env vars: <code>BREVO_API_KEY</code>, <code>BREVO_SENDER_EMAIL</code>,{' '}
                  <code>BREVO_SENDER_NAME</code> · Web push env vars: <code>ONESIGNAL_APP_ID</code>,{' '}
                  <code>ONESIGNAL_REST_API_KEY</code>.
                </p>
              </div>

              {isImageAdmin && (
                <section className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <ImageIcon className="h-5 w-5 text-[#06602B] dark:text-[#FEBF29] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                          ImageKit Profile Image Hosting &amp; Usage
                        </h3>
                        <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                          Profile photos use ImageKit Free tier (up to 5 MB JPG/PNG/WebP per upload).
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <SoftStatusLabel
                        tone={
                          imagekitUsage?.configured
                            ? imagekitUsage.apiReachable
                              ? 'green'
                              : 'gold'
                            : 'slate'
                        }
                      >
                        {imagekitUsage?.configured
                          ? imagekitUsage.apiReachable
                            ? 'Connected'
                            : 'Configured'
                          : 'Not Configured'}
                      </SoftStatusLabel>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={loadingImagekit}
                        onClick={() => void loadImagekitUsage()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Refresh Usage
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3.5">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Active Photos (ImageKit)</p>
                      <p className="mt-1 text-xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                        {imagekitUsage ? imagekitUsage.activeFilesCount : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3.5">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Total Image Size</p>
                      <p className="mt-1 text-xl font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
                        {imagekitUsage
                          ? imagekitUsage.totalSizeBytes >= 1024 * 1024
                            ? `${(imagekitUsage.totalSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                            : `${Math.round(imagekitUsage.totalSizeBytes / 1024)} KB`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3.5">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Member / User Refs</p>
                      <p className="mt-1 text-xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                        {imagekitUsage
                          ? `${imagekitUsage.memberPhotoCount} / ${imagekitUsage.userPhotoCount}`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3.5">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Logged Uploads</p>
                      <p className="mt-1 text-xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                        {imagekitUsage?.sqlSummary.available
                          ? imagekitUsage.sqlSummary.uploadedCount
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-3.5">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Failed Uploads</p>
                      <p
                        className={`mt-1 text-xl font-bold tabular-nums ${
                          (imagekitUsage?.sqlSummary.failedCount || 0) > 0
                            ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                            : 'text-[#172B18] dark:text-[#EFF6F1]'
                        }`}
                      >
                        {imagekitUsage?.sqlSummary.available
                          ? imagekitUsage.sqlSummary.failedCount
                          : '—'}
                      </p>
                    </div>
                  </div>

                  {imagekitUsage && !imagekitUsage.configured && (
                    <div className="rounded-xl border border-[#FEBF29] dark:border-[#FEBF29]/45 bg-[#FFF8E3] dark:bg-[#2B220A] px-4 py-3 text-xs text-[#8A6100] dark:text-[#FDE68A]">
                      Set <code>IMAGEKIT_PUBLIC_KEY</code>, <code>IMAGEKIT_PRIVATE_KEY</code>, and{' '}
                      <code>IMAGEKIT_URL_ENDPOINT</code> on the server to enable profile photo uploads.
                    </div>
                  )}

                  <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5] dark:bg-[#15241B] px-4 py-3 flex items-start gap-2.5 text-[11px] text-[#475569] dark:text-[#B4C6BB]">
                    <HardDrive className="h-4 w-4 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p>
                        <strong className="text-[#172B18] dark:text-[#EFF6F1]">Access &amp; Privacy Notice:</strong>{' '}
                        {imagekitUsage?.privacyNote ||
                          'ImageKit Free CDN delivery URLs are publicly accessible if someone holds the exact URL. All upload auth signatures, replacements, deletions, and member directory reads are strictly authenticated and role-restricted.'}
                      </p>
                      {imagekitUsage?.urlEndpoint && (
                        <p className="text-[#64748B] dark:text-[#9BB0A3]">
                          Endpoint: <code>{imagekitUsage.urlEndpoint}</code> · Folder:{' '}
                          <code>{imagekitUsage.folderPrefix}</code>
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              )}
            </div>
          </TechnicalDetailsAccordion>
        </div>
      )}
    </div>
  );
}
