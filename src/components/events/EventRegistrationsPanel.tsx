import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  clearCachedGoogleFormsAccessToken,
  connectGoogleFormsPopup,
  getCachedGoogleFormsAccessToken,
} from '../../lib/googleFormsClient';
import {
  extractGoogleFormInfo,
  isSafeHttpUrl,
  isValidGoogleFormId,
  parseRegistrationsCsv,
  type ParsedCsvRegistrationRow,
} from '../../lib/googleFormsUtils';
import { triggerHaptic } from '../../lib/haptics';
import { isActiveAccount } from '../../lib/rbac';
import { downloadCsv, formatTimestamp } from '../../lib/utils';
import {
  addManualEventRegistration,
  deleteEventRegistration,
  fetchEventRegistrations,
  importEventRegistrationsCsv,
  syncGoogleFormResponses,
  updateEventRegistration,
} from '../../services/eventRegistrationService';
import type {
  Branch,
  ChurchEvent,
  EventPaymentStatus,
  EventRegistrationRecord,
  EventRegistrationSummary,
  EventVerificationStatus,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface EventRegistrationsPanelProps {
  profile: UserProfile;
  events: ChurchEvent[];
  branches: Branch[];
  selectedEventId: string;
  onSelectEventId: (eventId: string) => void;
  summaries: Record<string, EventRegistrationSummary>;
  onSummaryChanged: () => Promise<void>;
  onEditEvent?: (ev: ChurchEvent) => void;
}

type RegFilter = 'all' | 'paid' | 'unpaid' | 'waived' | 'verified' | 'pending';

const STAFF_REGISTRATION_ROLES = new Set([
  'super_admin',
  'head_pastor',
  'branch_pastor',
  'general_secretary',
  'department_head',
  'financial_secretary',
]);

const PAYMENT_LABELS: Record<EventPaymentStatus, string> = {
  paid: 'Paid',
  unpaid: 'Unpaid',
  waived: 'Waived',
  not_required: 'No Fee',
};

const PAYMENT_BADGE_CLASS: Record<EventPaymentStatus, string> = {
  paid: 'bg-[#06602B]/10 dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094] border-[#06602B]/25 dark:border-[#264232]',
  unpaid: 'bg-[#FEF2F2] dark:bg-[#2B1215] text-[#B91C1C] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#5C1D24]',
  waived: 'bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29] border-[#FEBF29]/50 dark:border-[#78590B]',
  not_required: 'bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-[#E2E8E2] dark:border-[#264232]',
};

const VERIFICATION_LABELS: Record<EventVerificationStatus, string> = {
  verified: 'Verified',
  pending: 'Pending',
  rejected: 'Rejected',
};

const VERIFICATION_BADGE_CLASS: Record<EventVerificationStatus, string> = {
  verified: 'bg-[#06602B]/10 dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094] border-[#06602B]/25 dark:border-[#264232]',
  pending: 'bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29] border-[#FEBF29]/50 dark:border-[#78590B]',
  rejected: 'bg-[#FEF2F2] dark:bg-[#2B1215] text-[#B91C1C] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#5C1D24]',
};

const SOURCE_LABELS: Record<EventRegistrationRecord['source'], string> = {
  google_form: 'Google Form',
  csv_import: 'CSV Import',
  manual: 'Manual',
};

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]';

export function EventRegistrationsPanel({
  profile,
  events,
  branches,
  selectedEventId,
  onSelectEventId,
  summaries,
  onSummaryChanged,
  onEditEvent,
}: EventRegistrationsPanelProps) {
  const canManageRegistrations =
    isActiveAccount(profile) && STAFF_REGISTRATION_ROLES.has(profile.role);

  const selectedEvent = useMemo(() => {
    if (selectedEventId) {
      const matched = events.find((e) => e.id === selectedEventId);
      if (matched) return matched;
    }
    return (
      events.find((e) => Boolean(e.googleFormUrl || e.googleFormId || e.requiresPayment)) ||
      events[0] ||
      null
    );
  }, [events, selectedEventId]);

  const [registrations, setRegistrations] = useState<EventRegistrationRecord[]>([]);
  const [loadingRegs, setLoadingRegs] = useState(false);
  const [syncingForm, setSyncingForm] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [googleConnected, setGoogleConnected] = useState<boolean>(() =>
    Boolean(getCachedGoogleFormsAccessToken())
  );
  const [overrideFormInput, setOverrideFormInput] = useState('');
  const [filter, setFilter] = useState<RegFilter>('all');
  const [search, setSearch] = useState('');

  // Answers viewer modal
  const [viewingAnswersFor, setViewingAnswersFor] = useState<EventRegistrationRecord | null>(null);

  // Payment & verification modal
  const [editingReg, setEditingReg] = useState<EventRegistrationRecord | null>(null);
  const [editPayStatus, setEditPayStatus] = useState<EventPaymentStatus>('unpaid');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editPayMethod, setEditPayMethod] = useState('');
  const [editPayRef, setEditPayRef] = useState('');
  const [editVerification, setEditVerification] = useState<EventVerificationStatus>('pending');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Add manual registration modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualPayStatus, setManualPayStatus] = useState<EventPaymentStatus>('unpaid');
  const [manualAmount, setManualAmount] = useState('');
  const [manualMethod, setManualMethod] = useState('MoMo');
  const [manualRef, setManualRef] = useState('');
  const [manualVerify, setManualVerify] = useState<EventVerificationStatus>('pending');
  const [manualNotes, setManualNotes] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // CSV Import modal
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvRows, setCsvRows] = useState<ParsedCsvRegistrationRow[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation modal
  const [deletingReg, setDeletingReg] = useState<EventRegistrationRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadRegistrations = useCallback(async () => {
    if (!selectedEvent || !canManageRegistrations) {
      setRegistrations([]);
      return;
    }
    setLoadingRegs(true);
    try {
      const list = await fetchEventRegistrations(
        selectedEvent.id,
        selectedEvent.branchId || 'headquarters'
      );
      setRegistrations(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load event registrations.');
    } finally {
      setLoadingRegs(false);
    }
  }, [selectedEvent, canManageRegistrations]);

  useEffect(() => {
    void loadRegistrations();
  }, [loadRegistrations]);

  useEffect(() => {
    setOverrideFormInput('');
  }, [selectedEvent?.id]);

  const effectiveFormId = useMemo(() => {
    if (overrideFormInput.trim()) {
      return extractGoogleFormInfo(overrideFormInput).formId || overrideFormInput.trim();
    }
    if (selectedEvent?.googleFormId?.trim()) {
      return selectedEvent.googleFormId.trim();
    }
    if (selectedEvent?.googleFormUrl?.trim()) {
      return extractGoogleFormInfo(selectedEvent.googleFormUrl).formId;
    }
    return '';
  }, [overrideFormInput, selectedEvent?.googleFormId, selectedEvent?.googleFormUrl]);

  const hasValidFormId = isValidGoogleFormId(effectiveFormId);

  const resolvedBranchName = (branchId: string) =>
    branchId === 'all'
      ? 'All Branches (Church-Wide)'
      : branches.find((b) => b.branchId === branchId)?.name || branchId;

  const stats = useMemo(() => {
    const total = registrations.length;
    const paid = registrations.filter((r) => r.paymentStatus === 'paid').length;
    const unpaid = registrations.filter((r) => r.paymentStatus === 'unpaid').length;
    const waived = registrations.filter((r) => r.paymentStatus === 'waived').length;
    const verified = registrations.filter((r) => r.verificationStatus === 'verified').length;
    const pending = registrations.filter((r) => r.verificationStatus === 'pending').length;
    const collectedGHS = registrations.reduce(
      (sum, r) => sum + (Number.isFinite(r.amountPaidGHS) ? r.amountPaidGHS : 0),
      0
    );
    return { total, paid, unpaid, waived, verified, pending, collectedGHS };
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return registrations.filter((r) => {
      if (filter === 'paid' && r.paymentStatus !== 'paid') return false;
      if (filter === 'unpaid' && r.paymentStatus !== 'unpaid') return false;
      if (filter === 'waived' && r.paymentStatus !== 'waived') return false;
      if (filter === 'verified' && r.verificationStatus !== 'verified') return false;
      if (filter === 'pending' && r.verificationStatus !== 'pending') return false;

      if (!q) return true;
      return (
        r.respondentName.toLowerCase().includes(q) ||
        r.respondentEmail.toLowerCase().includes(q) ||
        r.respondentPhone.toLowerCase().includes(q) ||
        r.paymentReference.toLowerCase().includes(q)
      );
    });
  }, [registrations, filter, search]);

  const runSyncWithToken = async (accessToken: string) => {
    if (!selectedEvent) return;
    if (!isValidGoogleFormId(effectiveFormId)) {
      toast.error(
        'Enter the Google Form ID from your form edit link (/forms/d/<FORM_ID>/edit) before syncing.'
      );
      triggerHaptic('warning');
      return;
    }

    setSyncingForm(true);
    try {
      const result = await syncGoogleFormResponses({
        eventId: selectedEvent.id,
        branchId: selectedEvent.branchId || 'headquarters',
        formId: effectiveFormId,
        googleAccessToken: accessToken,
        requiresPayment: Boolean(selectedEvent.requiresPayment),
        registrationFeeGHS: selectedEvent.registrationFeeGHS || 0,
      });
      setRegistrations(result.registrations);
      triggerHaptic('success');
      toast.success(
        `Synced ${result.totalFetched} response(s): ${result.inserted} new, ${result.updated} updated.`
      );
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      const code = (err as Error & { code?: string }).code;
      if (code === 'GOOGLE_REAUTH_REQUIRED') {
        clearCachedGoogleFormsAccessToken();
        setGoogleConnected(false);
      }
      toast.error(err instanceof Error ? err.message : 'Failed to sync Google Form responses.');
    } finally {
      setSyncingForm(false);
    }
  };

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const token = await connectGoogleFormsPopup();
      setGoogleConnected(true);
      triggerHaptic('success');
      toast.success('Google Forms connected.');
      if (hasValidFormId && selectedEvent) {
        await runSyncWithToken(token);
      }
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.');
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleSyncClick = async () => {
    const token = getCachedGoogleFormsAccessToken();
    if (!token) {
      await handleConnectGoogle();
      return;
    }
    await runSyncWithToken(token);
  };

  const openPaymentModal = (reg: EventRegistrationRecord) => {
    setEditingReg(reg);
    setEditPayStatus(reg.paymentStatus);
    setEditAmountPaid(
      reg.amountPaidGHS > 0
        ? String(reg.amountPaidGHS)
        : selectedEvent?.requiresPayment && selectedEvent?.registrationFeeGHS
        ? String(selectedEvent.registrationFeeGHS)
        : ''
    );
    setEditPayMethod(reg.paymentMethod || 'MoMo');
    setEditPayRef(reg.paymentReference || '');
    setEditVerification(reg.verificationStatus);
    setEditNotes(reg.notes || '');
  };

  const handleSavePaymentEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !editingReg) return;
    setSavingEdit(true);
    try {
      const parsedAmount = editAmountPaid.trim() ? Number(editAmountPaid.trim()) : 0;
      const updated = await updateEventRegistration({
        eventId: selectedEvent.id,
        registrationId: editingReg.registrationId,
        branchId: selectedEvent.branchId || 'headquarters',
        paymentStatus: editPayStatus,
        amountPaidGHS:
          editPayStatus === 'unpaid' || editPayStatus === 'not_required'
            ? 0
            : Number.isFinite(parsedAmount) && parsedAmount >= 0
            ? parsedAmount
            : 0,
        paymentMethod: editPayMethod.trim(),
        paymentReference: editPayRef.trim(),
        verificationStatus: editVerification,
        notes: editNotes.trim(),
      });
      setRegistrations((prev) =>
        prev.map((item) => (item.registrationId === updated.registrationId ? updated : item))
      );
      setEditingReg(null);
      triggerHaptic('success');
      toast.success(`Updated ${updated.respondentName}.`);
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Could not update registration.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickMarkPaid = async (reg: EventRegistrationRecord) => {
    if (!selectedEvent) return;
    try {
      const nextStatus: EventPaymentStatus = reg.paymentStatus === 'paid' ? 'unpaid' : 'paid';
      const defaultFee = selectedEvent.registrationFeeGHS || 0;
      const updated = await updateEventRegistration({
        eventId: selectedEvent.id,
        registrationId: reg.registrationId,
        branchId: selectedEvent.branchId || 'headquarters',
        paymentStatus: nextStatus,
        amountPaidGHS: nextStatus === 'paid' ? reg.amountPaidGHS || defaultFee : 0,
      });
      setRegistrations((prev) =>
        prev.map((item) => (item.registrationId === updated.registrationId ? updated : item))
      );
      triggerHaptic('success');
      toast.success(
        nextStatus === 'paid'
          ? `Marked ${reg.respondentName} as Paid.`
          : `Marked ${reg.respondentName} as Unpaid.`
      );
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Could not update payment status.');
    }
  };

  const handleQuickToggleVerify = async (reg: EventRegistrationRecord) => {
    if (!selectedEvent) return;
    try {
      const nextVerif: EventVerificationStatus =
        reg.verificationStatus === 'verified' ? 'pending' : 'verified';
      const updated = await updateEventRegistration({
        eventId: selectedEvent.id,
        registrationId: reg.registrationId,
        branchId: selectedEvent.branchId || 'headquarters',
        verificationStatus: nextVerif,
      });
      setRegistrations((prev) =>
        prev.map((item) => (item.registrationId === updated.registrationId ? updated : item))
      );
      triggerHaptic('success');
      toast.success(
        nextVerif === 'verified'
          ? `Verified ${reg.respondentName}.`
          : `Reset ${reg.respondentName} to Pending verification.`
      );
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Could not update verification status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedEvent || !deletingReg) return;
    setDeletingBusy(true);
    try {
      await deleteEventRegistration({
        eventId: selectedEvent.id,
        registrationId: deletingReg.registrationId,
        branchId: selectedEvent.branchId || 'headquarters',
      });
      setRegistrations((prev) =>
        prev.filter((r) => r.registrationId !== deletingReg.registrationId)
      );
      toast.success(`Removed ${deletingReg.respondentName}.`);
      setDeletingReg(null);
      triggerHaptic('success');
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Could not remove registration.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleAddManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    if (!manualName.trim()) {
      toast.error('Enter the attendee name.');
      triggerHaptic('warning');
      return;
    }
    setSavingManual(true);
    try {
      const parsedAmount = manualAmount.trim() ? Number(manualAmount.trim()) : 0;
      const created = await addManualEventRegistration({
        eventId: selectedEvent.id,
        branchId: selectedEvent.branchId || 'headquarters',
        respondentName: manualName.trim(),
        respondentEmail: manualEmail.trim(),
        respondentPhone: manualPhone.trim(),
        paymentStatus: manualPayStatus,
        amountPaidGHS:
          manualPayStatus === 'paid' || manualPayStatus === 'waived'
            ? Number.isFinite(parsedAmount) && parsedAmount >= 0
              ? parsedAmount
              : selectedEvent.registrationFeeGHS || 0
            : 0,
        paymentMethod: manualMethod.trim(),
        paymentReference: manualRef.trim(),
        verificationStatus: manualVerify,
        notes: manualNotes.trim(),
      });
      setRegistrations((prev) => [created, ...prev]);
      setManualOpen(false);
      setManualName('');
      setManualEmail('');
      setManualPhone('');
      setManualRef('');
      setManualNotes('');
      triggerHaptic('success');
      toast.success(`Added ${created.respondentName}.`);
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'Could not add attendee.');
    } finally {
      setSavingManual(false);
    }
  };

  const handleCsvFileChange = async (file: File | null) => {
    if (!file || !selectedEvent) return;
    try {
      const text = await file.text();
      const parsed = parseRegistrationsCsv(
        text,
        Boolean(selectedEvent.requiresPayment),
        selectedEvent.registrationFeeGHS || 0
      );
      if (parsed.length === 0) {
        toast.error('No registration rows were detected in that CSV file.');
        triggerHaptic('warning');
        return;
      }
      setCsvFileName(file.name);
      setCsvRows(parsed);
      triggerHaptic('light');
    } catch {
      toast.error('Could not read the selected CSV file.');
    }
  };

  const handleConfirmCsvImport = async () => {
    if (!selectedEvent || csvRows.length === 0) return;
    setImportingCsv(true);
    try {
      const res = await importEventRegistrationsCsv({
        eventId: selectedEvent.id,
        branchId: selectedEvent.branchId || 'headquarters',
        items: csvRows,
      });
      setRegistrations(res.registrations);
      setCsvOpen(false);
      setCsvRows([]);
      setCsvFileName('');
      triggerHaptic('success');
      toast.success(`Imported ${res.importedCount} registration(s) into ${selectedEvent.title}.`);
      await onSummaryChanged();
    } catch (err) {
      triggerHaptic('error');
      toast.error(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedEvent || filteredRegistrations.length === 0) return;
    const slug = selectedEvent.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'event';
    downloadCsv(
      `gracelove-${slug}-registrations.csv`,
      [
        'Name',
        'Email',
        'Phone',
        'Source',
        'Payment Status',
        'Amount Paid (GHS)',
        'Payment Method',
        'Payment Reference',
        'Verification Status',
        'Verified By',
        'Submitted At',
        'Notes',
      ],
      filteredRegistrations.map((r) => [
        r.respondentName,
        r.respondentEmail,
        r.respondentPhone,
        SOURCE_LABELS[r.source],
        PAYMENT_LABELS[r.paymentStatus],
        r.amountPaidGHS.toFixed(2),
        r.paymentMethod,
        r.paymentReference,
        VERIFICATION_LABELS[r.verificationStatus],
        r.verifiedByName,
        r.submittedAt,
        r.notes,
      ])
    );
    triggerHaptic('success');
    toast.success(`Exported ${filteredRegistrations.length} registration record(s).`);
  };

  if (!canManageRegistrations) {
    return (
      <div className="glc-card p-8 text-center">
        <ClipboardCheck className="h-7 w-7 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
        <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
          Leadership & Finance Access
        </h2>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
          Event form responses, payment tracking, and verification are restricted to church leadership and financial officers.
        </p>
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="glc-card p-10 text-center">
        <ClipboardCheck className="h-7 w-7 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
        <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No events available yet</h2>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
          Create an event and attach a Google Form link to track registrations, payments, and verifications here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Event Selector + Attached Google Form Header */}
      <div className="glc-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9BB0A3]">
              Selected Event
            </label>
            <select
              value={selectedEvent?.id || ''}
              onChange={(e) => {
                triggerHaptic('light');
                onSelectEventId(e.target.value);
              }}
              className="w-full sm:max-w-md h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm font-medium text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            >
              {events.map((ev) => {
                const s = summaries[ev.id];
                const tag = s?.totalCount
                  ? ` (${s.totalCount} reg · ${s.paidCount} paid)`
                  : ev.googleFormUrl || ev.googleFormId
                  ? ' (Google Form attached)'
                  : '';
                return (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} — {ev.startDate}
                    {tag}
                  </option>
                );
              })}
            </select>
            {selectedEvent && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#9BB0A3] pt-0.5">
                <span>{resolvedBranchName(selectedEvent.branchId)}</span>
                {selectedEvent.requiresPayment && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29] border border-[#FEBF29]/50 dark:border-[#78590B] font-semibold">
                    <Wallet className="h-3 w-3" />
                    Fee: GH₵ {(selectedEvent.registrationFeeGHS || 0).toLocaleString('en-GH', { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Primary Actions */}
          {selectedEvent && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedEvent.googleFormUrl && isSafeHttpUrl(selectedEvent.googleFormUrl) && (
                <>
                  <a
                    href={selectedEvent.googleFormUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#06602B] dark:text-[#5EE094]" />
                    Open Form
                  </a>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard.writeText(selectedEvent.googleFormUrl || '');
                      triggerHaptic('light');
                      toast.success('Copied Google Form link.');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </Button>
                </>
              )}

              {onEditEvent && (
                <Button variant="ghost" size="sm" onClick={() => onEditEvent(selectedEvent)}>
                  <Link2 className="h-3.5 w-3.5" />
                  Form Settings
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCsvRows([]);
                  setCsvFileName('');
                  setCsvOpen(true);
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setManualPayStatus(selectedEvent.requiresPayment ? 'unpaid' : 'not_required');
                  setManualAmount(
                    selectedEvent.requiresPayment && selectedEvent.registrationFeeGHS
                      ? String(selectedEvent.registrationFeeGHS)
                      : ''
                  );
                  setManualVerify('pending');
                  setManualOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Attendee
              </Button>

              <Button
                variant="outline"
                size="sm"
                disabled={filteredRegistrations.length === 0}
                onClick={handleExportCsv}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </div>
          )}
        </div>

        {/* Google Forms Live Sync Strip */}
        {selectedEvent && (
          <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5]/70 dark:bg-[#15241B] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Google Form Live Response Sync
                </span>
                {hasValidFormId ? (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#06602B]/10 dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094] font-mono">
                    ID: {effectiveFormId.slice(0, 14)}…
                  </span>
                ) : (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29]">
                    Form ID needed for live sync
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                {googleConnected
                  ? 'Google account connected for live form sync. You can also import responses exported from Google Sheets CSV.'
                  : 'Connect the Google account that owns this Form to pull attendee submissions directly into GraceLove Chapel.'}
              </p>

              {!hasValidFormId && (
                <div className="pt-2 max-w-lg">
                  <input
                    type="text"
                    value={overrideFormInput}
                    onChange={(e) => setOverrideFormInput(e.target.value)}
                    placeholder="Paste form edit link (/forms/d/<FORM_ID>/edit) or Form ID..."
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!googleConnected ? (
                <button
                  type="button"
                  disabled={connectingGoogle || syncingForm}
                  onClick={() => void handleConnectGoogle()}
                  className="inline-flex items-center gap-2.5 h-10 px-4 rounded-lg border border-[#DADCE0] dark:border-[#304F3D] bg-white dark:bg-[#101C15] text-sm font-semibold text-[#1F1F1F] dark:text-[#EFF6F1] hover:bg-[#F8F9FA] dark:hover:bg-[#182B20] shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  {connectingGoogle ? 'Connecting...' : 'Sign in with Google'}
                </button>
              ) : (
                <>
                  <Button
                    variant="primary"
                    loading={syncingForm}
                    disabled={!hasValidFormId}
                    onClick={() => void handleSyncClick()}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Sync Google Form
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      clearCachedGoogleFormsAccessToken();
                      setGoogleConnected(false);
                      toast.info('Disconnected Google Forms session.');
                    }}
                  >
                    Switch Account
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glc-card p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
            <span>Total Registered</span>
            <Users className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            {stats.total}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
            {registrations.filter((r) => r.source === 'google_form').length} from Google Form
          </p>
        </div>

        <div className="glc-card p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
            <span>Paid</span>
            <CheckCircle2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
            {stats.paid}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            GH₵ {stats.collectedGHS.toLocaleString('en-GH', { minimumFractionDigits: 2 })} collected
          </p>
        </div>

        <div className="glc-card p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
            <span>Unpaid / Owing</span>
            <Wallet className="h-4 w-4 text-[#B91C1C] dark:text-[#FCA5A5]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#B91C1C] dark:text-[#FCA5A5] tabular-nums">
            {stats.unpaid}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
            {selectedEvent?.requiresPayment && selectedEvent.registrationFeeGHS
              ? `GH₵ ${(stats.unpaid * selectedEvent.registrationFeeGHS).toLocaleString('en-GH', {
                  minimumFractionDigits: 2,
                })} expected`
              : `${stats.waived} waived`}
          </p>
        </div>

        <div className="glc-card p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
            <span>Verified Attendees</span>
            <ShieldCheck className="h-4 w-4 text-[#FEBF29]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            {stats.verified}
            <span className="text-sm font-medium text-[#64748B] dark:text-[#9BB0A3]">
              {' '}
              / {stats.total}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#8A6100] dark:text-[#FEBF29]">
            {stats.pending} pending verification
          </p>
        </div>
      </div>

      {/* Filters + Search + Registrations Table */}
      <div className="glc-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${stats.total})` },
                { id: 'paid', label: `Paid (${stats.paid})` },
                { id: 'unpaid', label: `Unpaid (${stats.unpaid})` },
                { id: 'waived', label: `Waived (${stats.waived})` },
                { id: 'verified', label: `Verified (${stats.verified})` },
                { id: 'pending', label: `Pending (${stats.pending})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setFilter(item.id);
                }}
                className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  filter === item.id
                    ? 'bg-[#06602B] text-white border-[#06602B]'
                    : 'bg-white dark:bg-[#101C15] text-[#64748B] dark:text-[#9BB0A3] border-[#E2E8E2] dark:border-[#264232] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="h-4 w-4 text-[#94A3B8] dark:text-[#7D9587] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone, ref..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            />
          </div>
        </div>

        {loadingRegs ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] glc-shimmer"
              />
            ))}
          </div>
        ) : filteredRegistrations.length === 0 ? (
          <div className="p-10 text-center">
            <FileSpreadsheet className="h-7 w-7 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              {registrations.length === 0
                ? 'No responses recorded for this event yet'
                : 'No registrations match the active filter'}
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto">
              {registrations.length === 0
                ? 'Use "Sync Google Form" to pull live submissions, "Import CSV" from Google Sheets, or "+ Add Attendee".'
                : 'Clear your search query or switch the payment/verification filter above.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3] border-b border-[#E2E8E2] dark:border-[#20372A]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Attendee</th>
                  <th className="px-4 py-3 font-semibold">Source & Submitted</th>
                  <th className="px-4 py-3 font-semibold">Form Answers</th>
                  <th className="px-4 py-3 font-semibold">Payment</th>
                  <th className="px-4 py-3 font-semibold">Verification</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {filteredRegistrations.map((reg) => (
                  <tr
                    key={reg.registrationId}
                    className="hover:bg-[#F5F7F5]/60 dark:hover:bg-[#15241B]/70 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                        {reg.respondentName}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                        {[reg.respondentEmail, reg.respondentPhone].filter(Boolean).join(' · ') ||
                          'No contact info'}
                      </p>
                    </td>

                    <td className="px-4 py-3">
                      <span className="inline-block px-2 py-0.5 rounded border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[11px] font-medium text-[#172B18] dark:text-[#EFF6F1]">
                        {SOURCE_LABELS[reg.source]}
                      </span>
                      <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                        {formatTimestamp(reg.submittedAt)}
                      </p>
                    </td>

                    <td className="px-4 py-3">
                      {reg.answers.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setViewingAnswersFor(reg)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View ({reg.answers.length})
                        </button>
                      ) : (
                        <span className="text-[#94A3B8] dark:text-[#7D9587]">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${PAYMENT_BADGE_CLASS[reg.paymentStatus]}`}
                      >
                        {PAYMENT_LABELS[reg.paymentStatus]}
                        {reg.amountPaidGHS > 0 ? ` · GH₵ ${reg.amountPaidGHS.toFixed(2)}` : ''}
                      </span>
                      {(reg.paymentMethod || reg.paymentReference) && (
                        <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                          {[reg.paymentMethod, reg.paymentReference].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${VERIFICATION_BADGE_CLASS[reg.verificationStatus]}`}
                      >
                        {reg.verificationStatus === 'verified' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : reg.verificationStatus === 'rejected' ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {VERIFICATION_LABELS[reg.verificationStatus]}
                      </span>
                      {reg.verifiedByName && reg.verificationStatus !== 'pending' && (
                        <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate max-w-[140px]">
                          by {reg.verifiedByName}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleQuickMarkPaid(reg)}
                        >
                          {reg.paymentStatus === 'paid' ? 'Mark Unpaid' : 'Mark Paid'}
                        </Button>
                        <Button
                          variant={reg.verificationStatus === 'verified' ? 'ghost' : 'primary'}
                          size="sm"
                          onClick={() => void handleQuickToggleVerify(reg)}
                        >
                          {reg.verificationStatus === 'verified' ? 'Unverify' : 'Verify'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openPaymentModal(reg)}
                        >
                          Details
                        </Button>
                        <button
                          type="button"
                          aria-label={`Remove ${reg.respondentName}`}
                          onClick={() => setDeletingReg(reg)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1215] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Form Answers Modal */}
      <Modal
        open={Boolean(viewingAnswersFor)}
        onClose={() => setViewingAnswersFor(null)}
        title={viewingAnswersFor ? `Form Responses — ${viewingAnswersFor.respondentName}` : 'Form Responses'}
        size="md"
        footer={
          <Button variant="outline" onClick={() => setViewingAnswersFor(null)}>
            Close
          </Button>
        }
      >
        {viewingAnswersFor && (
          <div className="space-y-3">
            <div className="rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] px-3.5 py-2.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              Submitted: {formatTimestamp(viewingAnswersFor.submittedAt)} ·{' '}
              {SOURCE_LABELS[viewingAnswersFor.source]}
            </div>
            {viewingAnswersFor.answers.map((ans, idx) => (
              <div
                key={`${ans.question}-${idx}`}
                className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] p-3.5 bg-white dark:bg-[#101C15]"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#06602B] dark:text-[#5EE094]">
                  {ans.question}
                </p>
                <p className="mt-1 text-sm text-[#172B18] dark:text-[#EFF6F1] whitespace-pre-wrap">
                  {ans.answer}
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Payment & Verification Edit Modal */}
      <Modal
        open={Boolean(editingReg)}
        onClose={() => setEditingReg(null)}
        title={editingReg ? `Payment & Verification — ${editingReg.respondentName}` : 'Update Registration'}
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setEditingReg(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button type="submit" form="glc-reg-edit-form" loading={savingEdit}>
              Save Status
            </Button>
          </div>
        }
      >
        <form id="glc-reg-edit-form" onSubmit={handleSavePaymentEdit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Payment Status
              </label>
              <select
                value={editPayStatus}
                onChange={(e) => setEditPayStatus(e.target.value as EventPaymentStatus)}
                className={inputClass}
              >
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid / Owing</option>
                <option value="waived">Waived / Scholarship</option>
                <option value="not_required">No Fee Required</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Amount Paid (GH₵)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={editAmountPaid}
                onChange={(e) => setEditAmountPaid(e.target.value)}
                disabled={editPayStatus === 'unpaid' || editPayStatus === 'not_required'}
                placeholder="0.00"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Payment Method
              </label>
              <input
                type="text"
                value={editPayMethod}
                onChange={(e) => setEditPayMethod(e.target.value)}
                placeholder="MoMo, Cash, Bank Transfer..."
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Reference / Receipt No.
              </label>
              <input
                type="text"
                value={editPayRef}
                onChange={(e) => setEditPayRef(e.target.value)}
                placeholder="e.g. MOMO-88412"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Verification Status
            </label>
            <select
              value={editVerification}
              onChange={(e) => setEditVerification(e.target.value as EventVerificationStatus)}
              className={inputClass}
            >
              <option value="pending">Pending Verification</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected / Flagged</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Steward / Verification Notes
            </label>
            <textarea
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Optional check-in, MoMo sender name, or verification note..."
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            />
          </div>
        </form>
      </Modal>

      {/* Manual Attendee Modal */}
      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title={`Add Event Registration — ${selectedEvent?.title || ''}`}
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setManualOpen(false)} disabled={savingManual}>
              Cancel
            </Button>
            <Button type="submit" form="glc-reg-manual-form" loading={savingManual}>
              Save Attendee
            </Button>
          </div>
        }
      >
        <form id="glc-reg-manual-form" onSubmit={handleAddManual} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="e.g. Samuel Boateng"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Email
              </label>
              <input
                type="email"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="name@example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Phone
              </label>
              <input
                type="tel"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="+233 ..."
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Payment Status
              </label>
              <select
                value={manualPayStatus}
                onChange={(e) => setManualPayStatus(e.target.value as EventPaymentStatus)}
                className={inputClass}
              >
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
                <option value="waived">Waived</option>
                <option value="not_required">No Fee</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Amount Paid (GH₵)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                disabled={manualPayStatus === 'unpaid' || manualPayStatus === 'not_required'}
                placeholder="0.00"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Method
              </label>
              <input
                type="text"
                value={manualMethod}
                onChange={(e) => setManualMethod(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Reference / Receipt
              </label>
              <input
                type="text"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Verification Status
            </label>
            <select
              value={manualVerify}
              onChange={(e) => setManualVerify(e.target.value as EventVerificationStatus)}
              className={inputClass}
            >
              <option value="pending">Pending Verification</option>
              <option value="verified">Verified</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Notes
            </label>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              className={inputClass}
            />
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="Import Google Form / Sheets CSV"
        description="Upload a CSV exported from Google Forms or Google Sheets. Name, Email, Phone, and payment columns are automatically mapped."
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setCsvOpen(false)} disabled={importingCsv}>
              Cancel
            </Button>
            <Button
              loading={importingCsv}
              disabled={csvRows.length === 0}
              onClick={() => void handleConfirmCsvImport()}
            >
              Import {csvRows.length > 0 ? `${csvRows.length} Row(s)` : ''}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleCsvFileChange(e.target.files?.[0] || null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="w-full rounded-xl border-2 border-dashed border-[#06602B]/35 dark:border-[#264232] bg-[#F5F7F5]/70 dark:bg-[#15241B] p-6 text-center hover:border-[#06602B] dark:hover:border-[#5EE094] transition-colors cursor-pointer"
          >
            <Upload className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              {csvFileName || 'Choose a .csv file to upload'}
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              In Google Forms: Responses → View in Sheets → File → Download → Comma Separated Values (.csv)
            </p>
          </button>

          {csvRows.length > 0 && (
            <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] p-3.5 bg-white dark:bg-[#101C15] space-y-2">
              <p className="text-xs font-semibold text-[#06602B] dark:text-[#5EE094]">
                Ready to import {csvRows.length} attendee(s)
              </p>
              <ul className="text-xs text-[#64748B] dark:text-[#9BB0A3] space-y-1 max-h-40 overflow-y-auto">
                {csvRows.slice(0, 8).map((row, i) => (
                  <li key={`${row.respondentName}-${i}`} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[#172B18] dark:text-[#EFF6F1]">
                      {row.respondentName}
                    </span>
                    <span className="shrink-0">
                      {PAYMENT_LABELS[row.paymentStatus]}
                      {row.amountPaidGHS > 0 ? ` · GH₵ ${row.amountPaidGHS}` : ''}
                    </span>
                  </li>
                ))}
                {csvRows.length > 8 && (
                  <li className="text-[11px] italic">+ {csvRows.length - 8} more rows...</li>
                )}
              </ul>
            </div>
          )}
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deletingReg)}
        onClose={() => setDeletingReg(null)}
        title="Remove Registration Record"
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setDeletingReg(null)} disabled={deletingBusy}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deletingBusy}
              onClick={() => void handleConfirmDelete()}
            >
              Remove Record
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[#172B18] dark:text-[#EFF6F1]">
          Are you sure you want to remove{' '}
          <strong>{deletingReg?.respondentName}</strong> from this event&apos;s registration and payment list?
        </p>
      </Modal>
    </div>
  );
}
