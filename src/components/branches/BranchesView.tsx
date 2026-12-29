import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  Building2,
  Check,
  Download,
  Edit3,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Power,
  Printer,
  RotateCcw,
  Search,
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
import { filterBranches } from '../../lib/branchUtils';
import {
  canChangeBranchStatus,
  canCreateBranch,
  canEditBranch,
  canExportData,
  isHQAdmin,
} from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import type {
  Branch,
  BranchFormValues,
  BranchStatus,
  Church,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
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
  isFilteredByHeader?: boolean;
  onShowAllBranches?: () => void;
  externalCreateTrigger?: number;
}

const STATUS_FILTERS: Array<{ id: 'all' | BranchStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'archived', label: 'Archived' },
];

const statusTextStyle: Record<BranchStatus, string> = {
  active: 'text-[#06602B] font-semibold',
  inactive: 'text-[#8A6100] font-semibold',
  archived: 'text-[#64748B] font-medium',
};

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
  const configured = fields.filter((f) => f.ok).length;
  return {
    fields,
    configured,
    total: fields.length,
    pct: Math.round((configured / fields.length) * 100),
  };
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
  isFilteredByHeader = false,
  onShowAllBranches,
  externalCreateTrigger = 0,
}: BranchesViewProps) {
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

  const handleExportCsv = () => {
    downloadCsv(
      `gracelove-branches-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Branch ID',
        'Branch Name',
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
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18]">
            Branch Directory
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Dynamically manage GraceLove Chapel branches. Historical branches are deactivated or archived—never permanently deleted.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {allowExport && branches.length > 0 && (
            <Button variant="outline" size="md" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          )}
          {allowCreate && initialized && (
            <Button size="md" onClick={handleOpenCreate}>
              <Plus className="h-4 w-4" />
              Add New Branch
            </Button>
          )}
        </div>
      </div>

      {isFilteredByHeader && onShowAllBranches && (
        <div className="bg-[#ECF4EF] border border-[#C6DFCF] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-[#172B18]">
          <span>
            Showing only the branch selected in the header ({branches[0]?.name || 'Filtered scope'}).
          </span>
          <button
            type="button"
            onClick={onShowAllBranches}
            className="text-xs font-semibold text-[#06602B] hover:underline self-start sm:self-auto cursor-pointer whitespace-nowrap"
          >
            Show All Branches
          </button>
        </div>
      )}

      {/* Initialization prompt if org hasn't been initialized yet */}
      {!initialized && hq && (
        <div className="glc-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#172B18]">
              Initialize initial GraceLove Chapel branches
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Create the church organization record along with the two initial active branches: Duase Branch and KNUST Branch.
            </p>
          </div>
          <Button variant="gold" onClick={() => void onInitializeOrg()}>
            Initialize Duase & KNUST
          </Button>
        </div>
      )}

      {/* Toolbar */}
      <div className="glc-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-md">
            <Search
              className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search branch name, code, location, or pastor…"
              aria-label="Search branches"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] focus:bg-white text-sm text-[#172B18] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
            />
          </div>

          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] shrink-0 overflow-x-auto"
            role="tablist"
            aria-label="Filter branches by status"
          >
            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-3 h-8 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#06602B] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172B18]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Table / Grid / Comparison Switcher */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] self-start md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            aria-label="Table view"
            title="Table view"
            aria-pressed={viewMode === 'table'}
            className={`h-8 px-2.5 rounded-md flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'table'
                ? 'bg-white text-[#06602B] shadow-xs'
                : 'text-[#64748B] hover:text-[#172B18]'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Table</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Card grid view"
            title="Card grid view"
            aria-pressed={viewMode === 'grid'}
            className={`h-8 px-2.5 rounded-md flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'grid'
                ? 'bg-white text-[#06602B] shadow-xs'
                : 'text-[#64748B] hover:text-[#172B18]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('compare')}
            aria-label="Branch comparison view"
            title="Comparison view"
            aria-pressed={viewMode === 'compare'}
            className={`h-8 px-2.5 rounded-md flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'compare'
                ? 'bg-white text-[#06602B] shadow-xs'
                : 'text-[#64748B] hover:text-[#172B18]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Compare</span>
          </button>
        </div>
      </div>

      {/* Directory Content */}
      {filtered.length === 0 ? (
        <div className="glc-card p-12 text-center">
          <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] text-[#06602B] flex items-center justify-center">
            <Building2 className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18]">
            {branches.length === 0 ? 'No branches found' : 'No matching branches'}
          </h2>
          <p className="mt-1 text-sm text-[#64748B] max-w-md mx-auto">
            {branches.length === 0
              ? 'Initialize the Duase and KNUST branches or add a new branch to populate the directory.'
              : 'Adjust your search query or status filter to view other branches.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="glc-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-5 py-3.5 whitespace-nowrap">Branch</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Code</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Location</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Pastor</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Readiness</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Status</th>
                  <th className="px-5 py-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {filtered.map((branch) => {
                  const canEdit = canEditBranch(profile, branch);
                  const stats = getConfigStats(branch);
                  return (
                    <tr
                      key={branch.branchId}
                      className="hover:bg-[#F5F7F5]/75 transition-colors"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3 min-w-[180px]">
                          {branch.logoUrl ? (
                            <img
                              src={branch.logoUrl}
                              alt={branch.name}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 rounded-lg object-cover border border-[#E2E8E2] shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-lg bg-[#ECF4EF] text-[#06602B] font-semibold text-xs flex items-center justify-center shrink-0">
                              {branch.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-[#172B18] truncate">
                              {branch.name}
                            </p>
                            <p className="text-xs text-[#64748B] truncate">
                              {branch.isInitialBranch ? 'Initial branch' : 'Added branch'}
                              {branch.openingDate ? ` · Opened ${formatDateOnly(branch.openingDate)}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-[#172B18] tabular-nums whitespace-nowrap">
                        {branch.code}
                      </td>
                      <td className="px-4 py-4 text-[#172B18] whitespace-nowrap">
                        {branch.location || <span className="text-[#64748B]">Not configured</span>}
                      </td>
                      <td className="px-4 py-4 text-[#172B18] whitespace-nowrap">
                        {branch.pastorName || <span className="text-[#64748B]">Unassigned</span>}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 min-w-[104px]">
                          <div className="flex-1 h-1.5 rounded-full bg-[#E2E8E2] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#06602B] transition-all duration-300"
                              style={{ width: `${stats.pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-[#64748B] tabular-nums w-7 text-right">
                            {stats.configured}/{stats.total}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <span className={`text-xs capitalize ${statusTextStyle[branch.status]}`}>
                          {branch.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPrintingBranch(branch)}
                            aria-label={`Print profile for ${branch.name}`}
                            title="Printable profile"
                            className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] transition-colors cursor-pointer"
                          >
                            <Printer className="h-4 w-4" />
                          </button>

                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(branch)}
                              aria-label={`Edit ${branch.name}`}
                              title="Edit branch"
                              className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] transition-colors cursor-pointer"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          )}

                          {allowStatus && branch.status !== 'active' && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingStatusAction({ branch, targetStatus: 'active' })
                              }
                              aria-label={`Activate ${branch.name}`}
                              title="Activate branch"
                              className="h-8 w-8 rounded-md flex items-center justify-center text-[#06602B] hover:bg-[#ECF4EF] transition-colors cursor-pointer"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}

                          {allowStatus && branch.status === 'active' && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingStatusAction({ branch, targetStatus: 'inactive' })
                              }
                              aria-label={`Deactivate ${branch.name}`}
                              title="Deactivate branch"
                              className="h-8 w-8 rounded-md flex items-center justify-center text-[#8A6100] hover:bg-[#FFF8E3] transition-colors cursor-pointer"
                            >
                              <Power className="h-4 w-4" />
                            </button>
                          )}

                          {allowStatus && branch.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingStatusAction({ branch, targetStatus: 'archived' })
                              }
                              aria-label={`Archive ${branch.name}`}
                              title="Archive branch"
                              className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] transition-colors cursor-pointer"
                            >
                              <Archive className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-[#E2E8E2] bg-[#FAFBFA] text-xs text-[#64748B] flex items-center justify-between">
            <span className="tabular-nums">
              Showing {filtered.length} of {branches.length} branches
            </span>
            <span>Historical records safeguard active (no permanent delete)</span>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((branch) => {
            const canEdit = canEditBranch(profile, branch);
            const stats = getConfigStats(branch);
            return (
              <article
                key={branch.branchId}
                className="glc-card-interactive p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {branch.logoUrl ? (
                        <img
                          src={branch.logoUrl}
                          alt={branch.name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-xl object-cover border border-[#E2E8E2] shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-xl bg-[#ECF4EF] text-[#06602B] font-bold text-xs flex items-center justify-center shrink-0">
                          {branch.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-[#172B18] truncate">
                          {branch.name}
                        </h2>
                        <p className="text-xs text-[#64748B] tabular-nums">
                          {branch.code} · {branch.isInitialBranch ? 'Initial' : 'Added'}
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs capitalize shrink-0 ${statusTextStyle[branch.status]}`}>
                      {branch.status}
                    </span>
                  </div>

                  {/* Profile Readiness Progress */}
                  <div className="mt-4 pt-3 border-t border-[#E2E8E2]">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-[#64748B]">Configuration readiness</span>
                      <span className="font-semibold text-[#172B18] tabular-nums">
                        {stats.configured}/{stats.total} fields ({stats.pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#E2E8E2] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#06602B] transition-all duration-300"
                        style={{ width: `${stats.pct}%` }}
                      />
                    </div>
                  </div>

                  <dl className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#64748B]">Location</dt>
                      <dd className="text-[#172B18] font-medium truncate">
                        {branch.location || 'Not configured'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#64748B]">Pastor</dt>
                      <dd className="text-[#172B18] font-medium truncate">
                        {branch.pastorName || 'Unassigned'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#64748B]">Administrator</dt>
                      <dd className="text-[#172B18] font-medium truncate">
                        {branch.adminName || 'Unassigned'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#64748B]">Contact</dt>
                      <dd className="text-[#172B18] font-medium truncate">
                        {branch.contactNumber || branch.email || 'Not configured'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8E2]">
                  <div className="flex items-center gap-2">
                    {canEdit && (
                      <Button variant="outline" size="sm" onClick={() => handleOpenEdit(branch)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPrintingBranch(branch)}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Branch Comparison View */
        <div className="space-y-5">
          <div className="glc-card p-6">
            <div className="mb-5">
              <h2 className="text-base font-semibold text-[#172B18]">
                Branch Configuration Comparison
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Side-by-side comparison of completed vs. pending setup fields derived directly from Cloud Firestore records.
              </p>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart
                  data={comparisonData}
                  margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E2" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#172B18', fontSize: 12, fontFamily: 'Inter' }}
                    axisLine={{ stroke: '#E2E8E2' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, 7]}
                    tick={{ fill: '#64748B', fontSize: 12, fontFamily: 'Inter' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F5F7F5' }}
                    contentStyle={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: '12px',
                      borderRadius: '10px',
                      border: '1px solid #E2E8E2',
                      color: '#172B18',
                    }}
                  />
                  <Bar dataKey="configured" name="Configured" fill="#06602B" radius={[4, 4, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="pending" name="Pending setup" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glc-card overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8E2]">
              <h2 className="text-base font-semibold text-[#172B18]">
                Setup Field Matrix
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Verify which branches have completed each operational profile field.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                    <th className="px-6 py-3">Branch</th>
                    <th className="px-3 py-3 text-center">Location</th>
                    <th className="px-3 py-3 text-center">Address</th>
                    <th className="px-3 py-3 text-center">Phone</th>
                    <th className="px-3 py-3 text-center">Email</th>
                    <th className="px-3 py-3 text-center">Pastor</th>
                    <th className="px-3 py-3 text-center">Admin</th>
                    <th className="px-3 py-3 text-center">Opened</th>
                    <th className="px-6 py-3 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2]">
                  {filtered.map((branch) => {
                    const stats = getConfigStats(branch);
                    return (
                      <tr key={branch.branchId} className="hover:bg-[#F5F7F5]/65">
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <p className="font-semibold text-[#172B18]">{branch.name}</p>
                          <p className="text-xs text-[#64748B] tabular-nums">{branch.code}</p>
                        </td>
                        {stats.fields.map((f) => (
                          <td key={f.key} className="px-3 py-3.5 text-center">
                            {f.ok ? (
                              <span
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#ECF4EF] text-[#06602B]"
                                aria-label={`${f.label} configured`}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            ) : (
                              <span
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F5F7F5] text-[#94A3B8]"
                                aria-label={`${f.label} pending`}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-6 py-3.5 text-right font-semibold text-[#172B18] tabular-nums whitespace-nowrap">
                          {stats.pct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      <BranchFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        existingBranches={allBranchesForValidation}
        editingBranch={editingBranch}
        isHqAdmin={hq}
        onSubmit={handleFormSubmit}
      />

      {/* Printable Branch Profile Modal */}
      <BranchPrintModal
        branch={printingBranch}
        church={church}
        onClose={() => setPrintingBranch(null)}
      />

      {/* Status Confirmation Modal */}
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
        <p className="text-sm text-[#64748B] leading-relaxed">
          {pendingStatusAction?.targetStatus === 'archived'
            ? 'Archiving hides this branch from the active branch selector while strictly preserving its historical profile and audit records.'
            : pendingStatusAction?.targetStatus === 'inactive'
            ? 'Deactivating marks this branch as inactive. Administrators may reactivate it at any time.'
            : 'Activating restores this branch as an active location across all modules and selectors.'}
        </p>
      </Modal>
    </div>
  );
}
