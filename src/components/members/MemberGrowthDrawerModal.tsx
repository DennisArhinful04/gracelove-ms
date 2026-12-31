import { useEffect, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, Compass, MessageSquarePlus } from 'lucide-react';
import { toast } from 'sonner';
import {
  canEditMemberGrowthAccess,
  canViewMemberFinancialCommitment,
  clampWorkerEvaluationScore,
  computePipelineProgress,
  createEmptySpiritualPipeline,
  ENTRY_CATEGORY_LABELS,
  FOLLOWUP_CHANNEL_LABELS,
  FOLLOWUP_OUTCOME_LABELS,
  MEMBERSHIP_STAGE_LABELS,
  normalizeSpiritualPipeline,
  TITHE_COMMITMENT_LABELS,
  type EntryCategory,
  type FollowUpLogChannel,
  type FollowUpLogOutcome,
  type MemberGrowthProfile,
  type MembershipStage,
  type SpiritualPipelineMap,
  type SpiritualStageStatus,
  type TitheCommitmentStatus,
} from '../../lib/growthPipelineUtils';
import { formatDateOnly } from '../../lib/utils';
import {
  createMemberFollowUpLog,
  fetchMemberFollowUpLogs,
  saveMemberGrowthProfile,
} from '../../services/growthService';
import {
  SPIRITUAL_PIPELINE_STAGES,
  type FollowUpLog,
  type Member,
  type UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { UserAvatar } from '../ui/UserAvatar';

interface MemberGrowthDrawerModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  member: Member | null;
  initialGrowth?: MemberGrowthProfile | null;
  onSaved: (updated: MemberGrowthProfile) => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5]';

export function MemberGrowthDrawerModal({
  open,
  onClose,
  profile,
  member,
  initialGrowth,
  onSaved,
}: MemberGrowthDrawerModalProps) {
  const [activeTab, setActiveTab] = useState<'pipeline' | 'worker' | 'followup'>('pipeline');
  const [saving, setSaving] = useState(false);

  const access = canEditMemberGrowthAccess(profile.role);
  const canSeeTithe = canViewMemberFinancialCommitment(profile.role);

  const [entryCategory, setEntryCategory] = useState<EntryCategory>('REGULAR_MEMBER');
  const [conversionDate, setConversionDate] = useState('');
  const [invitedByName, setInvitedByName] = useState('');
  const [discipleshipCount, setDiscipleshipCount] = useState(0);
  const [membershipStage, setMembershipStage] = useState<MembershipStage>('REGULAR_MEMBER');
  const [titheCommitmentStatus, setTitheCommitmentStatus] =
    useState<TitheCommitmentStatus>('NO_RECORD');
  const [workerEvaluationScore, setWorkerEvaluationScore] = useState(5);
  const [workerEvaluationNotes, setWorkerEvaluationNotes] = useState('');
  const [trainingSessionsCount, setTrainingSessionsCount] = useState(0);
  const [spiritualPipeline, setSpiritualPipeline] = useState<SpiritualPipelineMap>(
    createEmptySpiritualPipeline
  );

  // Follow-up logs state
  const [logs, setLogs] = useState<FollowUpLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logChannel, setLogChannel] = useState<FollowUpLogChannel>('WHATSAPP');
  const [logOutcome, setLogOutcome] = useState<FollowUpLogOutcome>('REACHED_POSITIVE');
  const [logDate, setLogDate] = useState(new Date().toISOString().slice(0, 10));
  const [logNextAction, setLogNextAction] = useState('');
  const [logNotes, setLogNotes] = useState('');

  useEffect(() => {
    if (!open || !member) return;
    setActiveTab('pipeline');
    setEntryCategory(initialGrowth?.entryCategory || member.entryCategory || 'REGULAR_MEMBER');
    setConversionDate(initialGrowth?.conversionDate || member.conversionDate || '');
    setInvitedByName(initialGrowth?.invitedByName || member.invitedByName || '');
    setDiscipleshipCount(initialGrowth?.discipleshipCount ?? member.discipleshipCount ?? 0);
    setMembershipStage(initialGrowth?.membershipStage || member.membershipStage || 'REGULAR_MEMBER');
    setTitheCommitmentStatus(
      initialGrowth?.titheCommitmentStatus || member.titheCommitmentStatus || 'NO_RECORD'
    );
    setWorkerEvaluationScore(
      clampWorkerEvaluationScore(
        initialGrowth?.workerEvaluationScore ?? member.workerEvaluationScore ?? 5
      )
    );
    setWorkerEvaluationNotes(
      initialGrowth?.workerEvaluationNotes || member.workerEvaluationNotes || ''
    );
    setTrainingSessionsCount(
      initialGrowth?.trainingSessionsCount ?? member.trainingSessionsCount ?? 0
    );
    setSpiritualPipeline(
      normalizeSpiritualPipeline(initialGrowth?.spiritualPipeline || member.spiritualPipeline)
    );

    if (access.canEditGrowth) {
      setLoadingLogs(true);
      void fetchMemberFollowUpLogs({ branchId: member.branchId, memberId: member.id })
        .then((rows) => setLogs(rows))
        .catch(() => setLogs([]))
        .finally(() => setLoadingLogs(false));
    } else {
      setLogs([]);
      setLoadingLogs(false);
    }
  }, [open, member, initialGrowth, access.canEditGrowth]);

  if (!member) return null;

  const progress = computePipelineProgress(spiritualPipeline);

  const handleStageChange = (stageId: string, status: SpiritualStageStatus) => {
    setSpiritualPipeline((prev) => {
      const current = prev[stageId] || { status: 'NOT_STARTED', completedDate: '', notes: '' };
      return {
        ...prev,
        [stageId]: {
          ...current,
          status,
          completedDate:
            status === 'COMPLETED'
              ? current.completedDate || new Date().toISOString().slice(0, 10)
              : '',
        },
      };
    });
  };

  const handleSaveGrowth = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const saved = await saveMemberGrowthProfile(member.id, {
        branchId: member.branchId,
        memberCode: member.memberCode,
        firstName: member.firstName,
        lastName: member.lastName,
        phone: member.phone,
        email: member.email,
        entryCategory,
        conversionDate,
        invitedByName,
        discipleshipCount,
        membershipStage,
        ...(access.canEditTitheCommitment ? { titheCommitmentStatus } : {}),
        workerEvaluationScore,
        workerEvaluationNotes,
        trainingSessionsCount,
        spiritualPipeline,
      });
      toast.success(`Saved spiritual growth & worker profile for ${member.firstName}.`);
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save growth profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFollowUp = async () => {
    setSaving(true);
    try {
      const log = await createMemberFollowUpLog(member.id, {
        branchId: member.branchId,
        contactDate: logDate,
        channel: logChannel,
        outcome: logOutcome,
        notes: logNotes,
        nextActionDate: logNextAction,
      });
      setLogs((prev) => [log, ...prev]);
      setLogNotes('');
      setLogNextAction('');
      toast.success('Member follow-up log recorded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save follow-up log.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${member.firstName} ${member.lastName}`}
      description={`${member.memberCode} · 7-Stage Spiritual Development, Worker Evaluation & Pastoral Follow-Up`}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Close
          </Button>
          {access.canEditGrowth && activeTab !== 'followup' && (
            <Button onClick={() => void handleSaveGrowth()} disabled={saving}>
              {saving ? 'Saving…' : 'Save Growth Profile'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2E8E2]">
          <div className="flex items-center gap-3">
            <UserAvatar
              src={member.photoURL}
              name={`${member.firstName} ${member.lastName}`}
              seed={member.id}
              size="md"
            />
            <div>
              <p className="text-sm font-semibold text-[#172B18]">
                {MEMBERSHIP_STAGE_LABELS[membershipStage]} · Worker Score{' '}
                <span className="tabular-nums">{workerEvaluationScore}/5</span>
              </p>
              <p className="text-xs text-[#64748B] tabular-nums">
                Pipeline Progress: {progress.completedCount} of {progress.totalStages} stages completed (
                {progress.percentage}%)
              </p>
            </div>
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] self-start">
            <button
              type="button"
              onClick={() => setActiveTab('pipeline')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'pipeline'
                  ? 'bg-white text-[#172B18] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B18]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              7-Stage Pipeline
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('worker')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'worker'
                  ? 'bg-white text-[#172B18] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B18]'
              }`}
            >
              <Award className="h-3.5 w-3.5" />
              Worker Evaluation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('followup')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'followup'
                  ? 'bg-white text-[#172B18] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B18]'
              }`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Follow-Up Logs ({logs.length})
            </button>
          </div>
        </div>

        {activeTab === 'pipeline' && (
          <div className="space-y-3">
            <div className="h-2 w-full rounded-full bg-[#F5F7F5] overflow-hidden border border-[#E2E8E2]">
              <div
                className="h-full bg-[#06602B] transition-all duration-200"
                style={{ width: `${progress.percentage}%` }}
              />
            </div>

            <div className="divide-y divide-[#E2E8E2] border border-[#E2E8E2] rounded-xl overflow-hidden">
              {SPIRITUAL_PIPELINE_STAGES.map((stage, index) => {
                const entry = spiritualPipeline[stage.id] || {
                  status: 'NOT_STARTED',
                  completedDate: '',
                  notes: '',
                };
                return (
                  <div
                    key={stage.id}
                    className="p-3.5 bg-white flex flex-col lg:flex-row lg:items-center gap-3"
                  >
                    <div className="flex items-center gap-2.5 lg:w-64 shrink-0">
                      <span className="text-xs font-mono text-[#64748B] tabular-nums w-5">
                        0{index + 1}.
                      </span>
                      <div>
                        <p className="text-sm font-medium text-[#172B18]">{stage.label}</p>
                        {entry.status === 'COMPLETED' && (
                          <p className="text-[11px] text-[#06602B] inline-flex items-center gap-1 mt-0.5">
                            <CheckCircle2 className="h-3 w-3" />
                            Completed
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1">
                      <select
                        aria-label={`${stage.label} status`}
                        disabled={!access.canEditGrowth}
                        value={entry.status}
                        onChange={(e) =>
                          handleStageChange(stage.id, e.target.value as SpiritualStageStatus)
                        }
                        className="h-9 px-2.5 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18] shrink-0"
                      >
                        <option value="NOT_STARTED">Not Started</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="COMPLETED">Completed</option>
                      </select>

                      {entry.status === 'COMPLETED' && (
                        <input
                          type="date"
                          aria-label={`${stage.label} completed date`}
                          disabled={!access.canEditGrowth}
                          value={entry.completedDate || ''}
                          onChange={(e) =>
                            setSpiritualPipeline((prev) => ({
                              ...prev,
                              [stage.id]: { ...entry, completedDate: e.target.value },
                            }))
                          }
                          className="h-9 px-2.5 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18] tabular-nums shrink-0"
                        />
                      )}

                      <input
                        type="text"
                        aria-label={`${stage.label} notes`}
                        disabled={!access.canEditGrowth}
                        value={entry.notes || ''}
                        onChange={(e) =>
                          setSpiritualPipeline((prev) => ({
                            ...prev,
                            [stage.id]: { ...entry, notes: e.target.value },
                          }))
                        }
                        placeholder="Mentor or class remarks (optional)"
                        className="h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18] flex-1 min-w-[160px]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'worker' && (
          <form onSubmit={(e) => void handleSaveGrowth(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Entry Category</label>
              <select
                disabled={!access.canEditGrowth}
                value={entryCategory}
                onChange={(e) => setEntryCategory(e.target.value as EntryCategory)}
                className={inputClass}
              >
                {Object.entries(ENTRY_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Current Membership Stage
              </label>
              <select
                disabled={!access.canEditGrowth}
                value={membershipStage}
                onChange={(e) => setMembershipStage(e.target.value as MembershipStage)}
                className={inputClass}
              >
                {Object.entries(MEMBERSHIP_STAGE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Conversion / Decision Date
              </label>
              <input
                type="date"
                disabled={!access.canEditGrowth}
                value={conversionDate}
                onChange={(e) => setConversionDate(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Soul-Winner / Invited By
              </label>
              <input
                type="text"
                disabled={!access.canEditGrowth}
                value={invitedByName}
                onChange={(e) => setInvitedByName(e.target.value)}
                placeholder="Name of member who invited them"
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Discipleship Sessions Attended
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                disabled={!access.canEditGrowth}
                value={discipleshipCount}
                onChange={(e) => setDiscipleshipCount(Number(e.target.value || 0))}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Workers Training Sessions Completed
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                disabled={!access.canEditGrowth}
                value={trainingSessionsCount}
                onChange={(e) => setTrainingSessionsCount(Number(e.target.value || 0))}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Worker Commitment Evaluation Score (1–5)
              </label>
              <select
                disabled={!access.canEditGrowth}
                value={workerEvaluationScore}
                onChange={(e) => setWorkerEvaluationScore(Number(e.target.value))}
                className={inputClass}
              >
                <option value={5}>5 — Exemplary & Consistent</option>
                <option value={4}>4 — Reliable & Active</option>
                <option value={3}>3 — Growing / Moderate</option>
                <option value={2}>2 — Needs Encouragement</option>
                <option value={1}>1 — Inactive / Pastoral Check Required</option>
              </select>
            </div>

            {canSeeTithe && (
              <div>
                <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                  Tithe Commitment Indicator (Leadership Private)
                </label>
                <select
                  disabled={!access.canEditTitheCommitment}
                  value={titheCommitmentStatus}
                  onChange={(e) =>
                    setTitheCommitmentStatus(e.target.value as TitheCommitmentStatus)
                  }
                  className={inputClass}
                >
                  {Object.entries(TITHE_COMMITMENT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
                Worker Evaluation Notes
              </label>
              <textarea
                rows={3}
                disabled={!access.canEditGrowth}
                value={workerEvaluationNotes}
                onChange={(e) => setWorkerEvaluationNotes(e.target.value)}
                placeholder="Stewardship remarks, punctuality, department readiness..."
                className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
              />
            </div>
          </form>
        )}

        {activeTab === 'followup' && (
          <div className="space-y-4">
            {access.canEditGrowth && (
            <div className="p-4 rounded-xl border border-[#E2E8E2] bg-[#FAFBFA] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">Channel</label>
                  <select
                    value={logChannel}
                    onChange={(e) => setLogChannel(e.target.value as FollowUpLogChannel)}
                    className={inputClass}
                  >
                    {Object.entries(FOLLOWUP_CHANNEL_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">Outcome</label>
                  <select
                    value={logOutcome}
                    onChange={(e) => setLogOutcome(e.target.value as FollowUpLogOutcome)}
                    className={inputClass}
                  >
                    {Object.entries(FOLLOWUP_OUTCOME_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">Contact Date</label>
                  <input
                    type="date"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    value={logNotes}
                    onChange={(e) => setLogNotes(e.target.value)}
                    placeholder="Notes from call, visit, or message..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <input
                    type="date"
                    aria-label="Next action date"
                    value={logNextAction}
                    onChange={(e) => setLogNextAction(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <Button size="sm" onClick={() => void handleCreateFollowUp()} disabled={saving}>
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Record Follow-Up Log
              </Button>
            </div>
            )}

            <div className="divide-y divide-[#E2E8E2] border border-[#E2E8E2] rounded-xl overflow-hidden bg-white">
              {loadingLogs ? (
                <div className="p-4 text-xs text-[#64748B]">Loading follow-up logs…</div>
              ) : logs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  No member follow-up logs recorded yet.
                </div>
              ) : (
                logs.map((item) => (
                  <div key={item.logId || item.id} className="p-3.5 text-xs flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#172B18]">
                        {FOLLOWUP_OUTCOME_LABELS[item.outcome] || item.outcome}
                      </span>
                      <span className="text-[#64748B] tabular-nums">
                        {FOLLOWUP_CHANNEL_LABELS[item.channel as FollowUpLogChannel] || item.channel} ·{' '}
                        {formatDateOnly(item.contactDate)}
                      </span>
                    </div>
                    {item.notes && <p className="text-[#334155]">{item.notes}</p>}
                    <p className="text-[11px] text-[#64748B]">
                      Officer: {item.officerName || 'Ministry Staff'}
                      {item.nextActionDate ? ` · Next action: ${formatDateOnly(item.nextActionDate)}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
