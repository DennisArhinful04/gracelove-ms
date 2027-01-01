import { History, RefreshCw } from 'lucide-react';
import { formatTimestamp } from '../../lib/utils';
import type { AuditLog, Branch } from '../../types/chms';
import { Button } from '../ui/Button';

interface AuditLogViewProps {
  logs: AuditLog[];
  branches: Branch[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const ACTION_LABELS: Record<string, string> = {
  organization_initialized: 'Organization Initialized',
  organization_updated: 'Organization Updated',
  branch_created: 'Branch Created',
  branch_updated: 'Branch Updated',
  branch_activated: 'Branch Activated',
  branch_deactivated: 'Branch Deactivated',
  branch_archived: 'Branch Archived',
  branch_deleted: 'Branch Deleted',
  user_access_updated: 'User Access Updated',
  user_approved: 'Account Approved',
  user_rejected: 'Account Rejected',
  user_suspended: 'Account Suspended',
  user_role_changed: 'User Role Changed',
  member_created: 'Member Registered',
  member_updated: 'Member Updated',
  member_transferred: 'Member Transferred',
  member_archived: 'Member Archived',
  department_created: 'Department Created',
  department_updated: 'Department Updated',
  department_deleted: 'Department Deleted',
  visitor_created: 'Visitor Logged',
  visitor_converted: 'Visitor Converted',
  attendance_recorded: 'Attendance Recorded',
  event_created: 'Event Created',
  event_updated: 'Event Updated',
  transaction_created: 'Transaction Recorded',
  transaction_approved: 'Transaction Approved',
  transaction_rejected: 'Transaction Rejected',
  transaction_voided: 'Transaction Voided',
  pledge_created: 'Pledge Recorded',
  pledge_payment_recorded: 'Pledge Payment Recorded',
  budget_saved: 'Budget Saved',
  announcement_created: 'Announcement Created',
  announcement_updated: 'Announcement Updated',
  announcement_archived: 'Announcement Archived',
  report_exported: 'Report Exported',
  event_published: 'Event Published',
  event_cancelled: 'Event Cancelled',
  event_invitation_campaign_created: 'Invitation Campaign Created',
  event_reminder_sent: 'Event Reminder Triggered',
  event_rsvp_recorded: 'Event RSVP Recorded',
  event_preferences_updated: 'Email Preferences Updated',
  profile_photo_updated: 'Profile Photo Updated',
  profile_photo_removed: 'Profile Photo Removed',
  birthday_reminder_sent: 'Birthday Reminder Sent',
  birthday_settings_updated: 'Birthday Schedule Updated',
  notification_preferences_updated: 'Notification Preferences Updated',
};

export function AuditLogView({ logs, branches, loading, onRefresh }: AuditLogViewProps) {
  const resolveBranchLabel = (branchId: string) => {
    if (branchId === 'headquarters') return 'Headquarters';
    return branches.find((b) => b.branchId === branchId)?.name || branchId;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172B18] dark:text-[#EFF6F1]">
            Administrative Audit Log
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            Append-only history of sensitive organization, branch, and access-control actions.
          </p>
        </div>

        <Button variant="outline" size="md" onClick={() => void onRefresh()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Log
        </Button>
      </div>

      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center">
            <History className="h-6 w-6 text-[#64748B] dark:text-[#9BB0A3] mx-auto mb-2" />
            <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No audit entries yet</h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
              Actions performed in your authorized branch scope will be logged permanently here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5 whitespace-nowrap">Timestamp</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Action</th>
                  <th className="px-4 py-3.5">Summary</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Branch</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F5F7F5]/65 dark:hover:bg-[#15241B]/70">
                    <td className="px-5 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums whitespace-nowrap">
                      {formatTimestamp(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] whitespace-nowrap">
                      {ACTION_LABELS[entry.action] || entry.action}
                    </td>
                    <td className="px-4 py-3.5 text-[#172B18] dark:text-[#EFF6F1] min-w-[240px]">
                      {entry.summary}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                      {resolveBranchLabel(entry.branchId)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                      {entry.actorName || entry.actorEmail}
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
