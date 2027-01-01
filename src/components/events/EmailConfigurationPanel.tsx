import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BREVO_FREE_DAILY_LIMIT,
  PRIORITY_LABELS,
  isConsumerFreemailDomain,
} from '../../lib/emailQuotaQueue';
import { isSuperAdmin } from '../../lib/rbac';
import { formatTimestamp } from '../../lib/utils';
import {
  registerBrevoWebhook,
  sendTestEventEmail,
  verifyBrevoConnection,
  type BrevoConnectionCheckResult,
} from '../../services/eventAutomationService';
import type {
  Church,
  ChurchEvent,
  EmailProviderStatus,
  EmailQueueItem,
  EmailQuotaSummary,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';

interface EmailConfigurationPanelProps {
  church: Church | null;
  profile: UserProfile;
  providerStatus: EmailProviderStatus | null;
  quotaSummary: EmailQuotaSummary;
  queueItems: EmailQueueItem[];
  failedTotal: number;
  lastDeliveredAt: string | null;
  sampleEvent: ChurchEvent;
  sampleBranchName: string;
  onProcessQueue: () => Promise<void>;
  processingQueue: boolean;
  onRefresh: () => Promise<void>;
}

const QUEUE_STATUS_CLASS: Record<EmailQueueItem['status'], string> = {
  queued: 'text-[#8A6100] dark:text-[#FEBF29] font-semibold',
  deferred_quota: 'text-[#8A6100] dark:text-[#FEBF29] font-semibold',
  awaiting_provider: 'text-[#8A6100] dark:text-[#FEBF29] font-medium',
  processing: 'text-[#06602B] dark:text-[#5EE094]',
  sent: 'text-[#06602B] dark:text-[#5EE094] font-semibold',
  failed: 'text-[#B91C1C] dark:text-[#FCA5A5] font-semibold',
};

export function EmailConfigurationPanel({
  church,
  profile,
  providerStatus,
  quotaSummary,
  queueItems,
  failedTotal,
  lastDeliveredAt,
  sampleEvent,
  sampleBranchName,
  onProcessQueue,
  processingQueue,
  onRefresh,
}: EmailConfigurationPanelProps) {
  const [checking, setChecking] = useState(false);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [checkResult, setCheckResult] = useState<BrevoConnectionCheckResult | null>(null);
  const [testEmail, setTestEmail] = useState(profile.email);
  const [sendingTest, setSendingTest] = useState(false);
  const superAdmin = isSuperAdmin(profile);

  if (!superAdmin) {
    return null;
  }

  const pendingQueue = queueItems.filter(
    (q) => q.status === 'queued' || q.status === 'deferred_quota' || q.status === 'awaiting_provider'
  );

  const usedPct = Math.min(
    100,
    Math.round((quotaSummary.sentToday / Math.max(1, quotaSummary.dailyLimit)) * 100)
  );

  const isOperational = Boolean(
    providerStatus?.configured && providerStatus.lastTestSentAt
  );

  const handleTestConnection = async () => {
    setChecking(true);
    try {
      const res = await verifyBrevoConnection();
      setCheckResult(res);
      if (res.connected && res.senderActive) {
        toast.success('Connected to Brevo and verified active sender.');
      } else if (res.connected) {
        toast.warning(res.message || 'Connected to Brevo, verify your sender email.');
      } else {
        toast.error(res.error || 'Brevo connection test failed.');
      }
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to test Brevo connection.');
    } finally {
      setChecking(false);
    }
  };

  const handleRegisterWebhook = async () => {
    setRegisteringWebhook(true);
    try {
      const res = await registerBrevoWebhook();
      if (res.ok) {
        toast.success(
          res.updated
            ? `Updated Brevo transactional webhook (${res.url}).`
            : `Registered Brevo transactional webhook (${res.url}).`
        );
        await handleTestConnection();
      } else {
        toast.error(res.error || 'Could not register Brevo transactional webhook.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Webhook registration failed.');
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const handleSendTest = async () => {
    const email = testEmail.trim();
    if (!email) return;
    setSendingTest(true);
    try {
      const res = await sendTestEventEmail({
        toEmail: email,
        event: sampleEvent,
        church,
        branchName: sampleBranchName,
        sentTodayBaseline: quotaSummary.sentToday,
      });
      if (res.accepted) {
        toast.success(`Real test email accepted by Brevo for ${email}.`);
        await onRefresh();
      } else {
        toast.error(res.error || 'Brevo could not send the test email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test email request failed.');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Honest Operational Banner */}
      {!providerStatus?.configured ? (
        <div className="rounded-xl border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3.5 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#8A6100] dark:text-[#FEBF29]">
              Email delivery is not yet operational
            </p>
            <p className="text-xs text-[#8A6100]/90 dark:text-[#FEBF29]/85 leading-relaxed">
              Brevo credentials are not configured on the backend yet. Add <code>BREVO_API_KEY</code> and a verified <code>EMAIL_FROM_ADDRESS</code>, run a connection check, and send a real test email before relying on live delivery. Queued emails are safely preserved.
            </p>
          </div>
        </div>
      ) : !isOperational ? (
        <div className="rounded-xl border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3.5 flex items-start gap-3">
          <Clock className="h-5 w-5 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#8A6100] dark:text-[#FEBF29]">
              Brevo configured — awaiting live test verification
            </p>
            <p className="text-xs text-[#8A6100]/90 dark:text-[#FEBF29]/85 leading-relaxed">
              Run <strong>Test Brevo Connection</strong> and send a real test email below to confirm sender authentication and delivery handling.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#06602B]/25 dark:border-[#264232] bg-[#ECF4EF] dark:bg-[#172B1F] px-4 py-3.5 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
          <p className="text-xs text-[#06602B] dark:text-[#5EE094] leading-relaxed">
            <strong>Brevo Free Plan active</strong> — strictly capped at {BREVO_FREE_DAILY_LIMIT} emails/day. No automatic upgrades, paid add-ons, or pay-as-you-go billing are enabled.
          </p>
        </div>
      )}

      {isConsumerFreemailDomain(providerStatus?.senderEmail) && (
        <div className="rounded-xl border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3 flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
          <p className="text-xs text-[#8A6100] dark:text-[#FEBF29] leading-relaxed">
            <strong>Deliverability warning:</strong> Your sender address (<code>{providerStatus?.senderEmail}</code>) uses a consumer freemail domain. Sending automated campaigns from Gmail/Yahoo via Brevo often triggers DMARC failures or spam filtering—even while consuming Brevo credits. Verify a custom domain (with SPF, DKIM, and DMARC) in Brevo for reliable inbox placement.
          </p>
        </div>
      )}

      {/* Daily Quota KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Daily allowance', value: String(quotaSummary.dailyLimit), accent: 'text-[#172B18] dark:text-[#EFF6F1]' },
          { label: 'Emails sent today', value: String(quotaSummary.sentToday), accent: 'text-[#06602B] dark:text-[#5EE094]' },
          {
            label: 'Emails remaining',
            value: String(quotaSummary.remainingToday),
            accent: quotaSummary.quotaExhausted ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#06602B] dark:text-[#5EE094]',
          },
          {
            label: 'Queued emails',
            value: String(pendingQueue.length),
            accent: pendingQueue.length > 0 ? 'text-[#8A6100] dark:text-[#FEBF29]' : 'text-[#172B18] dark:text-[#EFF6F1]',
          },
          {
            label: 'Failed emails',
            value: String(failedTotal),
            accent: failedTotal > 0 ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#172B18] dark:text-[#EFF6F1]',
          },
          {
            label: 'Last delivered',
            value: lastDeliveredAt ? formatTimestamp(lastDeliveredAt) : 'None yet',
            accent: 'text-[#172B18] dark:text-[#EFF6F1]',
            small: true,
          },
        ].map((card) => (
          <div key={card.label} className="glc-card p-4">
            <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">{card.label}</p>
            <p
              className={`mt-1 font-bold tabular-nums ${card.accent} ${
                card.small ? 'text-xs leading-snug pt-1' : 'text-2xl'
              }`}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Quota Utilization Bar */}
      <div className="glc-card p-5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
            Application-Tracked Daily Quota ({quotaSummary.dateKey} UTC/GMT)
          </span>
          <span className="text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            {quotaSummary.sentToday} / {quotaSummary.dailyLimit} tracked · Resets 00:00 GMT (not live Brevo balance)
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#E2E8E2] dark:bg-[#20372A] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              usedPct >= 95
                ? 'bg-[#B91C1C]'
                : usedPct >= 75
                ? 'bg-[#FEBF29]'
                : 'bg-[#06602B]'
            }`}
            style={{ width: `${usedPct}%` }}
          />
        </div>
        {quotaSummary.quotaExhausted && (
          <p className="text-xs font-medium text-[#8A6100] dark:text-[#FEBF29]">
            Daily allowance exhausted. New messages are automatically deferred to the priority queue and resume when the quota resets at 00:00 GMT.
          </p>
        )}
      </div>

      {/* Two-Column Config & Test Email */}
      <div className="grid grid-cols-1 gap-4">
        {/* Status & Controls */}
        <div className="glc-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#06602B] dark:text-[#5EE094]" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">Email Configuration</h2>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleTestConnection()}
              loading={checking}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Test Brevo Connection
            </Button>
          </div>

          <div className="rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] divide-y divide-[#E2E8E2] dark:divide-[#20372A] text-xs">
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Provider</span>
              <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Brevo (Free Plan — 300/day)</span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Connection status</span>
              <span
                className={`font-semibold ${
                  isOperational
                    ? 'text-[#06602B] dark:text-[#5EE094]'
                    : providerStatus?.configured
                    ? 'text-[#8A6100] dark:text-[#FEBF29]'
                    : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                }`}
              >
                {isOperational
                  ? 'Operational (verified)'
                  : providerStatus?.configured
                  ? 'Configured — awaiting test email'
                  : 'Not configured'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Sender address</span>
              <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] text-right">
                {providerStatus?.senderEmail
                  ? `${providerStatus.senderName || 'GraceLove Chapel'} <${providerStatus.senderEmail}>`
                  : 'Not configured'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Sender authentication</span>
              <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                {checkResult?.senderActive
                  ? 'Verified & active in Brevo'
                  : checkResult?.connected
                  ? 'Pending sender verification in Brevo'
                  : providerStatus?.senderVerified === true
                  ? 'Verified'
                  : 'Unchecked'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Delivery webhook secret</span>
              <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                {providerStatus?.webhookConfigured ? 'Configured (Bearer Auth)' : 'Not configured'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Brevo webhook status</span>
              <span
                className={`font-semibold ${
                  checkResult?.webhookRegisteredOnBrevo
                    ? 'text-[#06602B] dark:text-[#5EE094]'
                    : checkResult?.connected
                    ? 'text-[#8A6100] dark:text-[#FEBF29]'
                    : 'text-[#64748B] dark:text-[#9BB0A3]'
                }`}
              >
                {checkResult?.webhookRegisteredOnBrevo
                  ? 'Registered on Brevo'
                  : checkResult?.connected
                  ? 'Not registered on Brevo yet'
                  : 'Click Test Brevo Connection'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Queue scheduler secret</span>
              <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                {providerStatus?.remindersConfigured ? 'Configured' : 'Not configured'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-3">
              <span className="text-[#64748B] dark:text-[#9BB0A3]">Paid auto-upgrade / billing</span>
              <span className="font-semibold text-[#06602B] dark:text-[#5EE094]">Disabled (Free tier only)</span>
            </div>
          </div>

          {checkResult && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border space-y-1 ${
                checkResult.connected && checkResult.senderActive
                  ? 'bg-[#ECF4EF] dark:bg-[#172B1F] border-[#06602B]/25 dark:border-[#264232] text-[#06602B] dark:text-[#5EE094]'
                  : 'bg-[#FFF8E3] dark:bg-[#261E0A] border-[#FEBF29] dark:border-[#78590B] text-[#8A6100] dark:text-[#FEBF29]'
              }`}
            >
              <p>{checkResult.message || checkResult.error}</p>
              {typeof checkResult.brevoReportedCredits === 'number' && (
                <p className="font-medium">
                  Brevo reported free credits: {checkResult.brevoReportedCredits}
                </p>
              )}
              {checkResult.connected && !checkResult.webhookRegisteredOnBrevo && (
                <p className="text-[#8A6100] dark:text-[#FEBF29]">
                  Brevo transactional webhook is not yet registered for{' '}
                  <code>{checkResult.expectedWebhookUrl}</code>.
                </p>
              )}
            </div>
          )}

          {superAdmin && providerStatus?.configured && providerStatus.webhookConfigured && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={registeringWebhook}
                onClick={() => void handleRegisterWebhook()}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {checkResult?.webhookRegisteredOnBrevo
                  ? 'Sync Brevo Webhook'
                  : 'Register Brevo Webhook'}
              </Button>
            </div>
          )}

          {/* Send Test Email */}
          <div className="pt-2 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-2">
            <label htmlFor="brevo-test-email" className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] block">
              Send real test email via Brevo
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="brevo-test-email"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="name@example.com"
                className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              />
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleSendTest()}
                loading={sendingTest}
                disabled={!testEmail.trim() || sendingTest}
              >
                <Send className="h-3.5 w-3.5" />
                Send Test Email
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsed by default: Env Vars, Webhook Endpoints & Queue Diagnostics */}
      <TechnicalDetailsAccordion profile={profile}>
        <div className="space-y-5">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              Backend Environment Variables (Brevo Only)
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              Configure these strictly on the backend (never prefix with <code>VITE_</code>). No SendGrid or paid email services are used. See <code>docs/EMAIL_SETUP.md</code> for sender authentication (SPF/DKIM/DMARC) and Cloud Functions v2 deployment.
            </p>
            <pre className="rounded-lg bg-[#172B18] dark:bg-[#08100B] border border-transparent dark:border-[#20372A] text-[#F5F7F5] p-4 text-[11px] font-mono leading-relaxed overflow-x-auto">
{`BREVO_API_KEY=<your-brevo-v3-api-key>
EMAIL_FROM=events@gracelovechapel.org
EMAIL_FROM_NAME=GraceLove Chapel
AUTH_SECRET=<strong-random-signing-secret>
EMAIL_WEBHOOK_SECRET=<strong-random-bearer-token>
CRON_SECRET=<strong-random-cron-secret>`}
            </pre>
            <div className="rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] p-3 text-[11px] text-[#64748B] dark:text-[#9BB0A3] space-y-1">
              <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Brevo Webhook Configuration</p>
              <p>
                Endpoint: <code>/api/webhooks/email</code> (or Cloud Function <code>emailDeliveryWebhook</code>).
              </p>
              <p>
                Authentication: Bearer token (<code>Authorization: Bearer &lt;EMAIL_WEBHOOK_SECRET&gt;</code>), <code>x-webhook-secret</code> header, or <code>?token=&lt;EMAIL_WEBHOOK_SECRET&gt;</code> query param — verified server-side with constant-time comparison and persisted idempotently.
              </p>
              <p>
                Events: <code>request</code>, <code>sent</code>, <code>delivered</code>, <code>deferred</code>, <code>softBounce</code> / <code>soft_bounce</code>, <code>hardBounce</code> / <code>hard_bounce</code>, <code>invalid</code> / <code>invalid_email</code>, <code>blocked</code>, <code>spam</code>, <code>opened</code>, <code>uniqueOpened</code>, <code>click</code>, <code>error</code>.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] flex flex-wrap items-center justify-between gap-3 bg-[#FBFCFB] dark:bg-[#15241B]">
              <div>
                <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Prioritized Email Queue ({pendingQueue.length} waiting)
                </h3>
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Cancellations and updates dispatch first, then invitations, 24h reminders, and 48h reminders.
                </p>
              </div>
              <Button
                size="sm"
                variant="gold"
                onClick={() => void onProcessQueue()}
                loading={processingQueue}
                disabled={pendingQueue.length === 0 || !providerStatus?.configured || quotaSummary.quotaExhausted}
              >
                <Play className="h-3.5 w-3.5" />
                Process Queue Now
              </Button>
            </div>

            {queueItems.length === 0 ? (
              <p className="p-4 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                The email queue is empty.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A] sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Priority</th>
                      <th className="px-4 py-2.5 font-semibold">Event</th>
                      <th className="px-4 py-2.5 font-semibold">Recipient</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Resume / Updated</th>
                      <th className="px-4 py-2.5 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                    {queueItems.slice(0, 100).map((item) => (
                      <tr key={item.id} className="hover:bg-[#F5F7F5]/50 dark:hover:bg-[#15241B]/70">
                        <td className="px-4 py-2.5 font-medium text-[#172B18] dark:text-[#EFF6F1]">
                          {PRIORITY_LABELS[item.priority]}
                        </td>
                        <td className="px-4 py-2.5 text-[#172B18] dark:text-[#EFF6F1]">{item.eventTitle}</td>
                        <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3]">{item.recipientEmail}</td>
                        <td className={`px-4 py-2.5 capitalize ${QUEUE_STATUS_CLASS[item.status]}`}>
                          {item.status.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {item.processedAt
                            ? formatTimestamp(item.processedAt)
                            : formatTimestamp(item.scheduledAfter)}
                        </td>
                        <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3] max-w-[200px] truncate">
                          {item.lastError || item.providerMessageId || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </TechnicalDetailsAccordion>
    </div>
  );
}
