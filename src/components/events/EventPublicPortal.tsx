import { useEffect, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Download,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildGoogleCalendarUrl,
  DEFAULT_EVENT_TIMEZONE,
  downloadIcsFile,
  formatEventTimeWindow,
  generateIcsContent,
} from '../../lib/calendarUtils';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import {
  upsertEventRSVP,
  upsertMemberNotificationPreference,
  verifyEventLinkToken,
} from '../../services/eventAutomationService';
import type { RSVPResponse, UserProfile } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';

interface EventPublicPortalProps {
  rsvpToken: string | null;
  prefsToken: string | null;
  authEmail: string | null;
  authUid: string | null;
  profile: UserProfile | null;
  onRequestGoogleSignIn: () => Promise<void>;
  onReturnHome: () => void;
}

interface VerifiedPayload {
  typ: 'rsvp' | 'prefs';
  eventId?: string;
  eventTitle?: string;
  eventDate?: string;
  eventStartTime?: string;
  eventEndTime?: string;
  eventVenue?: string;
  branchName?: string;
  memberId: string;
  memberName: string;
  branchId: string;
  emailMasked: string;
  exp: number;
}

export function EventPublicPortal({
  rsvpToken,
  prefsToken,
  authEmail,
  authUid,
  profile,
  onRequestGoogleSignIn,
  onReturnHome,
}: EventPublicPortalProps) {
  const token = rsvpToken || prefsToken || '';
  const isPreviewToken = token === 'preview';
  const [loading, setLoading] = useState(!isPreviewToken);
  const [payload, setPayload] = useState<VerifiedPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedRsvp, setSelectedRsvp] = useState<RSVPResponse>('attending');
  const [rsvpNote, setRsvpNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const [prefs, setPrefs] = useState({
    eventNotifications: true,
    branchNotifications: true,
    departmentNotifications: true,
    reminderPreferences: true,
    unsubscribed: false,
  });

  useEffect(() => {
    if (isPreviewToken) {
      setError('This is a sample link rendered inside the email preview. Real invitations include a signed, expiring member token.');
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      setLoading(true);
      const res = await verifyEventLinkToken(token);
      if (!active) return;
      if (!res.valid || !res.payload) {
        setError(res.error || 'This link is invalid or has expired.');
      } else {
        setPayload(res.payload);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [token, isPreviewToken]);

  const handleCalendarDownload = () => {
    if (!payload?.eventId || !payload.eventTitle || !payload.eventDate) return;
    const content = generateIcsContent({
      id: payload.eventId,
      title: payload.eventTitle,
      startDate: payload.eventDate,
      startTime: payload.eventStartTime,
      endTime: payload.eventEndTime,
      venue: payload.eventVenue,
      branchName: payload.branchName,
      timezone: DEFAULT_EVENT_TIMEZONE,
    });
    downloadIcsFile(payload.eventTitle, content);
    toast.success('Downloaded calendar invitation (.ics).');
  };

  const handleSaveRsvp = async () => {
    if (!payload?.eventId || !authUid) return;
    setSaving(true);
    try {
      await upsertEventRSVP(profile, {
        eventId: payload.eventId,
        branchId: payload.branchId,
        memberId: authUid,
        memberName: payload.memberName,
        response: selectedRsvp,
        note: rsvpNote,
        source: 'authenticated_user',
      });
      setSavedMessage(`Your RSVP (${selectedRsvp.replace('_', ' ')}) has been saved.`);
      toast.success('RSVP recorded successfully.');
    } catch {
      toast.error('Unable to save RSVP. Please ensure your Google account is verified.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrefs = async () => {
    if (!payload || !authEmail || !authUid) return;
    setSaving(true);
    try {
      await upsertMemberNotificationPreference(profile, {
        memberId: authUid,
        branchId: payload.branchId,
        email: authEmail,
        ...prefs,
      });
      setSavedMessage('Your email notification preferences have been updated.');
      toast.success('Notification preferences updated.');
    } catch {
      toast.error('Unable to update preferences. Please confirm you are signed in with your registered email.');
    } finally {
      setSaving(false);
    }
  };

  const calendarUrl =
    payload?.eventId && payload.eventTitle && payload.eventDate
      ? buildGoogleCalendarUrl({
          id: payload.eventId,
          title: payload.eventTitle,
          startDate: payload.eventDate,
          startTime: payload.eventStartTime,
          endTime: payload.eventEndTime,
          venue: payload.eventVenue,
          branchName: payload.branchName,
          timezone: DEFAULT_EVENT_TIMEZONE,
        })
      : '';

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white dark:bg-[#101C15] rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] shadow-sm overflow-hidden">
        <div className="bg-[#06602B] px-6 py-5 border-b-4 border-[#FEBF29] flex flex-col items-start sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="bg-white rounded-lg px-2.5 py-1.5">
            <BrandLogo size="sm" />
          </div>
          <span className="text-xs font-medium text-[#FEBF29] whitespace-nowrap">{CHURCH_TAGLINE}</span>
        </div>

        <div className="p-6 sm:p-8 space-y-5">
          {loading ? (
            <div className="py-12 text-center space-y-2">
              <div className="h-6 w-6 border-2 border-[#06602B] dark:border-[#5EE094] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm text-[#64748B] dark:text-[#9BB0A3]">Verifying secure invitation link…</p>
            </div>
          ) : error ? (
            <div className="text-center space-y-4 py-6">
              <Lock className="h-8 w-8 text-[#8A6100] dark:text-[#FEBF29] mx-auto" />
              <h1 className="text-lg font-bold text-[#172B18] dark:text-[#EFF6F1]">Link Verification Notice</h1>
              <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">{error}</p>
              <Button variant="primary" onClick={onReturnHome}>
                Return to {CHURCH_NAME}
              </Button>
            </div>
          ) : payload?.typ === 'rsvp' ? (
            <>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
                  Event RSVP
                </p>
                <h1 className="mt-1 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1]">
                  {payload.eventTitle || 'GraceLove Chapel Event'}
                </h1>
                <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
                  Invited: <strong className="text-[#172B18] dark:text-[#EFF6F1]">{payload.memberName}</strong> ({payload.emailMasked})
                </p>
              </div>

              <div className="rounded-xl bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] p-4 space-y-1.5 text-sm text-[#172B18] dark:text-[#EFF6F1]">
                <p><span className="text-[#64748B] dark:text-[#9BB0A3]">Date:</span> <strong>{payload.eventDate}</strong></p>
                <p><span className="text-[#64748B] dark:text-[#9BB0A3]">Time:</span> <strong>{formatEventTimeWindow(payload.eventStartTime, payload.eventEndTime)}</strong></p>
                {payload.eventVenue && <p><span className="text-[#64748B] dark:text-[#9BB0A3]">Venue:</span> <strong>{payload.eventVenue}</strong></p>}
                {payload.branchName && <p><span className="text-[#64748B] dark:text-[#9BB0A3]">Branch:</span> <strong>{payload.branchName}</strong></p>}
              </div>

              <div className="flex flex-wrap gap-2">
                {calendarUrl && (
                  <a
                    href={calendarUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#FEBF29] hover:bg-[#E5AA1E] text-[#172B18] text-xs font-bold transition-colors"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    Add to Google Calendar
                  </a>
                )}
                <Button variant="outline" size="sm" onClick={handleCalendarDownload}>
                  <Download className="h-4 w-4" />
                  Download .ics
                </Button>
              </div>

              <div className="pt-4 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-3">
                {savedMessage ? (
                  <div className="rounded-lg bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#06602B]/25 dark:border-[#264232] p-4 flex items-center gap-2.5 text-sm text-[#06602B] dark:text-[#5EE094] font-medium">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    {savedMessage}
                  </div>
                ) : !authUid ? (
                  <div className="space-y-3">
                    <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#06602B] dark:text-[#5EE094] shrink-0" />
                      Sign in with your verified Google account to record or update your RSVP securely.
                    </p>
                    <Button onClick={() => void onRequestGoogleSignIn()}>
                      Sign in with Google to RSVP
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'attending', label: 'Attending' },
                          { id: 'maybe', label: 'Maybe' },
                          { id: 'not_attending', label: 'Not attending' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedRsvp(opt.id)}
                          className={`h-10 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            selectedRsvp === opt.id
                              ? 'bg-[#06602B] text-white border-[#06602B]'
                              : 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] border-[#E2E8E2] dark:border-[#264232] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={rsvpNote}
                      onChange={(e) => setRsvpNote(e.target.value)}
                      placeholder="Optional note for the organizer..."
                      className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587]"
                    />
                    <Button onClick={() => void handleSaveRsvp()} loading={saving}>
                      Submit RSVP Response
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : payload ? (
            <>
              <div className="flex items-start gap-3">
                <Mail className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-xl font-bold text-[#172B18] dark:text-[#EFF6F1]">Email Notification Preferences</h1>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                    Account: {payload.emailMasked}
                  </p>
                </div>
              </div>

              {savedMessage ? (
                <div className="rounded-lg bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#06602B]/25 dark:border-[#264232] p-4 flex items-center gap-2.5 text-sm text-[#06602B] dark:text-[#5EE094] font-medium">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  {savedMessage}
                </div>
              ) : !authUid ? (
                <div className="space-y-3 pt-2">
                  <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                    Verify your identity with Google to update your email notification settings securely.
                  </p>
                  <Button onClick={() => void onRequestGoogleSignIn()}>
                    Sign in with Google to Manage Preferences
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    { key: 'eventNotifications', label: 'Church-wide event invitations' },
                    { key: 'branchNotifications', label: 'Branch-specific event notifications' },
                    { key: 'departmentNotifications', label: 'Departmental event notifications' },
                    { key: 'reminderPreferences', label: 'Automatic 48h & 24h event reminders' },
                    { key: 'unsubscribed', label: 'Unsubscribe from all non-essential event emails' },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-3 p-3 rounded-lg border border-[#E2E8E2] dark:border-[#20372A] text-sm text-[#172B18] dark:text-[#EFF6F1] cursor-pointer hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]"
                    >
                      <input
                        type="checkbox"
                        checked={prefs[item.key as keyof typeof prefs]}
                        onChange={(e) =>
                          setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#06602B]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                  <Button onClick={() => void handleSavePrefs()} loading={saving}>
                    Save Preferences
                  </Button>
                </div>
              )}
            </>
          ) : null}

          {!error && (
            <div className="pt-4 border-t border-[#E2E8E2] dark:border-[#20372A] text-center">
              <button
                type="button"
                onClick={onReturnHome}
                className="text-xs font-medium text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
              >
                Open GraceLove Chapel Portal
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
