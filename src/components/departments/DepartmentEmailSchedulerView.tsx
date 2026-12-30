import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Clock,
  Mail,
  Pause,
  Play,
  Plus,
  Send,
  Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { computeNextScheduledRunIso, isScheduledJobDue } from '../../lib/memberRegistration';
import {
  canAccessDepartment,
  canManageDepartmentEmails,
  isFinancialSecretary,
} from '../../lib/rbac';
import { formatDateOnly } from '../../lib/utils';
import {
  createScheduledEmail,
  dispatchDepartmentEmailNow,
  fetchScheduledEmails,
  resolveDepartmentRecipients,
  syncScheduledEmailToSql,
  triggerDueDepartmentEmailsCron,
  updateScheduledEmailStatus,
} from '../../services/registrationService';
import type {
  Branch,
  Department,
  DepartmentMembership,
  EmailRecurrence,
  Member,
  ScheduledDepartmentEmail,
  ScheduledEmailFormValues,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';

interface DepartmentEmailSchedulerViewProps {
  profile: UserProfile;
  branches: Branch[];
  departments: Department[];
  memberships: DepartmentMembership[];
  members: Member[];
  selectedBranchId: string;
}

const inputClass =
  'w-full h-10 px-3.5 rounded-xl border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]';

export function DepartmentEmailSchedulerView({
  profile,
  branches,
  departments,
  memberships,
  members,
  selectedBranchId,
}: DepartmentEmailSchedulerViewProps) {
  const blockedFinSec = isFinancialSecretary(profile);
  const canSchedule = canManageDepartmentEmails(profile);

  const [jobs, setJobs] = useState<ScheduledDepartmentEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [runningCron, setRunningCron] = useState(false);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [values, setValues] = useState<ScheduledEmailFormValues>({
    branchId: defaultBranchId,
    departmentId: '',
    subject: 'Upcoming Department Meeting Reminder',
    message: 'Dear member, please join us for our upcoming department meeting. Your presence matters.',
    meetingDate: new Date().toISOString().slice(0, 10),
    meetingTime: '16:00',
    venue: 'Main Auditorium',
    recurrence: 'weekly',
    nextRunAt: '',
  });

  const loadJobs = async () => {
    if (blockedFinSec) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchScheduledEmails(profile);
      setJobs(list);
    } catch {
      toast.error('Could not load scheduled department emails.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, [profile]);

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const accessibleDepartments = useMemo(
    () =>
      departments.filter(
        (d) =>
          (selectedBranchId === ALL_BRANCHES_ID || d.branchId === selectedBranchId) &&
          canAccessDepartment(profile, d.id)
      ),
    [departments, selectedBranchId, profile]
  );

  const modalDepartments = useMemo(
    () =>
      departments.filter(
        (d) => d.branchId === values.branchId && canAccessDepartment(profile, d.id)
      ),
    [departments, values.branchId, profile]
  );

  const filteredJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (selectedBranchId === ALL_BRANCHES_ID || j.branchId === selectedBranchId) &&
          canAccessDepartment(profile, j.departmentId)
      ),
    [jobs, selectedBranchId, profile]
  );

  const dueJobs = useMemo(() => filteredJobs.filter((j) => isScheduledJobDue(j)), [filteredJobs]);

  if (blockedFinSec) {
    return (
      <div className="space-y-5">
        <SaasPageHeader
          breadcrumbs={[{ label: 'Dashboard' }, { label: 'Department Scheduler' }]}
          title="Department Email Scheduler"
          description="Automated department meeting reminders."
        />
        <div className="glc-card p-10 text-center max-w-2xl">
          <Shield className="h-8 w-8 text-[#06602B] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#172B18]">Blocked for Financial Secretary</h2>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Department coordination and automated department meeting emails are restricted to Head Pastors,
            Branch Pastors, General Secretaries, and assigned Department Leaders.
          </p>
        </div>
      </div>
    );
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const dept = modalDepartments.find((d) => d.id === values.departmentId);
    if (!dept) {
      toast.error('Select a department.');
      return;
    }
    setSaving(true);
    try {
      const created = await createScheduledEmail(profile, dept, values);
      const b = branches.find((br) => br.branchId === values.branchId);
      void syncScheduledEmailToSql({
        scheduleKey: created.id,
        branchId: created.branchId,
        branchName: b?.name || 'GraceLove Chapel',
        branchCode: b?.code,
        departmentId: created.departmentId,
        departmentName: created.departmentName,
        subject: created.subject,
        message: created.message,
        meetingDate: created.meetingDate,
        meetingTime: created.meetingTime,
        venue: created.venue,
        recurrence: created.recurrence,
        nextRunAt: created.nextRunAt,
        status: created.status,
      });
      toast.success(`Scheduled ${values.recurrence} reminder for ${dept.name}.`);
      setModalOpen(false);
      await loadJobs();
    } catch {
      toast.error('Could not save scheduled email.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendNow = async (job: ScheduledDepartmentEmail) => {
    const recipients = resolveDepartmentRecipients(job.departmentId, memberships, members);
    if (recipients.length === 0) {
      toast.info(`No active ${job.departmentName} members have email addresses on file yet.`);
      return;
    }
    setSendingId(job.id);
    try {
      const res = await dispatchDepartmentEmailNow({
        actor: profile,
        job,
        branchName: branchName(job.branchId),
        recipients,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      const nextRun =
        job.recurrence === 'once' ? undefined : computeNextScheduledRunIso(job.nextRunAt, job.recurrence) || undefined;
      await updateScheduledEmailStatus(
        profile,
        job,
        job.recurrence === 'once' ? 'completed' : 'active',
        {
          lastSentAt: new Date().toISOString(),
          lastSentCount: res.sentCount,
          nextRunAt: nextRun,
        }
      );
      toast.success(
        `Sent ${res.sentCount} email(s) via Brevo${res.queuedCount > 0 ? ` · ${res.queuedCount} queued for next reset` : ''}.`
      );
      await loadJobs();
    } finally {
      setSendingId(null);
    }
  };

  const handleRunDueCron = async () => {
    if (dueJobs.length === 0) {
      toast.info('No scheduled reminders are currently due.');
      return;
    }
    setRunningCron(true);
    try {
      const res = await triggerDueDepartmentEmailsCron({
        dueJobs,
        branches,
        memberships,
        members,
      });
      if (!res.ok) {
        toast.error(res.error || 'Could not run due reminders.');
        return;
      }
      for (const jr of res.jobResults) {
        const job = dueJobs.find((j) => j.id === jr.id);
        if (!job) continue;
        await updateScheduledEmailStatus(
          profile,
          job,
          jr.completed ? 'completed' : 'active',
          {
            lastSentAt: new Date().toISOString(),
            lastSentCount: jr.sentCount,
            nextRunAt: jr.nextRunAt || undefined,
          }
        );
      }
      toast.success(
        `Processed ${res.jobResults.length} due job(s): ${res.sentCount} sent via Brevo${
          res.deferredCount > 0 ? `, ${res.deferredCount} deferred (free quota)` : ''
        }.`
      );
      await loadJobs();
    } finally {
      setRunningCron(false);
    }
  };

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Groups' },
          { label: 'Department Email Scheduler' },
        ]}
        title="Department Email Scheduler"
        description="Schedule one-off or recurring (weekly/monthly) department meeting reminders dispatched securely via Brevo Free Plan."
        actions={
          <>
            {canSchedule && (
              <Button variant="outline" onClick={() => void handleRunDueCron()} disabled={runningCron}>
                <Clock className="h-4 w-4" />
                {runningCron ? 'Running…' : `Run Due Now (${dueJobs.length})`}
              </Button>
            )}
            {canSchedule && accessibleDepartments.length > 0 && (
              <Button
                onClick={() => {
                  const first = accessibleDepartments[0];
                  setValues((p) => ({
                    ...p,
                    branchId: first?.branchId || defaultBranchId,
                    departmentId: first?.id || '',
                  }));
                  setModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Schedule Reminder
              </Button>
            )}
          </>
        }
      />

      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-14 rounded-xl bg-[#F5F7F5] animate-pulse" />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Mail className="h-8 w-8 text-[#06602B] mx-auto opacity-80" />
            <h2 className="text-base font-semibold text-[#172B18]">No scheduled department emails</h2>
            <p className="text-sm text-[#64748B] max-w-md mx-auto">
              Create a weekly, monthly, or one-off meeting reminder targeting a specific department within your branch.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8E2]">
            {filteredJobs.map((job) => {
              const recipients = resolveDepartmentRecipients(job.departmentId, memberships, members);
              const isDue = isScheduledJobDue(job);
              return (
                <div
                  key={job.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F5F7F5]/60 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-[#172B18]">{job.subject}</p>
                      <SoftStatusLabel
                        tone={
                          job.status === 'active'
                            ? isDue
                              ? 'gold'
                              : 'green'
                            : 'slate'
                        }
                      >
                        {job.status === 'active'
                          ? isDue
                            ? 'Due Now'
                            : job.recurrence
                          : job.status}
                      </SoftStatusLabel>
                    </div>
                    <p className="text-xs text-[#64748B]">
                      {branchName(job.branchId)} · <strong>{job.departmentName}</strong> ·{' '}
                      {recipients.length} eligible email recipient{recipients.length === 1 ? '' : 's'}
                    </p>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      Meeting: {formatDateOnly(job.meetingDate)} at {job.meetingTime} GMT ·{' '}
                      Next run: {formatDateOnly(job.nextRunAt)}
                      {job.lastSentAt ? ` · Last sent ${job.lastSentCount ?? 0} email(s)` : ''}
                    </p>
                  </div>

                  {canSchedule && (
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <Button
                        size="sm"
                        disabled={sendingId === job.id}
                        onClick={() => void handleSendNow(job)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingId === job.id ? 'Sending…' : 'Send Now'}
                      </Button>
                      {job.status !== 'completed' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            void updateScheduledEmailStatus(
                              profile,
                              job,
                              job.status === 'active' ? 'paused' : 'active'
                            ).then(loadJobs)
                          }
                        >
                          {job.status === 'active' ? (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Pause
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" /> Resume
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Cron Reference Strip */}
      <div className="glc-card p-4 text-xs text-[#64748B] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>
          Automated cron endpoint:{' '}
          <code className="px-2 py-0.5 rounded bg-[#F5F7F5] border border-[#E2E8E2] text-[#172B18] font-mono">
            POST /api/cron/send-department-emails
          </code>
        </span>
        <span>Protected by <strong className="text-[#172B18]">CRON_SECRET</strong> · Brevo Free Plan (300/day max)</span>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Schedule Department Meeting Email"
        description="Resolves all active members in the selected department and dispatches via Brevo."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="glc-schedule-email-form" disabled={saving}>
              {saving ? 'Saving…' : 'Save Schedule'}
            </Button>
          </>
        }
      >
        <form id="glc-schedule-email-form" onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1">Branch *</label>
              <select
                value={values.branchId}
                onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value, departmentId: '' }))}
                className={inputClass}
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1">Department *</label>
              <select
                required
                value={values.departmentId}
                onChange={(e) => setValues((p) => ({ ...p, departmentId: e.target.value }))}
                className={inputClass}
              >
                <option value="">Select department…</option>
                {modalDepartments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1">Email Subject *</label>
            <input
              type="text"
              required
              value={values.subject}
              onChange={(e) => setValues((p) => ({ ...p, subject: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1">Message *</label>
            <textarea
              rows={3}
              required
              value={values.message}
              onChange={(e) => setValues((p) => ({ ...p, message: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl border border-[#E2E8E2] text-sm focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1">Meeting Date</label>
              <input
                type="date"
                required
                value={values.meetingDate}
                onChange={(e) => setValues((p) => ({ ...p, meetingDate: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1">Time (GMT)</label>
              <input
                type="time"
                required
                value={values.meetingTime}
                onChange={(e) => setValues((p) => ({ ...p, meetingTime: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1">Recurrence</label>
              <select
                value={values.recurrence}
                onChange={(e) =>
                  setValues((p) => ({ ...p, recurrence: e.target.value as EmailRecurrence }))
                }
                className={inputClass}
              >
                <option value="once">One-off</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1">Venue</label>
            <input
              type="text"
              value={values.venue}
              onChange={(e) => setValues((p) => ({ ...p, venue: e.target.value }))}
              className={inputClass}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
