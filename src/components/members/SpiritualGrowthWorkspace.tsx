import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Download,
  Edit3,
  MessageSquare,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  canEditMemberGrowthAccess,
  canViewMemberFinancialCommitment,
  computePipelineProgress,
  ENTRY_CATEGORY_LABELS,
  getMemberPipelineCategory,
  getNextActionLabel,
  getNextRequiredStage,
  MEMBERSHIP_STAGE_LABELS,
  normalizeSpiritualPipeline,
  PIPELINE_STATUS_BUCKET_LABELS,
  TITHE_COMMITMENT_LABELS,
  type MemberGrowthProfile,
  type MembershipStage,
  type PipelineStatusBucket,
} from '../../lib/growthPipelineUtils';
import { canExportData } from '../../lib/rbac';
import { cn, downloadCsv } from '../../lib/utils';
import {
  fetchMemberFollowUpLogs,
  fetchMembersGrowthProfiles,
} from '../../services/growthService';
import {
  SPIRITUAL_PIPELINE_STAGES,
  type Branch,
  type FollowUpLog,
  type Member,
  type UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { SoftStatusLabel } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

interface SpiritualGrowthWorkspaceProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  members: Member[];
  onOpenMemberGrowth: (member: Member, currentGrowth: MemberGrowthProfile | null) => void;
  refreshSignal: number;
}

type BucketFilter = 'ALL' | PipelineStatusBucket;

function bucketTone(bucket: PipelineStatusBucket): 'green' | 'gold' | 'red' | 'slate' {
  switch (bucket) {
    case 'COMPLETED_ALL':
      return 'green';
    case 'IN_PROGRESS':
      return 'slate';
    case 'AWAITING_FOLLOW_UP':
      return 'gold';
    case 'NEEDS_ATTENTION':
      return 'red';
  }
}

export function SpiritualGrowthWorkspace({
  profile,
  branches,
  selectedBranchId,
  members,
  onOpenMemberGrowth,
  refreshSignal,
}: SpiritualGrowthWorkspaceProps) {
  const { haptic } = useInteractionPreferences();
  const [growthProfiles, setGrowthProfiles] = useState<MemberGrowthProfile[]>([]);
  const [followUpLogs, setFollowUpLogs] = useState<FollowUpLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | MembershipStage>('ALL');
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('ALL');
  const [pipelineStageFocus, setPipelineStageFocus] = useState<string | null>(null);

  const access = canEditMemberGrowthAccess(profile.role);
  const canSeeTithe = canViewMemberFinancialCommitment(profile.role);
  const allowExport = canExportData(profile);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [profilesRes, logsRes] = await Promise.all([
        fetchMembersGrowthProfiles(selectedBranchId),
        access.canEditGrowth
          ? fetchMemberFollowUpLogs({ branchId: selectedBranchId })
          : Promise.resolve([]),
      ]);
      setGrowthProfiles(profilesRes);
      setFollowUpLogs(logsRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load spiritual growth workspace.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId, access.canEditGrowth]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const growthMap = useMemo(() => {
    const map = new Map<string, MemberGrowthProfile>();
    for (const gp of growthProfiles) {
      map.set(gp.memberId, gp);
      if (gp.memberCode) map.set(gp.memberCode, gp);
    }
    return map;
  }, [growthProfiles]);

  const followUpMeta = useMemo(() => {
    const counts = new Map<string, number>();
    const lastOfficer = new Map<string, string>();
    for (const log of followUpLogs) {
      counts.set(log.memberId, (counts.get(log.memberId) || 0) + 1);
      if (log.officerName && !lastOfficer.has(log.memberId)) {
        lastOfficer.set(log.memberId, log.officerName);
      }
    }
    return { counts, lastOfficer };
  }, [followUpLogs]);

  const scopedMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.status !== 'archived' &&
          (selectedBranchId === ALL_BRANCHES_ID || m.branchId === selectedBranchId)
      ),
    [members, selectedBranchId]
  );

  const enrichedRows = useMemo(
    () =>
      scopedMembers.map((m) => {
        const gp = growthMap.get(m.id) || growthMap.get(m.memberCode) || null;
        const pipeline = normalizeSpiritualPipeline(gp?.spiritualPipeline || m.spiritualPipeline);
        const progress = computePipelineProgress(pipeline);
        const stage = gp?.membershipStage || m.membershipStage || 'REGULAR_MEMBER';
        const score = gp?.workerEvaluationScore ?? m.workerEvaluationScore ?? 5;
        const followUpCount = followUpMeta.counts.get(m.id) || 0;
        const lastOfficerName = followUpMeta.lastOfficer.get(m.id) || '';
        const invitedByName = (gp?.invitedByName || m.invitedByName || '').trim();
        const bucket = getMemberPipelineCategory(pipeline, followUpCount, score);
        const nextStage = getNextRequiredStage(pipeline);
        const nextAction = getNextActionLabel(pipeline, followUpCount);
        return {
          member: m,
          growth: gp,
          pipeline,
          progress,
          stage,
          score,
          entryCategory: gp?.entryCategory || m.entryCategory || 'REGULAR_MEMBER',
          titheStatus: gp?.titheCommitmentStatus || m.titheCommitmentStatus || 'NO_RECORD',
          followUpCount,
          lastOfficerName,
          invitedByName,
          bucket,
          nextStage,
          nextAction,
        };
      }),
    [scopedMembers, growthMap, followUpMeta]
  );

  const bucketCounts = useMemo(() => {
    const counts: Record<BucketFilter, number> = {
      ALL: enrichedRows.length,
      IN_PROGRESS: 0,
      COMPLETED_ALL: 0,
      AWAITING_FOLLOW_UP: 0,
      NEEDS_ATTENTION: 0,
    };
    for (const row of enrichedRows) {
      counts[row.bucket] += 1;
    }
    return counts;
  }, [enrichedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter((row) => {
      if (stageFilter !== 'ALL' && row.stage !== stageFilter) return false;
      if (bucketFilter !== 'ALL' && row.bucket !== bucketFilter) return false;
      if (pipelineStageFocus) {
        const st = row.pipeline[pipelineStageFocus]?.status;
        if (st !== 'IN_PROGRESS' && st !== 'COMPLETED') return false;
      }
      if (!q) return true;
      return (
        `${row.member.firstName} ${row.member.lastName}`.toLowerCase().includes(q) ||
        row.member.memberCode.toLowerCase().includes(q) ||
        row.nextAction.toLowerCase().includes(q) ||
        row.invitedByName.toLowerCase().includes(q)
      );
    });
  }, [enrichedRows, stageFilter, bucketFilter, pipelineStageFocus, search]);

  const stats = useMemo(() => {
    const total = enrichedRows.length;
    const workersAndLeaders = enrichedRows.filter(
      (r) => r.stage === 'WORKER' || r.stage === 'LEADER'
    ).length;
    const avgCompletion =
      total > 0
        ? Math.round(enrichedRows.reduce((s, r) => s + r.progress.percentage, 0) / total)
        : 0;
    const avgWorkerScore =
      total > 0
        ? (enrichedRows.reduce((s, r) => s + r.score, 0) / total).toFixed(1)
        : '0.0';

    const stageCompletionCounts = SPIRITUAL_PIPELINE_STAGES.map((st) => {
      const completed = enrichedRows.filter((r) => r.pipeline[st.id]?.status === 'COMPLETED').length;
      const inProgress = enrichedRows.filter((r) => r.pipeline[st.id]?.status === 'IN_PROGRESS').length;
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      return {
        id: st.id,
        label: st.label,
        completed,
        inProgress,
        pct,
      };
    });

    return {
      total,
      workersAndLeaders,
      avgCompletion,
      avgWorkerScore,
      followUpsTotal: followUpLogs.length,
      completedAllCount: bucketCounts.COMPLETED_ALL,
      stageCompletionCounts,
    };
  }, [enrichedRows, followUpLogs, bucketCounts.COMPLETED_ALL]);

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const handleExport = () => {
    const headers = [
      'Code',
      'Member',
      'Branch',
      'Entry Category',
      'Membership Stage',
      'Pipeline Status',
      'Stages Completed',
      'Pipeline Percent',
      'Next Required Action',
      'Worker Score',
      'Invited By',
      ...(canSeeTithe ? ['Tithe Indicator'] : []),
      'Follow-Up Logs',
    ];
    const rows = filteredRows.map((r) => [
      r.member.memberCode,
      `${r.member.firstName} ${r.member.lastName}`,
      branchName(r.member.branchId),
      ENTRY_CATEGORY_LABELS[r.entryCategory],
      MEMBERSHIP_STAGE_LABELS[r.stage],
      PIPELINE_STATUS_BUCKET_LABELS[r.bucket],
      `${r.progress.completedCount}/${r.progress.totalStages}`,
      `${r.progress.percentage}%`,
      r.nextAction,
      `${r.score}/5`,
      r.invitedByName || '—',
      ...(canSeeTithe ? [TITHE_COMMITMENT_LABELS[r.titheStatus]] : []),
      r.followUpCount,
    ]);
    downloadCsv(`gracelove-spiritual-pipeline-${selectedBranchId}.csv`, headers, rows);
  };

  const renderSevenSegmentTrack = (pipeline: Record<string, { status: string }>) => (
    <div className="flex items-center gap-1" aria-hidden="true">
      {SPIRITUAL_PIPELINE_STAGES.map((st) => {
        const status = pipeline[st.id]?.status || 'NOT_STARTED';
        return (
          <span
            key={st.id}
            title={`${st.label}: ${status.replace('_', ' ')}`}
            className={cn(
              'h-2 flex-1 rounded-xs transition-colors',
              status === 'COMPLETED'
                ? 'bg-[#06602B] dark:bg-[#22C55E]'
                : status === 'IN_PROGRESS'
                ? 'bg-[#FEBF29]'
                : 'bg-[#E2E8E2] dark:bg-[#20372A]'
            )}
          />
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Compact Overview Metrics */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glc-card p-4">
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Avg Pipeline Completion</p>
          <p className="mt-1 text-2xl font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
            {stats.avgCompletion}%
          </p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] overflow-hidden">
            <div
              className="h-full bg-[#06602B] dark:bg-[#22C55E] transition-all duration-300"
              style={{ width: `${stats.avgCompletion}%` }}
            />
          </div>
        </div>
        <div className="glc-card p-4">
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Workers &amp; Leaders</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            {stats.workersAndLeaders}
            <span className="text-xs font-normal text-[#64748B] dark:text-[#9BB0A3]"> / {stats.total}</span>
          </p>
          <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            {stats.completedAllCount} completed all 7 stages
          </p>
        </div>
        <div className="glc-card p-4">
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Avg Worker Score</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            {stats.avgWorkerScore}
            <span className="text-xs font-normal text-[#64748B] dark:text-[#9BB0A3]"> / 5.0</span>
          </p>
          <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            {bucketCounts.NEEDS_ATTENTION} needing pastoral attention
          </p>
        </div>
        <div className="glc-card p-4">
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Pastoral Follow-Up Logs</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            {stats.followUpsTotal}
          </p>
          <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            {bucketCounts.AWAITING_FOLLOW_UP} awaiting follow-up
          </p>
        </div>
      </div>

      {/* Interactive Horizontal 7-Stage Pipeline Bar */}
      <section className="glc-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] flex items-center gap-2">
              <Compass className="h-4 w-4 text-[#06602B] dark:text-[#5EE094] shrink-0" />
              7-Stage Spiritual Development Pipeline
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
              Select a stage to inspect members currently progressing through or completing that milestone.
            </p>
          </div>
          {pipelineStageFocus && (
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setPipelineStageFocus(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear stage filter
            </button>
          )}
        </div>

        <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory xl:grid xl:grid-cols-7 xl:overflow-visible xl:pb-0">
          {stats.stageCompletionCounts.map((st, idx) => {
            const isSelected = pipelineStageFocus === st.id;
            return (
              <button
                key={st.id}
                type="button"
                aria-pressed={isSelected}
                onClick={(e) => {
                  haptic('light', e.currentTarget);
                  setPipelineStageFocus((prev) => (prev === st.id ? null : st.id));
                }}
                className={cn(
                  'snap-start shrink-0 w-[168px] xl:w-auto text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between min-h-[118px]',
                  isSelected
                    ? 'border-[#06602B] dark:border-[#5EE094] bg-[#ECF4EF]/65 dark:bg-[#172B1F] ring-1 ring-[#06602B]/25 dark:ring-[#5EE094]/30'
                    : 'border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] hover:border-[#06602B]/40 dark:hover:border-[#5EE094]/50 hover:bg-white dark:hover:bg-[#182B20]'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                      Stage 0{idx + 1}
                    </span>
                    <span className="text-[11px] font-semibold text-[#06602B] dark:text-[#5EE094] tabular-nums">
                      {st.pct}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] leading-snug line-clamp-2">
                    {st.label}
                  </p>
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-[#E2E8E2] dark:bg-[#20372A] overflow-hidden">
                    <div
                      className="h-full bg-[#06602B] dark:bg-[#22C55E] transition-all duration-300"
                      style={{ width: `${st.pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] tabular-nums text-[#64748B] dark:text-[#9BB0A3]">
                    <span>
                      <strong className="text-[#172B18] dark:text-[#EFF6F1]">{st.completed}</strong> done
                    </span>
                    <span>
                      <strong className="text-[#8A6100] dark:text-[#FEBF29]">{st.inProgress}</strong> active
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#64748B] dark:text-[#9BB0A3] pt-1 border-t border-[#E2E8E2]/80 dark:border-[#20372A]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-xs bg-[#06602B] dark:bg-[#22C55E]" /> Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-xs bg-[#FEBF29]" /> In Progress
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-xs bg-[#E2E8E2] dark:bg-[#20372A]" /> Not Started
          </span>
        </div>
      </section>

      {/* Filter Tabs + Search Toolbar */}
      <div className="glc-card p-4 space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'ALL', label: 'All Members' },
              { id: 'IN_PROGRESS', label: 'In Progress' },
              { id: 'COMPLETED_ALL', label: 'Completed All' },
              { id: 'AWAITING_FOLLOW_UP', label: 'Awaiting Follow-Up' },
              { id: 'NEEDS_ATTENTION', label: 'Needs Attention' },
            ] as Array<{ id: BucketFilter; label: string }>
          ).map((tab) => {
            const active = bucketFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={(e) => {
                  haptic('light', e.currentTarget);
                  setBucketFilter(tab.id);
                }}
                className={cn(
                  'h-10 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 cursor-pointer',
                  active
                    ? 'bg-[#06602B] text-white'
                    : 'bg-[#F5F7F5] dark:bg-[#15241B] text-[#475569] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] hover:text-[#06602B] dark:hover:text-[#5EE094]'
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'tabular-nums text-[11px]',
                    active ? 'text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]'
                  )}
                >
                  {bucketCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-[#E2E8E2]/80 dark:border-[#20372A]">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member, code, next action, or invited by…"
              className="w-full h-11 lg:h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-[#FBFCFB] dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:bg-white dark:focus:bg-[#101C15] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by membership stage"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as 'ALL' | MembershipStage)}
              className="h-11 lg:h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]"
            >
              <option value="ALL">All Membership Stages</option>
              {Object.entries(MEMBERSHIP_STAGE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>

            {allowExport && filteredRows.length > 0 && (
              <Button variant="outline" size="sm" onClick={handleExport}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Content: Desktop Table + Mobile Progress Cards */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-16 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Sparkles className="h-7 w-7 text-[#94A3B8] dark:text-[#7D9587] mx-auto" />
            <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              No members match the selected pipeline filters
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
              Try clearing the status filter or searching with another name.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-5 py-3.5">Member</th>
                    <th className="px-4 py-3.5">Status &amp; Stage</th>
                    <th className="px-4 py-3.5">7-Stage Progress</th>
                    <th className="px-4 py-3.5">Next Required Action</th>
                    <th className="px-4 py-3.5">Score</th>
                    {canSeeTithe && <th className="px-4 py-3.5">Tithe</th>}
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {filteredRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <UserAvatar
                            src={row.member.photoURL}
                            name={`${row.member.firstName} ${row.member.lastName}`}
                            seed={row.member.id}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                              {row.member.firstName} {row.member.lastName}
                            </p>
                            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums truncate">
                              {row.member.memberCode} · {branchName(row.member.branchId)}
                            </p>
                            {(row.invitedByName || row.lastOfficerName) && (
                              <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate mt-0.5 inline-flex items-center gap-1">
                                <UserCheck className="h-3 w-3 shrink-0 text-[#06602B] dark:text-[#5EE094]" />
                                {row.lastOfficerName
                                  ? `Officer: ${row.lastOfficerName}`
                                  : `Invited by: ${row.invitedByName}`}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <div className="space-y-1">
                          <SoftStatusLabel tone={bucketTone(row.bucket)}>
                            {PIPELINE_STATUS_BUCKET_LABELS[row.bucket]}
                          </SoftStatusLabel>
                          <p className="text-[#475569] dark:text-[#CBD5E1] font-medium">
                            {MEMBERSHIP_STAGE_LABELS[row.stage]}
                          </p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                            {ENTRY_CATEGORY_LABELS[row.entryCategory]} · {row.followUpCount} logs
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="w-40 space-y-1.5">
                          <div className="flex justify-between text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                            <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                              {row.progress.completedCount} / {row.progress.totalStages} stages
                            </span>
                            <span>{row.progress.percentage}%</span>
                          </div>
                          {renderSevenSegmentTrack(row.pipeline)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs max-w-[240px]">
                        <p
                          className={cn(
                            'font-medium leading-snug inline-flex items-start gap-1.5',
                            row.nextStage ? 'text-[#172B18] dark:text-[#EFF6F1]' : 'text-[#06602B] dark:text-[#5EE094]'
                          )}
                        >
                          {row.nextStage ? (
                            <ArrowRight className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                          )}
                          <span>{row.nextAction}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums whitespace-nowrap">
                        {row.score} / 5
                      </td>
                      {canSeeTithe && (
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={
                              row.titheStatus === 'CONSISTENT'
                                ? 'font-semibold text-[#06602B] dark:text-[#5EE094]'
                                : row.titheStatus === 'IRREGULAR'
                                ? 'font-semibold text-[#8A6100] dark:text-[#FEBF29]'
                                : 'text-[#64748B] dark:text-[#9BB0A3]'
                            }
                          >
                            {TITHE_COMMITMENT_LABELS[row.titheStatus]}
                          </span>
                        </td>
                      )}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenMemberGrowth(row.member, row.growth)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Update Growth
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Progress Cards (≥44px touch targets) */}
            <div className="lg:hidden divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
              {filteredRows.map((row) => (
                <article key={row.member.id} className="p-4 space-y-3 bg-white dark:bg-[#101C15]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        src={row.member.photoURL}
                        name={`${row.member.firstName} ${row.member.lastName}`}
                        seed={row.member.id}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                          {row.member.firstName} {row.member.lastName}
                        </h3>
                        <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate tabular-nums">
                          {row.member.memberCode} · {MEMBERSHIP_STAGE_LABELS[row.stage]}
                        </p>
                      </div>
                    </div>
                    <SoftStatusLabel tone={bucketTone(row.bucket)}>
                      {PIPELINE_STATUS_BUCKET_LABELS[row.bucket]}
                    </SoftStatusLabel>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                        {row.progress.completedCount} of {row.progress.totalStages} stages completed
                      </span>
                      <span className="font-semibold text-[#06602B] dark:text-[#5EE094]">{row.progress.percentage}%</span>
                    </div>
                    {renderSevenSegmentTrack(row.pipeline)}
                  </div>

                  <div className="rounded-lg bg-[#F8FAF8] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] px-3 py-2 text-xs">
                    <span className="text-[#64748B] dark:text-[#9BB0A3] block text-[11px] font-medium">Next required action</span>
                    <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] inline-flex items-center gap-1.5 mt-0.5">
                      {row.nextStage ? (
                        <ArrowRight className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094] shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094] shrink-0" />
                      )}
                      {row.nextAction}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <MessageSquare className="h-3 w-3" />
                      {row.followUpCount} follow-up{row.followUpCount === 1 ? '' : 's'}
                    </span>
                    <span className="tabular-nums font-medium text-[#172B18] dark:text-[#EFF6F1]">
                      Worker Score: {row.score}/5
                    </span>
                    {(row.lastOfficerName || row.invitedByName) && (
                      <span className="truncate">
                        {row.lastOfficerName
                          ? `Officer: ${row.lastOfficerName}`
                          : `Invited by: ${row.invitedByName}`}
                      </span>
                    )}
                  </div>

                  <Button
                    variant="outline"
                    className="w-full h-11"
                    onClick={() => onOpenMemberGrowth(row.member, row.growth)}
                  >
                    <Edit3 className="h-4 w-4" />
                    Update Growth &amp; Follow-Up
                  </Button>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
