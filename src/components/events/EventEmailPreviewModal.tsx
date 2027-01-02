import { useMemo, useState } from 'react';
import { CalendarPlus, Download, Monitor, Send, Smartphone, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import {
  buildGoogleCalendarUrl,
  downloadIcsFile,
  eventToCalendarInput,
  generateIcsContent,
} from '../../lib/calendarUtils';
import { buildEventEmailHtml } from '../../lib/eventEmailTemplate';
import { isSuperAdmin } from '../../lib/rbac';
import { sendTestEventEmail } from '../../services/eventAutomationService';
import type {
  Church,
  ChurchEvent,
  EmailProviderStatus,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface EventEmailPreviewModalProps {
  open: boolean;
  onClose: () => void;
  event: ChurchEvent | null;
  church: Church | null;
  branchName: string;
  profile: UserProfile;
  providerStatus: EmailProviderStatus | null;
  variant?: 'invitation' | 'reminder_48h' | 'reminder_24h' | 'update' | 'cancellation';
  changeSummary?: string[];
}

export function EventEmailPreviewModal({
  open,
  onClose,
  event,
  church,
  branchName,
  profile,
  providerStatus,
  variant = 'invitation',
  changeSummary,
}: EventEmailPreviewModalProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [testEmail, setTestEmail] = useState(profile.email);
  const [sendingTest, setSendingTest] = useState(false);

  const rendered = useMemo(() => {
    if (!event) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return buildEventEmailHtml({
      event,
      church,
      branchName,
      recipientFirstName: profile.displayName.split(' ')[0] || 'Member',
      variant,
      changeSummary,
      logoAbsoluteUrl: `${origin}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
      rsvpUrl: `${origin}/?rsvp=preview&event=${encodeURIComponent(event.id)}`,
      icsDownloadUrl: `${origin}/api/calendar/ics?id=${encodeURIComponent(event.id)}&title=${encodeURIComponent(event.title)}&startDate=${encodeURIComponent(event.startDate)}`,
      preferencesUrl: `${origin}/?prefs=preview`,
    });
  }, [event, church, branchName, profile.displayName, variant, changeSummary]);

  const calendarUrl = useMemo(() => {
    if (!event) return '';
    return buildGoogleCalendarUrl(eventToCalendarInput(event, branchName));
  }, [event, branchName]);

  const handleDownloadIcs = () => {
    if (!event) return;
    const content = generateIcsContent(eventToCalendarInput(event, branchName));
    downloadIcsFile(event.title || 'gracelove-event', content);
    toast.success('Downloaded calendar invitation (.ics).');
  };

  const handleSendTest = async () => {
    if (!event) return;
    setSendingTest(true);
    try {
      const result = await sendTestEventEmail({
        toEmail: testEmail.trim(),
        event,
        church,
        branchName,
      });
      if (result.accepted) {
        toast.success(`Test preview email sent to ${testEmail.trim()}.`);
      } else {
        toast.error(result.error || 'Could not send test email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test email request failed.');
    } finally {
      setSendingTest(false);
    }
  };

  if (!event || !rendered) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Email Invitation Preview"
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between w-full gap-2">
          <div className="flex items-center gap-2">
            <a
              href={calendarUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#FEBF29] hover:bg-[#E5AA1E] text-[#172B18] text-xs font-semibold transition-colors"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Test Google Calendar Link
            </a>
            <Button variant="outline" size="sm" onClick={handleDownloadIcs}>
              <Download className="h-3.5 w-3.5" />
              Download .ics
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {providerStatus && !providerStatus.configured && (
          <div className="rounded-lg border border-[#FEBF29] dark:border-[#78590B] bg-[#FFF8E3] dark:bg-[#261E0A] px-3.5 py-2.5 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-[#8A6100] dark:text-[#FEBF29] shrink-0 mt-0.5" />
            <p className="text-xs text-[#8A6100] dark:text-[#FEBF29] leading-relaxed">
              {isSuperAdmin(profile)
                ? providerStatus.message
                : 'Email sending is not enabled on the server yet.'}
            </p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-lg px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] uppercase tracking-wider">Subject</p>
            <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{rendered.subject}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0 bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#264232] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`h-7 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewport === 'desktop'
                  ? 'bg-[#06602B] text-white'
                  : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`h-7 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewport === 'mobile'
                  ? 'bg-[#06602B] text-white'
                  : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile
            </button>
          </div>
        </div>

        <div className="bg-[#E2E8E2]/60 dark:bg-[#15241B] rounded-xl p-3 flex justify-center overflow-x-auto">
          <iframe
            title="GraceLove Chapel event invitation email preview"
            srcDoc={rendered.html}
            sandbox=""
            className={`bg-white rounded-lg border border-[#E2E8E2] dark:border-[#20372A] transition-[width] duration-200 ${
              viewport === 'mobile' ? 'w-full max-w-[375px]' : 'w-full max-w-[660px]'
            } h-[500px]`}
          />
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
          <label htmlFor="glc-test-email-input" className="sr-only">
            Test email recipient address
          </label>
          <input
            id="glc-test-email-input"
            type="email"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="name@example.com"
            className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
          />
          <Button
            size="sm"
            variant="primary"
            onClick={() => void handleSendTest()}
            loading={sendingTest}
            disabled={!testEmail.trim() || sendingTest}
          >
            <Send className="h-3.5 w-3.5" />
            Send Test Email
          </Button>
        </div>
      </div>
    </Modal>
  );
}
