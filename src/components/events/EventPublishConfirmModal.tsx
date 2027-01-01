import { AlertTriangle, CheckCircle2, Eye, Mail, Send } from 'lucide-react';
import type { EmailProviderStatus } from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface EventPublishConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  onPreviewEmail: () => void;
  busy: boolean;
  mode: 'publish' | 'update' | 'cancel';
  eventTitle: string;
  audienceLabel: string;
  eligibleCount: number;
  skippedNoEmail: number;
  skippedOptedOut: number;
  autoSendEnabled: boolean;
  remindersLabel: string;
  changeSummary?: string[];
  providerStatus: EmailProviderStatus | null;
}

export function EventPublishConfirmModal({
  open,
  onClose,
  onConfirm,
  onPreviewEmail,
  busy,
  mode,
  eventTitle,
  audienceLabel,
  eligibleCount,
  skippedNoEmail,
  skippedOptedOut,
  autoSendEnabled,
  remindersLabel,
  changeSummary,
  providerStatus,
}: EventPublishConfirmModalProps) {
  const title =
    mode === 'cancel'
      ? 'Confirm Event Cancellation & Notice'
      : mode === 'update'
      ? 'Confirm Significant Event Update'
      : 'Confirm Event Publication';

  const ctaLabel =
    mode === 'cancel'
      ? 'Cancel Event & Notify'
      : mode === 'update'
      ? 'Save Update & Notify'
      : autoSendEnabled
      ? 'Publish & Start Campaign'
      : 'Publish Event';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onPreviewEmail} disabled={busy}>
            <Eye className="h-4 w-4" />
            Preview Email
          </Button>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Back
          </Button>
          <Button
            variant={mode === 'cancel' ? 'danger' : 'primary'}
            onClick={() => void onConfirm()}
            loading={busy}
          >
            <Send className="h-4 w-4" />
            {ctaLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#F5F7F5] dark:bg-[#15241B] divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Event</span>
            <span className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] text-right">{eventTitle}</span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Audience</span>
            <span className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] text-right">{audienceLabel}</span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Eligible recipients</span>
            <span className="text-sm font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">
              {eligibleCount} member{eligibleCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Automatic email</span>
            <span className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
              {autoSendEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </div>
          {mode === 'publish' && (
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Reminders</span>
              <span className="text-sm text-[#172B18] dark:text-[#EFF6F1] text-right">{remindersLabel}</span>
            </div>
          )}
        </div>

        {(skippedNoEmail > 0 || skippedOptedOut > 0) && (
          <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
            Privacy & eligibility filter: {skippedNoEmail} skipped without valid email, {skippedOptedOut} skipped due to notification preferences. Each message is sent individually without exposing recipient lists.
          </p>
        )}

        {changeSummary && changeSummary.length > 0 && (
          <div className="rounded-lg border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-4 py-3">
            <p className="text-xs font-semibold text-[#8A6100] dark:text-[#FEBF29] mb-1">Changes included in notification</p>
            <ul className="list-disc pl-4 space-y-0.5 text-xs text-[#172B18] dark:text-[#EFF6F1]">
              {changeSummary.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {autoSendEnabled && providerStatus && !providerStatus.configured ? (
          <div className="rounded-lg border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-3.5 py-2.5 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
            <p className="text-xs text-[#8A6100] dark:text-[#FEBF29] leading-relaxed">
              Email delivery is <strong>not configured yet</strong>. Publishing will save the event and preserve all recipients for scheduled delivery.
            </p>
          </div>
        ) : autoSendEnabled && providerStatus?.configured && eligibleCount > providerStatus.remainingToday ? (
          <div className="rounded-lg border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-3.5 py-2.5 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
            <p className="text-xs text-[#8A6100] dark:text-[#FEBF29] leading-relaxed">
              <strong>{providerStatus.remainingToday}</strong> email(s) will send now and{' '}
              <strong>{eligibleCount - providerStatus.remainingToday}</strong> will be queued automatically for scheduled delivery.
            </p>
          </div>
        ) : autoSendEnabled && providerStatus?.configured ? (
          <div className="rounded-lg border border-[#06602B]/25 dark:border-[#264232] bg-[#ECF4EF] dark:bg-[#172B1F] px-3.5 py-2.5 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
            <p className="text-xs text-[#06602B] dark:text-[#5EE094] leading-relaxed">
              Ready to dispatch individual invitations with calendar attachments (.ics).
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#15241B] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#64748B] dark:text-[#9BB0A3]">
            <Mail className="h-4 w-4 shrink-0" />
            No automatic emails will be dispatched for this action.
          </div>
        )}
      </div>
    </Modal>
  );
}
