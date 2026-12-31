import { useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  CheckCircle2,
  HardDrive,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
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
import type { MotionMode } from '../../lib/haptics';
import { canEditChurchSettings, isHQAdmin } from '../../lib/rbac';
import { validateChurchForm, type FieldErrors } from '../../lib/validation';
import {
  fetchMyDeviceTokens,
  fetchMyNotificationPreferences,
  getPushConfigurationStatus,
  registerCurrentDevicePushToken,
  saveMyNotificationPreferences,
  type PushRegistrationStatus,
} from '../../services/birthdayNotificationService';
import {
  fetchImageKitUsageReport,
  removeUserProfilePhoto,
  saveUserProfilePhoto,
  type ImageKitUsageReport,
} from '../../services/profilePhotoService';
import type {
  Church,
  ChurchFormValues,
  UserNotificationPreferences,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { ProfilePhotoUploader } from '../ui/ProfilePhotoUploader';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';

interface SettingsViewProps {
  church: Church | null;
  profile: UserProfile;
  branchCount?: number;
  auditCount?: number;
  onSaveChurch: (values: ChurchFormValues) => Promise<void>;
  onProfileUpdated?: (patch: Partial<UserProfile>) => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5] disabled:text-[#64748B]';

export function SettingsView({
  church,
  profile,
  branchCount = 0,
  auditCount = 0,
  onSaveChurch,
  onProfileUpdated,
}: SettingsViewProps) {
  const {
    prefs,
    systemPrefersReduced,
    effectiveReducedMotion,
    hapticsSupported,
    setHapticsEnabled,
    setMotionMode,
    haptic,
  } = useInteractionPreferences();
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

  // Personal Notification Preferences & Web Push state
  const [ntfPrefs, setNtfPrefs] = useState<UserNotificationPreferences>({
    birthdayRemindersEnabled: profile.notificationPreferences?.birthdayRemindersEnabled ?? true,
    pushNotificationsEnabled: profile.notificationPreferences?.pushNotificationsEnabled ?? true,
    inAppRemindersEnabled: profile.notificationPreferences?.inAppRemindersEnabled ?? true,
  });
  const [savingNtfPrefs, setSavingNtfPrefs] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>(() =>
    getPushConfigurationStatus()
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [deviceTokens, setDeviceTokens] = useState<
    Array<{ id: number; deviceLabel: string; platform: string; active: boolean; lastSeenAt: string; tokenPreview: string }>
  >([]);

  const isImageAdmin =
    isHQAdmin(profile) || profile.role === 'branch_pastor';
  const [imagekitUsage, setImagekitUsage] = useState<ImageKitUsageReport | null>(null);
  const [loadingImagekit, setLoadingImagekit] = useState(false);

  const loadImagekitUsage = async () => {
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
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      const [loadedPrefs, tokens] = await Promise.all([
        fetchMyNotificationPreferences(),
        fetchMyDeviceTokens(),
      ]);
      if (!active) return;
      setNtfPrefs(loadedPrefs);
      setDeviceTokens(tokens);
      setPushStatus((prev) => ({
        ...prev,
        tokenRegistered: tokens.some((t) => t.active),
      }));
    })();
    if (isImageAdmin) {
      void loadImagekitUsage();
    }
    return () => {
      active = false;
    };
  }, [profile.uid, isImageAdmin]);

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
      const status = await registerCurrentDevicePushToken(profile);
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

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Settings' },
        ]}
        title="Settings"
        description="Manage your profile photograph, notification preferences, GraceLove Chapel organization details, and interaction preferences."
      />

      {/* Personal Profile Photo & Notification Preferences Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-6 glc-card p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#172B18]">
              My Profile &amp; Photograph
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Signed in as <span className="font-medium text-[#172B18]">{profile.displayName}</span> ({profile.email}).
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
        </section>

        <section className="xl:col-span-6 glc-card p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="h-5 w-5 text-[#06602B] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-semibold text-[#172B18]">
                  Birthday &amp; Push Notifications
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Personalize your own reminders without affecting other leaders or critical admin alerts.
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

          <div className="space-y-3 pt-1 border-t border-[#E2E8E2]">
            {(
              [
                {
                  key: 'birthdayRemindersEnabled' as const,
                  title: 'Birthday reminders',
                  desc: 'Receive upcoming and day-of birthday alerts for members in your scope.',
                },
                {
                  key: 'inAppRemindersEnabled' as const,
                  title: 'In-app notification bell alerts',
                  desc: 'Show reminders inside the top navigation bell panel.',
                },
                {
                  key: 'pushNotificationsEnabled' as const,
                  title: 'Browser / mobile push alerts',
                  desc: 'Allow Firebase Cloud Messaging push alerts on your registered devices.',
                },
              ]
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 py-1 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#172B18]">{item.title}</p>
                  <p className="text-[11px] text-[#64748B]">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  disabled={savingNtfPrefs}
                  checked={ntfPrefs[item.key]}
                  onChange={(e) =>
                    void handleSaveNtfPrefs({ ...ntfPrefs, [item.key]: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#06602B] shrink-0 cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#172B18]">
                <Smartphone className="h-4 w-4 text-[#06602B]" />
                <span>Device Push Alerts</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={enablingPush}
                disabled={!pushStatus.supported || !pushStatus.configured}
                onClick={() => void handleEnablePush()}
              >
                {pushStatus.tokenRegistered ? 'Refresh Device Token' : 'Enable Push Notifications'}
              </Button>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">{pushStatus.message}</p>
            {deviceTokens.length > 0 && (
              <ul className="pt-1.5 border-t border-[#E2E8E2] space-y-1 text-[11px] text-[#475569]">
                {deviceTokens.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[#172B18]">{t.deviceLabel}</span>
                    <span className="text-[#64748B] tabular-nums shrink-0">{t.tokenPreview}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Church Profile Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-7 glc-card p-6 space-y-5"
          noValidate
        >
          <div>
            <h2 className="text-base font-semibold text-[#172B18]">
              Church Organization Profile
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {canEdit
                ? 'Fields left blank remain unconfigured until provided by an administrator.'
                : 'Initialize the organization first or sign in as a headquarters administrator to edit.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="church-name" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
              {errors.name && <p className="mt-1 text-xs text-[#B91C1C]">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="church-tagline" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
              {errors.tagline && <p className="mt-1 text-xs text-[#B91C1C]">{errors.tagline}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="church-hq" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
                <p className="mt-1 text-xs text-[#B91C1C]">{errors.headquartersLocation}</p>
              )}
            </div>

            <div>
              <label htmlFor="church-email" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
                <p className="mt-1 text-xs text-[#B91C1C]">{errors.contactEmail}</p>
              )}
            </div>

            <div>
              <label htmlFor="church-phone" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
                <p className="mt-1 text-xs text-[#B91C1C]">{errors.contactPhone}</p>
              )}
            </div>

            <div>
              <label htmlFor="church-website" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
              {errors.website && <p className="mt-1 text-xs text-[#B91C1C]">{errors.website}</p>}
            </div>

            <div>
              <label htmlFor="church-logo" className="block text-xs font-medium text-[#172B18] mb-1.5">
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
              {errors.logoUrl && <p className="mt-1 text-xs text-[#B91C1C]">{errors.logoUrl}</p>}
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

        {/* Brand Tokens & Data Protection */}
        <div className="xl:col-span-5 space-y-5">
          <section className="glc-card p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[#172B18]">
                Official Brand Identity
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B]">
                <Lock className="h-3.5 w-3.5" />
                Locked
              </span>
            </div>

            <div className="rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] p-5 flex items-center justify-center">
              <BrandLogo src={values.logoUrl} size="lg" />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="border border-[#E2E8E2] rounded-lg p-3">
                <div
                  className="h-8 w-full rounded-md mb-2"
                  style={{ backgroundColor: BRAND_COLORS.green }}
                />
                <p className="font-semibold text-[#172B18]">Primary Green</p>
                <p className="text-[#64748B] tabular-nums">#06602B · 6, 96, 43</p>
              </div>
              <div className="border border-[#E2E8E2] rounded-lg p-3">
                <div
                  className="h-8 w-full rounded-md mb-2"
                  style={{ backgroundColor: BRAND_COLORS.gold }}
                />
                <p className="font-semibold text-[#172B18]">Primary Gold</p>
                <p className="text-[#64748B] tabular-nums">#FEBF29 · 254, 191, 41</p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E2E8E2] grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[#64748B]">Exclusive Typeface</p>
                <p className="mt-0.5 font-semibold text-[#172B18]">Inter (400–700)</p>
              </div>
              <div>
                <p className="text-[#64748B]">Default Currency</p>
                <p className="mt-0.5 font-semibold text-[#172B18]">Ghana Cedi (GH₵)</p>
              </div>
            </div>
          </section>

          <section className="glc-card p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-[#06602B] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#172B18]">
                  Data Protection & Production Readiness
                </h2>
                <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                  Aligned with Ghana’s Data Protection Act, 2012 (Act 843). Sensitive records
                  remain isolated per branch server-side via Cloud Firestore Security Rules.
                </p>
              </div>
            </div>

            <ul className="space-y-2.5 pt-2 border-t border-[#E2E8E2] text-xs text-[#172B18]">
              {[
                `Dynamic branches loaded: ${branchCount} authorized`,
                'Email verification enforced on privileged writes',
                'Segregation of duties enforced on finance approvals',
                'No hard deletes on member, branch, or ledger records',
                'CSV exports neutralized against formula injection',
                `Immutable audit entries recorded in scope: ${auditCount}`,
              ].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#06602B] shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="glc-card p-6 space-y-4">
            <div className="flex items-start gap-3">
              <SlidersHorizontal className="h-5 w-5 text-[#06602B] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#172B18]">
                  Motion & Haptic Experience
                </h2>
                <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                  Personalize interface animations and subtle tactile feedback. Preferences are saved locally on this browser and respect your device accessibility settings.
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#E2E8E2]">
              <div>
                <p className="text-xs font-medium text-[#172B18] mb-2">Animation Preference</p>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2]">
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
                          ? 'bg-white text-[#06602B] shadow-xs'
                          : 'text-[#64748B] hover:text-[#172B18]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-[#64748B]">
                  Active mode: {effectiveReducedMotion ? 'Reduced motion' : 'Standard fluid motion'}
                  {systemPrefersReduced && prefs.motionMode === 'system' ? ' (from device settings)' : ''}
                </p>
              </div>

              <div className="pt-2 border-t border-[#E2E8E2] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#172B18] flex items-center gap-1.5">
                    <Vibrate className="h-3.5 w-3.5 text-[#06602B]" />
                    Haptic Feedback
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    {hapticsSupported
                      ? 'Supported by this device via Web Vibration API.'
                      : 'Not supported on this browser/device; visual feedback remains active.'}
                  </p>
                </div>

                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={prefs.hapticsEnabled}
                    onChange={(e) => setHapticsEnabled(e.target.checked)}
                    className="sr-only peer"
                    aria-label="Enable haptic feedback"
                  />
                  <div className="w-10 h-6 bg-[#CDD7CD] rounded-full peer peer-checked:bg-[#06602B] peer-focus-visible:ring-2 peer-focus-visible:ring-[#06602B]/30 after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
                </label>
              </div>

              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const fired = haptic('success');
                    toast.info(
                      fired
                        ? 'Test haptic pulse triggered.'
                        : prefs.hapticsEnabled
                        ? 'Visual feedback active (hardware vibration unavailable on this device).'
                        : 'Haptic feedback is currently disabled.'
                    );
                  }}
                >
                  Test Feedback
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>

      {isImageAdmin && (
        <section className="glc-card p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ImageIcon className="h-5 w-5 text-[#06602B] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-semibold text-[#172B18]">
                  ImageKit Profile Image Hosting &amp; Usage
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Profile photos use ImageKit Free tier (up to 5 MB JPG/PNG/WebP per upload) instead of Firebase Storage.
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

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5">
              <p className="text-[11px] font-medium text-[#64748B]">Active Photos (ImageKit)</p>
              <p className="mt-1 text-xl font-bold text-[#172B18] tabular-nums">
                {imagekitUsage ? imagekitUsage.activeFilesCount : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5">
              <p className="text-[11px] font-medium text-[#64748B]">Total Image Size</p>
              <p className="mt-1 text-xl font-bold text-[#06602B] tabular-nums">
                {imagekitUsage
                  ? imagekitUsage.totalSizeBytes >= 1024 * 1024
                    ? `${(imagekitUsage.totalSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                    : `${Math.round(imagekitUsage.totalSizeBytes / 1024)} KB`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5">
              <p className="text-[11px] font-medium text-[#64748B]">Member / User Refs</p>
              <p className="mt-1 text-xl font-bold text-[#172B18] tabular-nums">
                {imagekitUsage
                  ? `${imagekitUsage.memberPhotoCount} / ${imagekitUsage.userPhotoCount}`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5">
              <p className="text-[11px] font-medium text-[#64748B]">Logged Uploads</p>
              <p className="mt-1 text-xl font-bold text-[#172B18] tabular-nums">
                {imagekitUsage?.sqlSummary.available
                  ? imagekitUsage.sqlSummary.uploadedCount
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-3.5">
              <p className="text-[11px] font-medium text-[#64748B]">Failed Uploads</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  (imagekitUsage?.sqlSummary.failedCount || 0) > 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#172B18]'
                }`}
              >
                {imagekitUsage?.sqlSummary.available
                  ? imagekitUsage.sqlSummary.failedCount
                  : '—'}
              </p>
            </div>
          </div>

          {imagekitUsage && !imagekitUsage.configured && (
            <div className="rounded-xl border border-[#FEBF29] bg-[#FFF8E3] px-4 py-3 text-xs text-[#8A6100]">
              Set <code>IMAGEKIT_PUBLIC_KEY</code>, <code>IMAGEKIT_PRIVATE_KEY</code>, and{' '}
              <code>IMAGEKIT_URL_ENDPOINT</code> on the server to enable profile photo uploads.
            </div>
          )}

          {imagekitUsage?.apiError && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
              ImageKit Media API reported: {imagekitUsage.apiError}
            </div>
          )}

          <div className="rounded-xl border border-[#E2E8E2] bg-[#F5F7F5] px-4 py-3 flex items-start gap-2.5 text-[11px] text-[#475569]">
            <HardDrive className="h-4 w-4 text-[#06602B] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>
                <strong className="text-[#172B18]">Access &amp; Privacy Notice:</strong>{' '}
                {imagekitUsage?.privacyNote ||
                  'ImageKit Free CDN delivery URLs are publicly accessible if someone holds the exact URL. All upload auth signatures, replacements, deletions, and member directory reads are strictly authenticated and role-restricted.'}
              </p>
              {imagekitUsage?.urlEndpoint && (
                <p className="text-[#64748B]">
                  Endpoint: <code>{imagekitUsage.urlEndpoint}</code> · Folder:{' '}
                  <code>{imagekitUsage.folderPrefix}</code>
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
