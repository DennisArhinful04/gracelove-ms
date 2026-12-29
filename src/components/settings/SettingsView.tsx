import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, ShieldCheck, SlidersHorizontal, Vibrate } from 'lucide-react';
import { toast } from 'sonner';
import {
  BRAND_COLORS,
  CHURCH_NAME,
  CHURCH_TAGLINE,
  OFFICIAL_LOGO_PATH,
} from '../../lib/constants';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import type { MotionMode } from '../../lib/haptics';
import { canEditChurchSettings } from '../../lib/rbac';
import { validateChurchForm, type FieldErrors } from '../../lib/validation';
import type { Church, ChurchFormValues, UserProfile } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';

interface SettingsViewProps {
  church: Church | null;
  profile: UserProfile;
  branchCount?: number;
  auditCount?: number;
  onSaveChurch: (values: ChurchFormValues) => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5] disabled:text-[#64748B]';

export function SettingsView({
  church,
  profile,
  branchCount = 0,
  auditCount = 0,
  onSaveChurch,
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
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#172B18]">
          Organization & Brand Settings
        </h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Configure GraceLove Chapel organization contact details. Official brand colours and typography are protected against accidental changes.
        </p>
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
    </div>
  );
}
