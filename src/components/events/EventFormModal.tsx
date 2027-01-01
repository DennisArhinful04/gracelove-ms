import { useMemo, type FormEvent } from 'react';
import { AlertTriangle, Bell, Eye, Link2, Users } from 'lucide-react';
import { DEFAULT_EVENT_TIMEZONE } from '../../lib/calendarUtils';
import {
  AUDIENCE_TYPE_LABELS,
  resolveEligibleRecipients,
} from '../../lib/eventAutomationUtils';
import { extractGoogleFormInfo } from '../../lib/googleFormsUtils';
import { EVENT_CATEGORIES } from '../../lib/phase34Utils';
import type { FieldErrors } from '../../lib/validation';
import type {
  Branch,
  ChurchEvent,
  Department,
  DepartmentMembership,
  EmailProviderStatus,
  EventAudienceType,
  EventFormValues,
  EventPublicationStatus,
  EventVisibility,
  Member,
  MemberNotificationPreferences,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface EventFormModalProps {
  open: boolean;
  onClose: () => void;
  editing: ChurchEvent | null;
  hq: boolean;
  branches: Branch[];
  departments: Department[];
  departmentMemberships: DepartmentMembership[];
  members: Member[];
  preferences: MemberNotificationPreferences[];
  values: EventFormValues;
  setValues: React.Dispatch<React.SetStateAction<EventFormValues>>;
  errors: FieldErrors<keyof EventFormValues>;
  saving: boolean;
  providerStatus: EmailProviderStatus | null;
  onSubmit: (e: FormEvent) => void;
  onPreviewDraft: () => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B] dark:disabled:text-[#7D9587]';

export function EventFormModal({
  open,
  onClose,
  editing,
  hq,
  branches,
  departments,
  departmentMemberships,
  members,
  preferences,
  values,
  setValues,
  errors,
  saving,
  providerStatus,
  onSubmit,
  onPreviewDraft,
}: EventFormModalProps) {
  const recipientPreview = useMemo(
    () =>
      resolveEligibleRecipients(
        {
          audienceType: values.audienceType,
          branchId: values.branchId,
          audienceBranchIds: values.audienceBranchIds,
          audienceDepartmentIds: values.audienceDepartmentIds,
          audienceMemberIds: values.audienceMemberIds,
        },
        members,
        branches,
        departmentMemberships,
        preferences
      ),
    [
      values.audienceType,
      values.branchId,
      values.audienceBranchIds,
      values.audienceDepartmentIds,
      values.audienceMemberIds,
      members,
      branches,
      departmentMemberships,
      preferences,
    ]
  );

  const toggleIdInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

  const handleAudienceChange = (next: EventAudienceType) => {
    setValues((prev) => {
      if (next === 'all_church') {
        return { ...prev, audienceType: next, branchId: 'all' };
      }
      if (next === 'branch' && prev.branchId === 'all') {
        return {
          ...prev,
          audienceType: next,
          branchId: branches[0]?.branchId || '',
        };
      }
      if (next === 'selected_branches' && prev.audienceBranchIds.length === 0) {
        return {
          ...prev,
          audienceType: next,
          branchId: hq ? 'all' : branches[0]?.branchId || '',
          audienceBranchIds: branches.slice(0, 1).map((b) => b.branchId),
        };
      }
      return { ...prev, audienceType: next };
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${editing.title}` : 'Create Event & Notification Plan'}
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between w-full gap-2">
          <Button variant="outline" size="sm" onClick={onPreviewDraft} disabled={saving || !values.title.trim()}>
            <Eye className="h-4 w-4" />
            Preview Email
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="glc-event-form" loading={saving}>
              {values.publicationStatus === 'published'
                ? editing
                  ? 'Review & Save Changes'
                  : 'Review & Publish'
                : editing
                ? 'Save Changes'
                : values.publicationStatus === 'draft'
                ? 'Save Draft'
                : 'Save Scheduled Event'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="glc-event-form" onSubmit={onSubmit} className="space-y-6">
        {/* Section 1: Event Details */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
            1. Event Details
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Event Title *</label>
              <input
                type="text"
                value={values.title}
                onChange={(e) => setValues((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Annual Thanksgiving Service"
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
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Event Visibility</label>
              <select
                value={values.visibility}
                onChange={(e) => setValues((p) => ({ ...p, visibility: e.target.value as EventVisibility }))}
                className={inputClass}
              >
                <option value="church_members">Church Members</option>
                <option value="branch_only">Branch Only</option>
                <option value="public">Public (Link Accessible)</option>
                <option value="leadership_only">Leadership Only</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Description</label>
              <textarea
                rows={3}
                value={values.description}
                onChange={(e) => setValues((p) => ({ ...p, description: e.target.value }))}
                placeholder="Programme outline, guest ministers, dress code, or special notes..."
                className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              />
              {errors.description && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.description}</p>}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Event Poster / Banner URL (optional, https://)
              </label>
              <input
                type="url"
                value={values.posterUrl}
                onChange={(e) => setValues((p) => ({ ...p, posterUrl: e.target.value }))}
                placeholder="https://..."
                className={inputClass}
              />
              {errors.posterUrl && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.posterUrl}</p>}
            </div>
          </div>
        </section>

        {/* Section 2: Date, Time & Venue */}
        <section className="space-y-3 pt-4 border-t border-[#E2E8E2] dark:border-[#20372A]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
              2. Schedule & Venue
            </h3>
            <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">
              Timezone: {values.timezone || DEFAULT_EVENT_TIMEZONE} (GMT)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Start Date *</label>
              <input
                type="date"
                value={values.startDate}
                onChange={(e) => setValues((p) => ({ ...p, startDate: e.target.value }))}
                className={inputClass}
              />
              {errors.startDate && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.startDate}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Start Time</label>
              <input
                type="time"
                value={values.startTime}
                onChange={(e) => setValues((p) => ({ ...p, startTime: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">End Date</label>
              <input
                type="date"
                value={values.endDate}
                onChange={(e) => setValues((p) => ({ ...p, endDate: e.target.value }))}
                className={inputClass}
              />
              {errors.endDate && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.endDate}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">End Time</label>
              <input
                type="time"
                value={values.endTime}
                onChange={(e) => setValues((p) => ({ ...p, endTime: e.target.value }))}
                className={inputClass}
              />
              {errors.endTime && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.endTime}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Venue</label>
              <input
                type="text"
                value={values.venue}
                onChange={(e) => setValues((p) => ({ ...p, venue: e.target.value }))}
                placeholder="Main Auditorium, Kumasi"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Organizer</label>
              <input
                type="text"
                value={values.organizer}
                onChange={(e) => setValues((p) => ({ ...p, organizer: e.target.value }))}
                placeholder="Programmes Committee"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Contact Email</label>
              <input
                type="email"
                value={values.contactEmail}
                onChange={(e) => setValues((p) => ({ ...p, contactEmail: e.target.value }))}
                placeholder="events@gracelovechapel.org"
                className={inputClass}
              />
              {errors.contactEmail && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.contactEmail}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Contact Phone</label>
              <input
                type="tel"
                value={values.contactPhone}
                onChange={(e) => setValues((p) => ({ ...p, contactPhone: e.target.value }))}
                placeholder="+233 ..."
                className={inputClass}
              />
              {errors.contactPhone && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.contactPhone}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2.5 text-sm text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
              <input
                type="checkbox"
                checked={values.registrationRequired}
                onChange={(e) => setValues((p) => ({ ...p, registrationRequired: e.target.checked }))}
                className="h-4 w-4 accent-[#06602B] rounded"
              />
              Registration required for attendance
            </label>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                Maximum Attendance (optional)
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                value={values.maxAttendance}
                onChange={(e) => setValues((p) => ({ ...p, maxAttendance: e.target.value }))}
                placeholder="Unlimited"
                className={inputClass}
              />
              {errors.maxAttendance && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.maxAttendance}</p>}
            </div>
          </div>
        </section>

        {/* Section 3: Audience & Targeting */}
        <section className="space-y-3 pt-4 border-t border-[#E2E8E2] dark:border-[#20372A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094] flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              3. Dynamic Event Audience
            </h3>
            <span className="text-xs font-semibold text-[#06602B] dark:text-[#5EE094] tabular-nums">
              {recipientPreview.eligible.length} eligible email recipient{recipientPreview.eligible.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Target Audience</label>
              <select
                value={values.audienceType}
                onChange={(e) => handleAudienceChange(e.target.value as EventAudienceType)}
                className={inputClass}
              >
                {hq && <option value="all_church">{AUDIENCE_TYPE_LABELS.all_church}</option>}
                <option value="branch">{AUDIENCE_TYPE_LABELS.branch}</option>
                {hq && <option value="selected_branches">{AUDIENCE_TYPE_LABELS.selected_branches}</option>}
                <option value="department">{AUDIENCE_TYPE_LABELS.department}</option>
                <option value="selected_members">{AUDIENCE_TYPE_LABELS.selected_members}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Host Branch</label>
              <select
                disabled={Boolean(editing) || values.audienceType === 'all_church'}
                value={values.branchId}
                onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))}
                className={inputClass}
              >
                {hq && <option value="all">All Branches (Church-Wide)</option>}
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>{b.name}</option>
                ))}
              </select>
              {errors.branchId && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.branchId}</p>}
            </div>
          </div>

          {values.audienceType === 'selected_branches' && (
            <div className="rounded-lg border border-[#E2E8E2] dark:border-[#20372A] p-3 bg-[#F5F7F5]/60 dark:bg-[#15241B]">
              <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">Select target branches</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {branches.map((b) => (
                  <label key={b.branchId} className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={values.audienceBranchIds.includes(b.branchId)}
                      onChange={() =>
                        setValues((p) => ({
                          ...p,
                          audienceBranchIds: toggleIdInList(p.audienceBranchIds, b.branchId),
                        }))
                      }
                      className="h-4 w-4 accent-[#06602B]"
                    />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
              {errors.audienceBranchIds && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.audienceBranchIds}</p>
              )}
            </div>
          )}

          {values.audienceType === 'department' && (
            <div className="rounded-lg border border-[#E2E8E2] dark:border-[#20372A] p-3 bg-[#F5F7F5]/60 dark:bg-[#15241B]">
              <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">Select target department(s)</p>
              {departments.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">No departments available in your branch scope yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={values.audienceDepartmentIds.includes(d.id)}
                        onChange={() =>
                          setValues((p) => ({
                            ...p,
                            audienceDepartmentIds: toggleIdInList(p.audienceDepartmentIds, d.id),
                          }))
                        }
                        className="h-4 w-4 accent-[#06602B]"
                      />
                      <span>{d.name}</span>
                    </label>
                  ))}
                </div>
              )}
              {errors.audienceDepartmentIds && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.audienceDepartmentIds}</p>
              )}
            </div>
          )}

          {values.audienceType === 'selected_members' && (
            <div className="rounded-lg border border-[#E2E8E2] dark:border-[#20372A] p-3 bg-[#F5F7F5]/60 dark:bg-[#15241B]">
              <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">Select specific members</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                {members
                  .filter((m) => m.status === 'active')
                  .map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={values.audienceMemberIds.includes(m.id)}
                        onChange={() =>
                          setValues((p) => ({
                            ...p,
                            audienceMemberIds: toggleIdInList(p.audienceMemberIds, m.id),
                          }))
                        }
                        className="h-4 w-4 accent-[#06602B]"
                      />
                      <span className="truncate">
                        {m.firstName} {m.lastName}
                        {!m.email ? ' (no email)' : ''}
                      </span>
                    </label>
                  ))}
              </div>
              {errors.audienceMemberIds && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.audienceMemberIds}</p>
              )}
            </div>
          )}

          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
            Matched {recipientPreview.totalMatchedAudience} member(s) · {recipientPreview.eligible.length} active with valid email · {recipientPreview.skippedNoEmail} without email · {recipientPreview.skippedOptedOut} opted out.
          </p>
        </section>

        {/* Section 4: Publication & Automated Email Notifications */}
        <section className="space-y-3 pt-4 border-t border-[#E2E8E2] dark:border-[#20372A]">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094] flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5" />
            4. Publication & Email Notifications
          </h3>

          {providerStatus && !providerStatus.configured && (
            <div className="rounded-lg border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-3.5 py-2.5 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
              <p className="text-xs text-[#8A6100] dark:text-[#FEBF29]">
                Email provider not configured yet. Drafts and published events save cleanly to Firestore, and campaigns remain marked <strong>awaiting provider</strong> until server credentials are added.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Publication Status</label>
              <select
                value={values.publicationStatus}
                onChange={(e) =>
                  setValues((p) => ({
                    ...p,
                    publicationStatus: e.target.value as EventPublicationStatus,
                  }))
                }
                className={inputClass}
              >
                <option value="draft">Draft (never sends emails)</option>
                <option value="scheduled">Scheduled for future publication</option>
                <option value="published">Published</option>
                <option value="cancelled">Cancelled</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            {values.publicationStatus === 'scheduled' && (
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Scheduled Publication Date & Time
                </label>
                <input
                  type="datetime-local"
                  value={values.scheduledPublishAt}
                  onChange={(e) => setValues((p) => ({ ...p, scheduledPublishAt: e.target.value }))}
                  className={inputClass}
                />
                {errors.scheduledPublishAt && (
                  <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.scheduledPublishAt}</p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5]/60 dark:bg-[#15241B] p-4 space-y-2.5">
            <label className="flex items-center gap-2.5 text-sm font-medium text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
              <input
                type="checkbox"
                checked={values.notificationSettings.sendOnPublish}
                onChange={(e) =>
                  setValues((p) => ({
                    ...p,
                    notificationSettings: {
                      ...p.notificationSettings,
                      sendOnPublish: e.target.checked,
                    },
                  }))
                }
                className="h-4 w-4 accent-[#06602B]"
              />
              Send automatic email invitation on publish
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-6">
              <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={values.notificationSettings.send48hReminder}
                  onChange={(e) =>
                    setValues((p) => ({
                      ...p,
                      notificationSettings: {
                        ...p.notificationSettings,
                        send48hReminder: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-[#06602B]"
                />
                48-hour automatic reminder
              </label>
              <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={values.notificationSettings.send24hReminder}
                  onChange={(e) =>
                    setValues((p) => ({
                      ...p,
                      notificationSettings: {
                        ...p.notificationSettings,
                        send24hReminder: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-[#06602B]"
                />
                24-hour final reminder
              </label>
              <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={values.notificationSettings.notifyOnUpdate}
                  onChange={(e) =>
                    setValues((p) => ({
                      ...p,
                      notificationSettings: {
                        ...p.notificationSettings,
                        notifyOnUpdate: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-[#06602B]"
                />
                Notify on major changes or cancellation
              </label>
              <label className="flex items-center gap-2 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={values.notificationSettings.rsvpRequired}
                  onChange={(e) =>
                    setValues((p) => ({
                      ...p,
                      notificationSettings: {
                        ...p.notificationSettings,
                        rsvpRequired: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-[#06602B]"
                />
                Require RSVP response
              </label>
            </div>
          </div>
        </section>

        {/* Section 5: Google Form Registration & Payment Tracking */}
        <section className="space-y-3 pt-4 border-t border-[#E2E8E2] dark:border-[#20372A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094] flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5" />
              5. Google Form Registration &amp; Fee Tracking
            </h3>
            <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">Optional</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Google Form Link (for attendees to register)
              </label>
              <input
                type="url"
                value={values.googleFormUrl}
                onChange={(e) => {
                  const nextUrl = e.target.value;
                  const parsed = extractGoogleFormInfo(nextUrl);
                  setValues((p) => ({
                    ...p,
                    googleFormUrl: nextUrl,
                    googleFormId: parsed.formId ? parsed.formId : p.googleFormId,
                  }));
                }}
                placeholder="https://docs.google.com/forms/d/..."
                className={inputClass}
              />
              {errors.googleFormUrl && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.googleFormUrl}</p>
              )}
              {(() => {
                const parsed = extractGoogleFormInfo(values.googleFormUrl);
                if (parsed.isPublicResponderLink || parsed.isShortLink) {
                  return (
                    <p className="mt-1.5 text-[11px] text-[#8A6100] dark:text-[#FEBF29]">
                      Public form links work great for sharing with members. To enable one-click response syncing, also paste the Form ID from your form&apos;s edit link (<span className="font-mono">/forms/d/&lt;FORM_ID&gt;/edit</span>) below.
                    </p>
                  );
                }
                return null;
              })()}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Google Form ID (for live response sync)
              </label>
              <input
                type="text"
                value={values.googleFormId}
                onChange={(e) => setValues((p) => ({ ...p, googleFormId: e.target.value }))}
                placeholder="Auto-filled from /forms/d/<FORM_ID>/edit link or paste ID directly"
                className={inputClass}
              />
              {errors.googleFormId && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.googleFormId}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5]/60 dark:bg-[#15241B] p-4 space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-medium text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
              <input
                type="checkbox"
                checked={values.requiresPayment}
                onChange={(e) =>
                  setValues((p) => ({
                    ...p,
                    requiresPayment: e.target.checked,
                    registrationFeeGHS: e.target.checked ? p.registrationFeeGHS : '',
                  }))
                }
                className="h-4 w-4 accent-[#06602B]"
              />
              Track event registration fee / payment status (GH₵)
            </label>

            {values.requiresPayment && (
              <div className="sm:max-w-xs pl-6">
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">
                  Registration Fee (GH₵) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={values.registrationFeeGHS}
                  onChange={(e) => setValues((p) => ({ ...p, registrationFeeGHS: e.target.value }))}
                  placeholder="e.g. 50.00"
                  className={inputClass}
                />
                {errors.registrationFeeGHS && (
                  <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                    {errors.registrationFeeGHS}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </form>
    </Modal>
  );
}
