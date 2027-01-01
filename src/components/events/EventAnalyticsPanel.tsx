import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Download, MailCheck, RefreshCw, RotateCcw, Send, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { canSafelyRetryStatus } from '../../lib/emailQuotaQueue';
import {
  computeEventAnalytics,
  getDueReminderTypes,
} from '../../lib/eventAutomationUtils';
import { isSuperAdmin } from '../../lib/rbac';
import { downloadCsv, formatTimestamp } from '../../lib/utils';
import {
  fetchServerEmailDeliveryRecords,
  retryFailedEmailRecord,
  upsertEventRSVP,
  type ServerDeliveryRecord,
  type ServerWebhookEvent,
} from '../../services/eventAutomationService';
import type {
  Branch,
  ChurchEvent,
  EventInvitation,
  EventNotificationCampaign,
  EventRSVP,
  Member,
  RSVPResponse,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';

interface EventAnalyticsPanelProps {
  profile: UserProfile;
  events: ChurchEvent[];
  branches: Branch[];
  members: Member[];
  campaigns: EventNotificationCampaign[];
  invitations: EventInvitation[];
  rsvps: EventRSVP[];
  onTriggerReminder: (event: ChurchEvent, type: 'reminder_48h' | 'reminder_24h') => Promise<void>;
  onRefresh: () => Promise<void>;
}

const DELIVERY_STATUS_STYLE: Record<string, string> = {
  queued: 'text-[#64748B] dark:text-[#9BB0A3]',
  processing: 'text-[#06602B] dark:text-[#5EE094]',
  awaiting_provider: 'text-[#8A6100] dark:text-[#FEBF29]',
  accepted: 'text-[#0369A1] dark:text-[#38BDF8] font-medium',
  sent: 'text-[#0369A1] dark:text-[#38BDF8] font-semibold',
  delivered: 'text-[#06602B] dark:text-[#5EE094] font-bold',
  deferred: 'text-[#8A6100] dark:text-[#FEBF29] font-semibold',
  bounced: 'text-[#B91C1C] dark:text-[#FCA5A5] font-semibold',
  blocked: 'text-[#B91C1C] dark:text-[#FCA5A5] font-semibold',
  complaint: 'text-[#B91C1C] dark:text-[#FCA5A5] font-bold',
  failed: 'text-[#B91C1C] dark:text-[#FCA5A5] font-semibold',
  cancelled: 'text-[#64748B] dark:text-[#9BB0A3]',
  skipped: 'text-[#64748B] dark:text-[#9BB0A3]',
};

const DELIVERY_STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  processing: 'Processing',
  awaiting_provider: 'Awaiting Provider',
  accepted: 'Accepted (unconfirmed)',
  sent: 'Submitted / Sent',
  delivered: 'Delivered',
  deferred: 'Deferred',
  bounced: 'Bounced',
  blocked: 'Blocked',
  complaint: 'Spam / Complaint',
  failed: 'Failed',
  cancelled: 'Cancelled',
  skipped: 'Skipped (duplicate)',
};

export function EventAnalyticsPanel({
  profile,
  events,
  branches,
  members,
  campaigns,
  invitations,
  rsvps,
  onTriggerReminder,
  onRefresh,
}: EventAnalyticsPanelProps) {
  const [selectedEventId, setSelectedEventId] = useState<string>('all');
  const [rsvpMemberId, setRsvpMemberId] = useState<string>('');
  const [rsvpResponse, setRsvpResponse] = useState<RSVPResponse>('attending');
  const [savingRsvp, setSavingRsvp] = useState(false);
  const [serverRecords, setServerRecords] = useState<ServerDeliveryRecord[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<ServerWebhookEvent[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [retryingId, setRetryingId] = useState<number | null>(null);

  const { isDark } = useInteractionPreferences();
  const superAdmin = isSuperAdmin(profile);

  const loadServerLogs = useCallback(async () => {
    if (!superAdmin) {
      setServerRecords([]);
      setWebhookEvents([]);
      return;
    }
    setLoadingLogs(true);
    try {
      const data = await fetchServerEmailDeliveryRecords(
        selectedEventId === 'all' ? undefined : { eventId: selectedEventId }
      );
      setServerRecords(data.records);
      setWebhookEvents(data.webhookEvents);
    } finally {
      setLoadingLogs(false);
    }
  }, [selectedEventId, superAdmin]);

  useEffect(() => {
    void loadServerLogs();
  }, [loadServerLogs]);

  // Reconcile server-persisted Brevo webhook statuses on top of Firestore invitations
  const reconciledInvitations = useMemo(() => {
    const byMsgId = new Map<string, ServerDeliveryRecord>();
    const byComposite = new Map<string, ServerDeliveryRecord>();
    for (const rec of serverRecords) {
      if (rec.providerMessageId) byMsgId.set(rec.providerMessageId, rec);
      if (rec.campaignId && rec.memberId) {
        byComposite.set(`${rec.campaignId}:${rec.memberId}`, rec);
      }
    }
    return invitations.map((inv) => {
      const match =
        (inv.providerMessageId ? byMsgId.get(inv.providerMessageId) : undefined) ||
        byComposite.get(`${inv.campaignId}:${inv.memberId}`);
      if (!match) return inv;
      return {
        ...inv,
        deliveryStatus: match.status,
        providerMessageId: match.providerMessageId || inv.providerMessageId,
        sentAt: match.sentAt || inv.sentAt,
        deliveredAt: match.deliveredAt || inv.deliveredAt,
        bouncedAt: match.bouncedAt || inv.bouncedAt,
        openedAt: match.openedAt || inv.openedAt,
        clickedAt: match.clickedAt || inv.clickedAt,
        errorMessage: match.failureReason || inv.errorMessage,
      };
    });
  }, [invitations, serverRecords]);

  const serverRecordByInvite = useMemo(() => {
    const map = new Map<string, ServerDeliveryRecord>();
    for (const rec of serverRecords) {
      if (rec.providerMessageId) map.set(`msg:${rec.providerMessageId}`, rec);
      if (rec.campaignId && rec.memberId) map.set(`cmp:${rec.campaignId}:${rec.memberId}`, rec);
    }
    return map;
  }, [serverRecords]);

  const scopedCampaigns = useMemo(
    () =>
      selectedEventId === 'all'
        ? campaigns
        : campaigns.filter((c) => c.eventId === selectedEventId),
    [campaigns, selectedEventId]
  );

  const scopedInvitations = useMemo(
    () =>
      selectedEventId === 'all'
        ? reconciledInvitations
        : reconciledInvitations.filter((i) => i.eventId === selectedEventId),
    [reconciledInvitations, selectedEventId]
  );

  const scopedRsvps = useMemo(
    () =>
      selectedEventId === 'all'
        ? rsvps
        : rsvps.filter((r) => r.eventId === selectedEventId),
    [rsvps, selectedEventId]
  );

  const analytics = useMemo(
    () => computeEventAnalytics(scopedInvitations, scopedRsvps),
    [scopedInvitations, scopedRsvps]
  );

  const rsvpChartData = [
    { label: 'Attending', count: analytics.rsvpAttending, color: isDark ? '#22C55E' : '#06602B' },
    { label: 'Maybe', count: analytics.rsvpMaybe, color: '#FEBF29' },
    { label: 'Not Attending', count: analytics.rsvpNotAttending, color: isDark ? '#7D9587' : '#94A3B8' },
    { label: 'No Response', count: analytics.rsvpNoResponse, color: isDark ? '#3B5E49' : '#CBD5E1' },
  ];

  const selectedEvent = events.find((e) => e.id === selectedEventId) || null;
  const dueReminders = selectedEvent ? getDueReminderTypes(selectedEvent, campaigns) : [];

  const branchName = (branchId: string) =>
    branchId === 'all'
      ? 'All Branches'
      : branches.find((b) => b.branchId === branchId)?.name || branchId;

  const handleExportDeliveryLog = () => {
    const rows = scopedInvitations.map((inv) => [
      inv.memberName,
      inv.recipientEmail,
      branchName(inv.branchId),
      inv.deliveryStatus,
      inv.providerMessageId || '',
      inv.sentAt || '',
      inv.deliveredAt || '',
      inv.bouncedAt || '',
      inv.errorMessage || '',
    ]);
    downloadCsv('gracelove-event-delivery-log.csv', [
      'Member',
      'Email',
      'Branch',
      'Delivery Status',
      'Provider Message ID',
      'Sent At',
      'Delivered At',
      'Bounced At',
      'Failure Reason',
    ], rows);
    toast.success('Exported delivery log CSV.');
  };

  const handleSafeRetry = async (record: ServerDeliveryRecord) => {
    const ev = events.find((e) => e.id === record.eventId);
    if (!ev) {
      toast.error('Associated event was not found.');
      return;
    }
    setRetryingId(record.id);
    try {
      const outcome = await retryFailedEmailRecord({
        recordId: record.id,
        event: ev,
        church: null,
        branchName: branchName(ev.branchId),
      });
      if (outcome.ok) {
        toast.success(`Email re-queued for ${record.recipientEmail}.`);
      } else {
        toast.error(outcome.error || 'Safe retry failed.');
      }
      await loadServerLogs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to retry email.');
    } finally {
      setRetryingId(null);
    }
  };

  const handleRecordRsvp = async () => {
    if (!selectedEvent) {
      toast.error('Select a specific event above to record an RSVP.');
      return;
    }
    const member = members.find((m) => m.id === rsvpMemberId);
    if (!member) {
      toast.error('Select a member.');
      return;
    }
    setSavingRsvp(true);
    try {
      await upsertEventRSVP(profile, {
        eventId: selectedEvent.id,
        branchId: member.branchId,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        response: rsvpResponse,
        source: 'admin',
      });
      toast.success(`Saved RSVP (${rsvpResponse}) for ${member.firstName}.`);
      setRsvpMemberId('');
      await onRefresh();
    } catch {
      toast.error('Could not save RSVP.');
    } finally {
      setSavingRsvp(false);
    }
  };

  const awaitingConfirmation = analytics.accepted + analytics.sent;
  const issueCount = analytics.bounced + analytics.blocked + analytics.complaint;

  return (
    <div className="space-y-6">
      {/* Event Filter Bar */}
      <div className="glc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <MailCheck className="h-5 w-5 text-[#06602B] dark:text-[#5EE094] shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              Event Communication Analytics
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
              Track event invitation campaigns and member RSVP attendance responses.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter analytics by event"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
          >
            <option value="all">All Events ({events.length})</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>

          {superAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void loadServerLogs();
                void onRefresh();
              }}
              disabled={loadingLogs}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              Sync Webhooks
            </Button>
          )}

          {dueReminders.length > 0 && selectedEvent && (
            <Button
              size="sm"
              variant="gold"
              onClick={() => void onTriggerReminder(selectedEvent, dueReminders[0])}
            >
              <Send className="h-3.5 w-3.5" />
              Send Due {dueReminders[0] === 'reminder_48h' ? '48h' : '24h'} Reminder
            </Button>
          )}
        </div>
      </div>

      {/* Super Admin Only: Webhook Delivery Diagnostic Notice */}
      {superAdmin && awaitingConfirmation > 0 && analytics.delivered === 0 && (
        <div className="rounded-xl border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3 flex items-start gap-2.5 text-xs text-[#8A6100] dark:text-[#FEBF29]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>{awaitingConfirmation}</strong> email(s) were accepted by Brevo but have <strong>not yet received webhook delivery confirmation</strong>. Verify your Brevo webhook URL points to <code>/api/webhooks/email</code>.
          </p>
        </div>
      )}

      {/* Delivery Status KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {[
          { label: 'Total Intended', value: analytics.totalEligible, accent: 'text-[#172B18] dark:text-[#EFF6F1]' },
          { label: 'Queued / Scheduled', value: analytics.queued + analytics.deferred + analytics.awaitingProvider, accent: 'text-[#8A6100] dark:text-[#FEBF29]' },
          { label: superAdmin ? 'Accepted (Awaiting Webhook)' : 'Dispatched', value: awaitingConfirmation, accent: 'text-[#0369A1] dark:text-[#38BDF8]' },
          { label: 'Confirmed Delivered', value: analytics.delivered, accent: 'text-[#06602B] dark:text-[#5EE094]' },
          { label: 'Undelivered / Bounced', value: issueCount, accent: issueCount > 0 ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#172B18] dark:text-[#EFF6F1]' },
          { label: 'Failed', value: analytics.failed, accent: analytics.failed > 0 ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#172B18] dark:text-[#EFF6F1]' },
        ].map((kpi) => (
          <div key={kpi.label} className="glc-card p-4">
            <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">{kpi.label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${kpi.accent}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Open / Click Tracking + RSVP Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="glc-card p-5 lg:col-span-3">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">RSVP Response Breakdown</h3>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Live member attendance responses for selected events.
              </p>
            </div>
            <Users className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rsvpChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: isDark ? '#15241B' : '#F5F7F5' }}
                  contentStyle={{
                    background: isDark ? '#101C15' : '#FFFFFF',
                    border: `1px solid ${isDark ? '#20372A' : '#E2E8E2'}`,
                    color: isDark ? '#EFF6F1' : '#172B18',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {rsvpChartData.map((entry) => (
                    <Cell key={entry.label} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glc-card p-5 lg:col-span-2 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Engagement & Status Detail</h3>
            <div className="rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] dark:text-[#9BB0A3]">Open rate</span>
                <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                  {analytics.openRatePct !== null ? `${analytics.openRatePct}%` : 'Pending'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] dark:text-[#9BB0A3]">Click-through rate</span>
                <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                  {analytics.clickRatePct !== null ? `${analytics.clickRatePct}%` : 'Pending'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-[#E2E8E2] dark:border-[#20372A]">
                <span className="text-[#64748B] dark:text-[#9BB0A3]">Skipped (duplicates/invalid)</span>
                <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{analytics.skipped}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] dark:text-[#9BB0A3]">Deferred / Blocked / Spam</span>
                <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                  {analytics.deferred} / {analytics.blocked} / {analytics.complaint}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              Engagement metrics update automatically as delivery confirmations arrive.
            </p>
          </div>

          {selectedEvent && (
            <div className="pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-2">
              <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">Record / Update Member RSVP</p>
              <div className="grid grid-cols-1 gap-2">
                <select
                  aria-label="Select member for RSVP"
                  value={rsvpMemberId}
                  onChange={(e) => setRsvpMemberId(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1]"
                >
                  <option value="">Choose member…</option>
                  {members
                    .filter((m) => m.status === 'active')
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.firstName} {m.lastName}
                      </option>
                    ))}
                </select>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="RSVP response"
                    value={rsvpResponse}
                    onChange={(e) => setRsvpResponse(e.target.value as RSVPResponse)}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1]"
                  >
                    <option value="attending">Attending</option>
                    <option value="maybe">Maybe</option>
                    <option value="not_attending">Not attending</option>
                  </select>
                  <Button size="sm" onClick={() => void handleRecordRsvp()} loading={savingRsvp}>
                    Save RSVP
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Campaign History */}
      <div className="glc-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Invitation & Reminder Campaigns</h3>
          <span className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{scopedCampaigns.length} record(s)</span>
        </div>
        {scopedCampaigns.length === 0 ? (
          <p className="p-6 text-xs text-[#64748B] dark:text-[#9BB0A3]">
            No campaigns recorded yet. Campaigns appear automatically when you publish an event with email invitations enabled.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Event</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Audience</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Intended</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Accepted</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {scopedCampaigns.map((c) => (
                  <tr key={c.campaignId} className="hover:bg-[#F5F7F5]/50 dark:hover:bg-[#15241B]/70">
                    <td className="px-4 py-2.5 font-medium text-[#172B18] dark:text-[#EFF6F1]">{c.eventTitle}</td>
                    <td className="px-4 py-2.5 capitalize text-[#64748B] dark:text-[#9BB0A3]">{c.campaignType.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3]">{c.audienceLabel}</td>
                    <td className={`px-4 py-2.5 capitalize ${DELIVERY_STATUS_STYLE[c.status] || 'text-[#172B18] dark:text-[#EFF6F1]'}`}>
                      {c.status.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1]">{c.recipientCount}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#0369A1] dark:text-[#38BDF8] font-semibold">{c.successCount}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#B91C1C] dark:text-[#FCA5A5]">{c.failureCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Super Admin Only: Collapsed Technical / Automation Delivery Logs & Webhooks */}
      <TechnicalDetailsAccordion profile={profile}>
        <div className="space-y-5">
          <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-2 bg-[#FBFCFB] dark:bg-[#15241B]">
              <div>
                <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Recipient Delivery Log</h3>
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Webhook-reconciled status per recipient. Retries are blocked for accepted, delivered, or uncertain-timeout records.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportDeliveryLog}
                disabled={scopedInvitations.length === 0}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </div>

            {scopedInvitations.length === 0 ? (
              <p className="p-4 text-xs text-[#64748B] dark:text-[#9BB0A3]">No recipient delivery records yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A] sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Member</th>
                      <th className="px-4 py-2.5 font-semibold">Email</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Updated</th>
                      <th className="px-4 py-2.5 font-semibold">Failure Reason / Message ID</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                    {scopedInvitations.slice(0, 120).map((inv) => {
                      const serverRec =
                        (inv.providerMessageId
                          ? serverRecordByInvite.get(`msg:${inv.providerMessageId}`)
                          : undefined) ||
                        serverRecordByInvite.get(`cmp:${inv.campaignId}:${inv.memberId}`);
                      const eligibleForRetry =
                        serverRec && canSafelyRetryStatus(serverRec.status, serverRec.submissionOutcome);
                      return (
                        <tr key={inv.invitationId} className="hover:bg-[#F5F7F5]/50 dark:hover:bg-[#15241B]/70">
                          <td className="px-4 py-2.5 font-medium text-[#172B18] dark:text-[#EFF6F1]">{inv.memberName}</td>
                          <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3]">{inv.recipientEmail}</td>
                          <td className={`px-4 py-2.5 whitespace-nowrap ${DELIVERY_STATUS_STYLE[inv.deliveryStatus] || ''}`}>
                            {DELIVERY_STATUS_LABELS[inv.deliveryStatus] || inv.deliveryStatus.replace(/_/g, ' ')}
                          </td>
                          <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3] tabular-nums whitespace-nowrap">
                            {inv.deliveredAt || inv.bouncedAt || inv.sentAt || formatTimestamp(inv.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3] max-w-[260px] truncate" title={inv.errorMessage || inv.providerMessageId || ''}>
                            {inv.errorMessage || inv.providerMessageId || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {eligibleForRetry ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleSafeRetry(serverRec)}
                                loading={retryingId === serverRec.id}
                              >
                                <RotateCcw className="h-3 w-3" />
                                Retry
                              </Button>
                            ) : serverRec?.submissionOutcome === 'uncertain_timeout' ? (
                              <span className="text-[10px] text-[#8A6100] dark:text-[#FEBF29] font-medium">Verify in Brevo</span>
                            ) : (
                              <span className="text-[11px] text-[#94A3B8] dark:text-[#7D9587]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {webhookEvents.length > 0 && (
            <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B]">
                <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Recent Verified Webhook Events</h3>
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Persisted idempotently from Brevo to prevent duplicate status processing.
                </p>
              </div>
              <div className="overflow-x-auto max-h-60">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A]">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Event</th>
                      <th className="px-4 py-2 font-semibold">Recipient</th>
                      <th className="px-4 py-2 font-semibold">Reason</th>
                      <th className="px-4 py-2 font-semibold">Matched</th>
                      <th className="px-4 py-2 font-semibold">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                    {webhookEvents.slice(0, 30).map((evt) => (
                      <tr key={evt.id} className="hover:bg-[#F5F7F5]/40 dark:hover:bg-[#15241B]/60">
                        <td className="px-4 py-2 font-medium text-[#172B18] dark:text-[#EFF6F1]">{evt.eventName}</td>
                        <td className="px-4 py-2 text-[#64748B] dark:text-[#9BB0A3]">{evt.recipientEmail || '—'}</td>
                        <td className="px-4 py-2 text-[#64748B] dark:text-[#9BB0A3] max-w-[240px] truncate">{evt.reason || '—'}</td>
                        <td className="px-4 py-2 text-[#64748B] dark:text-[#9BB0A3]">{evt.matchedRecordId ? 'Yes' : 'No'}</td>
                        <td className="px-4 py-2 text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{evt.eventTimestamp || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </TechnicalDetailsAccordion>
    </div>
  );
}
