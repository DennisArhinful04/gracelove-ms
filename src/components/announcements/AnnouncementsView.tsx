import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  Edit3,
  ExternalLink,
  Megaphone,
  Pin,
  Plus,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_PRIORITY_LABELS,
  filterVisibleAnnouncements,
} from '../../lib/phase56Utils';
import { validateAnnouncementForm } from '../../lib/phase56Validation';
import { canManageAnnouncements, canPublishChurchWideAnnouncement } from '../../lib/rbac';
import { formatDateOnly } from '../../lib/utils';
import type { FieldErrors } from '../../lib/validation';
import {
  createAnnouncement,
  setAnnouncementStatus,
  updateAnnouncement,
} from '../../services/phase5Service';
import type {
  Announcement,
  AnnouncementFormValues,
  AnnouncementPriority,
  AnnouncementStatus,
  Branch,
  Department,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface AnnouncementsViewProps {
  profile: UserProfile;
  branches: Branch[];
  allBranches: Branch[];
  departments: Department[];
  selectedBranchId: string;
  announcements: Announcement[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5] disabled:text-[#64748B]';

export function AnnouncementsView({
  profile,
  branches,
  allBranches,
  departments,
  selectedBranchId,
  announcements,
  loading,
  onRefresh,
}: AnnouncementsViewProps) {
  const canWrite = canManageAnnouncements(profile);
  const canPublishGlobal = canPublishChurchWideAnnouncement(profile);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'draft' | 'archived'>('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<keyof AnnouncementFormValues>>({});

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID
      ? selectedBranchId
      : canPublishGlobal
      ? 'all'
      : branches[0]?.branchId || '';

  const [values, setValues] = useState<AnnouncementFormValues>({
    branchId: defaultBranchId,
    departmentName: '',
    title: '',
    body: '',
    category: ANNOUNCEMENT_CATEGORIES[0],
    priority: 'normal',
    status: 'published',
    publishDate: new Date().toISOString().slice(0, 10),
    expiresAt: '',
    attachmentUrl: '',
    pinned: false,
  });

  const branchName = (branchId: string) => {
    if (branchId === 'all') return 'All Branches (Church-Wide)';
    return allBranches.find((b) => b.branchId === branchId)?.name || branchId;
  };

  const filtered = useMemo(() => {
    const base = filterVisibleAnnouncements(
      announcements,
      selectedBranchId,
      statusFilter === 'archived'
    );
    const q = search.trim().toLowerCase();
    return base.filter((a) => {
      if (statusFilter === 'active' && a.status !== 'published') return false;
      if (statusFilter === 'draft' && a.status !== 'draft') return false;
      if (statusFilter === 'archived' && a.status !== 'archived') return false;
      if (!q) return true;
      return [a.title, a.body, a.category, a.departmentName || '', a.createdByName]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [announcements, selectedBranchId, statusFilter, search]);

  const openCreate = () => {
    setEditing(null);
    setValues({
      branchId: defaultBranchId,
      departmentName: '',
      title: '',
      body: '',
      category: ANNOUNCEMENT_CATEGORIES[0],
      priority: 'normal',
      status: 'published',
      publishDate: new Date().toISOString().slice(0, 10),
      expiresAt: '',
      attachmentUrl: '',
      pinned: false,
    });
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (item: Announcement) => {
    setEditing(item);
    setValues({
      branchId: item.branchId,
      departmentName: item.departmentName || '',
      title: item.title,
      body: item.body,
      category: item.category,
      priority: item.priority,
      status: item.status,
      publishDate: item.publishDate,
      expiresAt: item.expiresAt || '',
      attachmentUrl: item.attachmentUrl || '',
      pinned: item.pinned,
    });
    setErrors({});
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAnnouncementForm(values);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateAnnouncement(profile, editing, values);
        toast.success(`Updated "${values.title}".`);
      } else {
        await createAnnouncement(profile, values);
        toast.success(
          values.status === 'published'
            ? `Published "${values.title}" and sent in-app notification.`
            : `Saved draft "${values.title}".`
        );
      }
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Unable to save announcement. Confirm your role and branch scope.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (item: Announcement) => {
    const next: AnnouncementStatus = item.status === 'archived' ? 'published' : 'archived';
    try {
      await setAnnouncementStatus(profile, item, next);
      toast.success(
        next === 'archived'
          ? `Archived "${item.title}".`
          : `Restored "${item.title}" to published notices.`
      );
      await onRefresh();
    } catch {
      toast.error('Unable to update announcement status.');
    }
  };

  const canEditItem = (item: Announcement) => {
    if (!canWrite) return false;
    if (item.branchId === 'all') return canPublishGlobal;
    return true;
  };

  const deptSuggestions = useMemo(
    () =>
      Array.from(
        new Set(
          departments
            .filter((d) => values.branchId === 'all' || d.branchId === values.branchId)
            .map((d) => d.name)
        )
      ),
    [departments, values.branchId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18]">
            Announcements & Communications
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Targeted church-wide, branch-level, and department notices synced directly to the in-app notification centre.
          </p>
        </div>

        {canWrite && (
          <Button onClick={openCreate} className="shrink-0">
            <Plus className="h-4 w-4" />
            New Announcement
          </Button>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="glc-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notices, category, or department…"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8E2] bg-[#F5F7F5] focus:bg-white text-sm text-[#172B18] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
          />
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[#F5F7F5] border border-[#E2E8E2] self-start md:self-auto">
          {([
            { id: 'active', label: 'Published' },
            { id: 'draft', label: 'Drafts' },
            { id: 'archived', label: 'Archived' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white text-[#06602B] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B18]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Channel Readiness Note */}
      <div className="rounded-xl border border-[#E2E8E2] bg-[#FAFBFA] px-4 py-3 text-xs text-[#64748B]">
        Published announcements trigger live portal notifications immediately for authorized accounts in the targeted branch scope. External SMS, email, and WhatsApp dispatch channels remain unconfigured until a verified provider is connected.
      </div>

      {/* Announcements List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glc-card h-28 animate-pulse bg-white" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glc-card p-12 text-center">
          <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] text-[#06602B] flex items-center justify-center">
            <Megaphone className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18]">
            No {statusFilter === 'active' ? 'published' : statusFilter} announcements
          </h2>
          <p className="mt-1 text-sm text-[#64748B] max-w-md mx-auto">
            Publish verified notices for Duase Branch, KNUST Branch, or the entire church to keep leaders aligned.
          </p>
          {canWrite && statusFilter === 'active' && (
            <div className="mt-5">
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Publish First Notice
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className={`glc-card p-5 transition-colors ${
                item.pinned ? 'border-l-4 border-l-[#FEBF29]' : ''
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {item.pinned && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#8A6100]">
                        <Pin className="h-3.5 w-3.5" />
                        Pinned
                      </span>
                    )}
                    <span
                      className={`font-semibold ${
                        item.priority === 'urgent'
                          ? 'text-[#B91C1C]'
                          : item.priority === 'important'
                          ? 'text-[#8A6100]'
                          : 'text-[#06602B]'
                      }`}
                    >
                      {ANNOUNCEMENT_PRIORITY_LABELS[item.priority]}
                    </span>
                    <span className="text-[#64748B]">{item.category}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="font-medium text-[#172B18]">{branchName(item.branchId)}</span>
                    {item.departmentName && (
                      <>
                        <span className="text-[#64748B]">·</span>
                        <span className="text-[#64748B]">{item.departmentName}</span>
                      </>
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-[#172B18]">{item.title}</h2>
                  <p className="text-sm text-[#64748B] whitespace-pre-line leading-relaxed max-w-4xl">
                    {item.body}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-[#64748B]">
                    <span className="tabular-nums">
                      Published {formatDateOnly(item.publishDate)}
                      {item.expiresAt ? ` · Expires ${formatDateOnly(item.expiresAt)}` : ''}
                    </span>
                    <span>By {item.createdByName}</span>
                    {item.attachmentUrl && (
                      <a
                        href={item.attachmentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#06602B] hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        View Attachment
                      </a>
                    )}
                  </div>
                </div>

                {canEditItem(item) && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      title="Edit announcement"
                      className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#ECF4EF] hover:text-[#06602B] cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleArchiveToggle(item)}
                      title={item.status === 'archived' ? 'Restore notice' : 'Archive notice'}
                      className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#F5F7F5] hover:text-[#172B18] cursor-pointer"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Announcement Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Announcement' : 'Publish Announcement'}
        description="Published notices automatically appear in the notification centre for matching branch scopes."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="glc-announcement-form" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : values.status === 'published' ? 'Publish Notice' : 'Save Draft'}
            </Button>
          </>
        }
      >
        <form
          id="glc-announcement-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          noValidate
        >
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Target Scope *</label>
            <select
              disabled={Boolean(editing)}
              value={values.branchId}
              onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))}
              className={inputClass}
            >
              {canPublishGlobal && <option value="all">All Branches (Church-Wide)</option>}
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.name}
                </option>
              ))}
            </select>
            {errors.branchId && <p className="mt-1 text-xs text-[#B91C1C]">{errors.branchId}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Department (optional)</label>
            <input
              type="text"
              list="glc-dept-suggestions"
              value={values.departmentName}
              onChange={(e) => setValues((p) => ({ ...p, departmentName: e.target.value }))}
              placeholder="e.g. Choir, Youth Ministry"
              className={inputClass}
            />
            <datalist id="glc-dept-suggestions">
              {deptSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Headline / Title *</label>
            <input
              type="text"
              value={values.title}
              onChange={(e) => setValues((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Combined Thanksgiving Service Schedule"
              className={inputClass}
            />
            {errors.title && <p className="mt-1 text-xs text-[#B91C1C]">{errors.title}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Category</label>
            <select
              value={values.category}
              onChange={(e) => setValues((p) => ({ ...p, category: e.target.value }))}
              className={inputClass}
            >
              {ANNOUNCEMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Priority</label>
            <select
              value={values.priority}
              onChange={(e) =>
                setValues((p) => ({ ...p, priority: e.target.value as AnnouncementPriority }))
              }
              className={inputClass}
            >
              <option value="normal">Normal</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Publish Date *</label>
            <input
              type="date"
              value={values.publishDate}
              onChange={(e) => setValues((p) => ({ ...p, publishDate: e.target.value }))}
              className={inputClass}
            />
            {errors.publishDate && <p className="mt-1 text-xs text-[#B91C1C]">{errors.publishDate}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Expiry Date (optional)</label>
            <input
              type="date"
              value={values.expiresAt}
              onChange={(e) => setValues((p) => ({ ...p, expiresAt: e.target.value }))}
              className={inputClass}
            />
            {errors.expiresAt && <p className="mt-1 text-xs text-[#B91C1C]">{errors.expiresAt}</p>}
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Message Body *</label>
            <textarea
              rows={4}
              value={values.body}
              onChange={(e) => setValues((p) => ({ ...p, body: e.target.value }))}
              placeholder="Write the full announcement details…"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
            />
            {errors.body && <p className="mt-1 text-xs text-[#B91C1C]">{errors.body}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Status</label>
            <select
              value={values.status}
              onChange={(e) =>
                setValues((p) => ({ ...p, status: e.target.value as AnnouncementStatus }))
              }
              className={inputClass}
            >
              <option value="published">Published (Live)</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Poster / Document Link (optional)</label>
            <input
              type="url"
              value={values.attachmentUrl}
              onChange={(e) => setValues((p) => ({ ...p, attachmentUrl: e.target.value }))}
              placeholder="https://…"
              className={inputClass}
            />
            {errors.attachmentUrl && <p className="mt-1 text-xs text-[#B91C1C]">{errors.attachmentUrl}</p>}
          </div>

          <label className="sm:col-span-2 flex items-center gap-2.5 text-sm text-[#172B18] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={values.pinned}
              onChange={(e) => setValues((p) => ({ ...p, pinned: e.target.checked }))}
              className="h-4 w-4 accent-[#06602B]"
            />
            <span>Pin this notice to the top of the branch feed</span>
          </label>
        </form>
      </Modal>
    </div>
  );
}
