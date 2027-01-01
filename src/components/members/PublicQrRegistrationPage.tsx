import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import {
  DEFAULT_DEPARTMENT_INTERESTS,
  isBatchSessionActive,
} from '../../lib/memberRegistration';
import {
  fetchBatchByToken,
  fetchPublicBranchCode,
  submitPublicQrRegistration,
} from '../../services/registrationService';
import type { MemberGender } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';

interface PublicQrRegistrationPageProps {
  mode: 'batch' | 'single';
  tokenOrBranchCode: string;
}

interface ResolvedTarget {
  source: 'api' | 'firestore';
  branchId: string;
  branchCode: string;
  branchName: string;
  batchToken?: string;
  batchTitle?: string;
  departmentNames: string[];
}

interface ConfirmationState {
  fullName: string;
  branchName: string;
  referenceCode: string;
  duplicate: boolean;
}

const inputClass =
  'w-full h-11 px-3.5 rounded-xl border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]';

const DEFAULT_ERROR_MESSAGE =
  'This QR link is invalid or has closed. Please contact an usher or church desk for assistance.';

function makeLocalReference(branchCode: string): string {
  const clean = (branchCode || 'GLC').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'GLC';
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `REG-${clean}-${ts}${rand}`;
}

export function PublicQrRegistrationPage({
  mode,
  tokenOrBranchCode,
}: PublicQrRegistrationPageProps) {
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<ResolvedTarget | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(true);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState<MemberGender>('unspecified');
  const [departmentOfInterest, setDepartmentOfInterest] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);

  useEffect(() => {
    let active = true;
    const cleanKey = tokenOrBranchCode.trim();

    const load = async () => {
      setLoading(true);
      setErrorMessage(null);
      setTarget(null);
      setConfirmation(null);

      if (!cleanKey) {
        if (active) {
          setErrorMessage(DEFAULT_ERROR_MESSAGE);
          setLoading(false);
        }
        return;
      }

      try {
        if (mode === 'batch') {
          const resp = await fetch(`/api/public/register/batch/${encodeURIComponent(cleanKey)}`, {
            headers: { Accept: 'application/json' },
          });

          if (resp.ok) {
            const data = (await resp.json()) as {
              token: string;
              title: string;
              branchId: string;
              branchCode: string;
              branchName: string;
              departmentNames?: string[];
            };
            if (!active) return;
            setTarget({
              source: 'api',
              branchId: data.branchId,
              branchCode: data.branchCode,
              branchName: data.branchName,
              batchToken: data.token,
              batchTitle: data.title,
              departmentNames:
                data.departmentNames && data.departmentNames.length > 0
                  ? data.departmentNames
                  : [...DEFAULT_DEPARTMENT_INTERESTS],
            });
            return;
          }

          // Closed or expired batch -> immediately show Error State (no fallback)
          if (resp.status === 410) {
            if (active) setErrorMessage(DEFAULT_ERROR_MESSAGE);
            return;
          }

          // For 404 or 503, check Firestore fallback for legacy sessions created before SQL sync
          const found = await fetchBatchByToken(cleanKey);
          if (!active) return;
          if (!found || !isBatchSessionActive(found)) {
            setErrorMessage(DEFAULT_ERROR_MESSAGE);
            return;
          }
          const branchDir = await fetchPublicBranchCode(found.branchCode);
          if (!active) return;
          setTarget({
            source: 'firestore',
            branchId: found.branchId,
            branchCode: found.branchCode,
            branchName: found.branchName,
            batchToken: found.token,
            batchTitle: found.title,
            departmentNames:
              branchDir?.departmentNames && branchDir.departmentNames.length > 0
                ? branchDir.departmentNames
                : [...DEFAULT_DEPARTMENT_INTERESTS],
          });
        } else {
          const resp = await fetch(
            `/api/public/register/single?branch=${encodeURIComponent(cleanKey)}`,
            { headers: { Accept: 'application/json' } }
          );

          if (resp.ok) {
            const data = (await resp.json()) as {
              branchId: string;
              branchCode: string;
              branchName: string;
              departmentNames?: string[];
            };
            if (!active) return;
            setTarget({
              source: 'api',
              branchId: data.branchId,
              branchCode: data.branchCode,
              branchName: data.branchName,
              departmentNames:
                data.departmentNames && data.departmentNames.length > 0
                  ? data.departmentNames
                  : [...DEFAULT_DEPARTMENT_INTERESTS],
            });
            return;
          }

          // Firestore fallback for legacy branch directory entries
          const foundBranch = await fetchPublicBranchCode(cleanKey);
          if (!active) return;
          if (!foundBranch || foundBranch.status !== 'active') {
            setErrorMessage(DEFAULT_ERROR_MESSAGE);
            return;
          }
          setTarget({
            source: 'firestore',
            branchId: foundBranch.branchId,
            branchCode: foundBranch.branchCode,
            branchName: foundBranch.branchName,
            departmentNames:
              foundBranch.departmentNames && foundBranch.departmentNames.length > 0
                ? foundBranch.departmentNames
                : [...DEFAULT_DEPARTMENT_INTERESTS],
          });
        }
      } catch {
        if (active) {
          setErrorMessage(DEFAULT_ERROR_MESSAGE);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [mode, tokenOrBranchCode]);

  const handleResetForm = () => {
    setConfirmation(null);
    setFormError(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setGender('unspecified');
    setDepartmentOfInterest('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || submitting) return;
    setFormError(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (trimmedPhone.replace(/\D+/g, '').length < 6) {
      setFormError('Please enter a valid phone number.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      if (target.source === 'api') {
        const endpoint =
          mode === 'batch' && target.batchToken
            ? `/api/public/register/batch/${encodeURIComponent(target.batchToken)}`
            : '/api/public/register/single';
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            branchCode: target.branchCode,
            fullName: trimmedName,
            phone: trimmedPhone,
            email: trimmedEmail,
            gender,
            departmentOfInterest,
          }),
        });

        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          referenceCode?: string;
          branchName?: string;
          duplicate?: boolean;
          error?: string;
        };

        if (resp.status === 404 || resp.status === 410) {
          setErrorMessage(DEFAULT_ERROR_MESSAGE);
          setTarget(null);
          return;
        }
        if (!resp.ok || !data.ok) {
          setFormError(data.error || 'Could not save your registration. Please try again.');
          return;
        }

        setConfirmation({
          fullName: trimmedName,
          branchName: data.branchName || target.branchName,
          referenceCode: data.referenceCode || makeLocalReference(target.branchCode),
          duplicate: Boolean(data.duplicate),
        });
      } else {
        await submitPublicQrRegistration({
          source: mode === 'batch' ? 'BATCH_QR' : 'SINGLE_QR',
          branchId: target.branchId,
          branchCode: target.branchCode,
          batchToken: mode === 'batch' ? target.batchToken : undefined,
          fullName: trimmedName,
          phone: trimmedPhone,
          email: trimmedEmail,
          gender,
          departmentOfInterest,
        });

        setConfirmation({
          fullName: trimmedName,
          branchName: target.branchName,
          referenceCode: makeLocalReference(target.branchCode),
          duplicate: false,
        });
      }
    } catch {
      setFormError('Could not complete your registration. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // STATE 1 — Standalone Friendly Error Screen (zero portal/login links)
  if (!loading && (errorMessage || !target)) {
    return (
      <div className="min-h-screen w-full bg-[#F5F7F5] dark:bg-[#08100B] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-3xl shadow-xl overflow-hidden w-full max-w-md mx-auto">
          <div className="bg-[#06602B] border-b-4 border-[#FEBF29] px-6 py-5 flex items-center justify-center">
            <div className="bg-white rounded-xl px-3.5 py-2 inline-flex">
              <BrandLogo size="xs" className="w-[116px]" />
            </div>
          </div>
          <div className="px-6 py-10 text-center space-y-4">
            <div className="mx-auto h-14 w-14 rounded-full bg-[#FEF2F2] dark:bg-[#2A1415] text-[#B91C1C] dark:text-[#FCA5A5] flex items-center justify-center">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h1 className="text-xl font-bold text-[#172B18] dark:text-[#EFF6F1]">Registration Unavailable</h1>
            <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              {errorMessage || DEFAULT_ERROR_MESSAGE}
            </p>
            <p className="pt-2 text-xs text-[#06602B] dark:text-[#5EE094] font-medium">
              {CHURCH_NAME} · {CHURCH_TAGLINE}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const cardBody = (
    <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-3xl shadow-xl overflow-hidden w-full max-w-md mx-auto">
      <div className="bg-[#06602B] border-b-4 border-[#FEBF29] px-6 py-5 flex items-center justify-between gap-3">
        <div className="bg-white rounded-xl px-3 py-1.5 inline-flex">
          <BrandLogo size="xs" className="w-[104px]" />
        </div>
        {mode === 'single' && !loading && target && (
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            aria-label="Close registration form"
            className="h-8 w-8 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="p-6">
        {loading ? (
          <div className="py-12 flex flex-col items-center gap-3 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            <Loader2 className="h-6 w-6 animate-spin text-[#06602B] dark:text-[#5EE094]" />
            <span>Opening registration form…</span>
          </div>
        ) : confirmation ? (
          // STATE 3 — Confirmation Screen (zero portal/login links)
          <div className="py-6 text-center space-y-4">
            <div className="mx-auto h-14 w-14 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h1 className="text-xl font-bold text-[#172B18] dark:text-[#EFF6F1]">You&apos;re Registered!</h1>
            <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              Welcome, <strong className="text-[#172B18] dark:text-[#EFF6F1]">{confirmation.fullName}</strong>. Your
              registration for <strong className="text-[#172B18] dark:text-[#EFF6F1]">{confirmation.branchName}</strong>{' '}
              has been received successfully.
            </p>
            <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5] dark:bg-[#15241B] px-4 py-3 text-center">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                Reference Code
              </p>
              <p className="text-base font-bold font-mono text-[#06602B] dark:text-[#5EE094] mt-0.5 tracking-wide">
                {confirmation.referenceCode}
              </p>
            </div>
            {confirmation.duplicate && (
              <div className="rounded-xl border border-[#FEBF29]/70 bg-[#FFF8E3] dark:bg-[#261E0A] px-3.5 py-2.5 text-xs text-[#8A6100] dark:text-[#FEBF29]">
                We noticed a matching phone or email already on file for this branch. Our church
                desk will review and avoid duplicate entries.
              </div>
            )}
            <p className="text-xs text-[#06602B] dark:text-[#5EE094] font-medium">
              {CHURCH_NAME} · {CHURCH_TAGLINE}
            </p>
            <div className="pt-2">
              <Button variant="outline" className="w-full h-11" onClick={handleResetForm}>
                Register Another Person
              </Button>
            </div>
          </div>
        ) : (
          // STATE 2 — Mobile-First Registration Form
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#06602B] dark:text-[#5EE094]">
                {CHURCH_NAME} · {target?.branchName}
              </p>
              <h1 className="text-lg font-bold text-[#172B18] dark:text-[#EFF6F1] mt-0.5">
                {mode === 'batch'
                  ? target?.batchTitle || 'Batch Registration'
                  : 'Member Self-Registration'}
              </h1>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                {mode === 'batch'
                  ? 'Please complete your details below to check in for this cohort.'
                  : 'Welcome to GraceLove Chapel! Kindly fill in your details below.'}
              </p>
            </div>

            {formError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#2A1415] border border-[#FECACA] dark:border-[#5C2022] px-3.5 py-2.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                {formError}
              </div>
            )}

            <div>
              <label htmlFor="qr-fullname" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                Full Name *
              </label>
              <input
                id="qr-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Kwame Mensah"
                autoComplete="name"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="qr-phone" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                Phone Number *
              </label>
              <input
                id="qr-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 024 123 4567"
                autoComplete="tel"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="qr-email" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                Email Address (optional)
              </label>
              <input
                id="qr-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qr-gender" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                  Gender
                </label>
                <select
                  id="qr-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as MemberGender)}
                  className={inputClass}
                >
                  <option value="unspecified">Prefer not to say</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>

              <div>
                <label htmlFor="qr-dept" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                  Department of Interest
                </label>
                <select
                  id="qr-dept"
                  value={departmentOfInterest}
                  onChange={(e) => setDepartmentOfInterest(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select (optional)</option>
                  {(target?.departmentNames || [...DEFAULT_DEPARTMENT_INTERESTS]).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Button type="submit" disabled={submitting} className="w-full h-11">
              {submitting ? 'Submitting…' : 'Complete Registration'}
            </Button>

            <p className="text-[11px] text-center text-[#64748B] dark:text-[#9BB0A3]">
              Protected under Ghana’s Data Protection Act, 2012 (Act 843).
            </p>
          </form>
        )}
      </div>
    </div>
  );

  // Single QR opens a clean pop-up modal over a simple church welcome screen
  if (mode === 'single') {
    return (
      <div className="min-h-screen w-full relative bg-gradient-to-br from-[#F5F7F5] via-white to-[#ECF4EF] dark:from-[#08100B] dark:via-[#0E1913] dark:to-[#13241A] flex items-center justify-center p-4">
        <div className="text-center space-y-5 max-w-md mx-auto">
          <div className="inline-flex bg-white rounded-2xl px-5 py-3 shadow-sm border border-[#E2E8E2]">
            <BrandLogo size="sm" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1]">Welcome to {CHURCH_NAME}</h2>
            <p className="text-sm text-[#64748B] dark:text-[#9BB0A3]">
              {target?.branchName || 'Member Self-Registration'} · {CHURCH_TAGLINE}
            </p>
          </div>
          {!modalOpen && (
            <Button onClick={() => setModalOpen(true)} className="h-11 px-6">
              Open Registration Form
            </Button>
          )}
        </div>

        {modalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Member self-registration modal"
            className="fixed inset-0 z-50 bg-[#172B18]/45 dark:bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          >
            {cardBody}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#F5F7F5] dark:bg-[#08100B] flex items-center justify-center p-4">
      {cardBody}
    </div>
  );
}
