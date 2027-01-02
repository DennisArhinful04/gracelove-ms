import { useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  Coins,
  Download,
  HandCoins,
  Plus,
  Printer,
  Shield,
  TrendingDown,
  TrendingUp,
  Wallet,
  XCircle,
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
import { toast } from 'sonner';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { ALL_BRANCHES_ID, CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import {
  computeBudgetVariance,
  computeFinanceSummary,
  computePledgeSummary,
  EXPENDITURE_CATEGORIES,
  formatGHS,
  INCOME_CATEGORIES,
  PAYMENT_METHOD_LABELS,
  TRANSACTION_CATEGORY_LABELS,
} from '../../lib/phase34Utils';
import {
  parsePositiveAmount,
  validateBudgetForm,
  validatePledgeForm,
  validateTransactionForm,
} from '../../lib/phase34Validation';
import {
  canApproveFinanceEntry,
  canCreateFinanceEntry,
  canExportData,
  canViewFinance,
  canVoidFinanceEntry,
} from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import {
  createPledge,
  createTransaction,
  recordPledgePayment,
  reviewTransaction,
  saveBudget,
  voidTransaction,
} from '../../services/phase4Service';
import type {
  Branch,
  Budget,
  BudgetFormValues,
  Church,
  FinanceTransaction,
  ModuleId,
  PaymentMethod,
  Pledge,
  PledgeFormValues,
  TransactionCategory,
  TransactionFormValues,
  TransactionType,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';

type FinanceMode = Extract<
  ModuleId,
  | 'finance'
  | 'finance-income'
  | 'finance-expenditure'
  | 'finance-tithes'
  | 'finance-pledges'
  | 'finance-reports'
>;

const FINANCE_TABS: Array<{ id: FinanceMode; label: string }> = [
  { id: 'finance', label: 'Overview' },
  { id: 'finance-income', label: 'Income' },
  { id: 'finance-expenditure', label: 'Expenditure' },
  { id: 'finance-tithes', label: 'Tithes & Offerings' },
  { id: 'finance-pledges', label: 'Pledges' },
  { id: 'finance-reports', label: 'Reports & Budgets' },
];

interface FinanceWorkspaceViewProps {
  mode: FinanceMode;
  onSelectMode?: (mode: FinanceMode) => void;
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  transactions: FinanceTransaction[];
  pledges: Pledge[];
  budgets: Budget[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:ring-[#5EE094]/25 dark:focus:border-[#5EE094]';

export function FinanceWorkspaceView({
  mode,
  onSelectMode,
  church,
  profile,
  branches,
  selectedBranchId,
  transactions,
  pledges,
  budgets,
  loading,
  onRefresh,
}: FinanceWorkspaceViewProps) {
  const { isDark } = useInteractionPreferences();
  const allowed = canViewFinance(profile);
  const canCreate = canCreateFinanceEntry(profile);
  const canVoid = canVoidFinanceEntry(profile);
  const allowExport = canExportData(profile);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [titheOfferingFilter, setTitheOfferingFilter] = useState<'separated' | 'tithe' | 'offering'>('separated');
  const [txnModalOpen, setTxnModalOpen] = useState(false);
  const [pledgeModalOpen, setPledgeModalOpen] = useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Pledge | null>(null);
  const [voidTarget, setVoidTarget] = useState<FinanceTransaction | null>(null);
  const [receiptTxn, setReceiptTxn] = useState<FinanceTransaction | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('mobile_money');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  const [txnValues, setTxnValues] = useState<TransactionFormValues>({
    branchId: defaultBranchId,
    type: mode === 'finance-expenditure' ? 'expenditure' : 'income',
    category: mode === 'finance-expenditure' ? 'utilities' : mode === 'finance-tithes' ? 'tithe' : 'offering',
    amountGHS: '',
    paymentMethod: 'cash',
    transactionDate: new Date().toISOString().slice(0, 10),
    donorOrPayee: '',
    reference: '',
    description: '',
  });

  const [pledgeValues, setPledgeValues] = useState<PledgeFormValues>({
    branchId: defaultBranchId,
    donorName: '',
    campaign: '',
    pledgedAmountGHS: '',
    dueDate: '',
    notes: '',
  });

  const [budgetValues, setBudgetValues] = useState<BudgetFormValues>({
    branchId: defaultBranchId,
    fiscalYear: String(new Date().getFullYear()),
    category: 'utilities',
    allocatedAmountGHS: '',
    notes: '',
  });

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const scopedTransactions = useMemo(
    () =>
      transactions.filter((t) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : t.branchId === selectedBranchId
      ),
    [transactions, selectedBranchId]
  );

  const scopedPledges = useMemo(
    () =>
      pledges.filter((p) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : p.branchId === selectedBranchId
      ),
    [pledges, selectedBranchId]
  );

  const scopedBudgets = useMemo(
    () =>
      budgets.filter((b) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : b.branchId === selectedBranchId
      ),
    [budgets, selectedBranchId]
  );

  const titheTransactions = useMemo(
    () => scopedTransactions.filter((t) => t.type === 'income' && t.category === 'tithe'),
    [scopedTransactions]
  );

  const offeringTransactions = useMemo(
    () => scopedTransactions.filter((t) => t.type === 'income' && t.category === 'offering'),
    [scopedTransactions]
  );

  const visibleTransactions = useMemo(() => {
    if (mode === 'finance-income') return scopedTransactions.filter((t) => t.type === 'income');
    if (mode === 'finance-expenditure') return scopedTransactions.filter((t) => t.type === 'expenditure');
    if (mode === 'finance-tithes') {
      if (titheOfferingFilter === 'tithe') return titheTransactions;
      if (titheOfferingFilter === 'offering') return offeringTransactions;
      return scopedTransactions.filter((t) => t.category === 'tithe' || t.category === 'offering');
    }
    return scopedTransactions;
  }, [scopedTransactions, mode, titheOfferingFilter, titheTransactions, offeringTransactions]);

  const summary = computeFinanceSummary(scopedTransactions);
  const pledgeSummary = computePledgeSummary(scopedPledges);
  const budgetVariance = computeBudgetVariance(scopedBudgets, scopedTransactions);

  const chartData = useMemo(() => {
    const map = new Map<string, { name: string; income: number; expenditure: number }>();
    for (const t of scopedTransactions) {
      if (t.status !== 'approved') continue;
      const key = t.transactionDate.slice(0, 7);
      const existing = map.get(key) || { name: key, income: 0, expenditure: 0 };
      if (t.type === 'income') existing.income += t.amountGHS;
      else existing.expenditure += t.amountGHS;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [scopedTransactions]);

  if (!allowed) {
    return (
      <div className="glc-card p-10 text-center max-w-2xl">
        <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
          <Shield className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-bold text-[#172B18] dark:text-[#EFF6F1]">Restricted Financial Module</h1>
        <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9BB0A3]">
          Ghana Cedi (GH₵) financial ledgers are strictly limited to authorized Treasurers,
          Branch Pastors, Branch Administrators, and Headquarters leadership.
        </p>
      </div>
    );
  }

  const openNewTransaction = (type?: TransactionType, category?: TransactionCategory) => {
    const resolvedType: TransactionType =
      type || (mode === 'finance-expenditure' ? 'expenditure' : 'income');
    const resolvedCategory: TransactionCategory =
      category ||
      (resolvedType === 'expenditure'
        ? 'utilities'
        : mode === 'finance-tithes'
        ? 'tithe'
        : 'offering');
    setTxnValues({
      branchId: defaultBranchId,
      type: resolvedType,
      category: resolvedCategory,
      amountGHS: '',
      paymentMethod: 'cash',
      transactionDate: new Date().toISOString().slice(0, 10),
      donorOrPayee: '',
      reference: '',
      description: '',
    });
    setTxnModalOpen(true);
  };

  const handleSaveTxn = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateTransactionForm(txnValues);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check transaction fields.');
      return;
    }
    setSaving(true);
    try {
      const created = await createTransaction(profile, txnValues);
      toast.success(`Recorded ${created.receiptNo} (${formatGHS(created.amountGHS)}) — pending approval.`);
      setTxnModalOpen(false);
      await onRefresh();
    } catch {
      toast.error('Could not record transaction. Verify branch permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (txn: FinanceTransaction, decision: 'approved' | 'rejected') => {
    setSaving(true);
    try {
      await reviewTransaction(profile, txn, decision, '');
      toast.success(`${txn.receiptNo} marked as ${decision}.`);
      await onRefresh();
    } catch {
      toast.error('Approval action denied. Non-HQ users cannot approve their own entries.');
    } finally {
      setSaving(false);
    }
  };

  const handleVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    setSaving(true);
    try {
      await voidTransaction(profile, voidTarget, voidReason);
      toast.success(`Voided ${voidTarget.receiptNo}.`);
      setVoidTarget(null);
      setVoidReason('');
      await onRefresh();
    } catch {
      toast.error('Only headquarters administrators can void approved entries.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePledge = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validatePledgeForm(pledgeValues);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check pledge fields.');
      return;
    }
    setSaving(true);
    try {
      await createPledge(profile, pledgeValues);
      toast.success(`Recorded pledge for ${pledgeValues.donorName}.`);
      setPledgeModalOpen(false);
      await onRefresh();
    } catch {
      toast.error('Failed to save pledge.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!paymentTarget) return;
    const amt = parsePositiveAmount(payAmount);
    if (!amt) {
      toast.error('Enter a valid positive amount in GH₵.');
      return;
    }
    setSaving(true);
    try {
      await recordPledgePayment(profile, paymentTarget, amt, payMethod, payRef);
      toast.success(`Recorded ${formatGHS(amt)} pledge payment (pending ledger approval).`);
      setPaymentTarget(null);
      setPayAmount('');
      setPayRef('');
      await onRefresh();
    } catch {
      toast.error('Failed to record pledge payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateBudgetForm(budgetValues);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check budget fields.');
      return;
    }
    setSaving(true);
    try {
      const existing = budgets.find(
        (b) =>
          b.branchId === budgetValues.branchId &&
          b.fiscalYear === Number(budgetValues.fiscalYear) &&
          b.category === budgetValues.category
      );
      await saveBudget(profile, budgetValues, existing);
      toast.success('Saved branch budget allocation.');
      setBudgetModalOpen(false);
      await onRefresh();
    } catch {
      toast.error('Failed to save budget allocation.');
    } finally {
      setSaving(false);
    }
  };

  const exportTransactionsCsv = (rows: FinanceTransaction[], filenamePrefix = 'gracelove-finance') => {
    downloadCsv(
      `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Receipt No', 'Date', 'Branch', 'Type', 'Category', 'Amount (GH₵)', 'Method', 'Donor/Payee', 'Status', 'Description'],
      rows.map((t) => [
        t.receiptNo,
        t.transactionDate,
        branchName(t.branchId),
        t.type,
        TRANSACTION_CATEGORY_LABELS[t.category],
        t.amountGHS.toFixed(2),
        PAYMENT_METHOD_LABELS[t.paymentMethod],
        t.donorOrPayee || '',
        t.status,
        t.description,
      ])
    );
  };

  const handleExportCsv = () => {
    exportTransactionsCsv(visibleTransactions, `gracelove-${mode}`);
  };

  const titles: Record<typeof mode, { title: string; desc: string }> = {
    finance: {
      title: 'Financial Overview (GH₵)',
      desc: 'Audited Ghana Cedi ledger with approval workflow and immutable approved entries.',
    },
    'finance-income': {
      title: 'Income Ledger (GH₵)',
      desc: 'Tithes, offerings, thanksgiving seeds, donations, and project contributions.',
    },
    'finance-expenditure': {
      title: 'Expenditure & Approvals',
      desc: 'Track branch expenses, vouchers, and approval statuses in Ghana Cedi.',
    },
    'finance-tithes': {
      title: 'Tithes & Offerings',
      desc: 'Service-linked tithes and offerings ledger with printable GH₵ receipts.',
    },
    'finance-pledges': {
      title: 'Pledges & Commitments',
      desc: 'Manage pledges, partial installments, and outstanding balances across branches.',
    },
    'finance-reports': {
      title: 'Financial Reports & Budgets',
      desc: 'Budget-versus-actual variance, consolidated GH₵ statements, and printable exports.',
    },
  };

  const activeHeader = titles[mode];
  const categoryOptions =
    txnValues.type === 'income' ? INCOME_CATEGORIES : EXPENDITURE_CATEGORIES;

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Giving' },
        ]}
        title={activeHeader.title}
        description={activeHeader.desc}
        actions={
          <>
            {allowExport && mode !== 'finance-pledges' && visibleTransactions.length > 0 && (
              <Button variant="outline" onClick={handleExportCsv}>
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
            )}
            {mode === 'finance-reports' && (
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Statement
              </Button>
            )}
            {canCreate && branches.length > 0 && mode === 'finance-pledges' && (
              <Button onClick={() => { setPledgeValues((p) => ({ ...p, branchId: defaultBranchId })); setPledgeModalOpen(true); }}>
                <Plus className="h-4 w-4" />
                New Pledge
              </Button>
            )}
            {canCreate && branches.length > 0 && mode === 'finance-reports' && (
              <Button onClick={() => { setBudgetValues((p) => ({ ...p, branchId: defaultBranchId })); setBudgetModalOpen(true); }}>
                <Plus className="h-4 w-4" />
                Set Budget
              </Button>
            )}
            {canCreate && branches.length > 0 && mode === 'finance-tithes' && (
              <>
                <Button variant="outline" onClick={() => openNewTransaction('income', 'offering')}>
                  <Plus className="h-4 w-4" />
                  Record Offering
                </Button>
                <Button onClick={() => openNewTransaction('income', 'tithe')}>
                  <Plus className="h-4 w-4" />
                  Record Tithe
                </Button>
              </>
            )}
            {canCreate && branches.length > 0 && mode !== 'finance-pledges' && mode !== 'finance-reports' && mode !== 'finance-tithes' && (
              <Button onClick={() => openNewTransaction()}>
                <Plus className="h-4 w-4" />
                {mode === 'finance-expenditure' ? 'Record Expense' : 'Record Transaction'}
              </Button>
            )}
          </>
        }
      />

      {/* Giving Section Tab Bar */}
      {onSelectMode && (
        <div className="glc-card p-1.5 sm:p-2 inline-flex flex-wrap gap-1.5 w-full sm:w-fit max-w-full rounded-2xl sm:rounded-full no-print">
          {FINANCE_TABS.map((tab) => {
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectMode(tab.id)}
                className={`h-9 px-4 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#06602B] text-white shadow-sm'
                    : 'text-[#475569] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* KPI Cards */}
      {mode === 'finance-tithes' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-[#06602B] text-white p-5 flex flex-col justify-between gap-3" style={{ boxShadow: 'var(--glc-shadow-card)' }}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-white/85">Approved Tithes</p>
              <Coins className="h-4 w-4 text-[#FEBF29]" />
            </div>
            <div>
              <p className="text-2xl font-bold tabular-nums">{formatGHS(summary.approvedTithes)}</p>
              <p className="text-xs text-white/75 mt-0.5 tabular-nums">
                {summary.titheCount} {summary.titheCount === 1 ? 'entry' : 'entries'}
                {summary.pendingTithes > 0 ? ` · ${formatGHS(summary.pendingTithes)} pending` : ''}
              </p>
            </div>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Approved Offerings</p>
              <HandCoins className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{formatGHS(summary.approvedOfferings)}</p>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                {summary.offeringCount} {summary.offeringCount === 1 ? 'entry' : 'entries'}
                {summary.pendingOfferings > 0 ? ` · ${formatGHS(summary.pendingOfferings)} pending` : ''}
              </p>
            </div>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Pending Verification</p>
              <TrendingUp className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29]" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#8A6100] dark:text-[#FEBF29] tabular-nums">
                {formatGHS(summary.pendingTithes + summary.pendingOfferings)}
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                Tithes {formatGHS(summary.pendingTithes)} · Offerings {formatGHS(summary.pendingOfferings)}
              </p>
            </div>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Combined Tithes & Offerings</p>
              <Wallet className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <p className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{formatGHS(summary.tithesAndOfferings)}</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-[#06602B] text-white p-5 flex flex-col justify-between gap-3" style={{ boxShadow: 'var(--glc-shadow-card)' }}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-white/80">Approved Net Balance</p>
              <Wallet className="h-4 w-4 text-[#FEBF29]" />
            </div>
            <p className="text-2xl font-bold tabular-nums">{formatGHS(summary.netBalance)}</p>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Approved Income</p>
              <TrendingUp className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <p className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{formatGHS(summary.approvedIncome)}</p>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Approved Expenditure</p>
              <TrendingDown className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29]" />
            </div>
            <p className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{formatGHS(summary.approvedExpenditure)}</p>
          </div>

          <div className="glc-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
                {mode === 'finance-pledges' ? 'Outstanding Pledges' : 'Tithes & Offerings'}
              </p>
              <Coins className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                {formatGHS(mode === 'finance-pledges' ? pledgeSummary.outstanding : summary.tithesAndOfferings)}
              </p>
              {mode !== 'finance-pledges' && (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                  Tithes {formatGHS(summary.approvedTithes)} · Offerings {formatGHS(summary.approvedOfferings)}
                </p>
              )}
              {summary.pendingCount > 0 && mode !== 'finance-pledges' && (
                <p className="text-xs text-[#8A6100] dark:text-[#FEBF29] mt-0.5 tabular-nums">
                  {summary.pendingCount} pending approval
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Overview Chart */}
      {(mode === 'finance' || mode === 'finance-reports') && chartData.length > 0 && (
        <div className="glc-card p-6 print-surface">
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-4">
            Monthly Approved Income vs. Expenditure (GH₵)
          </h2>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: isDark ? '#EFF6F1' : '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                  axisLine={{ stroke: isDark ? '#20372A' : '#E2E8E2' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => formatGHS(Number(value))}
                  contentStyle={{
                    fontFamily: '"Plus Jakarta Sans"',
                    fontSize: 12,
                    borderRadius: 10,
                    border: isDark ? '1px solid #264232' : '1px solid #E2E8E2',
                    backgroundColor: isDark ? '#101C15' : '#FFFFFF',
                    color: isDark ? '#EFF6F1' : '#172B18',
                  }}
                />
                <Bar dataKey="income" name="Income (GH₵)" fill={isDark ? '#22C55E' : '#06602B'} radius={[4, 4, 0, 0]} maxBarSize={42} />
                <Bar dataKey="expenditure" name="Expenditure (GH₵)" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Pledges Mode */}
      {mode === 'finance-pledges' && (
        <div className="glc-card overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />)}
            </div>
          ) : scopedPledges.length === 0 ? (
            <div className="p-12 text-center">
              <HandCoins className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No pledges recorded yet</h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">Track building projects, harvest pledges, and installment balances in GH₵.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-5 py-3.5">Donor</th>
                    <th className="px-4 py-3.5">Campaign</th>
                    <th className="px-4 py-3.5">Branch</th>
                    <th className="px-4 py-3.5">Progress</th>
                    <th className="px-4 py-3.5 text-right">Pledged</th>
                    <th className="px-4 py-3.5 text-right">Paid</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {scopedPledges.map((p) => {
                    const pct = p.pledgedAmountGHS > 0 ? Math.min(100, Math.round((p.paidAmountGHS / p.pledgedAmountGHS) * 100)) : 0;
                    return (
                      <tr key={p.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                        <td className="px-5 py-3.5 font-semibold text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">{p.donorName}</td>
                        <td className="px-4 py-3.5 text-[#172B18] dark:text-[#EFF6F1]">{p.campaign}</td>
                        <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">{branchName(p.branchId)}</td>
                        <td className="px-4 py-3.5 min-w-[110px]">
                          <div className="h-1.5 rounded-full bg-[#E2E8E2] dark:bg-[#20372A] overflow-hidden">
                            <div className="h-full bg-[#06602B] dark:bg-[#22C55E]" style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">{formatGHS(p.pledgedAmountGHS)}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#06602B] dark:text-[#5EE094] font-semibold whitespace-nowrap">{formatGHS(p.paidAmountGHS)}</td>
                        <td className="px-4 py-3.5 text-xs font-semibold capitalize text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">{p.status.replace('_', ' ')}</td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {canCreate && p.status !== 'fulfilled' && p.status !== 'cancelled' && (
                            <Button size="sm" variant="outline" onClick={() => setPaymentTarget(p)}>
                              Record Payment
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Budgets & Reports Mode */}
      {mode === 'finance-reports' && (
        <div className="glc-card overflow-hidden print-surface">
          <div className="px-6 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">Budget vs. Actual Expenditure (GH₵)</h2>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">Approved expenses compared against allocated branch budgets</p>
            </div>
          </div>
          {budgetVariance.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B] dark:text-[#9BB0A3]">
              No budget allocations configured yet. Use “Set Budget” to start tracking variances.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-6 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Allocated</th>
                    <th className="px-4 py-3 text-right">Actual Spent</th>
                    <th className="px-4 py-3 text-right">Remaining</th>
                    <th className="px-6 py-3 text-right">Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {budgetVariance.map((row) => (
                    <tr key={row.category} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                      <td className="px-6 py-3.5 font-semibold text-[#172B18] dark:text-[#EFF6F1]">{row.label}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1]">{formatGHS(row.allocated)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1]">{formatGHS(row.actual)}</td>
                      <td className={`px-4 py-3.5 text-right tabular-nums font-medium ${row.remaining < 0 ? 'text-[#B91C1C] dark:text-[#FCA5A5]' : 'text-[#06602B] dark:text-[#5EE094]'}`}>
                        {formatGHS(row.remaining)}
                      </td>
                      <td className="px-6 py-3.5 text-right tabular-nums font-semibold text-[#172B18] dark:text-[#EFF6F1]">{row.pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Separated Tithes & Offerings View */}
      {mode === 'finance-tithes' && (
        <div className="space-y-5">
          {/* Sub-filter switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] p-1 gap-1 shadow-xs">
              {[
                { id: 'separated' as const, label: 'All (Separated)' },
                { id: 'tithe' as const, label: `Tithes (${titheTransactions.length})` },
                { id: 'offering' as const, label: `Offerings (${offeringTransactions.length})` },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTitheOfferingFilter(opt.id)}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    titheOfferingFilter === opt.id
                      ? 'bg-[#06602B] text-white'
                      : 'text-[#475569] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
              Tithes and offerings are tracked in separate ledgers with independent totals and receipts.
            </p>
          </div>

          {(() => {
            const renderLedgerCard = (
              sectionTitle: string,
              sectionSubtitle: string,
              rows: FinanceTransaction[],
              approvedTotal: number,
              emptyTitle: string,
              category: 'tithe' | 'offering'
            ) => (
              <div className="glc-card overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">{sectionTitle}</h2>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] tabular-nums">
                        {formatGHS(approvedTotal)}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">{sectionSubtitle}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {allowExport && rows.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => exportTransactionsCsv(rows, `gracelove-${category}s`)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export {category === 'tithe' ? 'Tithes' : 'Offerings'}
                      </Button>
                    )}
                    {canCreate && branches.length > 0 && (
                      <Button
                        size="sm"
                        onClick={() => openNewTransaction('income', category)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Record {category === 'tithe' ? 'Tithe' : 'Offering'}
                      </Button>
                    )}
                  </div>
                </div>

                {loading ? (
                  <div className="p-6 space-y-3">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
                    ))}
                  </div>
                ) : rows.length === 0 ? (
                  <div className="p-10 text-center">
                    <Coins className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2 opacity-80" />
                    <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">{emptyTitle}</h3>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                      Entries begin as pending until reviewed by an authorized approver.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                          <th className="px-5 py-3">Receipt / Date</th>
                          <th className="px-4 py-3">Member / Source</th>
                          <th className="px-4 py-3">Branch</th>
                          <th className="px-4 py-3 text-right">Amount</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                        {rows.map((t) => {
                          const allowApprove = canApproveFinanceEntry(profile, t.createdBy);
                          return (
                            <tr key={t.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                              <td className="px-5 py-3.5 whitespace-nowrap">
                                <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{t.receiptNo}</p>
                                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{formatDateOnly(t.transactionDate)}</p>
                              </td>
                              <td className="px-4 py-3.5">
                                <p className="text-[#172B18] dark:text-[#EFF6F1] font-medium max-w-xs truncate">
                                  {t.donorOrPayee || t.description}
                                </p>
                                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate max-w-xs">
                                  {PAYMENT_METHOD_LABELS[t.paymentMethod]}
                                  {t.donorOrPayee && t.description ? ` · ${t.description}` : ''}
                                </p>
                              </td>
                              <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">{branchName(t.branchId)}</td>
                              <td className="px-4 py-3.5 text-right font-semibold tabular-nums whitespace-nowrap text-[#06602B] dark:text-[#5EE094]">
                                + {formatGHS(t.amountGHS)}
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <span
                                  className={`text-xs font-semibold capitalize ${
                                    t.status === 'approved'
                                      ? 'text-[#06602B] dark:text-[#5EE094]'
                                      : t.status === 'pending'
                                      ? 'text-[#8A6100] dark:text-[#FEBF29]'
                                      : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                                  }`}
                                >
                                  {t.status}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTxn(t)}
                                    title="Print official receipt"
                                    className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] hover:text-[#06602B] dark:hover:text-[#5EE094] cursor-pointer"
                                  >
                                    <Printer className="h-4 w-4" />
                                  </button>
                                  {t.status === 'pending' && allowApprove && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void handleReview(t, 'approved')}
                                        title="Approve transaction"
                                        className="h-8 w-8 rounded-md flex items-center justify-center text-[#06602B] dark:text-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] cursor-pointer"
                                      >
                                        <CheckCircle2 className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void handleReview(t, 'rejected')}
                                        title="Reject transaction"
                                        className="h-8 w-8 rounded-md flex items-center justify-center text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] cursor-pointer"
                                      >
                                        <XCircle className="h-4 w-4" />
                                      </button>
                                    </>
                                  )}
                                  {t.status === 'approved' && canVoid && (
                                    <button
                                      type="button"
                                      onClick={() => setVoidTarget(t)}
                                      title="Void entry (HQ only)"
                                      className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer"
                                    >
                                      <Ban className="h-4 w-4" />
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
                )}
              </div>
            );

            return (
              <div className="space-y-5">
                {(titheOfferingFilter === 'separated' || titheOfferingFilter === 'tithe') &&
                  renderLedgerCard(
                    'Tithes Ledger',
                    'Individual member & covenant tithe entries with GH₵ receipts',
                    titheTransactions,
                    summary.approvedTithes,
                    'No tithes recorded yet',
                    'tithe'
                  )}

                {(titheOfferingFilter === 'separated' || titheOfferingFilter === 'offering') &&
                  renderLedgerCard(
                    'Offerings Ledger',
                    'Sunday service, midweek, and special service offerings',
                    offeringTransactions,
                    summary.approvedOfferings,
                    'No offerings recorded yet',
                    'offering'
                  )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Transactions Ledger Table (Overview, Income, Expenditure, Reports) */}
      {mode !== 'finance-pledges' && mode !== 'finance-tithes' && (
        <div className="glc-card overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />)}
            </div>
          ) : visibleTransactions.length === 0 ? (
            <div className="p-12 text-center">
              <Wallet className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No transactions recorded yet</h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
                Entries begin as pending until reviewed by an authorized approver. Approved records become immutable.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                    <th className="px-5 py-3.5">Receipt / Date</th>
                    <th className="px-4 py-3.5">Description</th>
                    <th className="px-4 py-3.5">Branch</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5 text-right">Amount</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {visibleTransactions.map((t) => {
                    const allowApprove = canApproveFinanceEntry(profile, t.createdBy);
                    return (
                      <tr key={t.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{t.receiptNo}</p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{formatDateOnly(t.transactionDate)}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-[#172B18] dark:text-[#EFF6F1] font-medium max-w-xs truncate">{t.description}</p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                            {PAYMENT_METHOD_LABELS[t.paymentMethod]}
                            {t.donorOrPayee ? ` · ${t.donorOrPayee}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">{branchName(t.branchId)}</td>
                        <td className="px-4 py-3.5 text-xs text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                          {TRANSACTION_CATEGORY_LABELS[t.category]}
                        </td>
                        <td
                          className={`px-4 py-3.5 text-right font-semibold tabular-nums whitespace-nowrap ${
                            t.type === 'income' ? 'text-[#06602B] dark:text-[#5EE094]' : 'text-[#8A6100] dark:text-[#FEBF29]'
                          }`}
                        >
                          {t.type === 'income' ? '+' : '−'} {formatGHS(t.amountGHS)}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold capitalize ${
                              t.status === 'approved'
                                ? 'text-[#06602B] dark:text-[#5EE094]'
                                : t.status === 'pending'
                                ? 'text-[#8A6100] dark:text-[#FEBF29]'
                                : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setReceiptTxn(t)}
                              title="Print official receipt"
                              className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] hover:text-[#06602B] dark:hover:text-[#5EE094] cursor-pointer"
                            >
                              <Printer className="h-4 w-4" />
                            </button>
                            {t.status === 'pending' && allowApprove && (
                              <>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleReview(t, 'approved')}
                                  title="Approve transaction"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-[#06602B] dark:text-[#5EE094] hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] cursor-pointer"
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleReview(t, 'rejected')}
                                  title="Reject transaction"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] cursor-pointer"
                                >
                                  <XCircle className="h-4 w-4" />
                                </button>
                              </>
                            )}
                            {t.status === 'approved' && canVoid && (
                              <button
                                type="button"
                                onClick={() => setVoidTarget(t)}
                                title="Void entry (HQ only)"
                                className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer"
                              >
                                <Ban className="h-4 w-4" />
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
          )}
        </div>
      )}

      {/* New Transaction Modal */}
      <Modal
        open={txnModalOpen}
        onClose={() => setTxnModalOpen(false)}
        title="Record Financial Transaction (GH₵)"
        description="Entries start as pending and become immutable once approved."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setTxnModalOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-txn-form" disabled={saving}>
              {saving ? 'Saving…' : 'Submit for Approval'}
            </Button>
          </>
        }
      >
        <form id="glc-txn-form" onSubmit={(e) => void handleSaveTxn(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
              <select value={txnValues.branchId} onChange={(e) => setTxnValues((p) => ({ ...p, branchId: e.target.value }))} className={inputClass}>
                {branches.map((b) => <option key={b.branchId} value={b.branchId}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Type *</label>
              <select
                value={txnValues.type}
                onChange={(e) => {
                  const nextType = e.target.value as TransactionType;
                  setTxnValues((p) => ({
                    ...p,
                    type: nextType,
                    category: nextType === 'income' ? 'offering' : 'utilities',
                  }));
                }}
                className={inputClass}
              >
                <option value="income">Income</option>
                <option value="expenditure">Expenditure</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Category</label>
              <select
                value={txnValues.category}
                onChange={(e) => setTxnValues((p) => ({ ...p, category: e.target.value as TransactionCategory }))}
                className={inputClass}
              >
                {categoryOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Amount (GH₵) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={txnValues.amountGHS}
                onChange={(e) => setTxnValues((p) => ({ ...p, amountGHS: e.target.value }))}
                placeholder="0.00"
                className={`${inputClass} tabular-nums`}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Payment Method</label>
              <select
                value={txnValues.paymentMethod}
                onChange={(e) => setTxnValues((p) => ({ ...p, paymentMethod: e.target.value as PaymentMethod }))}
                className={inputClass}
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Date *</label>
              <input
                type="date"
                value={txnValues.transactionDate}
                onChange={(e) => setTxnValues((p) => ({ ...p, transactionDate: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                {txnValues.type === 'income' ? 'Donor / Source' : 'Payee'}
              </label>
              <input
                type="text"
                value={txnValues.donorOrPayee}
                onChange={(e) => setTxnValues((p) => ({ ...p, donorOrPayee: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Reference No.</label>
              <input
                type="text"
                value={txnValues.reference}
                onChange={(e) => setTxnValues((p) => ({ ...p, reference: e.target.value }))}
                placeholder="MoMo / bank ref"
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Description *</label>
            <textarea
              rows={2}
              value={txnValues.description}
              onChange={(e) => setTxnValues((p) => ({ ...p, description: e.target.value }))}
              placeholder="Concise summary of this transaction…"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:ring-[#5EE094]/25 dark:focus:border-[#5EE094]"
            />
          </div>
        </form>
      </Modal>

      {/* New Pledge Modal */}
      <Modal
        open={pledgeModalOpen}
        onClose={() => setPledgeModalOpen(false)}
        title="Record Pledge Commitment (GH₵)"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setPledgeModalOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-pledge-form" disabled={saving}>
              {saving ? 'Saving…' : 'Save Pledge'}
            </Button>
          </>
        }
      >
        <form id="glc-pledge-form" onSubmit={(e) => void handleSavePledge(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
            <select value={pledgeValues.branchId} onChange={(e) => setPledgeValues((p) => ({ ...p, branchId: e.target.value }))} className={inputClass}>
              {branches.map((b) => <option key={b.branchId} value={b.branchId}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Donor / Member Name *</label>
            <input type="text" value={pledgeValues.donorName} onChange={(e) => setPledgeValues((p) => ({ ...p, donorName: e.target.value }))} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Campaign / Purpose *</label>
            <input type="text" value={pledgeValues.campaign} onChange={(e) => setPledgeValues((p) => ({ ...p, campaign: e.target.value }))} placeholder="e.g. Sanctuary Building Fund" className={inputClass} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Pledged Amount (GH₵) *</label>
              <input type="number" step="0.01" min="0.01" value={pledgeValues.pledgedAmountGHS} onChange={(e) => setPledgeValues((p) => ({ ...p, pledgedAmountGHS: e.target.value }))} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Target Date</label>
              <input type="date" value={pledgeValues.dueDate} onChange={(e) => setPledgeValues((p) => ({ ...p, dueDate: e.target.value }))} className={inputClass} />
            </div>
          </div>
        </form>
      </Modal>

      {/* Pledge Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title={paymentTarget ? `Record Payment — ${paymentTarget.donorName}` : 'Record Payment'}
        description={paymentTarget ? `Campaign: ${paymentTarget.campaign} · Remaining: ${formatGHS(Math.max(0, paymentTarget.pledgedAmountGHS - paymentTarget.paidAmountGHS))}` : undefined}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setPaymentTarget(null)} disabled={saving}>Cancel</Button>
            <Button onClick={() => void handleRecordPayment()} disabled={saving}>
              {saving ? 'Recording…' : 'Record Installment'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Payment Amount (GH₵)</label>
            <input type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Payment Method</label>
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className={inputClass}>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Reference</label>
            <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} className={inputClass} />
          </div>
        </div>
      </Modal>

      {/* Budget Modal */}
      <Modal
        open={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        title="Set Branch Budget Allocation (GH₵)"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setBudgetModalOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-budget-form" disabled={saving}>
              {saving ? 'Saving…' : 'Save Budget'}
            </Button>
          </>
        }
      >
        <form id="glc-budget-form" onSubmit={(e) => void handleSaveBudget(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch</label>
              <select value={budgetValues.branchId} onChange={(e) => setBudgetValues((p) => ({ ...p, branchId: e.target.value }))} className={inputClass}>
                {branches.map((b) => <option key={b.branchId} value={b.branchId}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Fiscal Year</label>
              <input type="number" value={budgetValues.fiscalYear} onChange={(e) => setBudgetValues((p) => ({ ...p, fiscalYear: e.target.value }))} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Expense Category</label>
              <select value={budgetValues.category} onChange={(e) => setBudgetValues((p) => ({ ...p, category: e.target.value as TransactionCategory }))} className={inputClass}>
                {EXPENDITURE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Allocated (GH₵)</label>
              <input type="number" step="0.01" min="0.01" value={budgetValues.allocatedAmountGHS} onChange={(e) => setBudgetValues((p) => ({ ...p, allocatedAmountGHS: e.target.value }))} className={inputClass} />
            </div>
          </div>
        </form>
      </Modal>

      {/* Void Transaction Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={voidTarget ? `Void ${voidTarget.receiptNo}?` : 'Void Entry'}
        description="Approved financial entries are never deleted; voiding preserves the original record for audit transparency."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setVoidTarget(null)} disabled={saving}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleVoid()} disabled={saving || !voidReason.trim()}>
              {saving ? 'Voiding…' : 'Confirm Void'}
            </Button>
          </>
        }
      >
        <textarea
          rows={3}
          value={voidReason}
          onChange={(e) => setVoidReason(e.target.value)}
          placeholder="Required reason for voiding this entry…"
          className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:ring-[#5EE094]/25 dark:focus:border-[#5EE094]"
        />
      </Modal>

      {/* Official Printable GH₵ Financial Receipt */}
      <Modal
        open={Boolean(receiptTxn)}
        onClose={() => setReceiptTxn(null)}
        title="Official Financial Receipt"
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setReceiptTxn(null)}>Close</Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </Button>
          </>
        }
      >
        {receiptTxn && (
          <div className="print-surface border border-[#E2E8E2] rounded-xl p-6 sm:p-8 bg-white space-y-6">
            <div className="flex items-center justify-between gap-4 pb-5 border-b-2 border-[#06602B]">
              <div>
                <BrandLogo src={church?.logoUrl} size="md" />
                <p className="text-xs text-[#64748B] mt-1">{church?.tagline || CHURCH_TAGLINE}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-[#06602B]">Official {receiptTxn.type === 'income' ? 'Receipt' : 'Payment Voucher'}</p>
                <p className="text-lg font-bold text-[#172B18] tabular-nums">{receiptTxn.receiptNo}</p>
                <p className="text-xs text-[#64748B] tabular-nums">{formatDateOnly(receiptTxn.transactionDate)}</p>
              </div>
            </div>

            <div className="rounded-xl bg-[#ECF4EF] px-5 py-4 flex items-center justify-between">
              <span className="text-sm font-medium text-[#172B18]">Amount</span>
              <span className="text-2xl font-bold text-[#06602B] tabular-nums">{formatGHS(receiptTxn.amountGHS)}</span>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              {[
                ['Branch', branchName(receiptTxn.branchId)],
                ['Category', TRANSACTION_CATEGORY_LABELS[receiptTxn.category]],
                ['Payment Method', PAYMENT_METHOD_LABELS[receiptTxn.paymentMethod]],
                ['Reference', receiptTxn.reference || '—'],
                [receiptTxn.type === 'income' ? 'Received From' : 'Paid To', receiptTxn.donorOrPayee || '—'],
                ['Status', receiptTxn.status.toUpperCase()],
                ['Recorded By', receiptTxn.createdByName],
                ['Approved By', receiptTxn.approvedByName || 'Pending'],
              ].map(([k, v]) => (
                <div key={k} className="pb-2 border-b border-[#E2E8E2]">
                  <dt className="text-xs text-[#64748B]">{k}</dt>
                  <dd className="font-medium text-[#172B18] mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>

            <p className="text-sm text-[#172B18]">{receiptTxn.description}</p>
            <div className="pt-4 border-t border-[#E2E8E2] text-[11px] text-[#64748B] flex justify-between">
              <span>{church?.name || CHURCH_NAME} — Multi-Branch Finance</span>
              <span>Currency: Ghana Cedi (GH₵)</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
