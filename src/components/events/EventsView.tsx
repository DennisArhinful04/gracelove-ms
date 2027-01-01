import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarPlus,
  ClipboardCheck,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Mail,
  Plus,
  Send,
  Settings2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildGoogleCalendarUrl,
  DEFAULT_EVENT_TIMEZONE,
  downloadIcsFile,
  eventToCalendarInput,
  formatEventTimeWindow,
  generateIcsContent,
} from '../../lib/calendarUtils';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  calculateQuotaSummary,
  getUtcDateKey,
  shouldCountAsSentToday,
} from '../../lib/emailQuotaQueue';
import {
  AUDIENCE_TYPE_LABELS,
  DEFAULT_NOTIFICATION_SETTINGS,
  detectSignificantEventChanges,
  PUBLICATION_STATUS_LABELS,
  resolveEffectiveAudienceType,
  resolveEffectivePublicationStatus,
  resolveEligibleRecipients,
} from '../../lib/eventAutomationUtils';
import { isSafeHttpUrl } from '../../lib/googleFormsUtils';
import { triggerHaptic } from '../../lib/haptics';
import { EVENT_CATEGORIES } from '../../lib/phase34Utils';
import { validateEventForm } from '../../lib/phase34Validation';
import { canManageMembers, isHQAdmin, isSuperAdmin } from '../../lib/rbac';
import { formatDateOnly } from '../../lib/utils';
import type { FieldErrors } from '../../lib/validation';
import {
  executeEventCampaign,
  fetchEmailProviderStatus,
  fetchEmailQueue,
  fetchEmailUsageDaily,
  fetchEventCampaigns,
  fetchEventInvitations,
  fetchEventRSVPs,
  fetchMemberNotificationPreferences,
  processDeferredEmailQueue,
  upsertMemberNotificationPreference,
} from '../../services/eventAutomationService';
import { fetchEventRegistrationSummaries } from '../../services/eventRegistrationService';
import { createEvent, updateEvent } from '../../services/phase3Service';
import type {
  Branch,
  Church,
  ChurchEvent,
  Department,
  DepartmentMembership,
  EmailProviderStatus,
  EmailQueueItem,
  EmailUsageDaily,
  EventFormValues,
  EventInvitation,
  EventNotificationCampaign,
  EventPublicationStatus,
  EventRegistrationSummary,
  EventRSVP,
  Member,
  MemberNotificationPreferences,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { EmailConfigurationPanel } from './EmailConfigurationPanel';
import { EventAnalyticsPanel } from './EventAnalyticsPanel';
import { EventEmailPreviewModal } from './EventEmailPreviewModal';
import { EventFormModal } from './EventFormModal';
import { EventPublishConfirmModal } from './EventPublishConfirmModal';
import { EventRegistrationsPanel } from './EventRegistrationsPanel';

interface EventsViewProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  departments: Department[];
  departmentMemberships: DepartmentMembership[];
  members: Member[];
  selectedBranchId: string;
  events: ChurchEvent[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

type EventsTab = 'directory' | 'registrations' | 'analytics' | 'preferences' | 'setup';

export function EventsView({
  church,
  profile,
  branches,
  departments,
  departmentMemberships,
  members,
  selectedBranchId,
  events,
  loading,
  onRefresh,
}: EventsViewProps) {
  const canWrite = canManageMembers(profile);
  const hq = isHQAdmin(profile);
  const superAdmin = isSuperAdmin(profile);

  const [tab, setTab] = useState<EventsTab>('directory');
  const [statusFilter, setStatusFilter] = useState<'all' | EventPublicationStatus>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ChurchEvent | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<keyof EventFormValues>>({});

  // Automation data from Firestore + Brevo backend
  const [providerStatus, setProviderStatus] = useState<EmailProviderStatus | null>(null);
  const [campaigns, setCampaigns] = useState<EventNotificationCampaign[]>([]);
  const [invitations, setInvitations] = useState<EventInvitation[]>([]);
  const [rsvps, setRsvps] = useState<EventRSVP[]>([]);
  const [preferences, setPreferences] = useState<MemberNotificationPreferences[]>([]);
  const [emailQueue, setEmailQueue] = useState<EmailQueueItem[]>([]);
  const [dailyUsage, setDailyUsage] = useState<EmailUsageDaily | null>(null);
  const [processingQueue, setProcessingQueue] = useState(false);
  const [regSummaries, setRegSummaries] = useState<Record<string, EventRegistrationSummary>>({});
  const [selectedRegEventId, setSelectedRegEventId] = useState<string>('');

  // Email Preview state
  const [previewEvent, setPreviewEvent] = useState<ChurchEvent | null>(null);
  const [previewVariant, setPreviewVariant] = useState<'invitation' | 'update' | 'cancellation'>('invitation');
  const [previewChanges, setPreviewChanges] = useState<string[] | undefined>(undefined);

  // Confirm Publish / Update / Cancel modal state
  const [pendingAction, setPendingAction] = useState<{
    mode: 'publish' | 'update' | 'cancel';
    values: EventFormValues;
    existing: ChurchEvent | null;
    changeSummary: string[];
  } | null>(null);
  const [executingAction, setExecutingAction] = useState(false);

  const defaultBranch =
    selectedBranchId !== ALL_BRANCHES_ID
      ? selectedBranchId
      : hq
      ? 'all'
      : branches[0]?.branchId || '';

  const buildEmptyValues = useCallback((): EventFormValues => {
    return {
      branchId: defaultBranch,
      title: '',
      category: EVENT_CATEGORIES[0],
      posterUrl: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      startTime: '09:00',
      endTime: '11:00',
      timezone: DEFAULT_EVENT_TIMEZONE,
      venue: '',
      organizer: '',
      contactEmail: church?.contactEmail || '',
      contactPhone: church?.contactPhone || '',
      registrationRequired: false,
      maxAttendance: '',
      visibility: defaultBranch === 'all' ? 'church_members' : 'branch_only',
      description: '',
      status: 'upcoming',
      publicationStatus: 'draft',
      audienceType: defaultBranch === 'all' && hq ? 'all_church' : 'branch',
      audienceBranchIds: [],
      audienceDepartmentIds: [],
      audienceMemberIds: [],
      scheduledPublishAt: '',
      notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS },
      googleFormUrl: '',
      googleFormId: '',
      requiresPayment: false,
      registrationFeeGHS: '',
    };
  }, [defaultBranch, church?.contactEmail, church?.contactPhone, hq]);

  const [values, setValues] = useState<EventFormValues>(() => buildEmptyValues());

  const loadAutomationData = useCallback(async () => {
    try {
      const [statusRes, cmpRes, invRes, rsvpRes, prefRes, queueRes, usageRes, summaryRes] = await Promise.all([
        fetchEmailProviderStatus(),
        fetchEventCampaigns(profile),
        fetchEventInvitations(profile),
        fetchEventRSVPs(profile),
        fetchMemberNotificationPreferences(profile),
        fetchEmailQueue(profile),
        fetchEmailUsageDaily(getUtcDateKey()),
        fetchEventRegistrationSummaries().catch(() => ({})),
      ]);
      setProviderStatus(statusRes);
      setCampaigns(cmpRes);
      setInvitations(invRes);
      setRsvps(rsvpRes);
      setPreferences(prefRes);
      setEmailQueue(queueRes);
      setDailyUsage(usageRes);
      setRegSummaries(summaryRes);
    } catch (err) {
      console.error('Failed loading event automation data:', err);
    }
  }, [profile]);

  useEffect(() => {
    void loadAutomationData();
  }, [loadAutomationData]);

  const branchName = (id: string) =>
    id === 'all' ? 'All Branches (Church-Wide)' : branches.find((b) => b.branchId === id)?.name || id;

  const describeAudience = (ev: Pick<ChurchEvent, 'branchId' | 'audienceType' | 'audienceBranchIds' | 'audienceDepartmentIds' | 'audienceMemberIds'>) => {
    const type = ev.audienceType || (ev.branchId === 'all' ? 'all_church' : 'branch');
    if (type === 'all_church') return 'Entire GraceLove Chapel';
    if (type === 'branch') return branchName(ev.branchId);
    if (type === 'selected_branches') {
      const names = (ev.audienceBranchIds || []).map((id) => branchName(id));
      return names.length > 0 ? names.join(', ') : 'Selected Branches';
    }
    if (type === 'department') {
      const names = (ev.audienceDepartmentIds || [])
        .map((id) => departments.find((d) => d.id === id)?.name || id);
      return names.length > 0 ? `Dept: ${names.join(', ')}` : 'Specific Department';
    }
    return `${ev.audienceMemberIds?.length || 0} selected member(s)`;
  };

  const filtered = useMemo(
    () =>
      events.filter((e) => {
        if (selectedBranchId !== ALL_BRANCHES_ID && e.branchId !== 'all' && e.branchId !== selectedBranchId) {
          return false;
        }
        if (statusFilter !== 'all' && resolveEffectivePublicationStatus(e) !== statusFilter) {
          return false;
        }
        return true;
      }),
    [events, selectedBranchId, statusFilter]
  );

  const openCreate = () => {
    setEditing(null);
    setErrors({});
    setValues(buildEmptyValues());
    setFormOpen(true);
  };

  const openEdit = (ev: ChurchEvent) => {
    setEditing(ev);
    setErrors({});
    setValues({
      branchId: ev.branchId,
      title: ev.title,
      category: ev.category,
      posterUrl: ev.posterUrl || '',
      startDate: ev.startDate,
      endDate: ev.endDate || '',
      startTime: ev.startTime || '',
      endTime: ev.endTime || '',
      timezone: ev.timezone || DEFAULT_EVENT_TIMEZONE,
      venue: ev.venue || '',
      organizer: ev.organizer || '',
      contactEmail: ev.contactEmail || '',
      contactPhone: ev.contactPhone || '',
      registrationRequired: Boolean(ev.registrationRequired),
      maxAttendance: ev.maxAttendance ? String(ev.maxAttendance) : '',
      visibility: ev.visibility || (ev.branchId === 'all' ? 'church_members' : 'branch_only'),
      description: ev.description || '',
      status: ev.status,
      publicationStatus: resolveEffectivePublicationStatus(ev),
      audienceType: resolveEffectiveAudienceType(ev),
      audienceBranchIds: ev.audienceBranchIds || [],
      audienceDepartmentIds: ev.audienceDepartmentIds || [],
      audienceMemberIds: ev.audienceMemberIds || [],
      scheduledPublishAt: ev.scheduledPublishAt || '',
      notificationSettings: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(ev.notificationSettings || {}),
      },
      googleFormUrl: ev.googleFormUrl || '',
      googleFormId: ev.googleFormId || '',
      requiresPayment: Boolean(ev.requiresPayment),
      registrationFeeGHS: ev.registrationFeeGHS ? String(ev.registrationFeeGHS) : '',
    });
    setFormOpen(true);
  };

  const draftAsEvent = (vals: EventFormValues, base?: ChurchEvent | null): ChurchEvent => ({
    id: base?.id || 'preview-draft',
    churchId: church?.churchId || 'gracelove-chapel',
    branchId: vals.branchId,
    title: vals.title.trim() || 'Untitled Event',
    category: vals.category,
    posterUrl: vals.posterUrl.trim(),
    startDate: vals.startDate,
    endDate: vals.endDate,
    startTime: vals.startTime,
    endTime: vals.endTime,
    timezone: vals.timezone || DEFAULT_EVENT_TIMEZONE,
    venue: vals.venue.trim(),
    organizer: vals.organizer.trim(),
    contactEmail: vals.contactEmail.trim(),
    contactPhone: vals.contactPhone.trim(),
    registrationRequired: vals.registrationRequired,
    maxAttendance: vals.maxAttendance ? Number(vals.maxAttendance) : undefined,
    visibility: vals.visibility,
    description: vals.description.trim(),
    status: vals.status,
    publicationStatus: vals.publicationStatus,
    audienceType: vals.audienceType,
    audienceBranchIds: vals.audienceBranchIds,
    audienceDepartmentIds: vals.audienceDepartmentIds,
    audienceMemberIds: vals.audienceMemberIds,
    notificationSettings: vals.notificationSettings,
    googleFormUrl: vals.googleFormUrl.trim(),
    googleFormId: vals.googleFormId.trim(),
    requiresPayment: vals.requiresPayment,
    registrationFeeGHS: vals.requiresPayment && vals.registrationFeeGHS ? Number(vals.registrationFeeGHS) : 0,
    calendarSequence: base?.calendarSequence || 0,
    createdBy: profile.uid,
    createdAt: base?.createdAt || null,
    updatedAt: base?.updatedAt || null,
  });

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validateEventForm(values);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check event fields.');
      triggerHaptic('warning');
      return;
    }

    const prevStatus = editing ? resolveEffectivePublicationStatus(editing) : 'draft';
    const nextStatus = values.publicationStatus;

    // Require explicit confirmation before publishing, cancelling, or making significant edits to a published event
    if (nextStatus === 'published' && prevStatus !== 'published') {
      setPendingAction({ mode: 'publish', values, existing: editing, changeSummary: [] });
      return;
    }
    if (editing && prevStatus === 'published' && nextStatus === 'cancelled') {
      setPendingAction({
        mode: 'cancel',
        values,
        existing: editing,
        changeSummary: ['Event cancelled'],
      });
      return;
    }
    if (editing && prevStatus === 'published' && nextStatus === 'published') {
      const changes = detectSignificantEventChanges(editing, values);
      if (changes.length > 0 && values.notificationSettings.notifyOnUpdate) {
        setPendingAction({
          mode: 'update',
          values,
          existing: editing,
          changeSummary: changes,
        });
        return;
      }
    }

    // Save draft / scheduled / minor edits directly without triggering emails
    void persistEventDirect(values, editing);
  };

  const persistEventDirect = async (vals: EventFormValues, target: ChurchEvent | null) => {
    setSaving(true);
    try {
      if (target) {
        await updateEvent(profile, target, vals);
        toast.success(`Updated ${vals.title}.`);
      } else {
        await createEvent(profile, vals);
        toast.success(
          vals.publicationStatus === 'draft'
            ? `Saved draft: ${vals.title} (no emails sent).`
            : `Scheduled ${vals.title}.`
        );
      }
      triggerHaptic('success');
      setFormOpen(false);
      await Promise.all([onRefresh(), loadAutomationData()]);
    } catch {
      triggerHaptic('error');
      toast.error('Could not save event.');
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setExecutingAction(true);
    const { mode, values: vals, existing, changeSummary } = pendingAction;

    try {
      const savedEvent = existing
        ? await updateEvent(profile, existing, vals, {
            changeSummary,
            incrementSequence: mode === 'update' || mode === 'cancel',
          })
        : await createEvent(profile, vals);

      const shouldNotify =
        mode === 'publish'
          ? vals.notificationSettings.sendOnPublish
          : vals.notificationSettings.notifyOnUpdate;

      if (shouldNotify) {
        const resolved = resolveEligibleRecipients(
          {
            audienceType: vals.audienceType,
            branchId: vals.branchId,
            audienceBranchIds: vals.audienceBranchIds,
            audienceDepartmentIds: vals.audienceDepartmentIds,
            audienceMemberIds: vals.audienceMemberIds,
          },
          members,
          branches,
          departmentMemberships,
          preferences
        );

        const campaignType =
          mode === 'cancel' ? 'cancellation' : mode === 'update' ? 'update' : 'invitation';

        const todayKey = getUtcDateKey();
        const sentFromInv = invitations.filter((i) => shouldCountAsSentToday(i, todayKey)).length;
        const sentTodayBaseline = Math.max(
          providerStatus?.sentToday || 0,
          dailyUsage?.sentCount || 0,
          sentFromInv
        );

        const outcome = await executeEventCampaign({
          actor: profile,
          event: savedEvent,
          church,
          branchName: branchName(savedEvent.branchId),
          campaignType,
          audienceLabel: describeAudience(savedEvent),
          recipients: resolved.eligible,
          existingCampaigns: campaigns,
          sentTodayBaseline,
          changeSummary,
          skippedCount: resolved.skippedNoEmail + resolved.skippedInactive + resolved.skippedOptedOut,
          versionTag: savedEvent.calendarSequence || 0,
        });

        if (outcome.status === 'awaiting_provider' || outcome.status === 'partial_queued') {
          toast.warning(outcome.message);
        } else if (outcome.status === 'accepted') {
          toast.success(outcome.message);
        } else if (outcome.status === 'duplicate') {
          toast.info(outcome.message);
        } else {
          toast.error(outcome.message);
        }
      } else {
        toast.success(
          mode === 'cancel'
            ? `Cancelled ${savedEvent.title}.`
            : `Published ${savedEvent.title} without sending emails.`
        );
      }

      triggerHaptic('success');
      setPendingAction(null);
      setFormOpen(false);
      await Promise.all([onRefresh(), loadAutomationData()]);
    } catch {
      triggerHaptic('error');
      toast.error('Could not complete event action.');
    } finally {
      setExecutingAction(false);
    }
  };

  const handleQuickPublish = (ev: ChurchEvent) => {
    const vals: EventFormValues = {
      branchId: ev.branchId,
      title: ev.title,
      category: ev.category,
      posterUrl: ev.posterUrl || '',
      startDate: ev.startDate,
      endDate: ev.endDate || '',
      startTime: ev.startTime || '',
      endTime: ev.endTime || '',
      timezone: ev.timezone || DEFAULT_EVENT_TIMEZONE,
      venue: ev.venue || '',
      organizer: ev.organizer || '',
      contactEmail: ev.contactEmail || '',
      contactPhone: ev.contactPhone || '',
      registrationRequired: Boolean(ev.registrationRequired),
      maxAttendance: ev.maxAttendance ? String(ev.maxAttendance) : '',
      visibility: ev.visibility || 'church_members',
      description: ev.description || '',
      status: ev.status,
      publicationStatus: 'published',
      audienceType: resolveEffectiveAudienceType(ev),
      audienceBranchIds: ev.audienceBranchIds || [],
      audienceDepartmentIds: ev.audienceDepartmentIds || [],
      audienceMemberIds: ev.audienceMemberIds || [],
      scheduledPublishAt: '',
      notificationSettings: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(ev.notificationSettings || {}),
      },
      googleFormUrl: ev.googleFormUrl || '',
      googleFormId: ev.googleFormId || '',
      requiresPayment: Boolean(ev.requiresPayment),
      registrationFeeGHS: ev.registrationFeeGHS ? String(ev.registrationFeeGHS) : '',
    };
    setPendingAction({ mode: 'publish', values: vals, existing: ev, changeSummary: [] });
  };

  const handleTriggerReminder = async (ev: ChurchEvent, type: 'reminder_48h' | 'reminder_24h') => {
    const resolved = resolveEligibleRecipients(
      {
        audienceType: resolveEffectiveAudienceType(ev),
        branchId: ev.branchId,
        audienceBranchIds: ev.audienceBranchIds,
        audienceDepartmentIds: ev.audienceDepartmentIds,
        audienceMemberIds: ev.audienceMemberIds,
        isReminder: true,
      },
      members,
      branches,
      departmentMemberships,
      preferences
    );

    const todayKey = getUtcDateKey();
    const sentFromInv = invitations.filter((i) => shouldCountAsSentToday(i, todayKey)).length;
    const sentTodayBaseline = Math.max(
      providerStatus?.sentToday || 0,
      dailyUsage?.sentCount || 0,
      sentFromInv
    );

    const outcome = await executeEventCampaign({
      actor: profile,
      event: ev,
      church,
      branchName: branchName(ev.branchId),
      campaignType: type,
      audienceLabel: describeAudience(ev),
      recipients: resolved.eligible,
      existingCampaigns: campaigns,
      sentTodayBaseline,
      skippedCount: resolved.skippedNoEmail + resolved.skippedInactive + resolved.skippedOptedOut,
    });

    if (outcome.status === 'awaiting_provider' || outcome.status === 'partial_queued') {
      toast.warning(outcome.message);
    } else if (outcome.status === 'accepted') {
      toast.success(outcome.message);
    } else if (outcome.status === 'duplicate') {
      toast.info(outcome.message);
    } else {
      toast.error(outcome.message);
    }
    await loadAutomationData();
  };

  const handleProcessQueue = async () => {
    setProcessingQueue(true);
    try {
      const outcome = await processDeferredEmailQueue({
        queueItems: emailQueue,
        events,
        church,
        branchNameResolver: branchName,
        sentTodayBaseline: quotaSummary.sentToday,
      });
      if (outcome.remainingQueuedCount > 0) {
        toast.warning(outcome.message);
      } else {
        toast.success(outcome.message);
      }
      await loadAutomationData();
    } catch {
      toast.error('Unable to process queued emails right now.');
    } finally {
      setProcessingQueue(false);
    }
  };

  const handleTogglePreference = async (
    member: Member,
    key: 'eventNotifications' | 'branchNotifications' | 'departmentNotifications' | 'reminderPreferences' | 'unsubscribed'
  ) => {
    const current = preferences.find((p) => p.memberId === member.id) || {
      memberId: member.id,
      churchId: church?.churchId || 'gracelove-chapel',
      branchId: member.branchId,
      email: (member.email || '').trim().toLowerCase(),
      eventNotifications: true,
      branchNotifications: true,
      departmentNotifications: true,
      reminderPreferences: true,
      unsubscribed: false,
      updatedAt: null,
    };

    try {
      await upsertMemberNotificationPreference(profile, {
        memberId: member.id,
        branchId: member.branchId,
        email: current.email,
        eventNotifications: current.eventNotifications,
        branchNotifications: current.branchNotifications,
        departmentNotifications: current.departmentNotifications,
        reminderPreferences: current.reminderPreferences,
        unsubscribed: current.unsubscribed,
        [key]: !current[key],
      });
      toast.success(`Updated preferences for ${member.firstName}.`);
      await loadAutomationData();
    } catch {
      toast.error('Could not update member notification preference.');
    }
  };

  const pendingRecipientStats = useMemo(() => {
    if (!pendingAction) return null;
    return resolveEligibleRecipients(
      {
        audienceType: pendingAction.values.audienceType,
        branchId: pendingAction.values.branchId,
        audienceBranchIds: pendingAction.values.audienceBranchIds,
        audienceDepartmentIds: pendingAction.values.audienceDepartmentIds,
        audienceMemberIds: pendingAction.values.audienceMemberIds,
      },
      members,
      branches,
      departmentMemberships,
      preferences
    );
  }, [pendingAction, members, branches, departmentMemberships, preferences]);

  const membersWithEmail = useMemo(
    () => members.filter((m) => m.status === 'active' && Boolean(m.email?.trim())),
    [members]
  );

  const todayKey = getUtcDateKey();
  const sentFromInvitationsToday = useMemo(
    () => invitations.filter((i) => shouldCountAsSentToday(i, todayKey)).length,
    [invitations, todayKey]
  );
  const failedTotal = useMemo(
    () => invitations.filter((i) => i.deliveryStatus === 'failed').length,
    [invitations]
  );
  const lastDeliveredAt = useMemo(() => {
    const times = invitations
      .map((i) => i.deliveredAt)
      .filter((t): t is string => Boolean(t))
      .sort()
      .reverse();
    return times[0] || dailyUsage?.lastDeliveredAt || null;
  }, [invitations, dailyUsage?.lastDeliveredAt]);
  const pendingQueueCount = useMemo(
    () =>
      emailQueue.filter(
        (q) =>
          q.status === 'queued' ||
          q.status === 'deferred_quota' ||
          q.status === 'awaiting_provider'
      ).length,
    [emailQueue]
  );
  const quotaSummary = useMemo(
    () =>
      calculateQuotaSummary(
        Math.max(providerStatus?.sentToday || 0, dailyUsage?.sentCount || 0, sentFromInvitationsToday),
        pendingQueueCount,
        failedTotal,
        providerStatus?.dailyLimit || 300
      ),
    [providerStatus?.sentToday, providerStatus?.dailyLimit, dailyUsage?.sentCount, sentFromInvitationsToday, pendingQueueCount, failedTotal]
  );

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Events' },
        ]}
        title="Events"
        description="Schedule programmes, publish targeted event invitations, track RSVPs, and share Google Calendar / .ics invites."
        actions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Event
            </Button>
          ) : null
        }
      />

      {/* Super Admin Only: Brevo Quota & Configuration Banner */}
      {superAdmin && providerStatus && !providerStatus.configured && (
        <div className="rounded-xl border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[#8A6100] dark:text-[#FEBF29]">
                Email Delivery Configuration Required
              </p>
              <p className="text-xs text-[#8A6100]/90 dark:text-[#FEBF29]/85 mt-0.5">
                Events, Google Calendar links, .ics downloads, and RSVPs are active. Open Email Configuration to review server settings.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setTab('setup')}>
            Email Configuration
          </Button>
        </div>
      )}

      {superAdmin && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Daily allowance', value: quotaSummary.dailyLimit, color: 'text-[#172B18] dark:text-[#EFF6F1]' },
            { label: 'Emails sent', value: quotaSummary.sentToday, color: 'text-[#06602B] dark:text-[#5EE094]' },
            {
              label: 'Emails remaining',
              value: quotaSummary.remainingToday,
              color: quotaSummary.quotaExhausted ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#06602B] dark:text-[#5EE094]',
            },
            {
              label: 'Queued emails',
              value: quotaSummary.queuedCount,
              color: quotaSummary.queuedCount > 0 ? 'text-[#8A6100] dark:text-[#FEBF29]' : 'text-[#172B18] dark:text-[#EFF6F1]',
            },
          ].map((stat) => (
            <div key={stat.label} className="glc-card px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">{stat.label}</span>
              <span className={`text-lg font-bold tabular-nums ${stat.color}`}>{stat.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#E2E8E2] dark:border-[#20372A]">
        {[
          { id: 'directory' as const, label: 'Events Directory', icon: Calendar },
          { id: 'registrations' as const, label: 'Form & Payments', icon: ClipboardCheck },
          { id: 'analytics' as const, label: 'Communication Analytics', icon: BarChart3 },
          { id: 'preferences' as const, label: 'Email Preferences', icon: Mail },
          ...(superAdmin
            ? [{ id: 'setup' as const, label: 'Email Configuration', icon: Settings2 }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTab(item.id);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#06602B] dark:border-[#5EE094] text-[#06602B] dark:text-[#5EE094]'
                  : 'border-transparent text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Events Directory */}
      {tab === 'directory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'published', 'scheduled', 'draft', 'cancelled', 'completed'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#06602B] text-white border-[#06602B]'
                      : 'bg-white dark:bg-[#101C15] text-[#64748B] dark:text-[#9BB0A3] border-[#E2E8E2] dark:border-[#264232] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  {st === 'all' ? 'All Events' : PUBLICATION_STATUS_LABELS[st]}
                </button>
              )
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2].map((n) => (
                <div key={n} className="h-44 rounded-xl bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] glc-shimmer" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="glc-card p-12 text-center">
              <Calendar className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No matching events yet</h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
                Create a draft or publish an upcoming service, conference, or branch programme.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((ev) => {
                const pubStatus = resolveEffectivePublicationStatus(ev);
                const evRsvps = rsvps.filter((r) => r.eventId === ev.id);
                const attending = evRsvps.filter((r) => r.response === 'attending').length;
                const maybe = evRsvps.filter((r) => r.response === 'maybe').length;
                const calUrl = buildGoogleCalendarUrl(
                  eventToCalendarInput(ev, branchName(ev.branchId))
                );

                return (
                  <article
                    key={ev.id}
                    className="glc-card-interactive p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      {ev.posterUrl && (
                        <img
                          src={ev.posterUrl}
                          alt={ev.title}
                          className="w-full h-32 object-cover rounded-lg border border-[#E2E8E2] dark:border-[#20372A] mb-2"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#06602B] dark:text-[#5EE094]">
                          {ev.category}
                        </p>
                        <span
                          className={`text-xs font-semibold capitalize ${
                            pubStatus === 'published'
                              ? 'text-[#06602B] dark:text-[#5EE094]'
                              : pubStatus === 'cancelled'
                              ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                              : pubStatus === 'scheduled'
                              ? 'text-[#8A6100] dark:text-[#FEBF29]'
                              : 'text-[#64748B] dark:text-[#9BB0A3]'
                          }`}
                        >
                          {PUBLICATION_STATUS_LABELS[pubStatus]}
                        </span>
                      </div>

                      <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1] leading-snug">
                        {ev.title}
                      </h2>

                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                        {formatDateOnly(ev.startDate)} ·{' '}
                        {formatEventTimeWindow(ev.startTime, ev.endTime, ev.timezone)}
                      </p>

                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                        {describeAudience(ev)}
                        {ev.venue ? ` · ${ev.venue}` : ''}
                      </p>

                      {ev.description && (
                        <p className="text-xs text-[#172B18]/80 dark:text-[#EFF6F1]/80 line-clamp-2 pt-0.5">
                          {ev.description}
                        </p>
                      )}

                      {evRsvps.length > 0 && (
                        <p className="text-[11px] font-medium text-[#06602B] dark:text-[#5EE094] tabular-nums pt-1">
                          RSVPs: {attending} attending · {maybe} maybe
                        </p>
                      )}

                      {(() => {
                        const regSum = regSummaries[ev.id];
                        const hasFormOrFee =
                          Boolean(ev.googleFormUrl || ev.googleFormId || ev.requiresPayment) ||
                          Boolean(regSum && regSum.totalCount > 0);
                        if (!hasFormOrFee) return null;
                        return (
                          <div className="pt-1.5 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(ev.googleFormUrl || ev.googleFormId) && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#06602B]/10 dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094] text-[10px] font-semibold">
                                  Google Form Attached
                                </span>
                              )}
                              {ev.requiresPayment && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29] text-[10px] font-semibold tabular-nums">
                                  Fee: GH₵ {(ev.registrationFeeGHS || 0).toFixed(2)}
                                </span>
                              )}
                            </div>
                            {regSum && regSum.totalCount > 0 && (
                              <p className="text-[11px] font-medium text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                                {regSum.totalCount} registered ·{' '}
                                <span className="text-[#06602B] dark:text-[#5EE094]">{regSum.paidCount} paid</span> ·{' '}
                                <span className="text-[#B91C1C] dark:text-[#FCA5A5]">{regSum.unpaidCount} unpaid</span> ·{' '}
                                {regSum.verifiedCount} verified
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={calUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#FEBF29] hover:bg-[#E5AA1E] text-[#172B18] text-[11px] font-bold transition-colors"
                        >
                          <CalendarPlus className="h-3.5 w-3.5" />
                          Google Calendar
                        </a>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const ics = generateIcsContent(
                              eventToCalendarInput(ev, branchName(ev.branchId))
                            );
                            downloadIcsFile(ev.title, ics);
                            toast.success('Downloaded calendar invitation (.ics).');
                          }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          .ics
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setPreviewEvent(ev);
                            setPreviewVariant(
                              pubStatus === 'cancelled' ? 'cancellation' : 'invitation'
                            );
                            setPreviewChanges(ev.lastChangeSummary);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Preview
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            triggerHaptic('light');
                            setSelectedRegEventId(ev.id);
                            setTab('registrations');
                          }}
                        >
                          <ClipboardCheck className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                          Form &amp; Payments
                        </Button>
                        {ev.googleFormUrl && isSafeHttpUrl(ev.googleFormUrl) && (
                          <a
                            href={ev.googleFormUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[11px] font-semibold text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] transition-colors"
                          >
                            <ExternalLink className="h-3 w-3 text-[#06602B] dark:text-[#5EE094]" />
                            Open Form
                          </a>
                        )}
                      </div>

                      {canWrite && (hq || ev.branchId !== 'all') && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(pubStatus === 'draft' || pubStatus === 'scheduled') && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleQuickPublish(ev)}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Publish
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => openEdit(ev)}>
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1B: Google Form Responses, Payments & Verification */}
      {tab === 'registrations' && (
        <EventRegistrationsPanel
          profile={profile}
          events={events}
          branches={branches}
          selectedEventId={selectedRegEventId}
          onSelectEventId={setSelectedRegEventId}
          summaries={regSummaries}
          onSummaryChanged={async () => {
            const summaryRes = await fetchEventRegistrationSummaries().catch(() => ({}));
            setRegSummaries(summaryRes);
          }}
          onEditEvent={canWrite ? openEdit : undefined}
        />
      )}

      {/* TAB 2: Communication Analytics */}
      {tab === 'analytics' && (
        <EventAnalyticsPanel
          profile={profile}
          events={events}
          branches={branches}
          members={members}
          campaigns={campaigns}
          invitations={invitations}
          rsvps={rsvps}
          onTriggerReminder={handleTriggerReminder}
          onRefresh={loadAutomationData}
        />
      )}

      {/* TAB 3: Email Notification Preferences */}
      {tab === 'preferences' && (
        <div className="glc-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A]">
            <h2 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              Member Email Notification Preferences
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
              Recipients opted out of a category are automatically excluded before dispatch.
            </p>
          </div>
          {membersWithEmail.length === 0 ? (
            <p className="p-6 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              No active members with registered email addresses yet. Add email addresses in the Members directory to manage preferences.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Member</th>
                    <th className="px-4 py-2.5 font-semibold">Email</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Church-Wide</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Branch</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Department</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Reminders</th>
                    <th className="px-4 py-2.5 font-semibold text-center">Unsubscribed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {membersWithEmail.map((m) => {
                    const p = preferences.find((x) => x.memberId === m.id);
                    const vals = {
                      eventNotifications: p?.eventNotifications ?? true,
                      branchNotifications: p?.branchNotifications ?? true,
                      departmentNotifications: p?.departmentNotifications ?? true,
                      reminderPreferences: p?.reminderPreferences ?? true,
                      unsubscribed: p?.unsubscribed ?? false,
                    };
                    return (
                      <tr key={m.id} className="hover:bg-[#F5F7F5]/50 dark:hover:bg-[#15241B]/70">
                        <td className="px-4 py-2.5 font-medium text-[#172B18] dark:text-[#EFF6F1]">
                          {m.firstName} {m.lastName}
                        </td>
                        <td className="px-4 py-2.5 text-[#64748B] dark:text-[#9BB0A3]">{m.email}</td>
                        {(
                          [
                            'eventNotifications',
                            'branchNotifications',
                            'departmentNotifications',
                            'reminderPreferences',
                            'unsubscribed',
                          ] as const
                        ).map((key) => (
                          <td key={key} className="px-4 py-2.5 text-center">
                            <input
                              type="checkbox"
                              disabled={!canWrite}
                              checked={vals[key]}
                              onChange={() => void handleTogglePreference(m, key)}
                              aria-label={`${key} for ${m.firstName} ${m.lastName}`}
                              className="h-4 w-4 accent-[#06602B] cursor-pointer disabled:opacity-50"
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Super Admin Only Email Configuration */}
      {superAdmin && tab === 'setup' && (
        <EmailConfigurationPanel
          church={church}
          profile={profile}
          providerStatus={providerStatus}
          quotaSummary={quotaSummary}
          queueItems={emailQueue}
          failedTotal={failedTotal}
          lastDeliveredAt={lastDeliveredAt}
          sampleEvent={events[0] || draftAsEvent(values)}
          sampleBranchName={events[0] ? branchName(events[0].branchId) : branchName(defaultBranch)}
          onProcessQueue={handleProcessQueue}
          processingQueue={processingQueue}
          onRefresh={loadAutomationData}
        />
      )}

      {/* Event Creation / Edit Modal */}
      <EventFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        hq={hq}
        branches={branches}
        departments={departments}
        departmentMemberships={departmentMemberships}
        members={members}
        preferences={preferences}
        values={values}
        setValues={setValues}
        errors={errors}
        saving={saving}
        providerStatus={providerStatus}
        onSubmit={handleFormSubmit}
        onPreviewDraft={() => {
          setPreviewEvent(draftAsEvent(values, editing));
          setPreviewVariant(
            values.publicationStatus === 'cancelled' ? 'cancellation' : 'invitation'
          );
          setPreviewChanges(undefined);
        }}
      />

      {/* Publish / Update / Cancel Confirmation Modal */}
      {pendingAction && pendingRecipientStats && (
        <EventPublishConfirmModal
          open={Boolean(pendingAction)}
          onClose={() => setPendingAction(null)}
          onConfirm={executeConfirmedAction}
          onPreviewEmail={() => {
            setPreviewEvent(draftAsEvent(pendingAction.values, pendingAction.existing));
            setPreviewVariant(
              pendingAction.mode === 'cancel'
                ? 'cancellation'
                : pendingAction.mode === 'update'
                ? 'update'
                : 'invitation'
            );
            setPreviewChanges(pendingAction.changeSummary);
          }}
          busy={executingAction}
          mode={pendingAction.mode}
          eventTitle={pendingAction.values.title}
          audienceLabel={describeAudience(pendingAction.values)}
          eligibleCount={pendingRecipientStats.eligible.length}
          skippedNoEmail={pendingRecipientStats.skippedNoEmail}
          skippedOptedOut={pendingRecipientStats.skippedOptedOut}
          autoSendEnabled={
            pendingAction.mode === 'publish'
              ? pendingAction.values.notificationSettings.sendOnPublish
              : pendingAction.values.notificationSettings.notifyOnUpdate
          }
          remindersLabel={
            [
              pendingAction.values.notificationSettings.send48hReminder ? '48h before' : '',
              pendingAction.values.notificationSettings.send24hReminder ? '24h before' : '',
            ]
              .filter(Boolean)
              .join(' & ') || 'Disabled'
          }
          changeSummary={pendingAction.changeSummary}
          providerStatus={providerStatus}
        />
      )}

      {/* Email Preview Modal */}
      <EventEmailPreviewModal
        open={Boolean(previewEvent)}
        onClose={() => setPreviewEvent(null)}
        event={previewEvent}
        church={church}
        branchName={previewEvent ? branchName(previewEvent.branchId) : 'GraceLove Chapel'}
        profile={profile}
        providerStatus={providerStatus}
        variant={previewVariant}
        changeSummary={previewChanges}
      />
    </div>
  );
}
