import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  Clock,
  Compass,
  Download,
  Edit3,
  Plus,
  Printer,
  QrCode,
  Search,
  UsersRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID, CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { findBranchDuplicateMember } from '../../lib/memberRegistration';
import type { MemberGrowthProfile } from '../../lib/growthPipelineUtils';
import { validateMemberForm } from '../../lib/phase34Validation';
import {
  canExportData,
  canManageMembers,
  canManageRegistrationBatches,
  canViewPastoralNotes,
  isHQAdmin,
} from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import type { FieldErrors } from '../../lib/validation';
import {
  setMemberStatus,
  transferMember,
  updateMember,
} from '../../services/phase3Service';
import {
  removeMemberProfilePhoto,
  saveMemberProfilePhoto,
  uploadProfilePhotoToImageKit,
} from '../../services/profilePhotoService';
import { formatProfilePhotoError } from '../../lib/cameraUtils';
import { createMemberWithSource, triggerAttendanceAutomationsRun } from '../../services/registrationService';
import type {
  Branch,
  Church,
  Member,
  MemberFormValues,
  MemberGender,
  MemberStatus,
  UserProfile,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ProfilePhotoUploader } from '../ui/ProfilePhotoUploader';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';
import { MemberGrowthDrawerModal } from './MemberGrowthDrawerModal';
import { SpiritualGrowthWorkspace } from './SpiritualGrowthWorkspace';

interface MembersViewProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  allBranches: Branch[];
  selectedBranchId: string;
  members: Member[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenRegistrationCenter?: (tab: 'batch' | 'single' | 'manual') => void;
  initialMemberId?: string | null;
  onClearInitialMemberId?: () => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5] disabled:text-[#64748B]';

const STATUS_FILTERS: Array<{ id: 'all' | MemberStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'archived', label: 'Archived' },
];

export function MembersView({
  church,
  profile,
  branches,
  allBranches,
  selectedBranchId,
  members,
  loading,
  onRefresh,
  onOpenRegistrationCenter,
  initialMemberId,
  onClearInitialMemberId,
}: MembersViewProps) {
  const [activeTab, setActiveTab] = useState<'directory' | 'growth'>('directory');
  const [growthTarget, setGrowthTarget] = useState<{
    member: Member;
    initialGrowth?: MemberGrowthProfile | null;
  } | null>(null);
  const [growthRefreshSignal, setGrowthRefreshSignal] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MemberStatus>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [pendingPhotoBlob, setPendingPhotoBlob] = useState<Blob | null>(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  const [transferBranchId, setTransferBranchId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [printingMember, setPrintingMember] = useState<Member | null>(null);
  const [saving, setSaving] = useState(false);
  const [runningAutomation, setRunningAutomation] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<keyof MemberFormValues>>({});

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [values, setValues] = useState<MemberFormValues>({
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
    lastAttendedAt: new Date().toISOString().slice(0, 10),
    status: 'active',
    notes: '',
  });

  const canWrite = canManageMembers(profile);
  const canQr = canManageRegistrationBatches(profile);
  const showPastoralNotes = canViewPastoralNotes(profile);
  const hq = isHQAdmin(profile);
  const allowExport = canExportData(profile);

  const duplicateMatch = useMemo(() => {
    if (editing || !formOpen) return null;
    if (!values.phone.trim() && !values.email.trim()) return null;
    const match = findBranchDuplicateMember(members, {
      branchId: values.branchId,
      phone: values.phone,
      email: values.email,
    });
    return match.isDuplicate && match.matchedMember ? match : null;
  }, [editing, formOpen, members, values.branchId, values.phone, values.email]);

  const branchName = (branchId: string) =>
    allBranches.find((b) => b.branchId === branchId)?.name || branchId;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (selectedBranchId !== ALL_BRANCHES_ID && m.branchId !== selectedBranchId) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return [m.firstName, m.lastName, m.memberCode, m.phone || '', m.email || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [members, selectedBranchId, statusFilter, search]);

  const activeCount = filtered.filter((m) => m.status === 'active').length;

  // Deep-link from Birthday notifications or Birthdays dashboard
  useEffect(() => {
    if (!initialMemberId || members.length === 0) return;
    const match = members.find((m) => m.id === initialMemberId);
    if (match) {
      if (canWrite) {
        openEdit(match);
      } else {
        setPrintingMember(match);
      }
      onClearInitialMemberId?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMemberId, members]);

  const openCreate = () => {
    setEditing(null);
    setPendingPhotoBlob(null);
    setPendingPhotoPreview(null);
    setValues({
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
      lastAttendedAt: new Date().toISOString().slice(0, 10),
      status: 'active',
      notes: '',
      photoURL: '',
      photoStoragePath: '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (m: Member) => {
    setEditing(m);
    setPendingPhotoBlob(null);
    setPendingPhotoPreview(null);
    setValues({
      branchId: m.branchId,
      firstName: m.firstName,
      lastName: m.lastName,
      gender: m.gender,
      phone: m.phone || '',
      email: m.email || '',
      dateOfBirth: m.dateOfBirth || '',
      address: m.address || '',
      occupation: m.occupation || '',
      familyGroup: m.familyGroup || '',
      emergencyContact: m.emergencyContact || '',
      joinDate: m.joinDate || '',
      lastAttendedAt: m.lastAttendedAt ? m.lastAttendedAt.slice(0, 10) : '',
      status: m.status,
      notes: m.notes || '',
      photoURL: m.photoURL || '',
      photoStoragePath: m.photoStoragePath || '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateMemberForm(values);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateMember(profile, editing, values);
        toast.success(`Updated ${values.firstName} ${values.lastName}.`);
      } else {
        const created = await createMemberWithSource(profile, {
          ...values,
          registrationSource: 'MANUAL',
        });
        if (pendingPhotoBlob) {
          try {
            const pendingMime = (pendingPhotoBlob.type || 'image/webp').toLowerCase();
            const pendingExt =
              pendingMime === 'image/png'
                ? 'png'
                : pendingMime === 'image/jpeg' || pendingMime === 'image/jpg'
                ? 'jpg'
                : 'webp';
            const uploaded = await uploadProfilePhotoToImageKit({
              ownerType: 'member',
              ownerId: created.id,
              branchId: created.branchId,
              file: pendingPhotoBlob,
              fileName: `member-${created.id}.${pendingExt}`,
            });
            await saveMemberProfilePhoto({
              actor: profile,
              member: {
                id: created.id,
                firstName: created.firstName,
                lastName: created.lastName,
                branchId: created.branchId,
                photoStoragePath: '',
              },
              photoURL: uploaded.photoURL,
              photoStoragePath: uploaded.photoStoragePath,
            });
          } catch (uploadErr) {
            toast.warning(
              `Member saved, but photo upload failed: ${formatProfilePhotoError(uploadErr)}`
            );
          }
        }
        toast.success(`Registered ${created.firstName} ${created.lastName} (${created.memberCode}).`);
      }
      setPendingPhotoBlob(null);
      setPendingPhotoPreview(null);
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Could not save member record. Check branch permissions and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async () => {
    if (!transferTarget || !transferBranchId) return;
    setSaving(true);
    try {
      await transferMember(
        profile,
        transferTarget,
        transferBranchId,
        branchName(transferBranchId),
        transferReason
      );
      toast.success(
        `Transferred ${transferTarget.firstName} to ${branchName(transferBranchId)}.`
      );
      setTransferTarget(null);
      setTransferBranchId('');
      setTransferReason('');
      await onRefresh();
    } catch {
      toast.error('Transfer failed. Only headquarters administrators can transfer across branches.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (m: Member) => {
    try {
      await setMemberStatus(profile, m, m.status === 'archived' ? 'active' : 'archived');
      toast.success(
        `${m.firstName} ${m.lastName} marked as ${m.status === 'archived' ? 'active' : 'archived'}.`
      );
      await onRefresh();
    } catch {
      toast.error('Unable to update member status.');
    }
  };

  const handleRunAttendanceCheck = async () => {
    setRunningAutomation(true);
    try {
      const res = await triggerAttendanceAutomationsRun({
        actor: profile,
        branchId: selectedBranchId,
        churchName: church?.name,
        branches,
        members,
      });
      if (!res.ok) {
        toast.error(res.error || 'Could not evaluate attendance automation rules.');
        return;
      }
      toast.success(
        `Attendance check (${res.evaluatedCount} active evaluated): ${res.oneMonthCount} 1-month follow-up(s) (${res.sentCount} sent, ${res.queuedCount} queued) · ${res.threeMonthInactivatedCount} 3-month auto-inactivated.`
      );
      await onRefresh();
    } catch {
      toast.error('Failed to run attendance automation check.');
    } finally {
      setRunningAutomation(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `gracelove-members-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Member Code', 'First Name', 'Last Name', 'Branch', 'Gender', 'Phone', 'Email', 'Status', 'Joined', 'Last Attended'],
      filtered.map((m) => [
        m.memberCode,
        m.firstName,
        m.lastName,
        branchName(m.branchId),
        m.gender,
        m.phone || '',
        m.email || '',
        m.status,
        m.joinDate || '',
        m.lastAttendedAt ? m.lastAttendedAt.slice(0, 10) : '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Members' },
        ]}
        title="Members"
        description={`${filtered.length} records · ${activeCount} active members across your authorized branch scope.`}
        actions={
          activeTab === 'directory' ? (
            <>
              {allowExport && filtered.length > 0 && (
                <Button variant="outline" onClick={handleExport}>
                  <Download className="h-4 w-4" />
                  Export CSV
                </Button>
              )}
              {canWrite && branches.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => void handleRunAttendanceCheck()}
                  disabled={runningAutomation}
                  title="Evaluate 30-day missed-you follow-ups and 90-day inactivity rules"
                >
                  <Clock className="h-4 w-4" />
                  {runningAutomation ? 'Checking…' : 'Run Attendance Check'}
                </Button>
              )}
              {canQr && onOpenRegistrationCenter && branches.length > 0 && (
                <Button variant="outline" onClick={() => onOpenRegistrationCenter('batch')}>
                  <QrCode className="h-4 w-4" />
                  QR Registration
                </Button>
              )}
              {canWrite && branches.length > 0 && (
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Add Member
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <div className="inline-flex items-center p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2]">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
            activeTab === 'directory'
              ? 'bg-white text-[#06602B] shadow-xs'
              : 'text-[#64748B] hover:text-[#172B18]'
          }`}
        >
          <UsersRound className="h-3.5 w-3.5" />
          Member Directory
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('growth')}
          className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
            activeTab === 'growth'
              ? 'bg-white text-[#06602B] shadow-xs'
              : 'text-[#64748B] hover:text-[#172B18]'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          Spiritual Pipeline &amp; Workers
        </button>
      </div>

      {activeTab === 'growth' ? (
        <SpiritualGrowthWorkspace
          profile={profile}
          branches={branches}
          selectedBranchId={selectedBranchId}
          members={members}
          onOpenMemberGrowth={(member, currentGrowth) =>
            setGrowthTarget({ member, initialGrowth: currentGrowth })
          }
          refreshSignal={growthRefreshSignal}
        />
      ) : (
        <>
          {/* Filter Toolbar */}
          <div className="glc-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, member ID, phone, or email…"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] focus:bg-white text-sm text-[#172B18] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
          />
        </div>
        <div className="inline-flex items-center p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] self-start md:self-auto">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === f.id
                  ? 'bg-white text-[#06602B] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B18]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Members Table */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] text-[#06602B] flex items-center justify-center">
              <UsersRound className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-[#172B18]">No members recorded yet</h2>
            <p className="mt-1 text-sm text-[#64748B] max-w-md mx-auto">
              Register church members directly to start tracking ministries, attendance, and branch transfers.
            </p>
            {canWrite && branches.length > 0 && (
              <div className="mt-5">
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Register First Member
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-4 py-3.5">Member ID</th>
                  <th className="px-4 py-3.5">Branch</th>
                  <th className="px-4 py-3.5">Contact</th>
                  <th className="px-4 py-3.5">Last Attended</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F5F7F5]/75 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <UserAvatar
                          src={m.photoURL}
                          name={`${m.firstName} ${m.lastName}`}
                          seed={m.id}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#172B18] whitespace-nowrap truncate">
                            {m.firstName} {m.lastName}
                          </p>
                          <p className="text-xs text-[#64748B] capitalize truncate">
                            {m.gender}
                            {m.familyGroup ? ` · ${m.familyGroup}` : ''}
                            {m.registrationSource ? ` · ${m.registrationSource.replace('_', ' ')}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium text-[#172B18] tabular-nums whitespace-nowrap">
                      {m.memberCode}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#172B18] whitespace-nowrap">
                      {branchName(m.branchId)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#64748B] whitespace-nowrap">
                      {m.phone || m.email || 'Not provided'}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="text-xs text-[#172B18] tabular-nums">
                        {m.lastAttendedAt ? formatDateOnly(m.lastAttendedAt) : 'Not recorded'}
                      </p>
                      {m.oneMonthFollowupSentAt && (
                        <p className="text-[11px] text-[#8A6100]">
                          1m follow-up sent {formatDateOnly(m.oneMonthFollowupSentAt)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold capitalize ${
                          m.status === 'active'
                            ? 'text-[#06602B]'
                            : m.status === 'inactive'
                            ? 'text-[#8A6100]'
                            : 'text-[#64748B]'
                        }`}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setPrintingMember(m)}
                          title="Print member record"
                          className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] cursor-pointer"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setGrowthTarget({ member: m })}
                          title="Spiritual pipeline, worker evaluation & follow-up logs"
                          aria-label={`Growth profile for ${m.firstName} ${m.lastName}`}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] cursor-pointer"
                        >
                          <Compass className="h-4 w-4" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            title="Edit member"
                            className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                        )}
                        {hq && allBranches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferTarget(m);
                              const other = allBranches.find((b) => b.branchId !== m.branchId && b.status === 'active');
                              setTransferBranchId(other?.branchId || '');
                            }}
                            title="Transfer branch"
                            className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#FFF8E3] hover:text-[#8A6100] cursor-pointer"
                          >
                            <ArrowLeftRight className="h-4 w-4" />
                          </button>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => void handleArchive(m)}
                            title={m.status === 'archived' ? 'Restore member' : 'Archive member'}
                            className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] cursor-pointer"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* Spiritual Growth, Worker Evaluation & Pastoral Follow-Up Modal */}
      <MemberGrowthDrawerModal
        open={Boolean(growthTarget)}
        onClose={() => setGrowthTarget(null)}
        profile={profile}
        member={growthTarget?.member || null}
        initialGrowth={growthTarget?.initialGrowth}
        onSaved={() => {
          setGrowthRefreshSignal((n) => n + 1);
          void onRefresh();
        }}
      />

      {/* Add / Edit Member Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.firstName} ${editing.lastName}` : 'Register New Member'}
        description="Official member profile stored under GraceLove Chapel’s branch-isolated registry."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="glc-member-form" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Register Member'}
            </Button>
          </>
        }
      >
        <form id="glc-member-form" onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4" noValidate>
          <div className="sm:col-span-2 rounded-xl border border-[#E2E8E2] bg-[#FBFCFB] p-4">
            <p className="text-xs font-semibold text-[#172B18] mb-3">
              Member Profile Photograph
            </p>
            <ProfilePhotoUploader
              name={`${values.firstName} ${values.lastName}`.trim() || 'New Member'}
              currentPhotoURL={editing ? values.photoURL || editing.photoURL : undefined}
              currentStoragePath={editing ? values.photoStoragePath || editing.photoStoragePath : undefined}
              pendingPreviewUrl={!editing ? pendingPhotoPreview : undefined}
              ownerType={editing ? 'member' : undefined}
              ownerId={editing?.id}
              branchId={editing?.branchId || values.branchId}
              size="lg"
              compact
              onPendingBlobChange={
                !editing
                  ? (blob, previewUrl) => {
                      setPendingPhotoBlob(blob);
                      setPendingPhotoPreview(previewUrl);
                    }
                  : undefined
              }
              onUploaded={
                editing
                  ? async ({ photoURL, photoStoragePath }) => {
                      await saveMemberProfilePhoto({
                        actor: profile,
                        member: editing,
                        photoURL,
                        photoStoragePath,
                      });
                      setValues((p) => ({ ...p, photoURL, photoStoragePath }));
                      setEditing((prev) =>
                        prev ? { ...prev, photoURL, photoStoragePath } : prev
                      );
                      await onRefresh();
                      toast.success('Member profile photograph updated.');
                    }
                  : undefined
              }
              onRemoved={
                editing
                  ? async () => {
                      await removeMemberProfilePhoto({
                        actor: profile,
                        member: editing,
                      });
                      setValues((p) => ({ ...p, photoURL: '', photoStoragePath: '' }));
                      setEditing((prev) =>
                        prev ? { ...prev, photoURL: '', photoStoragePath: '' } : prev
                      );
                      await onRefresh();
                      toast.success('Member profile photograph removed.');
                    }
                  : undefined
              }
            />
          </div>

          {duplicateMatch && duplicateMatch.matchedMember && (
            <div className="sm:col-span-2 flex items-start gap-2.5 rounded-xl border border-[#FEBF29]/60 bg-[#FFF8E3] px-3.5 py-2.5 text-xs text-[#8A6100]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Possible duplicate in this branch</p>
                <p className="mt-0.5">
                  Matches {duplicateMatch.matchedMember.firstName} {duplicateMatch.matchedMember.lastName}{' '}
                  ({duplicateMatch.matchedMember.memberCode}) by {duplicateMatch.reason || 'contact details'}.
                </p>
              </div>
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Branch *</label>
            <select
              disabled={Boolean(editing)}
              value={values.branchId}
              onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))}
              className={inputClass}
            >
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>{b.name}</option>
              ))}
            </select>
            {errors.branchId && <p className="mt-1 text-xs text-[#B91C1C]">{errors.branchId}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">First Name *</label>
            <input
              type="text"
              value={values.firstName}
              onChange={(e) => setValues((p) => ({ ...p, firstName: e.target.value }))}
              className={inputClass}
            />
            {errors.firstName && <p className="mt-1 text-xs text-[#B91C1C]">{errors.firstName}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Last Name *</label>
            <input
              type="text"
              value={values.lastName}
              onChange={(e) => setValues((p) => ({ ...p, lastName: e.target.value }))}
              className={inputClass}
            />
            {errors.lastName && <p className="mt-1 text-xs text-[#B91C1C]">{errors.lastName}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Gender</label>
            <select
              value={values.gender}
              onChange={(e) => setValues((p) => ({ ...p, gender: e.target.value as MemberGender }))}
              className={inputClass}
            >
              <option value="unspecified">Prefer not to specify</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Membership Status</label>
            <select
              value={values.status}
              onChange={(e) => setValues((p) => ({ ...p, status: e.target.value as MemberStatus }))}
              className={inputClass}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Telephone</label>
            <input
              type="tel"
              value={values.phone}
              onChange={(e) => setValues((p) => ({ ...p, phone: e.target.value }))}
              placeholder="+233 ..."
              className={inputClass}
            />
            {errors.phone && <p className="mt-1 text-xs text-[#B91C1C]">{errors.phone}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Email</label>
            <input
              type="email"
              value={values.email}
              onChange={(e) => setValues((p) => ({ ...p, email: e.target.value }))}
              placeholder="member@example.org"
              className={inputClass}
            />
            {errors.email && <p className="mt-1 text-xs text-[#B91C1C]">{errors.email}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Date of Birth</label>
            <input
              type="date"
              value={values.dateOfBirth}
              onChange={(e) => setValues((p) => ({ ...p, dateOfBirth: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Join Date</label>
            <input
              type="date"
              value={values.joinDate}
              onChange={(e) => setValues((p) => ({ ...p, joinDate: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">
              Last Attended Date
            </label>
            <input
              type="date"
              value={values.lastAttendedAt || ''}
              onChange={(e) => setValues((p) => ({ ...p, lastAttendedAt: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Household / Family Group</label>
            <input
              type="text"
              value={values.familyGroup}
              onChange={(e) => setValues((p) => ({ ...p, familyGroup: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Occupation</label>
            <input
              type="text"
              value={values.occupation}
              onChange={(e) => setValues((p) => ({ ...p, occupation: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Residential Address</label>
            <input
              type="text"
              value={values.address}
              onChange={(e) => setValues((p) => ({ ...p, address: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Emergency Contact</label>
            <input
              type="text"
              value={values.emergencyContact}
              onChange={(e) => setValues((p) => ({ ...p, emergencyContact: e.target.value }))}
              placeholder="Name & telephone"
              className={inputClass}
            />
          </div>

          {showPastoralNotes && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Pastoral / Administrative Notes</label>
              <textarea
                rows={2}
                value={values.notes}
                onChange={(e) => setValues((p) => ({ ...p, notes: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
              />
            </div>
          )}
        </form>
      </Modal>

      {/* Transfer Member Modal */}
      <Modal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title={transferTarget ? `Transfer ${transferTarget.firstName} ${transferTarget.lastName}` : 'Transfer Member'}
        description="Creates an immutable branch transfer record and preserves member history."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setTransferTarget(null)} disabled={saving}>Cancel</Button>
            <Button onClick={() => void handleTransfer()} disabled={saving || !transferBranchId}>
              {saving ? 'Transferring…' : 'Confirm Transfer'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[#64748B]">
            Current branch: <strong className="text-[#172B18]">{transferTarget ? branchName(transferTarget.branchId) : ''}</strong>
          </p>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Destination Branch</label>
            <select
              value={transferBranchId}
              onChange={(e) => setTransferBranchId(e.target.value)}
              className={inputClass}
            >
              <option value="">Select destination branch…</option>
              {allBranches
                .filter((b) => b.branchId !== transferTarget?.branchId && b.status === 'active')
                .map((b) => (
                  <option key={b.branchId} value={b.branchId}>{b.name} ({b.code})</option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Transfer Reason (optional)</label>
            <textarea
              rows={2}
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              placeholder="e.g. Relocation, campus graduation…"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] text-sm focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            />
          </div>
        </div>
      </Modal>

      {/* Printable Member Record */}
      <Modal
        open={Boolean(printingMember)}
        onClose={() => setPrintingMember(null)}
        title="Member Record Card"
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setPrintingMember(null)}>Close</Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </Button>
          </>
        }
      >
        {printingMember && (
          <div className="print-surface border border-[#E2E8E2] rounded-xl p-6 bg-white space-y-5">
            <div className="flex items-center justify-between gap-4 pb-4 border-b-2 border-[#06602B]">
              <div>
                <BrandLogo src={church?.logoUrl} size="md" />
                <p className="text-xs text-[#64748B] mt-1">{church?.tagline || CHURCH_TAGLINE}</p>
              </div>
              <div className="flex items-center gap-3.5 text-right">
                <div>
                  <p className="text-xs font-semibold text-[#06602B]">Member Profile</p>
                  <p className="text-lg font-bold text-[#172B18]">{printingMember.firstName} {printingMember.lastName}</p>
                  <p className="text-xs text-[#64748B] tabular-nums">{printingMember.memberCode}</p>
                </div>
                <UserAvatar
                  src={printingMember.photoURL}
                  name={`${printingMember.firstName} ${printingMember.lastName}`}
                  seed={printingMember.id}
                  size="lg"
                  ring="green"
                />
              </div>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              {[
                ['Branch', branchName(printingMember.branchId)],
                ['Status', printingMember.status],
                ['Phone', printingMember.phone || 'Not provided'],
                ['Email', printingMember.email || 'Not provided'],
                ['Gender', printingMember.gender],
                ['Date of Birth', formatDateOnly(printingMember.dateOfBirth)],
                ['Joined', formatDateOnly(printingMember.joinDate)],
                ['Household', printingMember.familyGroup || 'Not specified'],
              ].map(([k, v]) => (
                <div key={k} className="pb-2 border-b border-[#E2E8E2]">
                  <dt className="text-xs text-[#64748B]">{k}</dt>
                  <dd className="font-medium text-[#172B18] capitalize mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[11px] text-[#64748B]">{church?.name || CHURCH_NAME} — Official Member Registry</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
