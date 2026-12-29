import { useMemo, useState } from 'react';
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
import { Download, MailCheck, Send, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  computeEventAnalytics,
  getDueReminderTypes,
} from '../../lib/eventAutomationUtils';
import { downloadCsv, formatTimestamp } from '../../lib/utils';
import { upsertEventRSVP } from '../../services/eventAutomationService';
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
  queued: 'text-[#64748B]',
  awaiting_provider: 'text-[#8A6100]',
  accepted: 'text-[#06602B]',
  delivered: 'text-[#06602B] font-bold',
  bounced: 'text-[#B91C1C]',
  failed: 'text-[#B91C1C] font-semibold',
  skipped: 'text-[#64748B]',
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
        ? invitations
        : invitations.filter((i) => i.eventId === selectedEventId),
    [invitations, selectedEventId]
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
    { label: 'Attending', count: analytics.rsvpAttending, color: '#06602B' },
    { label: 'Maybe', count: analytics.rsvpMaybe, color: '#FEBF29' },
    { label: 'Not Attending', count: analytics.rsvpNotAttending, color: '#94A3B8' },
    { label: 'No Response', count: analytics.rsvpNoResponse, color: '#CBD5E1' },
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
      'Error',
    ], rows);
    toast.success('Exported delivery log CSV.');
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

  return (
    <div className="space-y-6">
      {/* Event Filter Bar */}
      <div className="glc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <MailCheck className="h-5 w-5 text-[#06602B] shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-[#172B18]">
              Event Communication Analytics
            </h2>
            <p className="text-xs text-[#64748B]">
              Provider acceptance is tracked separately from webhook-confirmed inbox delivery.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter analytics by event"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs font-semibold text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
          >
            <option value="all">All Events ({events.length})</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>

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

      {/* Delivery Status KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {[
          { label: 'Eligible / Invited', value: analytics.totalEligible, accent: 'text-[#172B18]' },
          { label: 'Queued / Awaiting', value: analytics.queued + analytics.awaitingProvider, accent: 'text-[#8A6100]' },
          { label: 'Accepted by Provider', value: analytics.accepted, accent: 'text-[#06602B]' },
          { label: 'Confirmed Delivered', value: analytics.delivered, accent: 'text-[#06602B]' },
          { label: 'Bounced', value: analytics.bounced, accent: 'text-[#B91C1C]' },
          { label: 'Failed', value: analytics.failed, accent: 'text-[#B91C1C]' },
        ].map((kpi) => (
          <div key={kpi.label} className="glc-card p-4">
            <p className="text-[11px] font-medium text-[#64748B]">{kpi.label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${kpi.accent}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Open / Click Tracking Honesty + RSVP Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="glc-card p-5 lg:col-span-3">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#172B18]">RSVP Response Breakdown</h3>
              <p className="text-xs text-[#64748B]">
                Live member attendance responses recorded in Cloud Firestore.
              </p>
            </div>
            <Users className="h-4 w-4 text-[#06602B]" />
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rsvpChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E2" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8E2',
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
            <h3 className="text-sm font-semibold text-[#172B18]">Engagement Tracking</h3>
            <div className="rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#64748B]">Open rate</span>
                <span className="font-semibold text-[#172B18] tabular-nums">
                  {analytics.openRatePct !== null ? `${analytics.openRatePct}%` : 'Awaiting webhook'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#64748B]">Click-through rate</span>
                <span className="font-semibold text-[#172B18] tabular-nums">
                  {analytics.clickRatePct !== null ? `${analytics.clickRatePct}%` : 'Awaiting webhook'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              Open and click metrics remain unmarked until verified Brevo delivery webhooks populate engagement events.
            </p>
          </div>

          {selectedEvent && (
            <div className="pt-3 border-t border-[#E2E8E2] space-y-2">
              <p className="text-xs font-semibold text-[#172B18]">Record / Update Member RSVP</p>
              <div className="grid grid-cols-1 gap-2">
                <select
                  aria-label="Select member for RSVP"
                  value={rsvpMemberId}
                  onChange={(e) => setRsvpMemberId(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18]"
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
                    className="flex-1 h-9 px-2.5 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18]"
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
        <div className="px-5 py-3.5 border-b border-[#E2E8E2] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#172B18]">Invitation & Reminder Campaigns</h3>
          <span className="text-xs text-[#64748B] tabular-nums">{scopedCampaigns.length} record(s)</span>
        </div>
        {scopedCampaigns.length === 0 ? (
          <p className="p-6 text-xs text-[#64748B]">
            No campaigns recorded yet. Campaigns appear automatically when you publish an event with email invitations enabled.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7F5] text-[#64748B] border-b border-[#E2E8E2]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Event</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Audience</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Recipients</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Accepted</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {scopedCampaigns.map((c) => (
                  <tr key={c.campaignId} className="hover:bg-[#F5F7F5]/50">
                    <td className="px-4 py-2.5 font-medium text-[#172B18]">{c.eventTitle}</td>
                    <td className="px-4 py-2.5 capitalize text-[#64748B]">{c.campaignType.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5 text-[#64748B]">{c.audienceLabel}</td>
                    <td className={`px-4 py-2.5 capitalize ${DELIVERY_STATUS_STYLE[c.status] || 'text-[#172B18]'}`}>
                      {c.status.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{c.recipientCount}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#06602B] font-semibold">{c.successCount}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#B91C1C]">{c.failureCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recipient Delivery Log (Admin-only) */}
      <div className="glc-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8E2] flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#172B18]">Recipient Delivery Log</h3>
            <p className="text-[11px] text-[#64748B]">Authorized administrator view only.</p>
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
          <p className="p-6 text-xs text-[#64748B]">No recipient delivery records yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7F5] text-[#64748B] border-b border-[#E2E8E2] sticky top-0">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Member</th>
                  <th className="px-4 py-2.5 font-semibold">Email</th>
                  <th className="px-4 py-2.5 font-semibold">Branch</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Updated</th>
                  <th className="px-4 py-2.5 font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {scopedInvitations.slice(0, 100).map((inv) => (
                  <tr key={inv.invitationId} className="hover:bg-[#F5F7F5]/50">
                    <td className="px-4 py-2.5 font-medium text-[#172B18]">{inv.memberName}</td>
                    <td className="px-4 py-2.5 text-[#64748B]">{inv.recipientEmail}</td>
                    <td className="px-4 py-2.5 text-[#64748B]">{branchName(inv.branchId)}</td>
                    <td className={`px-4 py-2.5 capitalize ${DELIVERY_STATUS_STYLE[inv.deliveryStatus] || ''}`}>
                      {inv.deliveryStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-[#64748B] tabular-nums">
                      {inv.deliveredAt || inv.sentAt || formatTimestamp(inv.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-[#64748B] max-w-[220px] truncate">
                      {inv.errorMessage || inv.providerMessageId || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
