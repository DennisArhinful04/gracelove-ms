import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { BrandLogo } from '../ui/BrandLogo';

interface LegalPageProps {
  type: 'privacy' | 'terms';
}

export function LegalPage({ type }: LegalPageProps) {
  const isPrivacy = type === 'privacy';
  const lastUpdated = 'January 2, 2027';

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] text-[#172B18] dark:text-[#EFF6F1] flex flex-col">
      <header className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15]">
        <div className="max-w-3xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1">
            <BrandLogo size="sm" />
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Portal
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-5 py-10">
        <article className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden shadow-xs">
          <div className="h-1.5 w-full bg-[#06602B] relative">
            <div className="h-full w-1/3 bg-[#FEBF29]" />
          </div>

          <div className="p-6 sm:p-10 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-xl bg-[#ECF4EF] dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094] flex items-center justify-center shrink-0">
                {isPrivacy ? <ShieldCheck className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-[-0.02em]">
                  {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
                </h1>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                  {CHURCH_NAME} Church Management System · Last updated {lastUpdated}
                </p>
              </div>
            </div>

            {isPrivacy ? (
              <div className="space-y-5 text-sm leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    1. Purpose & Data Protection Commitment
                  </h2>
                  <p>
                    The {CHURCH_NAME} Church Management System (ChMS) supports church administration,
                    member care, branch coordination, event registration, attendance, and authorized
                    stewardship records across {CHURCH_NAME} branches. Personal information is handled
                    in alignment with Ghana&apos;s Data Protection Act, 2012 (Act 843).
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    2. Information We Collect
                  </h2>
                  <p>
                    When you sign in or register through our portal, we may collect your name, email
                    address, phone number, profile photograph, branch affiliation, department
                    participation, attendance history, event RSVP details, and authorized church
                    administrative records submitted by you or an approved church officer.
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    3. How Information Is Used
                  </h2>
                  <p>
                    Your data is used solely for church operations: authenticating your account,
                    enforcing role- and branch-based permissions, managing member directories and
                    departments, recording attendance and events, sending approved church notices
                    and birthday greetings, and maintaining administrative audit logs.
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    4. Data Sharing & Security
                  </h2>
                  <p>
                    We do not sell, rent, or trade member information to third parties. Access to
                    records is restricted to authorized {CHURCH_NAME} personnel based on their assigned
                    role and branch. Data is processed using encrypted HTTPS connections and trusted
                    infrastructure providers solely to run the portal (authentication, database,
                    email delivery, push notifications, and profile image hosting).
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    5. Your Rights & Contact
                  </h2>
                  <p>
                    You may request access to, correction of, or removal of your personal information
                    (or withdraw from non-essential church email/push notices) by contacting your
                    Branch Pastor or church headquarters administrator.
                  </p>
                </section>
              </div>
            ) : (
              <div className="space-y-5 text-sm leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    1. Authorized Use
                  </h2>
                  <p>
                    This portal is operated exclusively for {CHURCH_NAME} members, church officers,
                    pastors, and administrators. New accounts remain pending until reviewed and
                    approved by an authorized administrator.
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    2. Account Responsibility
                  </h2>
                  <p>
                    You are responsible for keeping your login credentials secure and using the
                    portal only for legitimate church administration and fellowship activities.
                    Administrative actions are recorded in an immutable audit log.
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    3. Confidentiality of Church Records
                  </h2>
                  <p>
                    Authorized officers must treat member contact details, pastoral notes, attendance,
                    and financial records as strictly confidential and must not copy, export, or
                    share them outside approved church duties.
                  </p>
                </section>

                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    4. Suspension & Updates
                  </h2>
                  <p>
                    {CHURCH_NAME} headquarters may suspend or revoke portal access if an account is
                    misused or no longer holds an active role. These terms may be updated as church
                    policies evolve.
                  </p>
                </section>
              </div>
            )}

            <div className="pt-5 border-t border-[#E2E8E2] dark:border-[#20372A] flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <div className="flex items-center gap-4">
                <a
                  href="/privacy"
                  className={isPrivacy ? 'font-semibold text-[#06602B] dark:text-[#5EE094]' : 'hover:underline'}
                >
                  Privacy Policy
                </a>
                <a
                  href="/terms"
                  className={!isPrivacy ? 'font-semibold text-[#06602B] dark:text-[#5EE094]' : 'hover:underline'}
                >
                  Terms of Service
                </a>
              </div>
              <span>{CHURCH_TAGLINE}</span>
            </div>
          </div>
        </article>
      </main>
    </div>
  );
}
