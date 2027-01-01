import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Building2,
  Check,
  Download,
  Edit3,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Minus,
  Plus,
  Power,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { canDeleteBranch, filterBranches, isDefaultBranch } from '../../lib/branchUtils';
import {
  buildBranchCategorySegments,
  buildBranchReadinessSparkline,
  buildBranchStatusSegments,
  getBranchSetupProgress,
  GLC_CHART_PALETTE,
} from '../../lib/dashboardCharts';
import {
  canChangeBranchStatus,
  canCreateBranch,
  canEditBranch,
  canExportData,
  isHQAdmin,
} from '../../lib/rbac';
import { fetchBranchDeleteSummary, type BranchDeleteSummaryResult } from '../../services/chmsService';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import type {
  Branch,
  BranchFormValues,
  BranchStatus,
  Church,
  UserProfile,
} from '../../types/chms';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import {
  CollapsibleOverviewCard,
  SaasPageHeader,
  SemicircleBreakdownChart,
  SemicircleGaugeChart,
  SoftStatusLabel,
  SparklineStatCard,
} from '../ui/SaasPrimitives';
import { BranchFormModal } from './BranchFormModal';
import { BranchPrintModal } from './BranchPrintModal';

interface BranchesViewProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  allBranchesForValidation: Branch[];
  initialized: boolean;
  onInitializeOrg: () => Promise<void>;
  onCreateBranch: (values: BranchFormValues) => Promise<void>;
  onUpdateBranch: (branch: Branch, values: BranchFormValues) => Promise<void>;
  onChangeStatus: (branch: Branch, status: BranchStatus) => Promise<void>;
  onDeleteBranch?: (branch: Branch) => Promise<void>;
  isFilteredByHeader?: boolean;
  onShowAllBranches?: () => void;
  externalCreateTrigger?: number;
}

function getConfigStats(branch: Branch) {
  const fields = [
    { key: 'location', label: 'Location', ok: Boolean(branch.location?.trim()) },
    { key: 'address', label: 'Address', ok: Boolean(branch.address?.trim()) },
    { key: 'phone', label: 'Telephone', ok: Boolean(branch.contactNumber?.trim()) },
    { key: 'email', label: 'Email', ok: Boolean(branch.email?.trim()) },
    { key: 'pastor', label: 'Pastor', ok: Boolean(branch.pastorName?.trim()) },
    { key: 'admin', label: 'Administrator', ok: Boolean(branch.adminName?.trim()) },
    { key: 'opening', label: 'Opening Date', ok: Boolean(branch.openingDate?.trim()) },
  ];
  const progress = getBranchSetupProgress(branch);
  return { fields, ...progress };
}

function statusToTone(status: BranchStatus): 'green' | 'gold' | 'red' {
  if (status === 'active') return 'green';
  if (status === 'inactive') return 'gold';
  return 'red';
}

export function BranchesView({
  church,
  profile,
  branches,
  allBranchesForValidation,
  initialized,
  onInitializeOrg,
  onCreateBranch,
  onUpdateBranch,
  onChangeStatus,
  onDeleteBranch,
  isFilteredByHeader = false,
  onShowAllBranches,
  externalCreateTrigger = 0,
}: BranchesViewProps) {
  const { effectiveReducedMotion, isDark } = useInteractionPreferences();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BranchStatus>('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid' | 'compare'>('table');
  const [formOpen, setFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [printingBranch, setPrintingBranch] = useState<Branch | null>(null);
  const [pendingStatusAction, setPendingStatusAction] = useState<{
    branch: Branch;
    targetStatus: BranchStatus;
  } | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);
  const [deleteSummary, setDeleteSummary] = useState<BranchDeleteSummaryResult | null>(null);
  const [loadingDeleteSummary, setLoadingDeleteSummary] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deletingBranch, setDeletingBranch] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const allowCreate = canCreateBranch(profile);
  const allowStatus = canChangeBranchStatus(profile);
  const allowExport = canExportData(profile);
  const hq = isHQAdmin(profile);

  useEffect(() => {
    if (externalCreateTrigger > 0 && allowCreate && initialized) {
      setEditingBranch(null);
      setFormOpen(true);
    }
  }, [externalCreateTrigger, allowCreate, initialized]);

  const filtered = useMemo(
    () => filterBranches(branches, search, statusFilter),
    [branches, search, statusFilter]
  );

  const statusMetrics = useMemo(() => buildBranchStatusSegments(branches), [branches]);
  const categorySegments = useMemo(() => buildBranchCategorySegments(branches), [branches]);
  const readinessSpark = useMemo(() => buildBranchReadinessSparkline(branches), [branches]);

  const configuredCount = useMemo(
    () => branches.filter((b) => getBranchSetupProgress(b).configured >= 5).length,
    [branches]
  );
  const pendingSetupCount = useMemo(
    () => Math.max(0, branches.length - configuredCount),
    [branches.length, configuredCount]
  );

  const comparisonData = useMemo(
    () =>
      filtered.map((b) => {
        const stats = getConfigStats(b);
        return {
          name: b.name.replace(' Branch', ''),
          configured: stats.configured,
          pending: stats.total - stats.configured,
          pct: stats.pct,
        };
      }),
    [filtered]
  );

  const handleOpenCreate = () => {
    setEditingBranch(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (branch: Branch) => {
    setEditingBranch(branch);
    setFormOpen(true);
  };

  const handleFormSubmit = async (values: BranchFormValues) => {
    if (editingBranch) {
      await onUpdateBranch(editingBranch, values);
    } else {
      await onCreateBranch(values);
    }
  };

  const handleConfirmStatus = async () => {
    if (!pendingStatusAction) return;
    setStatusBusy(true);
    try {
      await onChangeStatus(pendingStatusAction.branch, pendingStatusAction.targetStatus);
      setPendingStatusAction(null);
    } finally {
      setStatusBusy(false);
    }
  };

  const openDeleteBranchModal = (branch: Branch) => {
    if (isDefaultBranch(branch) || !canDeleteBranch(profile, branch)) return;
    setDeleteTarget(branch);
    setDeleteSummary(null);
    setDeleteConfirmName('');
    setDeleteError('');
    setLoadingDeleteSummary(true);
    void fetchBranchDeleteSummary(profile, branch.branchId)
      .then((summary) => setDeleteSummary(summary))
      .catch(() => {
        setDeleteSummary(null);
      })
      .finally(() => setLoadingDeleteSummary(false));
  };

  const closeDeleteBranchModal = () => {
    if (deletingBranch) return;
    setDeleteTarget(null);
    setDeleteSummary(null);
    setDeleteConfirmName('');
    setDeleteError('');
  };

  const handleConfirmDeleteBranch = async () => {
    if (!deleteTarget || !onDeleteBranch) return;
    if (isDefaultBranch(deleteTarget)) {
      setDeleteError('Default branches (KNUST and Duase) cannot be deleted.');
      return;
    }
    if (deleteConfirmName.trim().toLowerCase() !== deleteTarget.name.trim().toLowerCase()) {
      setDeleteError(`Please type "${deleteTarget.name}" exactly to confirm deletion.`);
      return;
    }
    setDeletingBranch(true);
    setDeleteError('');
    try {
      await onDeleteBranch(deleteTarget);
      setDeleteTarget(null);
      setDeleteSummary(null);
      setDeleteConfirmName('');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete branch.');
    } finally {
      setDeletingBranch(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `gracelove-locations-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Branch ID',
        'Branch Name',
        'Category',
        'Code',
        'Status',
        'Location',
        'Physical Address',
        'Contact Number',
        'Email',
        'Branch Pastor',
        'Branch Administrator',
        'Opening Date',
      ],
      filtered.map((b) => [
        b.branchId,
        b.name,
        b.isInitialBranch ? 'Core Branch' : 'Added Branch',
        b.code,
        b.status,
        b.location || '',
        b.address || '',
        b.contactNumber || '',
        b.email || '',
        b.pastorName || '',
        b.adminName || '',
        b.openingDate || '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Screenshot-inspired Header: Breadcrumbs + Title + Primary CTA */}
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard', onClick: onShowAllBranches },
          { label: 'Locations' },
        ]}
        title="Locations"
        description="View, add, or manage all GraceLove Chapel branches across your network. Keep every location up to date and accessible."
        actions={
          allowCreate && initialized ? (
            <Button size="md" onClick={handleOpenCreate}>
              <Plus className="h-4 w-4" />
              Add Location
            </Button>
          ) : null
        }
      />

      {isFilteredByHeader && onShowAllBranches && (
        <div className="bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#C6DFCF] dark:border-[#264232] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-[#172B18] dark:text-[#EFF6F1]">
          <span>
            Showing only the branch selected in the top bar ({branches[0]?.name || 'Filtered scope'}).
          </span>
          <button
            type="button"
            onClick={onShowAllBranches}
            className="text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline self-start sm:self-auto cursor-pointer whitespace-nowrap"
          >
            Show All Branches
          </button>
        </div>
      )}

      {!initialized && hq && (
        <div className="bg-white dark:bg-[#101C15] border border-[#F5DF9A] dark:border-[#6B500D] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_3px_rgba(23,43,24,0.03)] dark:shadow-none">
          <div>
            <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              Initialize initial GraceLove Chapel branches
            </h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
              Create the church organization record along with the two initial active branches: Duase Branch and KNUST Branch.
            </p>
          </div>
          <Button variant="gold" onClick={() => void onInitializeOrg()}>
            Initialize Duase & KNUST
          </Button>
        </div>
      )}

      {/* Screenshot-inspired Collapsible Location Overview Card */}
      <CollapsibleOverviewCard
        title="Location Overview"
        filterSlot={
          <div className="inline-flex items-center gap-2">
            <label htmlFor="loc-status-filter" className="sr-only">
              Filter locations by status
            </label>
            <select
              id="loc-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | BranchStatus)}
              className="h-8 pl-3 pr-7 rounded-lg bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#DCE6DE] dark:border-[#264232] text-xs font-semibold text-[#06602B] dark:text-[#5EE094] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
              <option value="archived">Archived Only</option>
            </select>
          </div>
        }
        updatedLabel="Synced with Firestore"
        onExport={allowExport && branches.length > 0 ? handleExportCsv : undefined}
        exportLabel="Export"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left Column: Stacked Sparkline KPI Cards */}
          <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
            <SparklineStatCard
              kicker="Statistics"
              label="Configured Locations"
              value={configuredCount}
              subtitle={`${branches.length > 0 ? Math.round((configuredCount / branches.length) * 100) : 0}% ready`}
              data={readinessSpark}
              strokeColor={isDark ? '#5EE094' : GLC_CHART_PALETTE.greenDeep}
              fillId="glc-loc-configured"
              reducedMotion={effectiveReducedMotion}
            />
            <SparklineStatCard
              kicker="Statistics"
              label="Pending Setup Details"
              value={pendingSetupCount}
              subtitle="Optional fields incomplete"
              data={readinessSpark.map((p) => ({ label: p.label, value: Math.max(0, 100 - p.value) }))}
              strokeColor={GLC_CHART_PALETTE.gold}
              fillId="glc-loc-pending"
              reducedMotion={effectiveReducedMotion}
            />
          </div>

          {/* Center Column: Segmented Semicircle Breakdown Chart */}
          <div className="lg:col-span-4">
            <SemicircleBreakdownChart
              title="Total"
              total={branches.length}
              totalLabel="Locations"
              deltaPct={branches.length > 0 ? Math.round((statusMetrics.active / branches.length) * 100) : 0}
              comparisonLabel="ACTIVE SHARE"
              segments={categorySegments}
              reducedMotion={effectiveReducedMotion}
            />
          </div>

          {/* Right Column: Rounded Semicircle Status Gauge */}
          <div className="lg:col-span-4">
            <SemicircleGaugeChart
              kicker="Statistics"
              title="Total organization"
              centerLabel="Total Count"
              centerValue={statusMetrics.total}
              segments={statusMetrics.segments}
              footerItems={[
                { label: 'Active', value: statusMetrics.active, color: isDark ? '#5EE094' : GLC_CHART_PALETTE.greenDeep },
                { label: 'Inactive', value: statusMetrics.inactive, color: GLC_CHART_PALETTE.gold },
                { label: 'Archived', value: statusMetrics.archived, color: GLC_CHART_PALETTE.slateMuted },
              ]}
              reducedMotion={effectiveReducedMotion}
            />
          </div>
        </div>
      </CollapsibleOverviewCard>

      {/* Location List Table Card */}
      <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_1px_3px_rgba(23,43,24,0.03)] dark:shadow-none overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">Location List</h2>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-none sm:w-64">
              <Search
                className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search locations…"
                aria-label="Search branches"
                className="w-full h-9 pl-9 pr-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-[#F8FAF8] dark:bg-[#15241B] focus:bg-white dark:focus:bg-[#182B20] text-xs text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
              />
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 rounded-full bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A]">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Table view"
                aria-pressed={viewMode === 'table'}
                className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-[#1E3327] text-[#06602B] dark:text-[#5EE094] shadow-xs'
                    : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Card grid view"
                aria-pressed={viewMode === 'grid'}
                className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-[#1E3327] text-[#06602B] dark:text-[#5EE094] shadow-xs'
                    : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('compare')}
                aria-label="Branch comparison view"
                aria-pressed={viewMode === 'compare'}
                className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'compare'
                    ? 'bg-white dark:bg-[#1E3327] text-[#06602B] dark:text-[#5EE094] shadow-xs'
                    : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Compare</span>
              </button>
            </div>

            {allowExport && branches.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] hover:bg-[#DFECE4] dark:hover:bg-[#1E3829] text-[#06602B] dark:text-[#5EE094] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
              <Building2 className="h-5 w-5" />
            </div>
            <h3 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              {branches.length === 0 ? 'No locations found' : 'No matching locations'}
            </h3>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto">
              {branches.length === 0
                ? 'Initialize the Duase and KNUST branches or add a new branch to populate the directory.'
                : 'Adjust your search query or status filter to view other locations.'}
            </p>
          </div>
        ) : viewMode === 'table' ? (
          <>
            {/* Desktop Clean Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-6 py-3.5 whitespace-nowrap">Location</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Name</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Category</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Leader</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Code</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Status</th>
                    <th className="px-6 py-3.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {filtered.map((branch) => {
                    const canEdit = canEditBranch(profile, branch);
                    const isProtectedDefault = isDefaultBranch(branch);
                    const allowDelete = Boolean(onDeleteBranch) && canDeleteBranch(profile, branch);
                    return (
                      <tr
                        key={branch.branchId}
                        className="hover:bg-[#F8FAF8] dark:hover:bg-[#15241B]/70 transition-colors"
                      >
                        <td className="px-6 py-4 text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                          {branch.location || <span className="text-[#64748B] dark:text-[#9BB0A3]">Pending</span>}
                        </td>
                        <td className="px-4 py-4">
                          <div className="min-w-[160px]">
                            <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{branch.name}</p>
                            {branch.openingDate && (
                              <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                                Opened {formatDateOnly(branch.openingDate)}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          {isProtectedDefault ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] px-2.5 py-0.5 text-[11px] font-semibold text-[#06602B] dark:text-[#5EE094]">
                              <Lock className="h-3 w-3" />
                              Default Branch
                            </span>
                          ) : (
                            <SoftStatusLabel tone="gold">Added Branch</SoftStatusLabel>
                          )}
                        </td>
                        <td className="px-4 py-4 text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                          {branch.pastorName || <span className="text-[#64748B] dark:text-[#9BB0A3]">—</span>}
                        </td>
                        <td className="px-4 py-4 text-xs font-semibold text-[#64748B] dark:text-[#9BB0A3] tabular-nums whitespace-nowrap">
                          {branch.code}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <SoftStatusLabel tone={statusToTone(branch.status)}>
                            {branch.status}
                          </SoftStatusLabel>
                        </td>
                        <td className="px-6 py-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintingBranch(branch)}
                              aria-label={`View printable profile for ${branch.name}`}
                              className="h-7 px-3 rounded-full border border-[#DCE6DE] dark:border-[#264232] bg-white dark:bg-[#15241B] hover:bg-[#ECF4EF] dark:hover:bg-[#1E3829] hover:text-[#06602B] dark:hover:text-[#5EE094] text-[11px] font-medium text-[#172B18] dark:text-[#EFF6F1] transition-colors cursor-pointer"
                            >
                              View
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(branch)}
                                aria-label={`Edit ${branch.name}`}
                                title="Edit location"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] hover:text-[#06602B] dark:hover:text-[#5EE094] transition-colors cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {allowStatus && branch.status !== 'active' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusAction({ branch, targetStatus: 'active' })
                                }
                                aria-label={`Activate ${branch.name}`}
                                title="Activate location"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#06602B] dark:text-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] transition-colors cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {allowStatus && branch.status === 'active' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusAction({ branch, targetStatus: 'inactive' })
                                }
                                aria-label={`Deactivate ${branch.name}`}
                                title="Deactivate location"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#8A6100] dark:text-[#FEBF29] hover:bg-[#FFF8E3] dark:hover:bg-[#261E0A] transition-colors cursor-pointer"
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {allowStatus && branch.status !== 'archived' && !isProtectedDefault && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusAction({ branch, targetStatus: 'archived' })
                                }
                                aria-label={`Archive ${branch.name}`}
                                title="Archive location"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#8A6100] dark:text-[#FEBF29] hover:bg-[#FFF8E3] dark:hover:bg-[#261E0A] transition-colors cursor-pointer"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {allowDelete && (
                              <button
                                type="button"
                                onClick={() => openDeleteBranchModal(branch)}
                                aria-label={`Delete ${branch.name}`}
                                title="Permanently delete branch"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isProtectedDefault && (
                              <span
                                title="Default branch cannot be deleted"
                                className="h-7 w-7 rounded-full flex items-center justify-center text-[#64748B]/70 dark:text-[#7D9587]"
                                aria-label={`${branch.name} is locked`}
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (responsive table replacement) */}
            <div className="md:hidden divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
              {filtered.map((branch) => {
                const canEdit = canEditBranch(profile, branch);
                const isProtectedDefault = isDefaultBranch(branch);
                const allowDelete = Boolean(onDeleteBranch) && canDeleteBranch(profile, branch);
                const stats = getConfigStats(branch);
                return (
                  <article key={branch.branchId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                          {branch.name}
                        </h3>
                        <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {branch.code} · {branch.location || 'Location pending'}
                        </p>
                      </div>
                      <SoftStatusLabel tone={statusToTone(branch.status)}>
                        {branch.status}
                      </SoftStatusLabel>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[#64748B] dark:text-[#9BB0A3]">Category</span>
                        <p className="font-medium text-[#172B18] dark:text-[#EFF6F1] flex items-center gap-1">
                          {isProtectedDefault ? (
                            <>
                              <Lock className="h-3 w-3 text-[#06602B] dark:text-[#5EE094]" />
                              Default Branch
                            </>
                          ) : (
                            'Added Branch'
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#64748B] dark:text-[#9BB0A3]">Leader</span>
                        <p className="font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">
                          {branch.pastorName || 'Unassigned'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
                      <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                        Setup: {stats.configured}/{stats.total} ({stats.pct}%)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintingBranch(branch)}
                          className="h-8 px-3 rounded-full border border-[#DCE6DE] dark:border-[#264232] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]"
                        >
                          View
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(branch)}
                            className="h-8 px-3 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-xs font-semibold text-[#06602B] dark:text-[#5EE094]"
                          >
                            Edit
                          </button>
                        )}
                        {allowDelete && (
                          <button
                            type="button"
                            onClick={() => openDeleteBranchModal(branch)}
                            aria-label={`Delete ${branch.name}`}
                            className="h-8 px-3 rounded-full bg-[#FEF2F2] dark:bg-[#2A1415] text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : viewMode === 'grid' ? (
          <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((branch) => {
              const canEdit = canEditBranch(profile, branch);
              const isProtectedDefault = isDefaultBranch(branch);
              const allowDelete = Boolean(onDeleteBranch) && canDeleteBranch(profile, branch);
              const stats = getConfigStats(branch);
              return (
                <article
                  key={branch.branchId}
                  className="bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-5 flex flex-col justify-between gap-4 hover:bg-white dark:hover:bg-[#182B20] transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-xl bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] font-bold text-xs flex items-center justify-center shrink-0">
                          {branch.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                            {branch.name}
                          </h3>
                          <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{branch.code}</p>
                        </div>
                      </div>
                      <SoftStatusLabel tone={statusToTone(branch.status)}>
                        {branch.status}
                      </SoftStatusLabel>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E2E8E2] dark:border-[#20372A]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-[#64748B] dark:text-[#9BB0A3]">Setup progress</span>
                        <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                          {stats.pct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#E2E8E2] dark:bg-[#20372A] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#06602B] dark:bg-[#5EE094] transition-all duration-300"
                          style={{ width: `${stats.pct}%` }}
                        />
                      </div>
                    </div>

                    <dl className="mt-4 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#64748B] dark:text-[#9BB0A3]">Location</dt>
                        <dd className="text-[#172B18] dark:text-[#EFF6F1] font-medium truncate">
                          {branch.location || 'Pending'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#64748B] dark:text-[#9BB0A3]">Pastor</dt>
                        <dd className="text-[#172B18] dark:text-[#EFF6F1] font-medium truncate">
                          {branch.pastorName || 'Unassigned'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8E2] dark:border-[#20372A]">
                    <div className="flex items-center gap-2">
                      {canEdit && (
                        <Button variant="outline" size="sm" onClick={() => handleOpenEdit(branch)}>
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setPrintingBranch(branch)}>
                        <Printer className="h-3.5 w-3.5" />
                        Print
                      </Button>
                    </div>
                    {isProtectedDefault ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] px-2.5 py-1 text-[11px] font-semibold text-[#06602B] dark:text-[#5EE094]">
                        <Lock className="h-3 w-3" />
                        Default Branch
                      </span>
                    ) : (
                      allowDelete && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openDeleteBranchModal(branch)}
                          className="text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] hover:text-[#991B1B]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      )
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={comparisonData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: isDark ? '#EFF6F1' : '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                    axisLine={{ stroke: isDark ? '#20372A' : '#E2E8E2' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, 7]}
                    tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? '#15241B' : '#F5F7F5' }}
                    contentStyle={{
                      backgroundColor: '#172B18',
                      border: '1px solid #264232',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#FFFFFF',
                    }}
                    itemStyle={{ color: '#FFFFFF' }}
                  />
                  <Bar dataKey="configured" name="Configured" fill={isDark ? '#22C55E' : '#06602B'} radius={[4, 4, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="pending" name="Pending setup" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto border border-[#E2E8E2] dark:border-[#20372A] rounded-xl">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-5 py-3">Branch</th>
                    <th className="px-3 py-3 text-center">Location</th>
                    <th className="px-3 py-3 text-center">Address</th>
                    <th className="px-3 py-3 text-center">Phone</th>
                    <th className="px-3 py-3 text-center">Email</th>
                    <th className="px-3 py-3 text-center">Pastor</th>
                    <th className="px-3 py-3 text-center">Admin</th>
                    <th className="px-3 py-3 text-center">Opened</th>
                    <th className="px-5 py-3 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {filtered.map((branch) => {
                    const stats = getConfigStats(branch);
                    return (
                      <tr key={branch.branchId} className="hover:bg-[#F8FAF8] dark:hover:bg-[#15241B]/70">
                        <td className="px-5 py-3 whitespace-nowrap font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                          {branch.name}
                        </td>
                        {stats.fields.map((f) => (
                          <td key={f.key} className="px-3 py-3 text-center">
                            {f.ok ? (
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094]">
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            ) : (
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F5F7F5] dark:bg-[#15241B] text-[#94A3B8] dark:text-[#7D9587]">
                                <Minus className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-5 py-3 text-right font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                          {stats.pct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="px-6 py-3 border-t border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] text-xs text-[#64748B] dark:text-[#9BB0A3] flex flex-wrap items-center justify-between gap-2">
          <span className="tabular-nums">
            Showing {filtered.length} of {branches.length} locations
          </span>
          <span>
            Default branches (KNUST &amp; Duase) are permanently locked; custom branches can be deleted by the Head Pastor
          </span>
        </div>
      </section>

      {/* Modals */}
      <BranchFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        existingBranches={allBranchesForValidation}
        editingBranch={editingBranch}
        isHqAdmin={hq}
        onSubmit={handleFormSubmit}
      />

      <BranchPrintModal
        branch={printingBranch}
        church={church}
        onClose={() => setPrintingBranch(null)}
      />

      <Modal
        open={Boolean(pendingStatusAction)}
        onClose={() => setPendingStatusAction(null)}
        title={
          pendingStatusAction
            ? `${
                pendingStatusAction.targetStatus === 'active'
                  ? 'Activate'
                  : pendingStatusAction.targetStatus === 'inactive'
                  ? 'Deactivate'
                  : 'Archive'
              } ${pendingStatusAction.branch.name}?`
            : 'Confirm status change'
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setPendingStatusAction(null)}
              disabled={statusBusy}
            >
              Cancel
            </Button>
            <Button
              variant={pendingStatusAction?.targetStatus === 'archived' ? 'danger' : 'primary'}
              onClick={() => void handleConfirmStatus()}
              disabled={statusBusy}
            >
              {statusBusy ? 'Updating…' : 'Confirm Change'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
          {pendingStatusAction?.targetStatus === 'archived'
            ? 'Archiving hides this branch from active selectors while strictly preserving its historical profile and audit records.'
            : pendingStatusAction?.targetStatus === 'inactive'
            ? 'Deactivating marks this branch as inactive. Administrators may reactivate it at any time.'
            : 'Activating restores this branch as an active location across all modules and selectors.'}
        </p>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={closeDeleteBranchModal}
        title={deleteTarget ? `Permanently Delete ${deleteTarget.name}?` : 'Delete Branch'}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={closeDeleteBranchModal}
              disabled={deletingBranch}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmDeleteBranch()}
              disabled={
                deletingBranch ||
                !deleteTarget ||
                deleteConfirmName.trim().toLowerCase() !== deleteTarget.name.trim().toLowerCase()
              }
            >
              {deletingBranch ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  Delete Branch Permanently
                </>
              )}
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] p-3.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">This action cannot be undone.</p>
                <p className="text-xs leading-relaxed text-[#7F1D1D] dark:text-[#FECACA]">
                  Deleting <strong>{deleteTarget.name}</strong> ({deleteTarget.code}) permanently removes this branch and all linked SQL &amp; Firestore records. Core default branches (KNUST and Duase) remain locked.
                </p>
              </div>
            </div>

            {loadingDeleteSummary ? (
              <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#9BB0A3] py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Counting linked records…
              </div>
            ) : deleteSummary && !deleteSummary.notInSql ? (
              <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F8FAF8] dark:bg-[#15241B] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3] mb-2">
                  Linked SQL Records to Cascade Delete
                </p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Members</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.members}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Departments</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.departments}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Attendance</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.attendanceRecords}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Financial Records</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.financialRecords}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Follow-Up Logs</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.followUpLogs ?? 0}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Dept Reports</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.departmentReports ?? 0}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">Scheduled Emails</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{deleteSummary.counts.scheduledEmails}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#64748B] dark:text-[#9BB0A3]">QR Batches / Subs</dt>
                    <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                      {deleteSummary.counts.registrationBatches + deleteSummary.counts.qrSubmissions}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-delete-branch-name"
                className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]"
              >
                Type <span className="font-bold text-[#B91C1C] dark:text-[#FCA5A5]">{deleteTarget.name}</span> to confirm:
              </label>
              <input
                id="confirm-delete-branch-name"
                type="text"
                value={deleteConfirmName}
                onChange={(e) => {
                  setDeleteConfirmName(e.target.value);
                  if (deleteError) setDeleteError('');
                }}
                placeholder={deleteTarget.name}
                disabled={deletingBranch}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/25 focus:border-[#B91C1C]"
              />
            </div>

            {deleteError && (
              <p className="text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">{deleteError}</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
