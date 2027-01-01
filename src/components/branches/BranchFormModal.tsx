import { useEffect, useState, type FormEvent } from 'react';
import { generateBranchCode, findDuplicateBranch } from '../../lib/branchUtils';
import { validateBranchForm, type FieldErrors } from '../../lib/validation';
import type { Branch, BranchFormValues, BranchStatus } from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface BranchFormModalProps {
  open: boolean;
  onClose: () => void;
  existingBranches: Branch[];
  editingBranch: Branch | null;
  isHqAdmin: boolean;
  onSubmit: (values: BranchFormValues) => Promise<void>;
}

const EMPTY_VALUES: BranchFormValues = {
  name: '',
  code: '',
  location: '',
  address: '',
  contactNumber: '',
  email: '',
  pastorName: '',
  adminName: '',
  openingDate: '',
  status: 'active',
  logoUrl: '',
  notes: '',
};

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5] dark:disabled:bg-[#0D1711] disabled:text-[#64748B] dark:disabled:text-[#7D9587] transition-colors';

export function BranchFormModal({
  open,
  onClose,
  existingBranches,
  editingBranch,
  isHqAdmin,
  onSubmit,
}: BranchFormModalProps) {
  const [values, setValues] = useState<BranchFormValues>(EMPTY_VALUES);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<keyof BranchFormValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingBranch) {
      setValues({
        name: editingBranch.name,
        code: editingBranch.code,
        location: editingBranch.location || '',
        address: editingBranch.address || '',
        contactNumber: editingBranch.contactNumber || '',
        email: editingBranch.email || '',
        pastorName: editingBranch.pastorName || '',
        adminName: editingBranch.adminName || '',
        openingDate: editingBranch.openingDate || '',
        status: editingBranch.status,
        logoUrl: editingBranch.logoUrl || '',
        notes: editingBranch.notes || '',
      });
      setCodeManuallyEdited(true);
    } else {
      setValues(EMPTY_VALUES);
      setCodeManuallyEdited(false);
    }
    setErrors({});
    setFormError(null);
  }, [open, editingBranch]);

  const handleNameChange = (name: string) => {
    setValues((prev) => {
      const next = { ...prev, name };
      if (!editingBranch && !codeManuallyEdited && name.trim().length >= 2) {
        const codes = existingBranches.map((b) => b.code);
        next.code = generateBranchCode(name, codes);
      } else if (!editingBranch && !codeManuallyEdited && !name.trim()) {
        next.code = '';
      }
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalized: BranchFormValues = {
      ...values,
      code: values.code.trim().toUpperCase(),
    };

    const validationErrors = validateBranchForm(normalized);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const dup = findDuplicateBranch(
      existingBranches,
      normalized.name,
      normalized.code,
      editingBranch?.branchId
    );
    if (dup) {
      setErrors({
        [dup.field]:
          dup.field === 'name'
            ? `A branch named "${dup.existingName}" already exists.`
            : `Branch code "${normalized.code}" is already assigned to ${dup.existingName}.`,
      });
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await onSubmit(normalized);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save branch. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isTier2Only = Boolean(editingBranch && !isHqAdmin);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingBranch ? `Edit ${editingBranch.name}` : 'Add New Branch'}
      description={
        editingBranch
          ? isTier2Only
            ? 'You may update operational contact, address, and leadership details for your assigned branch.'
            : 'Update branch profile details. Changes take effect immediately across the entire website.'
          : 'Register a new GraceLove Chapel branch. Optional details can be left blank until configured.'
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="glc-branch-form" disabled={submitting}>
            {submitting
              ? 'Saving…'
              : editingBranch
              ? 'Save Changes'
              : 'Create Branch'}
          </Button>
        </>
      }
    >
      <form id="glc-branch-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-6" noValidate>
        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
          >
            {formError}
          </div>
        )}

        {/* Section 1: Identity & Status */}
        <section className="space-y-4">
          <div className="border-b border-[#E2E8E2] dark:border-[#20372A] pb-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
              1. Identity & Status
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="branch-name" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Name <span className="text-[#B91C1C] dark:text-[#FCA5A5]">*</span>
              </label>
              <input
                id="branch-name"
                type="text"
                required
                disabled={isTier2Only}
                value={values.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Accra Central Branch"
                className={inputClass}
              />
              {errors.name && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="branch-code" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Code <span className="text-[#B91C1C] dark:text-[#FCA5A5]">*</span>
              </label>
              <input
                id="branch-code"
                type="text"
                required
                disabled={isTier2Only}
                value={values.code}
                onChange={(e) => {
                  setCodeManuallyEdited(true);
                  setValues((p) => ({ ...p, code: e.target.value.toUpperCase() }));
                }}
                placeholder="Auto-generated (e.g. GLC-ACC)"
                className={inputClass}
              />
              {errors.code ? (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.code}</p>
              ) : (
                <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                  Automatically generated from name or custom uppercase code.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="branch-status" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Status
              </label>
              <select
                id="branch-status"
                disabled={isTier2Only}
                value={values.status}
                onChange={(e) =>
                  setValues((p) => ({ ...p, status: e.target.value as BranchStatus }))
                }
                className={inputClass}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </select>
              {errors.status && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.status}</p>}
            </div>

            <div>
              <label htmlFor="branch-opening-date" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Opening Date
              </label>
              <input
                id="branch-opening-date"
                type="date"
                disabled={isTier2Only}
                value={values.openingDate}
                onChange={(e) => setValues((p) => ({ ...p, openingDate: e.target.value }))}
                className={inputClass}
              />
              {errors.openingDate && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.openingDate}</p>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Location & Contact */}
        <section className="space-y-4">
          <div className="border-b border-[#E2E8E2] dark:border-[#20372A] pb-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
              2. Location & Contact
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="branch-location" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Location / Area
              </label>
              <input
                id="branch-location"
                type="text"
                value={values.location}
                onChange={(e) => setValues((p) => ({ ...p, location: e.target.value }))}
                placeholder="City or neighbourhood (optional)"
                className={inputClass}
              />
              {errors.location && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.location}</p>}
            </div>

            <div>
              <label htmlFor="branch-address" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Physical Address
              </label>
              <input
                id="branch-address"
                type="text"
                value={values.address}
                onChange={(e) => setValues((p) => ({ ...p, address: e.target.value }))}
                placeholder="Street, landmark, or digital address"
                className={inputClass}
              />
              {errors.address && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.address}</p>}
            </div>

            <div>
              <label htmlFor="branch-phone" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Contact Telephone
              </label>
              <input
                id="branch-phone"
                type="tel"
                value={values.contactNumber}
                onChange={(e) => setValues((p) => ({ ...p, contactNumber: e.target.value }))}
                placeholder="+233 ..."
                className={inputClass}
              />
              {errors.contactNumber && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.contactNumber}</p>
              )}
            </div>

            <div>
              <label htmlFor="branch-email" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Email
              </label>
              <input
                id="branch-email"
                type="email"
                value={values.email}
                onChange={(e) => setValues((p) => ({ ...p, email: e.target.value }))}
                placeholder="branch@example.org"
                className={inputClass}
              />
              {errors.email && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.email}</p>}
            </div>
          </div>
        </section>

        {/* Section 3: Leadership & Notes */}
        <section className="space-y-4">
          <div className="border-b border-[#E2E8E2] dark:border-[#20372A] pb-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
              3. Leadership & Notes
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="branch-pastor" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Pastor
              </label>
              <input
                id="branch-pastor"
                type="text"
                value={values.pastorName}
                onChange={(e) => setValues((p) => ({ ...p, pastorName: e.target.value }))}
                placeholder="Assigned pastor name (optional)"
                className={inputClass}
              />
              {errors.pastorName && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.pastorName}</p>
              )}
            </div>

            <div>
              <label htmlFor="branch-admin" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Branch Administrator
              </label>
              <input
                id="branch-admin"
                type="text"
                value={values.adminName}
                onChange={(e) => setValues((p) => ({ ...p, adminName: e.target.value }))}
                placeholder="Assigned administrator name (optional)"
                className={inputClass}
              />
              {errors.adminName && (
                <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.adminName}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="branch-logo-url" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Optional Branch Image URL
              </label>
              <input
                id="branch-logo-url"
                type="url"
                disabled={isTier2Only}
                value={values.logoUrl}
                onChange={(e) => setValues((p) => ({ ...p, logoUrl: e.target.value }))}
                placeholder="https://... (optional)"
                className={inputClass}
              />
              {errors.logoUrl && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.logoUrl}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="branch-notes" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Administrative Notes
              </label>
              <textarea
                id="branch-notes"
                rows={3}
                value={values.notes}
                onChange={(e) => setValues((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Optional service notes or administrative instructions…"
                className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
              />
              {errors.notes && <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{errors.notes}</p>}
            </div>
          </div>
        </section>
      </form>
    </Modal>
  );
}
