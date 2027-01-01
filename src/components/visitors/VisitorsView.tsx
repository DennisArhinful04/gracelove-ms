import { useMemo, useState, type FormEvent } from 'react';
import { MessageSquarePlus, Plus, UserCheck, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { SERVICE_TYPE_LABELS } from '../../lib/phase34Utils';
import { validateVisitorForm } from '../../lib/phase34Validation';
import { canManageMembers, canRecordAttendance } from '../../lib/rbac';
import { formatDateOnly } from '../../lib/utils';
import {
  addVisitorFollowUp,
  convertVisitorToMember,
  createVisitor,
} from '../../services/phase3Service';
import type {
  Branch,
  FollowUp,
  FollowUpChannel,
  Member,
  ServiceType,
  UserProfile,
  Visitor,
  VisitorFormValues,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

interface VisitorsViewProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  visitors: Visitor[];
  followUps: FollowUp[];
  members?: Member[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]';

export function VisitorsView({
  profile,
  branches,
  selectedBranchId,
  visitors,
  followUps,
  members = [],
  loading,
  onRefresh,
}: VisitorsViewProps) {
  const canLog = canRecordAttendance(profile);
  const canConvert = canManageMembers(profile);
  const [formOpen, setFormOpen] = useState(false);
  const [followUpTarget, setFollowUpTarget] = useState<Visitor | null>(null);
  const [channel, setChannel] = useState<FollowUpChannel>('call');
  const [outcome, setOutcome] = useState('');
  const [saving, setSaving] = useState(false);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [values, setValues] = useState<VisitorFormValues>({
    branchId: defaultBranchId,
    fullName: '',
    phone: '',
    email: '',
    visitDate: new Date().toISOString().slice(0, 10),
    serviceType: 'sunday_service',
    invitedBy: '',
    assignedOfficer: '',
    notes: '',
  });

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const filtered = useMemo(
    () =>
      visitors.filter((v) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : v.branchId === selectedBranchId
      ),
    [visitors, selectedBranchId]
  );

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateVisitorForm(values);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check visitor fields.');
      return;
    }
    setSaving(true);
    try {
      await createVisitor(profile, values);
      toast.success(`Logged visitor ${values.fullName}.`);
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Could not save visitor record.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFollowUp = async () => {
    if (!followUpTarget || !outcome.trim()) return;
    setSaving(true);
    try {
      await addVisitorFollowUp(profile, followUpTarget, channel, outcome);
      toast.success('Follow-up recorded.');
      setOutcome('');
      await onRefresh();
    } catch {
      toast.error('Could not save follow-up.');
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async (visitor: Visitor) => {
    setSaving(true);
    try {
      const mem = await convertVisitorToMember(profile, visitor);
      toast.success(`Converted ${visitor.fullName} into member ${mem.memberCode}.`);
      await onRefresh();
    } catch {
      toast.error('Conversion failed. Check member management permissions.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Visitors' },
        ]}
        title="Visitors & Follow-Up"
        description="Welcome first-time guests, track follow-up touchpoints, and convert returning visitors into members."
        actions={
          canLog && branches.length > 0 ? (
            <Button
              onClick={() => {
                setValues({
                  branchId: defaultBranchId,
                  fullName: '',
                  phone: '',
                  email: '',
                  visitDate: new Date().toISOString().slice(0, 10),
                  serviceType: 'sunday_service',
                  invitedBy: '',
                  assignedOfficer: '',
                  notes: '',
                });
                setFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Log Visitor
            </Button>
          ) : null
        }
      />

      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <UserPlus className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
            <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No visitors logged yet</h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
              Record guests from your services to coordinate timely follow-up and assimilation.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5">Visitor</th>
                  <th className="px-4 py-3.5">Visit Date</th>
                  <th className="px-4 py-3.5">Branch</th>
                  <th className="px-4 py-3.5">Follow-Up Officer</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {filtered.map((v) => {
                  const fCount = followUps.filter((f) => f.visitorId === v.id).length;
                  const linkedMember = v.convertedMemberId
                    ? members.find((m) => m.id === v.convertedMemberId)
                    : undefined;
                  return (
                    <tr key={v.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3 min-w-[180px]">
                          <UserAvatar
                            src={linkedMember?.photoURL}
                            name={v.fullName}
                            seed={v.convertedMemberId || v.id}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap truncate">{v.fullName}</p>
                            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate">{v.phone || v.email || 'No contact provided'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums whitespace-nowrap">
                        {formatDateOnly(v.visitDate)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                        {branchName(v.branchId)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                        {v.assignedOfficer || 'Unassigned'} · {fCount} notes
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold capitalize ${
                            v.status === 'converted'
                              ? 'text-[#06602B] dark:text-[#5EE094]'
                              : v.status === 'new'
                              ? 'text-[#8A6100] dark:text-[#FEBF29]'
                              : 'text-[#64748B] dark:text-[#9BB0A3]'
                          }`}
                        >
                          {v.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => setFollowUpTarget(v)}>
                            <MessageSquarePlus className="h-3.5 w-3.5" />
                            Follow Up
                          </Button>
                          {canConvert && v.status !== 'converted' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={saving}
                              onClick={() => void handleConvert(v)}
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              Convert
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Visitor Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Log First-Time / Repeat Visitor"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-visitor-form" disabled={saving}>
              {saving ? 'Saving…' : 'Save Visitor'}
            </Button>
          </>
        }
      >
        <form id="glc-visitor-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
              <select value={values.branchId} onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))} className={inputClass}>
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Visit Date *</label>
              <input type="date" value={values.visitDate} onChange={(e) => setValues((p) => ({ ...p, visitDate: e.target.value }))} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Full Name *</label>
            <input type="text" value={values.fullName} onChange={(e) => setValues((p) => ({ ...p, fullName: e.target.value }))} className={inputClass} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Phone</label>
              <input type="tel" value={values.phone} onChange={(e) => setValues((p) => ({ ...p, phone: e.target.value }))} placeholder="+233 ..." className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Email</label>
              <input type="email" value={values.email} onChange={(e) => setValues((p) => ({ ...p, email: e.target.value }))} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Service Attended</label>
              <select value={values.serviceType} onChange={(e) => setValues((p) => ({ ...p, serviceType: e.target.value as ServiceType }))} className={inputClass}>
                {Object.entries(SERVICE_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Invited By</label>
              <input type="text" value={values.invitedBy} onChange={(e) => setValues((p) => ({ ...p, invitedBy: e.target.value }))} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Assigned Follow-Up Officer</label>
            <input type="text" value={values.assignedOfficer} onChange={(e) => setValues((p) => ({ ...p, assignedOfficer: e.target.value }))} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Notes</label>
            <textarea rows={2} value={values.notes} onChange={(e) => setValues((p) => ({ ...p, notes: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]" />
          </div>
        </form>
      </Modal>

      {/* Follow-Up Modal */}
      <Modal
        open={Boolean(followUpTarget)}
        onClose={() => setFollowUpTarget(null)}
        title={followUpTarget ? `Follow-Up — ${followUpTarget.fullName}` : 'Follow-Up'}
        size="md"
        footer={<Button variant="outline" onClick={() => setFollowUpTarget(null)}>Close</Button>}
      >
        {followUpTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select value={channel} onChange={(e) => setChannel(e.target.value as FollowUpChannel)} className={inputClass}>
                <option value="call">Phone Call</option>
                <option value="visit">Home Visit</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
              <input
                type="text"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                placeholder="Outcome summary…"
                className={`${inputClass} sm:col-span-2`}
              />
            </div>
            <Button size="sm" onClick={() => void handleSaveFollowUp()} disabled={saving || !outcome.trim()}>
              Record Follow-Up Note
            </Button>

            <div className="border-t border-[#E2E8E2] dark:border-[#20372A] pt-3 space-y-2">
              {followUps
                .filter((f) => f.visitorId === followUpTarget.id)
                .map((f) => (
                  <div key={f.id} className="py-2 border-b border-[#E2E8E2] dark:border-[#20372A] last:border-0 text-xs">
                    <p className="font-medium text-[#172B18] dark:text-[#EFF6F1]">{f.outcome}</p>
                    <p className="text-[#64748B] dark:text-[#9BB0A3] capitalize mt-0.5 tabular-nums">
                      {f.channel} · {f.recordedByName} · {formatDateOnly(f.followUpDate)}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
