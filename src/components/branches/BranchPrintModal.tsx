import { Printer } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { formatDateOnly, formatTimestamp } from '../../lib/utils';
import type { Branch, Church } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface BranchPrintModalProps {
  branch: Branch | null;
  church: Church | null;
  onClose: () => void;
}

export function BranchPrintModal({ branch, church, onClose }: BranchPrintModalProps) {
  if (!branch) return null;

  const fields = [
    { label: 'Branch Code', value: branch.code },
    { label: 'Status', value: branch.status.charAt(0).toUpperCase() + branch.status.slice(1) },
    { label: 'Location / Area', value: branch.location || 'Not configured' },
    { label: 'Physical Address', value: branch.address || 'Not configured' },
    { label: 'Contact Telephone', value: branch.contactNumber || 'Not configured' },
    { label: 'Branch Email', value: branch.email || 'Not configured' },
    { label: 'Branch Pastor', value: branch.pastorName || 'Not assigned' },
    { label: 'Branch Administrator', value: branch.adminName || 'Not assigned' },
    { label: 'Opening Date', value: formatDateOnly(branch.openingDate) },
    { label: 'Last Updated', value: formatTimestamp(branch.updatedAt) },
  ];

  return (
    <Modal
      open={Boolean(branch)}
      onClose={onClose}
      title="Printable Branch Profile"
      description="Formatted with GraceLove Chapel official branding for print or PDF export."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print / Save as PDF
          </Button>
        </>
      }
    >
      <div className="print-surface border border-[#E2E8E2] rounded-xl p-6 sm:p-8 bg-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b-2 border-[#06602B]">
          <div>
            <BrandLogo src={church?.logoUrl} size="md" />
            <p className="mt-1 text-xs text-[#64748B]">
              {church?.tagline || CHURCH_TAGLINE}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold text-[#06602B]">Official Branch Record</p>
            <p className="text-lg font-bold text-[#172B18] mt-0.5">{branch.name}</p>
            <p className="text-xs text-[#64748B] tabular-nums">{branch.code}</p>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          {fields.map((item) => (
            <div key={item.label} className="pb-3 border-b border-[#E2E8E2]">
              <dt className="text-xs text-[#64748B]">{item.label}</dt>
              <dd className="mt-1 text-sm font-medium text-[#172B18] break-words">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>

        {branch.notes && (
          <div className="mt-5">
            <p className="text-xs text-[#64748B]">Administrative Notes</p>
            <p className="mt-1 text-sm text-[#172B18] leading-relaxed">{branch.notes}</p>
          </div>
        )}

        <div className="mt-8 pt-4 border-t border-[#E2E8E2] flex items-center justify-between text-[11px] text-[#64748B]">
          <span>{church?.name || CHURCH_NAME} — Multi-Branch ChMS</span>
          <span>Printed {new Intl.DateTimeFormat('en-GH', { dateStyle: 'medium' }).format(new Date())}</span>
        </div>
      </div>
    </Modal>
  );
}
