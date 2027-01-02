import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Archive,
  BellRing,
  CheckCircle2,
  Edit3,
  ExternalLink,
  HeartHandshake,
  Mail,
  Megaphone,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_FOLLOWUP_TEMPLATE_BODY,
  DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
  DEFAULT_INACTIVE_CARE_BODY,
  DEFAULT_INACTIVE_CARE_SUBJECT,
  FOLLOWUP_TEMPLATE_VARIABLES,
  filterCommunicationRecipients,
  renderFollowUpTemplate,
} from '../../lib/attendanceAutomations';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { computeNextScheduledRunIso, isScheduledJobDue } from '../../lib/memberRegistration';
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_PRIORITY_LABELS,
  filterVisibleAnnouncements,
} from '../../lib/phase56Utils';
import { validateAnnouncementForm } from '../../lib/phase56Validation';
import {
  canAccessDepartment,
  canManageAnnouncements,
  canManageCommunications,
  canManageFollowUpTemplates,
  canPublishChurchWideAnnouncement,
  isDepartmentLeader,
  isFinancialSecretary,
  isSuperAdmin,
} from '../../lib/rbac';
import { formatDateOnly } from '../../lib/utils';
import type { FieldErrors } from '../../lib/validation';
import {
  createAnnouncement,
  setAnnouncementStatus,
  updateAnnouncement,
} from '../../services/phase5Service';
import {
  dispatchCommunicationCampaign,
  dispatchDepartmentEmailNow,
  fetchCloudSqlCommunicationJobs,
  fetchFollowUpTemplate,
  fetchScheduledEmails,
  resetFollowUpTemplate,
  saveFollowUpTemplate,
  updateScheduledEmailStatus,
} from '../../services/registrationService';
import type {
  Announcement,
  AnnouncementFormValues,
  AnnouncementPriority,
  AnnouncementStatus,
  Branch,
  Church,
  Department,
  DepartmentMembership,
  Member,
  ScheduledDepartmentEmail,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';

interface AnnouncementsViewProps {
  church?: Church | null;
  profile: UserProfile;
  branches: Branch[];
  allBranches: Branch[];
  departments: Department[];
  selectedBranchId: string;
  announcements: Announcement[];
  members?: Member[];
  memberships?: DepartmentMembership[];
  users?: UserProfile[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onRefreshAll?: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B] disabled:text-[#64748B] dark:disabled:text-[#7D9587]';

export function AnnouncementsView({
  church = null,
  profile,
  branches,
  allBranches,
  departments,
  selectedBranchId,
  announcements,
  members = [],
  memberships = [],
  users = [],
  loading,
  onRefresh,
  onRefreshAll,
}: AnnouncementsViewProps) {
  const blockedFinSec = isFinancialSecretary(profile);
  const deptLeaderOnly = isDepartmentLeader(profile);
  const canCompose = canManageCommunications(profile);
  const canManageTemplates = canManageFollowUpTemplates(profile);
  const canWriteNotice = canManageAnnouncements(profile);
  const canPublishGlobal = canPublishChurchWideAnnouncement(profile);

  const [sectionTab, setSectionTab] = useState<'scheduler' | 'followups' | 'noticeboard'>(
    canCompose ? 'scheduler' : 'noticeboard'
  );

  // Noticeboard state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'draft' | 'archived'>('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<keyof AnnouncementFormValues>>({});

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID
      ? selectedBranchId
      : canPublishGlobal
      ? 'all'
      : branches[0]?.branchId || '';

  const defaultComposeBranchId =
    selectedBranchId !== ALL_BRANCHES_ID
      ? selectedBranchId
      : canPublishGlobal && !deptLeaderOnly
      ? 'all'
      : branches[0]?.branchId || '';

  const [values, setValues] = useState<AnnouncementFormValues>({
    branchId: defaultBranchId,
    departmentName: '',
    title: '',
    body: '',
    category: ANNOUNCEMENT_CATEGORIES[0],
    priority: 'normal',
    status: 'published',
    publishDate: new Date().toISOString().slice(0, 10),
    expiresAt: '',
    attachmentUrl: '',
    pinned: false,
  });

  // Push Notification & Broadcast Email state
  const [commBranchId, setCommBranchId] = useState<string>(defaultComposeBranchId);
  const [audienceType, setAudienceType] = useState<'all_active' | 'department' | 'leadership'>(
    deptLeaderOnly ? 'department' : 'all_active'
  );
  const [commDeptId, setCommDeptId] = useState<string>('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [commSubject, setCommSubject] = useState('');
  const [commMessage, setCommMessage] = useState('');
  const [showTimeline, setShowTimeline] = useState(false);
  const [timelineStart, setTimelineStart] = useState('');
  const [timelineEnd, setTimelineEnd] = useState('');
  const [pushInApp, setPushInApp] = useState(true);
  const [sendPushEmail, setSendPushEmail] = useState(true);
  const [dispatching, setDispatching] = useState(false);

  const [jobs, setJobs] = useState<ScheduledDepartmentEmail[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [jobFilter, setJobFilter] = useState<'all' | 'sent' | 'queued_failed'>('all');
  const [sendingJobId, setSendingJobId] = useState<string | null>(null);

  // Automated Follow-Up Email Template state
  const [tplSubject, setTplSubject] = useState<string>(DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT);
  const [tplBody, setTplBody] = useState<string>(DEFAULT_FOLLOWUP_TEMPLATE_BODY);
  const [sendInactiveCareEmail, setSendInactiveCareEmail] = useState<boolean>(false);
  const [inactiveCareSubject, setInactiveCareSubject] = useState<string>(DEFAULT_INACTIVE_CARE_SUBJECT);
  const [inactiveCareBody, setInactiveCareBody] = useState<string>(DEFAULT_INACTIVE_CARE_BODY);
  const [loadingTemplate, setLoadingTemplate] = useState<boolean>(false);
  const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
  const [resettingTemplate, setResettingTemplate] = useState<boolean>(false);
  const [templateUpdatedLabel, setTemplateUpdatedLabel] = useState<string | null>(null);
  const [activeTokenTarget, setActiveTokenTarget] = useState<'subject' | 'body'>('body');
  const tplSubjectRef = useRef<HTMLInputElement | null>(null);
  const tplBodyRef = useRef<HTMLTextAreaElement | null>(null);

  const branchName = useCallback(
    (branchId: string) => {
      if (branchId === 'all') return 'All Branches (Church-Wide)';
      return allBranches.find((b) => b.branchId === branchId)?.name || branchId;
    },
    [allBranches]
  );

  // Keep selected composer branch valid when branch switcher changes
  useEffect(() => {
    if (selectedBranchId !== ALL_BRANCHES_ID) {
      setCommBranchId(selectedBranchId);
    } else if (!canPublishGlobal || deptLeaderOnly) {
      setCommBranchId((prev) =>
        prev && prev !== 'all' ? prev : branches[0]?.branchId || ''
      );
    }
  }, [selectedBranchId, canPublishGlobal, deptLeaderOnly, branches]);

  const accessibleDepartments = useMemo(
    () =>
      departments.filter(
        (d) =>
          (commBranchId === 'all' || d.branchId === commBranchId) &&
          canAccessDepartment(profile, d.id)
      ),
    [departments, commBranchId, profile]
  );

  useEffect(() => {
    if (audienceType !== 'department') return;
    if (accessibleDepartments.length === 0) {
      setCommDeptId('');
      return;
    }
    if (!accessibleDepartments.some((d) => d.id === commDeptId)) {
      setCommDeptId(accessibleDepartments[0].id);
    }
  }, [audienceType, accessibleDepartments, commDeptId]);

  const resolvedRecipients = useMemo(
    () =>
      filterCommunicationRecipients({
        audienceType,
        branchId: commBranchId || branches[0]?.branchId || '',
        departmentId: audienceType === 'department' ? commDeptId : undefined,
        includeInactive,
        members,
        memberships,
        users,
      }),
    [audienceType, commBranchId, branches, commDeptId, includeInactive, members, memberships, users]
  );

  const loadJobs = useCallback(async () => {
    if (blockedFinSec) {
      setJobs([]);
      setLoadingJobs(false);
      return;
    }
    setLoadingJobs(true);
    try {
      const [firestoreJobs, sqlJobs] = await Promise.all([
        fetchScheduledEmails(profile),
        fetchCloudSqlCommunicationJobs(selectedBranchId),
      ]);
      const merged = new Map<string, ScheduledDepartmentEmail>();
      for (const j of sqlJobs) merged.set(j.id, j);
      for (const j of firestoreJobs) {
        const existing = merged.get(j.id);
        merged.set(j.id, existing ? { ...existing, ...j } : j);
      }
      const list = Array.from(merged.values()).sort((a, b) =>
        (b.lastSentAt || b.nextRunAt || '').localeCompare(a.lastSentAt || a.nextRunAt || '')
      );
      setJobs(list);
    } catch {
      toast.error('Could not load communication jobs.');
    } finally {
      setLoadingJobs(false);
    }
  }, [blockedFinSec, profile, selectedBranchId]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const loadFollowUpTemplate = useCallback(async () => {
    if (!canManageTemplates) return;
    setLoadingTemplate(true);
    try {
      const res = await fetchFollowUpTemplate();
      if (res.ok && res.template) {
        setTplSubject(res.template.subject || DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT);
        setTplBody(res.template.body || DEFAULT_FOLLOWUP_TEMPLATE_BODY);
        setSendInactiveCareEmail(Boolean(res.template.sendInactiveCareEmail));
        setInactiveCareSubject(
          res.template.inactiveCareSubject || DEFAULT_INACTIVE_CARE_SUBJECT
        );
        setInactiveCareBody(res.template.inactiveCareBody || DEFAULT_INACTIVE_CARE_BODY);
        setTemplateUpdatedLabel(res.template.updatedByName || null);
      }
    } finally {
      setLoadingTemplate(false);
    }
  }, [canManageTemplates]);

  useEffect(() => {
    void loadFollowUpTemplate();
  }, [loadFollowUpTemplate]);

  const previewSampleMember = useMemo(() => {
    const scoped =
      selectedBranchId !== ALL_BRANCHES_ID
        ? members.filter((m) => m.branchId === selectedBranchId)
        : members;
    const picked = scoped.find((m) => m.firstName?.trim()) || scoped[0];
    if (!picked) {
      const fallbackBranch =
        selectedBranchId !== ALL_BRANCHES_ID
          ? branchName(selectedBranchId)
          : branches[0]?.name || 'Duase Branch';
      return {
        firstName: 'Abena',
        fullName: 'Abena Mensah',
        branchName: fallbackBranch,
        churchName: church?.name || 'GraceLove Chapel',
        daysAbsent: 34,
      };
    }
    return {
      firstName: picked.firstName,
      fullName: `${picked.firstName} ${picked.lastName}`.trim(),
      branchName: branchName(picked.branchId),
      churchName: church?.name || 'GraceLove Chapel',
      daysAbsent: 34,
    };
  }, [selectedBranchId, members, branches, branchName, church?.name]);

  const liveRenderedPreview = useMemo(
    () =>
      renderFollowUpTemplate(
        { subject: tplSubject, body: tplBody },
        previewSampleMember
      ),
    [tplSubject, tplBody, previewSampleMember]
  );

  const liveInactiveCarePreview = useMemo(
    () =>
      renderFollowUpTemplate(
        {
          subject: inactiveCareSubject || DEFAULT_INACTIVE_CARE_SUBJECT,
          body: inactiveCareBody || DEFAULT_INACTIVE_CARE_BODY,
        },
        { ...previewSampleMember, daysAbsent: 92 }
      ),
    [inactiveCareSubject, inactiveCareBody, previewSampleMember]
  );

  const visibleJobs = useMemo(() => {
    return jobs.filter((job) => {
      if (selectedBranchId !== ALL_BRANCHES_ID) {
        if (job.branchId !== 'all' && job.branchId !== selectedBranchId) return false;
      }
      if (deptLeaderOnly) {
        if (job.audienceType !== 'department' || !job.departmentId) return false;
        if (!canAccessDepartment(profile, job.departmentId)) return false;
      }
      if (jobFilter === 'sent') {
        return job.status === 'SENT' || job.status === 'completed';
      }
      if (jobFilter === 'queued_failed') {
        return job.status === 'QUEUED' || job.status === 'FAILED';
      }
      return true;
    });
  }, [jobs, selectedBranchId, deptLeaderOnly, profile, jobFilter]);

  // Noticeboard filter
  const filteredAnnouncements = useMemo(() => {
    const base = filterVisibleAnnouncements(
      announcements,
      selectedBranchId,
      statusFilter === 'archived'
    );
    const q = search.trim().toLowerCase();
    return base.filter((a) => {
      if (statusFilter === 'active' && a.status !== 'published') return false;
      if (statusFilter === 'draft' && a.status !== 'draft') return false;
      if (statusFilter === 'archived' && a.status !== 'archived') return false;
      if (!q) return true;
      return [a.title, a.body, a.category, a.departmentName || '', a.createdByName]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [announcements, selectedBranchId, statusFilter, search]);

  const deptSuggestions = useMemo(
    () =>
      Array.from(
        new Set(
          departments
            .filter((d) => values.branchId === 'all' || d.branchId === values.branchId)
            .map((d) => d.name)
        )
      ),
    [departments, values.branchId]
  );

  if (blockedFinSec) {
    return (
      <div className="space-y-5">
        <SaasPageHeader
          breadcrumbs={[{ label: 'Dashboard' }, { label: 'Communication' }]}
          title="Communication"
          description="Announcements and automated member email scheduling."
        />
        <div className="glc-card p-10 text-center max-w-2xl">
          <Shield className="h-8 w-8 text-[#06602B] dark:text-[#5EE094] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
            Restricted for Financial Secretary
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            Financial Secretaries are scoped strictly to Financial Records and do not have access
            to member communications, announcements, or department email scheduling.
          </p>
        </div>
      </div>
    );
  }

  const handleDispatchCommunication = async (e: FormEvent) => {
    e.preventDefault();
    if (!pushInApp && !sendPushEmail) {
      toast.error('Select at least one delivery channel (In-App Notification or Broadcast Email).');
      return;
    }
    if (commSubject.trim().length < 2) {
      toast.error('Enter a notification subject (at least 2 characters).');
      return;
    }
    if (commMessage.trim().length < 4) {
      toast.error('Enter a message body (at least 4 characters).');
      return;
    }
    if (audienceType === 'department' && !commDeptId) {
      toast.error('Select a target department.');
      return;
    }
    if (timelineStart && timelineEnd && timelineEnd < timelineStart) {
      toast.error('End date cannot be earlier than start date.');
      return;
    }
    if (sendPushEmail && resolvedRecipients.length === 0) {
      toast.error(
        'No eligible recipients with valid email addresses match this audience. Uncheck Email to push in-app only.'
      );
      return;
    }

    const targetBranchId = commBranchId || branches[0]?.branchId || '';
    const selectedBranchObj = allBranches.find((b) => b.branchId === targetBranchId);
    const selectedDeptObj = departments.find((d) => d.id === commDeptId);
    const timelineSummary =
      timelineStart && timelineEnd
        ? `${formatDateOnly(timelineStart)} – ${formatDateOnly(timelineEnd)}`
        : timelineStart
        ? `Effective ${formatDateOnly(timelineStart)}`
        : timelineEnd
        ? `Valid until ${formatDateOnly(timelineEnd)}`
        : '';

    setDispatching(true);
    try {
      if (!sendPushEmail && pushInApp) {
        if (targetBranchId === 'all' && !canPublishGlobal) {
          toast.error('Select a specific branch for your in-app announcement.');
          return;
        }
        await createAnnouncement(profile, {
          branchId: targetBranchId,
          departmentName: audienceType === 'department' ? selectedDeptObj?.name || '' : '',
          title: commSubject.trim(),
          body: commMessage.trim(),
          category: audienceType === 'department' ? 'Department' : 'General',
          priority: 'normal',
          status: 'published',
          publishDate: timelineStart || new Date().toISOString().slice(0, 10),
          expiresAt: timelineEnd || '',
          attachmentUrl: '',
          pinned: false,
        });
        toast.success(`Pushed "${commSubject.trim()}" to in-app notifications & noticeboard.`);
      } else {
        const res = await dispatchCommunicationCampaign({
          actor: profile,
          branchId: targetBranchId,
          branchName:
            targetBranchId === 'all'
              ? 'GraceLove Chapel (All Branches)'
              : selectedBranchObj?.name || 'GraceLove Chapel',
          branchCode: selectedBranchObj?.code,
          audienceType,
          departmentId: audienceType === 'department' ? commDeptId : undefined,
          departmentName: audienceType === 'department' ? selectedDeptObj?.name : undefined,
          includeInactive,
          subject: commSubject,
          message: commMessage,
          meetingDate: timelineSummary,
          meetingTime: '',
          venue: '',
          recurrence: 'once',
          nextRunAt: new Date().toISOString(),
          sendNow: true,
          alsoPostNoticeboard: pushInApp && (targetBranchId !== 'all' || canPublishGlobal),
          publishDate: timelineStart || new Date().toISOString().slice(0, 10),
          expiresAt: timelineEnd || '',
          members,
          memberships,
          users,
        });

        if (!res.ok) {
          toast.error(res.error || 'Could not send notification.');
          return;
        }

        const inAppNote = pushInApp ? ' + in-app notification pushed' : '';
        toast.success(
          `Sent "${commSubject.trim()}" · ${res.sentCount} email(s)${
            res.queuedCount > 0 ? `, ${res.queuedCount} queued` : ''
          }${res.failedCount > 0 ? `, ${res.failedCount} failed` : ''}${inAppNote}.`
        );
      }

      setCommSubject('');
      setCommMessage('');
      setTimelineStart('');
      setTimelineEnd('');
      await Promise.all([loadJobs(), onRefresh(), onRefreshAll ? onRefreshAll() : Promise.resolve()]);
    } catch {
      toast.error('Failed to push notification. Confirm branch permissions.');
    } finally {
      setDispatching(false);
    }
  };

  const handleSendJobNow = async (job: ScheduledDepartmentEmail) => {
    const audience = job.audienceType || (job.departmentId ? 'department' : 'all_active');
    if (audience === 'attendance_followup') {
      toast.info('Attendance follow-ups are automatically triggered from Attendance Automation.');
      return;
    }
    const recipients = filterCommunicationRecipients({
      audienceType: audience,
      branchId: job.branchId,
      departmentId: job.departmentId || undefined,
      includeInactive: Boolean(job.includeInactive),
      members,
      memberships,
      users,
    });
    if (recipients.length === 0) {
      toast.info('No eligible recipients with email addresses match this audience.');
      return;
    }

    setSendingJobId(job.id);
    try {
      const res = await dispatchDepartmentEmailNow({
        actor: profile,
        job,
        branchName: branchName(job.branchId),
        recipients,
      });
      if (res.error) {
        await updateScheduledEmailStatus(profile, job, 'FAILED', {
          lastError: res.error,
        });
        toast.error(res.error);
        await loadJobs();
        return;
      }

      const nextStatus =
        job.recurrence === 'once'
          ? res.queuedCount > 0 && res.sentCount === 0
            ? 'QUEUED'
            : 'SENT'
          : 'active';
      const nextRun =
        job.recurrence === 'once'
          ? undefined
          : computeNextScheduledRunIso(job.nextRunAt, job.recurrence) || undefined;

      await updateScheduledEmailStatus(profile, job, nextStatus, {
        lastSentAt: new Date().toISOString(),
        lastSentCount: res.sentCount,
        nextRunAt: nextRun,
        lastError: '',
      });
      toast.success(
        `Sent ${res.sentCount} email(s)${
          res.queuedCount > 0 ? ` · ${res.queuedCount} queued` : ''
        }.`
      );
      await loadJobs();
    } finally {
      setSendingJobId(null);
    }
  };

  const handleInsertVariable = (token: string) => {
    if (activeTokenTarget === 'subject') {
      const input = tplSubjectRef.current;
      if (input && typeof input.selectionStart === 'number') {
        const start = input.selectionStart;
        const end = input.selectionEnd ?? start;
        const next = `${tplSubject.slice(0, start)}${token}${tplSubject.slice(end)}`;
        setTplSubject(next);
        requestAnimationFrame(() => {
          input.focus();
          input.setSelectionRange(start + token.length, start + token.length);
        });
      } else {
        setTplSubject((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`);
      }
      return;
    }

    const area = tplBodyRef.current;
    if (area && typeof area.selectionStart === 'number') {
      const start = area.selectionStart;
      const end = area.selectionEnd ?? start;
      const next = `${tplBody.slice(0, start)}${token}${tplBody.slice(end)}`;
      setTplBody(next);
      requestAnimationFrame(() => {
        area.focus();
        area.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      setTplBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${token}`);
    }
  };

  const handleSaveFollowUpTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!tplSubject.trim() || !tplBody.trim()) {
      toast.error('Enter both a subject line and email body for automated follow-ups.');
      return;
    }
    setSavingTemplate(true);
    try {
      const res = await saveFollowUpTemplate({
        subject: tplSubject,
        body: tplBody,
        sendInactiveCareEmail,
        inactiveCareSubject,
        inactiveCareBody,
      });
      if (!res.ok || !res.template) {
        toast.error(res.error || 'Could not save follow-up template.');
        return;
      }
      setTplSubject(res.template.subject);
      setTplBody(res.template.body);
      setSendInactiveCareEmail(Boolean(res.template.sendInactiveCareEmail));
      setTemplateUpdatedLabel(res.template.updatedByName || profile.displayName);
      toast.success('Saved personalized 1-month absence follow-up template.');
      await (onRefreshAll ? onRefreshAll() : onRefresh());
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleResetFollowUpTemplate = async () => {
    setResettingTemplate(true);
    try {
      const res = await resetFollowUpTemplate();
      if (!res.ok || !res.template) {
        toast.error(res.error || 'Could not reset template.');
        return;
      }
      setTplSubject(res.template.subject);
      setTplBody(res.template.body);
      setSendInactiveCareEmail(Boolean(res.template.sendInactiveCareEmail));
      setInactiveCareSubject(
        res.template.inactiveCareSubject || DEFAULT_INACTIVE_CARE_SUBJECT
      );
      setInactiveCareBody(res.template.inactiveCareBody || DEFAULT_INACTIVE_CARE_BODY);
      setTemplateUpdatedLabel(res.template.updatedByName || profile.displayName);
      toast.success('Restored the default GraceLove pastoral follow-up template.');
    } finally {
      setResettingTemplate(false);
    }
  };

  // Noticeboard modal handlers
  const openCreate = () => {
    setEditing(null);
    setValues({
      branchId: defaultBranchId,
      departmentName: '',
      title: '',
      body: '',
      category: ANNOUNCEMENT_CATEGORIES[0],
      priority: 'normal',
      status: 'published',
      publishDate: new Date().toISOString().slice(0, 10),
      expiresAt: '',
      attachmentUrl: '',
      pinned: false,
    });
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (item: Announcement) => {
    setEditing(item);
    setValues({
      branchId: item.branchId,
      departmentName: item.departmentName || '',
      title: item.title,
      body: item.body,
      category: item.category,
      priority: item.priority,
      status: item.status,
      publishDate: item.publishDate,
      expiresAt: item.expiresAt || '',
      attachmentUrl: item.attachmentUrl || '',
      pinned: item.pinned,
    });
    setErrors({});
    setFormOpen(true);
  };

  const handleSubmitNotice = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAnnouncementForm(values);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateAnnouncement(profile, editing, values);
        toast.success(`Updated "${values.title}".`);
      } else {
        await createAnnouncement(profile, values);
        toast.success(
          values.status === 'published'
            ? `Published "${values.title}" and sent in-app notification.`
            : `Saved draft "${values.title}".`
        );
      }
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Unable to save announcement. Confirm your role and branch scope.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (item: Announcement) => {
    const next: AnnouncementStatus = item.status === 'archived' ? 'published' : 'archived';
    try {
      await setAnnouncementStatus(profile, item, next);
      toast.success(
        next === 'archived'
          ? `Archived "${item.title}".`
          : `Restored "${item.title}" to published notices.`
      );
      await onRefresh();
    } catch {
      toast.error('Unable to update announcement status.');
    }
  };

  const canEditItem = (item: Announcement) => {
    if (!canWriteNotice) return false;
    if (item.branchId === 'all') return canPublishGlobal;
    return true;
  };

  const sourceLabel = (job: ScheduledDepartmentEmail) => {
    if (job.sourceType === 'attendance_followup' || job.audienceType === 'attendance_followup') {
      return '1-Month Follow-Up';
    }
    if (job.sourceType === 'department_reminder' || job.audienceType === 'department') {
      return 'Department Reminder';
    }
    if (job.audienceType === 'leadership') return 'Leadership Team';
    return 'Church Broadcast';
  };

  const statusTone = (job: ScheduledDepartmentEmail): 'green' | 'gold' | 'red' | 'slate' => {
    if (job.status === 'SENT' || job.status === 'completed') return 'green';
    if (job.status === 'FAILED') return 'red';
    if (job.status === 'QUEUED' || job.status === 'SCHEDULED') return 'gold';
    if (job.status === 'active') return isScheduledJobDue(job) ? 'gold' : 'green';
    return 'slate';
  };

  const statusLabel = (job: ScheduledDepartmentEmail) => {
    if (job.status === 'active') {
      return isScheduledJobDue(job) ? 'Due Now' : `Active · ${job.recurrence}`;
    }
    return job.status;
  };

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Communication' },
        ]}
        title="Communication"
        description="Push immediate in-app notifications and broadcast emails to members, customize pastoral follow-ups, and publish notices."
        actions={
          canWriteNotice ? (
            <Button onClick={openCreate} className="shrink-0">
              <Plus className="h-4 w-4" />
              New Portal Notice
            </Button>
          ) : undefined
        }
      />

      {/* Primary Section Switcher */}
      <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] gap-1">
        {canCompose && (
          <button
            type="button"
            onClick={() => setSectionTab('scheduler')}
            className={`inline-flex items-center gap-2 px-4 h-9 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              sectionTab === 'scheduler'
                ? 'bg-[#06602B] text-white'
                : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
            }`}
          >
            <BellRing className="h-3.5 w-3.5" />
            Push Notices &amp; Email ({visibleJobs.length})
          </button>
        )}
        {canManageTemplates && (
          <button
            type="button"
            onClick={() => setSectionTab('followups')}
            className={`inline-flex items-center gap-2 px-4 h-9 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              sectionTab === 'followups'
                ? 'bg-[#06602B] text-white'
                : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
            }`}
          >
            <HeartHandshake className="h-3.5 w-3.5" />
            Automated Follow-Ups
          </button>
        )}
        <button
          type="button"
          onClick={() => setSectionTab('noticeboard')}
          className={`inline-flex items-center gap-2 px-4 h-9 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
            sectionTab === 'noticeboard'
              ? 'bg-[#06602B] text-white'
              : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
          }`}
        >
          <Megaphone className="h-3.5 w-3.5" />
          Portal Noticeboard ({announcements.length})
        </button>
      </div>

      {sectionTab === 'scheduler' && canCompose ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Push Notification & Broadcast Email Card */}
          <section className="glc-card p-5 xl:col-span-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
              <div>
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Push Notification &amp; Broadcast Email
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                  Send announcements straight to members’ in-app notification feed and email inbox. Use the Events tab for scheduled programmes.
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleDispatchCommunication(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Branch Scope *</label>
                  <select
                    value={commBranchId}
                    onChange={(e) => {
                      setCommBranchId(e.target.value);
                      setCommDeptId('');
                    }}
                    className={inputClass}
                  >
                    {canPublishGlobal && !deptLeaderOnly && (
                      <option value="all">All Branches (Church-Wide)</option>
                    )}
                    {branches.map((b) => (
                      <option key={b.branchId} value={b.branchId}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Audience *</label>
                  <select
                    value={audienceType}
                    disabled={deptLeaderOnly}
                    onChange={(e) =>
                      setAudienceType(e.target.value as 'all_active' | 'department' | 'leadership')
                    }
                    className={inputClass}
                  >
                    {!deptLeaderOnly && <option value="all_active">All Active Members</option>}
                    <option value="department">Specific Department</option>
                    {!deptLeaderOnly && <option value="leadership">Leadership Team</option>}
                  </select>
                </div>
              </div>

              {audienceType === 'department' && (
                <div>
                  <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                    Target Department *
                  </label>
                  <select
                    value={commDeptId}
                    onChange={(e) => setCommDeptId(e.target.value)}
                    className={inputClass}
                    required
                  >
                    <option value="">Select department…</option>
                    {accessibleDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({branchName(d.branchId)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceType !== 'leadership' && (
                <label className="flex items-start gap-2.5 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={includeInactive}
                    onChange={(e) => setIncludeInactive(e.target.checked)}
                    className="h-4 w-4 accent-[#06602B] mt-0.5"
                  />
                  <span>
                    <strong className="font-semibold">Include Inactive Members</strong>
                    <span className="block text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                      Off by default: 90-day auto-inactivated members are excluded unless explicitly included.
                    </span>
                  </span>
                </label>
              )}

              {/* Live Recipient Count Strip */}
              <div className="rounded-xl bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#06602B]/20 dark:border-[#264232] px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[#172B18] dark:text-[#EFF6F1]">
                  <Users className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                  Eligible email recipients
                </span>
                <span className="font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
                  {resolvedRecipients.length} ready
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Title / Subject *</label>
                <input
                  type="text"
                  required
                  value={commSubject}
                  onChange={(e) => setCommSubject(e.target.value)}
                  placeholder="e.g. Monthly Fasting & Prayer Notice"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Announcement Message *</label>
                <textarea
                  rows={4}
                  required
                  value={commMessage}
                  onChange={(e) => setCommMessage(e.target.value)}
                  placeholder="Write your notice, pastoral encouragement, or church update…"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
                />
              </div>

              {/* Optional Announcement Timeline Toggle */}
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showTimeline}
                    onChange={(e) => {
                      setShowTimeline(e.target.checked);
                      if (!e.target.checked) {
                        setTimelineStart('');
                        setTimelineEnd('');
                      }
                    }}
                    className="h-4 w-4 accent-[#06602B]"
                  />
                  <span>Add critical date / announcement timeline window</span>
                </label>

                {showTimeline && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 pl-6">
                    <div>
                      <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] mb-1">
                        Effective From
                      </label>
                      <input
                        type="date"
                        value={timelineStart}
                        onChange={(e) => setTimelineStart(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] mb-1">
                        Valid Until
                      </label>
                      <input
                        type="date"
                        value={timelineEnd}
                        onChange={(e) => setTimelineEnd(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Delivery Channels */}
              <div className="space-y-2 rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] p-3">
                <span className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Delivery Channels
                </span>
                {(commBranchId !== 'all' || canPublishGlobal) && (
                  <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pushInApp}
                      onChange={(e) => setPushInApp(e.target.checked)}
                      className="h-4 w-4 accent-[#06602B]"
                    />
                    <BellRing className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                    <span>Push In-App Notification &amp; Portal Noticeboard</span>
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendPushEmail}
                    onChange={(e) => setSendPushEmail(e.target.checked)}
                    className="h-4 w-4 accent-[#06602B]"
                  />
                  <Mail className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                  <span>Send Push Email Notification ({resolvedRecipients.length})</span>
                </label>
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={
                  dispatching ||
                  (!pushInApp && !sendPushEmail) ||
                  (sendPushEmail && resolvedRecipients.length === 0)
                }
              >
                {sendPushEmail ? <Send className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
                {dispatching
                  ? 'Sending…'
                  : pushInApp && sendPushEmail
                  ? `Push Notification & Send Email (${resolvedRecipients.length})`
                  : sendPushEmail
                  ? `Send Push Email (${resolvedRecipients.length})`
                  : 'Push In-App Notification'}
              </Button>
            </form>
          </section>

          {/* Recent Push Notices & Broadcasts */}
          <section className="glc-card overflow-hidden xl:col-span-7">
            <div className="p-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Recent Push Notices &amp; Broadcasts
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                  Delivery status of member email broadcasts and automated 1-month attendance care notices.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void loadJobs()} disabled={loadingJobs}>
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingJobs ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
              </div>
            </div>

            <div className="px-4 py-2.5 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] flex items-center gap-1.5 overflow-x-auto">
              {([
                { id: 'all', label: 'All Broadcasts' },
                { id: 'sent', label: 'Sent' },
                { id: 'queued_failed', label: 'Queued / Failed' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setJobFilter(tab.id)}
                  className={`px-3 h-7 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    jobFilter === tab.id
                      ? 'bg-white dark:bg-[#101C15] text-[#06602B] dark:text-[#5EE094] border border-[#E2E8E2] dark:border-[#264232] shadow-xs'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loadingJobs ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-16 rounded-xl bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
                ))}
              </div>
            ) : visibleJobs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="h-7 w-7 text-[#06602B] dark:text-[#5EE094] mx-auto opacity-80" />
                <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">No broadcasts in this view</p>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-sm mx-auto">
                  Push a notice or send a broadcast email on the left to view live delivery updates here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {visibleJobs.map((job) => {
                  const canAct =
                    job.audienceType !== 'attendance_followup' &&
                    (job.audienceType !== 'department' ||
                      canAccessDepartment(profile, job.departmentId));
                  return (
                    <div
                      key={job.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F5F7F5]/60 dark:hover:bg-[#15241B]/70 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                            {job.subject}
                          </p>
                          <SoftStatusLabel tone={statusTone(job)}>
                            {statusLabel(job)}
                          </SoftStatusLabel>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#264232] text-[#64748B] dark:text-[#9BB0A3]">
                            {sourceLabel(job)}
                          </span>
                        </div>
                        <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                          {branchName(job.branchId)}
                          {job.departmentName ? ` · ${job.departmentName}` : ''}
                          {typeof job.recipientCount === 'number'
                            ? ` · ${job.recipientCount} recipient(s)`
                            : ''}
                          {typeof job.lastSentCount === 'number' && job.lastSentAt
                            ? ` · ${job.lastSentCount} delivered`
                            : ''}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {job.lastSentAt
                            ? `Last sent ${formatDateOnly(job.lastSentAt)}`
                            : `Scheduled ${formatDateOnly(job.nextRunAt)}`}
                          {job.recurrence !== 'once' ? ` · Recurs ${job.recurrence}` : ''}
                          {job.createdByName ? ` · By ${job.createdByName}` : ''}
                        </p>
                        {job.lastError && (
                          <p className="text-[11px] text-[#B91C1C] dark:text-[#FCA5A5]">
                            {isSuperAdmin(profile)
                              ? job.lastError
                              : 'Delivery could not be completed.'}
                          </p>
                        )}
                      </div>

                      {canAct && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {job.status !== 'SENT' && job.status !== 'completed' && (
                            <Button
                              size="sm"
                              disabled={sendingJobId === job.id}
                              onClick={() => void handleSendJobNow(job)}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {sendingJobId === job.id ? 'Sending…' : 'Send Now'}
                            </Button>
                          )}
                          {(job.status === 'active' || job.status === 'paused') && (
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

            <div className="p-4 border-t border-[#E2E8E2] dark:border-[#20372A]">
              <TechnicalDetailsAccordion profile={profile}>
                <div className="text-xs text-[#64748B] dark:text-[#9BB0A3] space-y-1.5">
                  <p>
                    Queue source: <code className="font-mono text-[#172B18] dark:text-[#EFF6F1]">scheduled_emails</code> · Provider: Brevo Free Plan (300/day max)
                  </p>
                  <p>
                    Cron endpoints:{' '}
                    <code className="font-mono text-[#172B18] dark:text-[#EFF6F1]">POST /api/cron/send-department-emails</code>{' '}
                    &amp;{' '}
                    <code className="font-mono text-[#172B18] dark:text-[#EFF6F1]">POST /api/cron/attendance-automations</code>{' '}
                    (protected by <strong className="text-[#172B18] dark:text-[#EFF6F1]">CRON_SECRET</strong>).
                  </p>
                </div>
              </TechnicalDetailsAccordion>
            </div>
          </section>
        </div>
      ) : sectionTab === 'followups' && canManageTemplates ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Automated Follow-Up Template Editor */}
          <section className="glc-card p-5 xl:col-span-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    1-Month Absence Follow-Up Template
                  </h2>
                  <SoftStatusLabel tone="green">30-Day Check-In</SoftStatusLabel>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-1">
                  Automatically personalized and sent once when an active member misses church for 30+ days.
                  {templateUpdatedLabel ? ` Last saved by ${templateUpdatedLabel}.` : ''}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resettingTemplate || loadingTemplate}
                onClick={() => void handleResetFollowUpTemplate()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {resettingTemplate ? 'Resetting…' : 'Reset to Default Template'}
              </Button>
            </div>

            {loadingTemplate ? (
              <div className="space-y-3 py-4">
                <div className="h-10 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
                <div className="h-44 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveFollowUpTemplate(e)} className="space-y-4">
                <div className="rounded-xl bg-[#FAFBFA] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#172B18] dark:text-[#EFF6F1] inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                      Click to insert dynamic variable into {activeTokenTarget === 'subject' ? 'Subject' : 'Body'}
                    </span>
                    <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">Blank names default to “Friend”</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FOLLOWUP_TEMPLATE_VARIABLES.map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => handleInsertVariable(token)}
                        className="px-2.5 h-7 rounded-md bg-white dark:bg-[#101C15] border border-[#DCE6DE] dark:border-[#264232] hover:border-[#06602B] dark:hover:border-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] text-[11px] font-mono font-medium text-[#06602B] dark:text-[#5EE094] cursor-pointer transition-colors"
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="glc-followup-subject" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                    Subject Line *
                  </label>
                  <input
                    id="glc-followup-subject"
                    ref={tplSubjectRef}
                    type="text"
                    required
                    value={tplSubject}
                    onFocus={() => setActiveTokenTarget('subject')}
                    onChange={(e) => setTplSubject(e.target.value)}
                    placeholder={DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="glc-followup-body" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                    Pastoral Message Body *
                  </label>
                  <textarea
                    id="glc-followup-body"
                    ref={tplBodyRef}
                    rows={11}
                    required
                    value={tplBody}
                    onFocus={() => setActiveTokenTarget('body')}
                    onChange={(e) => setTplBody(e.target.value)}
                    placeholder={DEFAULT_FOLLOWUP_TEMPLATE_BODY}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
                  />
                </div>

                {/* Optional 90-Day Auto-Inactivation Care Note Toggle */}
                <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] p-4 space-y-3">
                  <label className="flex items-start gap-2.5 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendInactiveCareEmail}
                      onChange={(e) => setSendInactiveCareEmail(e.target.checked)}
                      className="h-4 w-4 accent-[#06602B] mt-0.5"
                    />
                    <span>
                      <strong className="font-semibold text-sm block">
                        Send gentle care / reactivation note at 90 days
                      </strong>
                      <span className="block text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                        When disabled (default), members absent for 90+ days are quietly marked Inactive with an in-app pastoral alert instead of an extra email.
                      </span>
                    </span>
                  </label>

                  {sendInactiveCareEmail && (
                    <div className="space-y-3 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
                      <div>
                        <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                          90-Day Care Email Subject
                        </label>
                        <input
                          type="text"
                          value={inactiveCareSubject}
                          onChange={(e) => setInactiveCareSubject(e.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                          90-Day Care Email Body
                        </label>
                        <textarea
                          rows={5}
                          value={inactiveCareBody}
                          onChange={(e) => setInactiveCareBody(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button type="submit" disabled={savingTemplate}>
                    <Save className="h-4 w-4" />
                    {savingTemplate ? 'Saving Template…' : 'Save Template'}
                  </Button>
                </div>
              </form>
            )}
          </section>

          {/* Live Rendered Member Email Preview */}
          <section className="glc-card overflow-hidden xl:col-span-5">
            <div className="p-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-2 bg-[#FAFBFA] dark:bg-[#15241B]">
              <div>
                <h2 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Live Personalized Preview
                </h2>
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Sample: {previewSampleMember.fullName} · {previewSampleMember.branchName} · {previewSampleMember.daysAbsent} days absent
                </p>
              </div>
              <SoftStatusLabel tone="gold">Auto-Rendered</SoftStatusLabel>
            </div>

            <div className="p-4 bg-[#F5F7F5] dark:bg-[#0D1611]">
              <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] overflow-hidden shadow-xs">
                <div className="px-5 py-4 bg-[#06602B] border-b-4 border-[#FEBF29]">
                  <p className="text-xs font-bold tracking-wider uppercase text-[#FEBF29]">
                    Pastoral Care · {liveRenderedPreview.resolvedVars.branch_name}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {liveRenderedPreview.subject}
                  </p>
                </div>
                <div className="p-5 space-y-3 text-sm text-[#172B18] dark:text-[#EFF6F1] leading-relaxed whitespace-pre-line">
                  {liveRenderedPreview.body}
                </div>
                <div className="px-5 py-3 bg-[#FAFBFA] dark:bg-[#15241B] border-t border-[#E2E8E2] dark:border-[#20372A] text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  {liveRenderedPreview.resolvedVars.church_name} · Reaping Souls for Christ
                </div>
              </div>

              {sendInactiveCareEmail && (
                <div className="mt-4 rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] p-4 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8A6100] dark:text-[#FEBF29]">
                    90-Day Reactivation Preview
                  </p>
                  <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    {liveInactiveCarePreview.subject}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-pre-line leading-relaxed">
                    {liveInactiveCarePreview.body}
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          {/* Filter Toolbar */}
          <div className="glc-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notices, category, or department…"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-[#F5F7F5] dark:bg-[#15241B] focus:bg-white dark:focus:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] max-w-full self-start md:self-auto">
              {([
                { id: 'active', label: 'Published' },
                { id: 'draft', label: 'Drafts' },
                { id: 'archived', label: 'Archived' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-[#101C15] text-[#06602B] dark:text-[#5EE094] shadow-xs'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Announcements List */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="glc-card h-28 animate-pulse bg-white dark:bg-[#101C15]" />
              ))}
            </div>
          ) : filteredAnnouncements.length === 0 ? (
            <div className="glc-card p-12 text-center">
              <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
                <Megaphone className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                No {statusFilter === 'active' ? 'published' : statusFilter} announcements
              </h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto">
                Publish verified notices for your branch or church-wide to keep leaders aligned.
              </p>
              {canWriteNotice && statusFilter === 'active' && (
                <div className="mt-5">
                  <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    Publish First Notice
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAnnouncements.map((item) => (
                <article
                  key={item.id}
                  className={`glc-card p-5 transition-colors ${
                    item.pinned ? 'border-l-4 border-l-[#FEBF29]' : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        {item.pinned && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#8A6100] dark:text-[#FEBF29]">
                            <Pin className="h-3.5 w-3.5" />
                            Pinned
                          </span>
                        )}
                        <span
                          className={`font-semibold ${
                            item.priority === 'urgent'
                              ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                              : item.priority === 'important'
                              ? 'text-[#8A6100] dark:text-[#FEBF29]'
                              : 'text-[#06602B] dark:text-[#5EE094]'
                          }`}
                        >
                          {ANNOUNCEMENT_PRIORITY_LABELS[item.priority]}
                        </span>
                        <span className="text-[#64748B] dark:text-[#9BB0A3]">{item.category}</span>
                        <span className="text-[#64748B] dark:text-[#9BB0A3]">·</span>
                        <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{branchName(item.branchId)}</span>
                        {item.departmentName && (
                          <>
                            <span className="text-[#64748B] dark:text-[#9BB0A3]">·</span>
                            <span className="text-[#64748B] dark:text-[#9BB0A3]">{item.departmentName}</span>
                          </>
                        )}
                      </div>

                      <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">{item.title}</h2>
                      <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] whitespace-pre-line leading-relaxed max-w-4xl">
                        {item.body}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                        <span className="tabular-nums">
                          Published {formatDateOnly(item.publishDate)}
                          {item.expiresAt ? ` · Expires ${formatDateOnly(item.expiresAt)}` : ''}
                        </span>
                        <span>By {item.createdByName}</span>
                        {item.attachmentUrl && (
                          <a
                            href={item.attachmentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            View Attachment
                          </a>
                        )}
                      </div>
                    </div>

                    {canEditItem(item) && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          title="Edit announcement"
                          className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] hover:text-[#06602B] dark:hover:text-[#5EE094] cursor-pointer"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleArchiveToggle(item)}
                          title={item.status === 'archived' ? 'Restore notice' : 'Archive notice'}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer"
                        >
                          <Archive className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Announcement Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Announcement' : 'Publish Portal Notice'}
        description="Published notices automatically appear in the notification centre for matching branch scopes."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="glc-announcement-form" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : values.status === 'published' ? 'Publish Notice' : 'Save Draft'}
            </Button>
          </>
        }
      >
        <form
          id="glc-announcement-form"
          onSubmit={(e) => void handleSubmitNotice(e)}
          className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          noValidate
        >
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Target Scope *</label>
            <select
              disabled={Boolean(editing)}
              value={values.branchId}
              onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))}
              className={inputClass}
            >
              {canPublishGlobal && <option value="all">All Branches (Church-Wide)</option>}
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.name}
                </option>
              ))}
            </select>
            {errors.branchId && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.branchId}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Department (optional)</label>
            <input
              type="text"
              list="glc-dept-suggestions"
              value={values.departmentName}
              onChange={(e) => setValues((p) => ({ ...p, departmentName: e.target.value }))}
              placeholder="e.g. Choir, Youth Ministry"
              className={inputClass}
            />
            <datalist id="glc-dept-suggestions">
              {deptSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Headline / Title *</label>
            <input
              type="text"
              value={values.title}
              onChange={(e) => setValues((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Combined Thanksgiving Service Schedule"
              className={inputClass}
            />
            {errors.title && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.title}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Category</label>
            <select
              value={values.category}
              onChange={(e) => setValues((p) => ({ ...p, category: e.target.value }))}
              className={inputClass}
            >
              {ANNOUNCEMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Priority</label>
            <select
              value={values.priority}
              onChange={(e) =>
                setValues((p) => ({ ...p, priority: e.target.value as AnnouncementPriority }))
              }
              className={inputClass}
            >
              <option value="normal">Normal</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Publish Date *</label>
            <input
              type="date"
              value={values.publishDate}
              onChange={(e) => setValues((p) => ({ ...p, publishDate: e.target.value }))}
              className={inputClass}
            />
            {errors.publishDate && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.publishDate}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Expiry Date (optional)</label>
            <input
              type="date"
              value={values.expiresAt}
              onChange={(e) => setValues((p) => ({ ...p, expiresAt: e.target.value }))}
              className={inputClass}
            />
            {errors.expiresAt && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.expiresAt}</p>}
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Message Body *</label>
            <textarea
              rows={4}
              value={values.body}
              onChange={(e) => setValues((p) => ({ ...p, body: e.target.value }))}
              placeholder="Write the full announcement details…"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
            />
            {errors.body && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.body}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Status</label>
            <select
              value={values.status}
              onChange={(e) =>
                setValues((p) => ({ ...p, status: e.target.value as AnnouncementStatus }))
              }
              className={inputClass}
            >
              <option value="published">Published (Live)</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Poster / Document Link (optional)</label>
            <input
              type="url"
              value={values.attachmentUrl}
              onChange={(e) => setValues((p) => ({ ...p, attachmentUrl: e.target.value }))}
              placeholder="https://…"
              className={inputClass}
            />
            {errors.attachmentUrl && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.attachmentUrl}</p>}
          </div>

          <label className="sm:col-span-2 flex items-center gap-2.5 text-sm text-[#172B18] dark:text-[#EFF6F1] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={values.pinned}
              onChange={(e) => setValues((p) => ({ ...p, pinned: e.target.checked }))}
              className="h-4 w-4 accent-[#06602B]"
            />
            <span>Pin this notice to the top of the branch feed</span>
          </label>
        </form>
      </Modal>
    </div>
  );
}
