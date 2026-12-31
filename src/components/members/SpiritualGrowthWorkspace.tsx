import { useCallback, useEffect, useMemo, useState } from 'react';
import { Compass, Download, Edit3, Search } from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  canEditMemberGrowthAccess,
  canViewMemberFinancialCommitment,
  computePipelineProgress,
  ENTRY_CATEGORY_LABELS,
  MEMBERSHIP_STAGE_LABELS,
  normalizeSpiritualPipeline,
  TITHE_COMMITMENT_LABELS,
  type MemberGrowthProfile,
  type MembershipStage,
} from '../../lib/growthPipelineUtils';
import { canExportData } from '../../lib/rbac';
import { downloadCsv } from '../../lib/utils';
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
import { UserAvatar } from '../ui/UserAvatar';

interface SpiritualGrowthWorkspaceProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  members: Member[];
  onOpenMemberGrowth: (member: Member, currentGrowth: MemberGrowthProfile | null) => void;
  refreshSignal: number;
}

export function SpiritualGrowthWorkspace({
  profile,
  branches,
  selectedBranchId,
  members,
  onOpenMemberGrowth,
  refreshSignal,
}: SpiritualGrowthWorkspaceProps) {
  const [growthProfiles, setGrowthProfiles] = useState<MemberGrowthProfile[]>([]);
  const [followUpLogs, setFollowUpLogs] = useState<FollowUpLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | MembershipStage>('ALL');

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

  const followUpCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of followUpLogs) {
      counts.set(log.memberId, (counts.get(log.memberId) || 0) + 1);
    }
    return counts;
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
        return {
          member: m,
          growth: gp,
          pipeline,
          progress,
          stage,
          score,
          entryCategory: gp?.entryCategory || m.entryCategory || 'REGULAR_MEMBER',
          titheStatus: gp?.titheCommitmentStatus || m.titheCommitmentStatus || 'NO_RECORD',
          followUpCount: followUpCounts.get(m.id) || 0,
        };
      }),
    [scopedMembers, growthMap, followUpCounts]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter((row) => {
      if (stageFilter !== 'ALL' && row.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        `${row.member.firstName} ${row.member.lastName}`.toLowerCase().includes(q) ||
        row.member.memberCode.toLowerCase().includes(q)
      );
    });
  }, [enrichedRows, stageFilter, search]);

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

    const stageCompletionCounts = SPIRITUAL_PIPELINE_STAGES.map((st) => ({
      id: st.id,
      label: st.label,
      completed: enrichedRows.filter((r) => r.pipeline[st.id]?.status === 'COMPLETED').length,
      inProgress: enrichedRows.filter((r) => r.pipeline[st.id]?.status === 'IN_PROGRESS').length,
    }));

    return {
      total,
      workersAndLeaders,
      avgCompletion,
      avgWorkerScore,
      followUpsTotal: followUpLogs.length,
      stageCompletionCounts,
    };
  }, [enrichedRows, followUpLogs]);

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const handleExport = () => {
    const headers = [
      'Code',
      'Member',
      'Branch',
      'Entry Category',
      'Membership Stage',
      'Stages Completed',
      'Pipeline Percent',
      'Worker Score',
      ...(canSeeTithe ? ['Tithe Indicator'] : []),
      'Follow-Up Logs',
    ];
    const rows = filteredRows.map((r) => [
      r.member.memberCode,
      `${r.member.firstName} ${r.member.lastName}`,
      branchName(r.member.branchId),
      ENTRY_CATEGORY_LABELS[r.entryCategory],
      MEMBERSHIP_STAGE_LABELS[r.stage],
      `${r.progress.completedCount}/${r.progress.totalStages}`,
      `${r.progress.percentage}%`,
      `${r.score}/5`,
      ...(canSeeTithe ? [TITHE_COMMITMENT_LABELS[r.titheStatus]] : []),
      r.followUpCount,
    ]);
    downloadCsv(`gracelove-spiritual-pipeline-${selectedBranchId}.csv`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glc-card p-4">
          <p className="text-xs font-medium text-[#64748B]">Workers & Leaders</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] tabular-nums">
            {stats.workersAndLeaders}
            <span className="text-sm font-normal text-[#64748B]"> / {stats.total}</span>
          </p>
        </div>
        <div className="glc-card p-4">
          <p className="text-xs font-medium text-[#64748B]">7-Stage Avg Completion</p>
          <p className="mt-1 text-2xl font-bold text-[#06602B] tabular-nums">
            {stats.avgCompletion}%
          </p>
        </div>
        <div className="glc-card p-4">
          <p className="text-xs font-medium text-[#64748B]">Avg Worker Score</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] tabular-nums">
            {stats.avgWorkerScore}
            <span className="text-sm font-normal text-[#64748B]"> / 5.0</span>
          </p>
        </div>
        <div className="glc-card p-4">
          <p className="text-xs font-medium text-[#64748B]">Pastoral Follow-Up Logs</p>
          <p className="mt-1 text-2xl font-bold text-[#172B18] tabular-nums">
            {stats.followUpsTotal}
          </p>
        </div>
      </div>

      {/* 7-Stage Pipeline Breakdown */}
      <div className="glc-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#172B18]">
              7-Stage Spiritual Development Pipeline
            </h2>
            <p className="text-xs text-[#64748B]">
              Discipleship completion across New Converts&apos; Classes through Ministry Placement.
            </p>
          </div>
          <Compass className="h-4 w-4 text-[#06602B] shrink-0" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          {stats.stageCompletionCounts.map((st, idx) => (
            <div key={st.id} className="rounded-lg border border-[#E2E8E2] bg-[#FAFBFA] p-3">
              <p className="text-[11px] font-mono text-[#64748B] tabular-nums">Stage 0{idx + 1}</p>
              <p className="text-xs font-semibold text-[#172B18] mt-0.5 line-clamp-2 min-h-[32px]">
                {st.label}
              </p>
              <p className="mt-2 text-base font-bold text-[#06602B] tabular-nums">
                {st.completed}{' '}
                <span className="text-[11px] font-normal text-[#64748B]">done</span>
              </p>
              <p className="text-[11px] text-[#64748B] tabular-nums">
                {st.inProgress} in progress
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Search & Stage Filter Toolbar */}
      <div className="glc-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search member name or code…"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by membership stage"
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as 'ALL' | MembershipStage)}
            className="h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18]"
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

      {/* Roster Table */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] animate-pulse" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No matching members found for this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-4 py-3.5">Stage & Category</th>
                  <th className="px-4 py-3.5">7-Stage Progress</th>
                  <th className="px-4 py-3.5">Worker Score</th>
                  {canSeeTithe && <th className="px-4 py-3.5">Tithe Indicator</th>}
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {filteredRows.map((row) => (
                  <tr key={row.member.id} className="hover:bg-[#F5F7F5]/75">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-[180px]">
                        <UserAvatar
                          src={row.member.photoURL}
                          name={`${row.member.firstName} ${row.member.lastName}`}
                          seed={row.member.id}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#172B18] truncate">
                            {row.member.firstName} {row.member.lastName}
                          </p>
                          <p className="text-xs text-[#64748B] tabular-nums">
                            {row.member.memberCode} · {branchName(row.member.branchId)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <p className="font-medium text-[#172B18]">
                        {MEMBERSHIP_STAGE_LABELS[row.stage]}
                      </p>
                      <p className="text-[#64748B]">
                        {ENTRY_CATEGORY_LABELS[row.entryCategory]} · {row.followUpCount} follow-ups
                      </p>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="w-32 space-y-1">
                        <div className="flex justify-between text-[11px] text-[#64748B] tabular-nums">
                          <span>
                            {row.progress.completedCount}/{row.progress.totalStages}
                          </span>
                          <span>{row.progress.percentage}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#F5F7F5] overflow-hidden">
                          <div
                            className="h-full bg-[#06602B]"
                            style={{ width: `${row.progress.percentage}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-[#172B18] tabular-nums whitespace-nowrap">
                      {row.score} / 5
                    </td>
                    {canSeeTithe && (
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <span
                          className={
                            row.titheStatus === 'CONSISTENT'
                              ? 'font-semibold text-[#06602B]'
                              : row.titheStatus === 'IRREGULAR'
                                ? 'font-semibold text-[#8A6100]'
                                : 'text-[#64748B]'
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
        )}
      </div>
    </div>
  );
}
