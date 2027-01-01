import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Printer,
  QrCode,
  RefreshCw,
  StopCircle,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID, CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import {
  buildBatchRegistrationUrl,
  buildSingleRegistrationUrl,
  findBranchDuplicateMember,
  getPublicAppOrigin,
  isBatchSessionActive,
} from '../../lib/memberRegistration';
import { canManageRegistrationBatches } from '../../lib/rbac';
import { formatDateOnly, formatTimestamp } from '../../lib/utils';
import {
  closeRegistrationBatch,
  createMemberWithSource,
  dismissQrSubmission,
  fetchCloudSqlQrSubmissions,
  importQrSubmissionToMember,
  startRegistrationBatch,
  subscribeQrSubmissions,
  subscribeRegistrationBatches,
  syncPublicBranchCode,
} from '../../services/registrationService';
import type {
  Branch,
  Church,
  Department,
  Member,
  MemberFormValues,
  MemberGender,
  MemberStatus,
  QrRegistrationSubmission,
  RegistrationBatch,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';

interface QrRegistrationCenterProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  departments: Department[];
  selectedBranchId: string;
  members: Member[];
  initialTab?: 'batch' | 'single' | 'manual';
  onMemberCreated: () => Promise<void>;
  onNavigateMembers: () => void;
}

const inputClass =
  'w-full h-10 px-3.5 rounded-xl border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B]';

export function QrRegistrationCenter({
  church,
  profile,
  branches,
  departments,
  selectedBranchId,
  members,
  initialTab = 'batch',
  onMemberCreated,
  onNavigateMembers,
}: QrRegistrationCenterProps) {
  const canManage = canManageRegistrationBatches(profile);
  const [activeTab, setActiveTab] = useState<'batch' | 'single' | 'manual'>(initialTab);
  const [batches, setBatches] = useState<RegistrationBatch[]>([]);
  const [fsSubmissions, setFsSubmissions] = useState<QrRegistrationSubmission[]>([]);
  const [sqlSubmissions, setSqlSubmissions] = useState<QrRegistrationSubmission[]>([]);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  // Batch creation state
  const [batchBranchId, setBatchBranchId] = useState(defaultBranchId);
  const [batchTitle, setBatchTitle] = useState('Sunday 1st Service Check-in');
  const [batchExpiry, setBatchExpiry] = useState('');
  const [startingBatch, setStartingBatch] = useState(false);
  const [closingBatchId, setClosingBatchId] = useState<string | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);

  // Evergreen single branch QR state
  const [singleBranchId, setSingleBranchId] = useState(defaultBranchId);
  const [syncingDir, setSyncingDir] = useState(false);

  // Manual member form state
  const [manualValues, setManualValues] = useState<MemberFormValues>({
    branchId: defaultBranchId,
    firstName: '',
    lastName: '',
    gender: 'unspecified',
    phone: '',
    email: '',
    dateOfBirth: '',
    address: '',
    occupation: '',
    familyGroup: '',
    emergencyContact: '',
    joinDate: new Date().toISOString().slice(0, 10),
    status: 'active',
    notes: '',
  });
  const [manualSaving, setManualSaving] = useState(false);
  const [allowManualDup, setAllowManualDup] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (defaultBranchId) {
      setBatchBranchId((prev) => prev || defaultBranchId);
      setSingleBranchId((prev) => prev || defaultBranchId);
      setManualValues((prev) => (prev.branchId ? prev : { ...prev, branchId: defaultBranchId }));
    }
  }, [defaultBranchId]);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    const unsubBatches = subscribeRegistrationBatches(profile, setBatches);
    const unsubSubs = subscribeQrSubmissions(profile, setFsSubmissions);

    const loadSqlSubmissions = async () => {
      const list = await fetchCloudSqlQrSubmissions(
        selectedBranchId !== ALL_BRANCHES_ID ? { branchId: selectedBranchId } : undefined
      );
      if (active) setSqlSubmissions(list);
    };

    void loadSqlSubmissions();
    const timer = window.setInterval(() => {
      void loadSqlSubmissions();
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
      unsubBatches();
      unsubSubs();
    };
  }, [canManage, profile, selectedBranchId]);

  const submissions = useMemo(() => {
    const map = new Map<string, QrRegistrationSubmission>();
    for (const s of fsSubmissions) map.set(s.id, s);
    for (const s of sqlSubmissions) map.set(s.id, s);
    return Array.from(map.values())
      .filter((s) => (selectedBranchId === ALL_BRANCHES_ID ? true : s.branchId === selectedBranchId))
      .sort((a, b) => (b.submittedAtIso || '').localeCompare(a.submittedAtIso || ''));
  }, [fsSubmissions, sqlSubmissions, selectedBranchId]);

  const origin = getPublicAppOrigin();

  const scopedBatches = useMemo(
    () =>
      batches.filter((b) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : b.branchId === selectedBranchId
      ),
    [batches, selectedBranchId]
  );

  const activeBatch = useMemo(() => {
    if (selectedBatchId) {
      const found = scopedBatches.find((b) => b.id === selectedBatchId);
      if (found) return found;
    }
    return scopedBatches.find((b) => isBatchSessionActive(b)) || scopedBatches[0] || null;
  }, [scopedBatches, selectedBatchId]);

  const activeBatchSubmissions = useMemo(
    () =>
      activeBatch
        ? submissions.filter((s) => s.source === 'BATCH_QR' && s.batchToken === activeBatch.id)
        : [],
    [submissions, activeBatch]
  );

  const singlePendingSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.source === 'SINGLE_QR' &&
          (selectedBranchId === ALL_BRANCHES_ID || s.branchId === selectedBranchId)
      ),
    [submissions, selectedBranchId]
  );

  const singleBranch = branches.find((b) => b.branchId === singleBranchId) || branches[0] || null;

  // Live duplicate check for manual form
  const manualDuplicate = useMemo(
    () =>
      findBranchDuplicateMember(members, {
        branchId: manualValues.branchId,
        phone: manualValues.phone,
        email: manualValues.email,
      }),
    [members, manualValues.branchId, manualValues.phone, manualValues.email]
  );

  if (!canManage) {
    return (
      <div className="space-y-5">
        <SaasPageHeader
          breadcrumbs={[{ label: 'Dashboard' }, { label: 'QR Registration' }]}
          title="Member Registration Center"
          description="Live QR batch check-in, evergreen branch QR cards, and manual member onboarding."
        />
        <div className="glc-card p-10 text-center max-w-2xl">
          <QrCode className="h-8 w-8 text-[#06602B] dark:text-[#5EE094] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">Restricted to Authorized Staff</h2>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            QR registration sessions and manual member onboarding are restricted to Head Pastors,
            Branch Pastors, and General Secretaries within their assigned branch.
          </p>
        </div>
      </div>
    );
  }

  const handleStartBatch = async (e: FormEvent) => {
    e.preventDefault();
    const branch = branches.find((b) => b.branchId === batchBranchId);
    if (!branch) {
      toast.error('Select a valid branch first.');
      return;
    }
    if (!batchTitle.trim()) {
      toast.error('Enter a batch/session title.');
      return;
    }
    setStartingBatch(true);
    try {
      const created = await startRegistrationBatch(profile, branch, batchTitle, batchExpiry);
      setSelectedBatchId(created.id);
      setBatchTitle('Sunday Service Check-in');
      setBatchExpiry('');
      toast.success(`Live QR batch session started for ${branch.name}.`);
    } catch {
      toast.error('Could not start batch session. Check branch permissions.');
    } finally {
      setStartingBatch(false);
    }
  };

  const handleCloseBatch = async (session: RegistrationBatch) => {
    setClosingBatchId(session.id);
    try {
      await closeRegistrationBatch(profile, session);
      toast.success(`Closed session "${session.title}". QR link deactivated.`);
    } catch {
      toast.error('Could not close batch session.');
    } finally {
      setClosingBatchId(null);
    }
  };

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Registration link copied.');
    } catch {
      toast.error('Unable to copy link.');
    }
  };

  const handleSyncBranchDirectory = async (branch: Branch) => {
    setSyncingDir(true);
    try {
      await syncPublicBranchCode(branch, departments);
      toast.success(`Synced evergreen QR directory for ${branch.name} (${branch.code}).`);
    } catch {
      toast.error('Could not sync public branch directory.');
    } finally {
      setSyncingDir(false);
    }
  };

  const handleImportOne = async (sub: QrRegistrationSubmission, allowDuplicate = false) => {
    setImportingId(sub.id);
    try {
      const res = await importQrSubmissionToMember(profile, sub, members, { allowDuplicate });
      if (res.imported) {
        toast.success(`Added ${sub.fullName} to Member Directory (${sub.source}).`);
        if (sub.id.startsWith('qrsql-')) {
          setSqlSubmissions((prev) =>
            prev.map((item) => (item.id === sub.id ? { ...item, status: 'imported' } : item))
          );
        }
        await onMemberCreated();
      } else {
        if (sub.id.startsWith('qrsql-')) {
          setSqlSubmissions((prev) =>
            prev.map((item) =>
              item.id === sub.id ? { ...item, status: 'duplicate_flagged' } : item
            )
          );
        }
        toast.warning(`Possible duplicate flagged: ${res.duplicateReason}`);
      }
    } catch {
      toast.error('Failed to import registration submission.');
    } finally {
      setImportingId(null);
    }
  };

  const handleImportAllPending = async (list: QrRegistrationSubmission[]) => {
    const pending = list.filter((s) => s.status === 'pending');
    if (pending.length === 0) return;
    let importedCount = 0;
    let flaggedCount = 0;
    for (const sub of pending) {
      try {
        const res = await importQrSubmissionToMember(profile, sub, members, { allowDuplicate: false });
        if (res.imported) importedCount += 1;
        else flaggedCount += 1;
      } catch {
        // continue importing remaining records
      }
    }
    if (importedCount > 0) await onMemberCreated();
    toast.success(
      `Imported ${importedCount} member(s)${flaggedCount > 0 ? ` · ${flaggedCount} flagged as possible duplicates` : ''}.`
    );
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualValues.firstName.trim() || !manualValues.lastName.trim()) {
      toast.error('First name and last name are required.');
      return;
    }
    if (!manualValues.branchId) {
      toast.error('Please select a branch.');
      return;
    }
    if (manualDuplicate.isDuplicate && !allowManualDup) {
      toast.warning(
        `Possible duplicate detected in this branch (${manualDuplicate.reason}). Check "Confirm create anyway" to proceed.`
      );
      return;
    }
    setManualSaving(true);
    try {
      const created = await createMemberWithSource(profile, {
        ...manualValues,
        registrationSource: 'MANUAL',
      });
      toast.success(
        `Manually registered ${created.firstName} ${created.lastName} (${created.memberCode}) · tagged MANUAL.`
      );
      setManualValues((p) => ({
        ...p,
        firstName: '',
        lastName: '',
        phone: '',
        email: '',
        dateOfBirth: '',
        address: '',
        occupation: '',
        familyGroup: '',
        emergencyContact: '',
        notes: '',
      }));
      setAllowManualDup(false);
      await onMemberCreated();
    } catch {
      toast.error('Could not register member.');
    } finally {
      setManualSaving(false);
    }
  };

  const pendingBatchCount = activeBatchSubmissions.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Members' },
          { label: 'QR & Manual Registration' },
        ]}
        title="Member Registration Center"
        description="Run live batch QR check-in cohorts, share evergreen branch QR cards, or register members manually with duplicate detection."
        actions={
          <Button variant="outline" onClick={onNavigateMembers}>
            <Users className="h-4 w-4" />
            View Directory ({members.length})
          </Button>
        }
      />

      {/* Mode Switcher Pill Bar */}
      <div className="glc-card p-2 inline-flex flex-wrap gap-1.5 rounded-full">
        {[
          { id: 'batch' as const, label: 'Live Batch QR', icon: QrCode },
          { id: 'single' as const, label: 'Single Branch QR', icon: ExternalLink },
          { id: 'manual' as const, label: 'Manual Registration', icon: UserPlus },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-9 px-4 rounded-full inline-flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                active
                  ? 'bg-[#06602B] text-white shadow-sm'
                  : 'text-[#475569] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: LIVE BATCH QR REGISTRATION */}
      {activeTab === 'batch' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Start Session Form + History */}
          <div className="xl:col-span-5 space-y-5">
            <form onSubmit={(e) => void handleStartBatch(e)} className="glc-card p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">Start Batch Session</h2>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                  Creates a live scannable QR cohort for simultaneous phone check-ins.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
                <select
                  value={batchBranchId}
                  onChange={(e) => setBatchBranchId(e.target.value)}
                  className={inputClass}
                >
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Session / Batch Title *</label>
                <input
                  type="text"
                  value={batchTitle}
                  onChange={(e) => setBatchTitle(e.target.value)}
                  placeholder="e.g. Sunday 1st Service Check-in"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                  Optional Expiry Time
                </label>
                <input
                  type="datetime-local"
                  value={batchExpiry}
                  onChange={(e) => setBatchExpiry(e.target.value)}
                  className={inputClass}
                />
              </div>
              <Button type="submit" disabled={startingBatch || branches.length === 0} className="w-full">
                <QrCode className="h-4 w-4" />
                {startingBatch ? 'Starting Session…' : 'Start Batch Session'}
              </Button>
            </form>

            {/* Session List */}
            <div className="glc-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">Recent Batch Sessions</h3>
              {scopedBatches.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] py-4 text-center">
                  No batch QR sessions launched yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {scopedBatches.map((b) => {
                    const live = isBatchSessionActive(b);
                    const count = submissions.filter(
                      (s) => s.source === 'BATCH_QR' && s.batchToken === b.id
                    ).length;
                    const selected = activeBatch?.id === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBatchId(b.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#06602B] dark:border-[#5EE094] bg-[#ECF4EF]/60 dark:bg-[#172B1F]'
                            : 'border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{b.title}</p>
                          <SoftStatusLabel tone={live ? 'green' : 'slate'}>
                            {live ? 'Live' : 'Closed'}
                          </SoftStatusLabel>
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] mt-1 tabular-nums">
                          {b.branchName} · {count} submission{count === 1 ? '' : 's'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live QR Display + Incoming Counter & List */}
          <div className="xl:col-span-7 space-y-5">
            {activeBatch ? (
              <>
                <div className="glc-card p-6 flex flex-col sm:flex-row items-center gap-6">
                  <div className="p-4 bg-white rounded-2xl border-2 border-[#06602B]/20 shadow-sm shrink-0 print-surface">
                    <QRCodeSVG
                      value={buildBatchRegistrationUrl(origin, activeBatch.token)}
                      size={188}
                      level="M"
                      fgColor="#06602B"
                      bgColor="#FFFFFF"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
                    <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                      <SoftStatusLabel tone={isBatchSessionActive(activeBatch) ? 'green' : 'slate'}>
                        {isBatchSessionActive(activeBatch) ? 'Active QR Cohort' : 'Session Closed'}
                      </SoftStatusLabel>
                      <span className="text-xs text-[#64748B] dark:text-[#9BB0A3]">{activeBatch.branchName}</span>
                    </div>
                    <h2 className="text-xl font-bold text-[#172B18] dark:text-[#EFF6F1] break-words">
                      {activeBatch.title}
                    </h2>
                    <div className="flex items-center justify-center sm:justify-start gap-4 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                      <span>
                        <strong className="text-[#06602B] dark:text-[#5EE094] text-base font-bold mr-1">
                          {activeBatchSubmissions.length}
                        </strong>
                        received live
                      </span>
                      {activeBatch.expiresAt && (
                        <span>Expires {formatDateOnly(activeBatch.expiresAt)}</span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-lg px-2.5 py-1.5 text-[#475569] dark:text-[#CBD5E1] truncate">
                      {buildBatchRegistrationUrl(origin, activeBatch.token)}
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyLink(buildBatchRegistrationUrl(origin, activeBatch.token))}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy Link
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => window.print()}>
                        <Printer className="h-3.5 w-3.5" />
                        Print QR
                      </Button>
                      <a
                        href={buildBatchRegistrationUrl(origin, activeBatch.token)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Test Form
                      </a>
                      {activeBatch.status === 'active' && (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={closingBatchId === activeBatch.id}
                          onClick={() => void handleCloseBatch(activeBatch)}
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          {closingBatchId === activeBatch.id ? 'Closing…' : 'Close Session'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live Incoming Submissions List */}
                <div className="glc-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                        Incoming Members ({activeBatchSubmissions.length})
                      </h3>
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                        Updates in real time as guests scan the QR code. Duplicate phone/email matches are flagged automatically.
                      </p>
                    </div>
                    {pendingBatchCount > 0 && (
                      <Button
                        size="sm"
                        onClick={() => void handleImportAllPending(activeBatchSubmissions)}
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Import Pending ({pendingBatchCount})
                      </Button>
                    )}
                  </div>

                  {activeBatchSubmissions.length === 0 ? (
                    <div className="p-10 text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
                      Waiting for members to scan the batch QR code…
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                      {activeBatchSubmissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">{sub.fullName}</p>
                              <SoftStatusLabel
                                tone={
                                  sub.status === 'imported'
                                    ? 'green'
                                    : sub.status === 'duplicate_flagged'
                                    ? 'gold'
                                    : 'slate'
                                }
                              >
                                {sub.status === 'imported'
                                  ? 'Imported'
                                  : sub.status === 'duplicate_flagged'
                                  ? 'Possible Duplicate'
                                  : sub.status === 'dismissed'
                                  ? 'Dismissed'
                                  : 'Pending'}
                              </SoftStatusLabel>
                            </div>
                            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                              {sub.phone}
                              {sub.email ? ` · ${sub.email}` : ''}
                              {sub.departmentOfInterest ? ` · ${sub.departmentOfInterest}` : ''}
                              {' · '}
                              {formatTimestamp(sub.createdAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {sub.status !== 'imported' && sub.status !== 'dismissed' && (
                              <>
                                <Button
                                  size="sm"
                                  variant={sub.status === 'duplicate_flagged' ? 'gold' : 'primary'}
                                  disabled={importingId === sub.id}
                                  onClick={() =>
                                    void handleImportOne(sub, sub.status === 'duplicate_flagged')
                                  }
                                >
                                  {sub.status === 'duplicate_flagged' ? 'Import Anyway' : 'Import'}
                                </Button>
                                <button
                                  type="button"
                                  aria-label={`Dismiss ${sub.fullName}`}
                                  onClick={() => {
                                    void dismissQrSubmission(sub.id).then(() => {
                                      if (sub.id.startsWith('qrsql-')) {
                                        setSqlSubmissions((prev) =>
                                          prev.map((item) =>
                                            item.id === sub.id
                                              ? { ...item, status: 'dismissed' }
                                              : item
                                          )
                                        );
                                      }
                                    });
                                  }}
                                  className="h-8 w-8 rounded-full border border-[#E2E8E2] dark:border-[#264232] flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {sub.status === 'imported' && (
                              <CheckCircle2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="glc-card p-12 text-center">
                <QrCode className="h-10 w-10 text-[#06602B] dark:text-[#5EE094] mx-auto mb-3 opacity-80" />
                <h3 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No active batch QR selected</h3>
                <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] mt-1">
                  Enter a session title on the left and click <strong className="text-[#172B18] dark:text-[#EFF6F1]">Start Batch Session</strong> to generate your live QR code.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EVERGREEN SINGLE BRANCH QR */}
      {activeTab === 'single' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 glc-card p-6 space-y-5 print-surface">
            <div className="flex items-center justify-between gap-3">
              <BrandLogo src={church?.logoUrl} size="sm" />
              <select
                value={singleBranchId}
                onChange={(e) => setSingleBranchId(e.target.value)}
                className="h-9 px-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-[#F5F7F5] dark:bg-[#15241B] text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]"
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            {singleBranch && (
              <div className="flex flex-col items-center text-center py-4 space-y-4">
                <div className="p-5 rounded-3xl bg-white border-2 border-[#06602B]/20 shadow-md">
                  <QRCodeSVG
                    value={buildSingleRegistrationUrl(origin, singleBranch.code)}
                    size={220}
                    level="H"
                    fgColor="#06602B"
                    bgColor="#FFFFFF"
                  />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[#172B18] dark:text-[#EFF6F1]">
                    {singleBranch.name} — Welcome Check-in
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-1">
                    {church?.name || CHURCH_NAME} · {church?.tagline || CHURCH_TAGLINE}
                  </p>
                  <p className="text-xs font-medium text-[#06602B] dark:text-[#5EE094] mt-1">
                    Scan to open our quick mobile self-registration card.
                  </p>
                </div>
                <p className="text-[11px] font-mono bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-lg px-3 py-1.5 text-[#475569] dark:text-[#CBD5E1] max-w-full truncate">
                  {buildSingleRegistrationUrl(origin, singleBranch.code)}
                </p>
                <div className="flex flex-wrap justify-center gap-2 no-print">
                  <Button
                    size="sm"
                    onClick={() => void handleSyncBranchDirectory(singleBranch)}
                    disabled={syncingDir}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingDir ? 'animate-spin' : ''}`} />
                    Sync QR Directory
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void handleCopyLink(buildSingleRegistrationUrl(origin, singleBranch.code))
                    }
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy URL
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" />
                    Print Card
                  </Button>
                  <a
                    href={buildSingleRegistrationUrl(origin, singleBranch.code)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview Modal
                  </a>
                </div>
                <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] max-w-md">
                  Click <strong className="text-[#172B18] dark:text-[#EFF6F1]">Sync QR Directory</strong> once after creating a branch or new departments so the mobile QR popup displays live ministry options without exposing member data.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-6 glc-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Single-QR Self-Registrations ({singlePendingSubmissions.length})
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                  Submitted via evergreen branch QR codes. Tagged <span className="font-semibold">SINGLE_QR</span> on import.
                </p>
              </div>
              {singlePendingSubmissions.some((s) => s.status === 'pending') && (
                <Button size="sm" onClick={() => void handleImportAllPending(singlePendingSubmissions)}>
                  Import Pending
                </Button>
              )}
            </div>
            {singlePendingSubmissions.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
                No evergreen single-QR submissions yet.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8E2] dark:divide-[#20372A] max-h-[520px] overflow-y-auto">
                {singlePendingSubmissions.map((sub) => (
                  <div key={sub.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{sub.fullName}</p>
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate">
                        {sub.branchCode} · {sub.phone}
                        {sub.departmentOfInterest ? ` · ${sub.departmentOfInterest}` : ''}
                      </p>
                    </div>
                    {sub.status !== 'imported' && sub.status !== 'dismissed' ? (
                      <Button
                        size="sm"
                        variant={sub.status === 'duplicate_flagged' ? 'gold' : 'primary'}
                        disabled={importingId === sub.id}
                        onClick={() => void handleImportOne(sub, sub.status === 'duplicate_flagged')}
                      >
                        {sub.status === 'duplicate_flagged' ? 'Import Anyway' : 'Import'}
                      </Button>
                    ) : (
                      <SoftStatusLabel tone={sub.status === 'imported' ? 'green' : 'slate'}>
                        {sub.status === 'imported' ? 'Imported' : 'Dismissed'}
                      </SoftStatusLabel>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MANUAL MEMBER REGISTRATION (/admin/members/new) */}
      {activeTab === 'manual' && (
        <form onSubmit={(e) => void handleManualSubmit(e)} className="glc-card p-6 space-y-5 max-w-3xl">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Manual Member Registration
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                Record is tagged <strong className="text-[#06602B] dark:text-[#5EE094]">MANUAL</strong> and logs{' '}
                <strong className="text-[#172B18] dark:text-[#EFF6F1]">{profile.displayName}</strong> as the creating administrator.
              </p>
            </div>
            <SoftStatusLabel tone="green">Source: MANUAL</SoftStatusLabel>
          </div>

          {manualDuplicate.isDuplicate && (
            <div className="rounded-xl border border-[#FEBF29] bg-[#FFF8E3] dark:bg-[#261E0A] p-4 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
              <div className="text-xs text-[#8A6100] dark:text-[#FEBF29] space-y-1.5">
                <p className="font-semibold">
                  Possible Duplicate Found in Selected Branch
                </p>
                <p>
                  Existing member{' '}
                  <strong>
                    {manualDuplicate.matchedMember?.firstName}{' '}
                    {manualDuplicate.matchedMember?.lastName}
                  </strong>{' '}
                  ({manualDuplicate.matchedMember?.memberCode}) matches by{' '}
                  <strong>{manualDuplicate.reason}</strong>.
                </p>
                <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowManualDup}
                    onChange={(e) => setAllowManualDup(e.target.checked)}
                    className="h-4 w-4 accent-[#06602B]"
                  />
                  Confirm create anyway (not a duplicate)
                </label>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
              <select
                value={manualValues.branchId}
                onChange={(e) => setManualValues((p) => ({ ...p, branchId: e.target.value }))}
                className={inputClass}
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">First Name *</label>
              <input
                type="text"
                required
                value={manualValues.firstName}
                onChange={(e) => setManualValues((p) => ({ ...p, firstName: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Last Name *</label>
              <input
                type="text"
                required
                value={manualValues.lastName}
                onChange={(e) => setManualValues((p) => ({ ...p, lastName: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Phone</label>
              <input
                type="tel"
                value={manualValues.phone}
                onChange={(e) => setManualValues((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+233 24 000 0000"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Email</label>
              <input
                type="email"
                value={manualValues.email}
                onChange={(e) => setManualValues((p) => ({ ...p, email: e.target.value }))}
                placeholder="member@example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Gender</label>
              <select
                value={manualValues.gender}
                onChange={(e) =>
                  setManualValues((p) => ({ ...p, gender: e.target.value as MemberGender }))
                }
                className={inputClass}
              >
                <option value="unspecified">Prefer not to specify</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Status</label>
              <select
                value={manualValues.status}
                onChange={(e) =>
                  setManualValues((p) => ({ ...p, status: e.target.value as MemberStatus }))
                }
                className={inputClass}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
            <Button variant="outline" type="button" onClick={onNavigateMembers}>
              Cancel
            </Button>
            <Button type="submit" disabled={manualSaving}>
              <UserPlus className="h-4 w-4" />
              {manualSaving ? 'Registering…' : 'Save Member (MANUAL)'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
