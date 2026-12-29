import type { Church, ChurchEvent } from '../types/chms';
import {
  buildGoogleCalendarUrl,
  DEFAULT_EVENT_TIMEZONE,
  eventToCalendarInput,
  formatEventTimeWindow,
} from './calendarUtils';

export interface EventEmailTemplateInput {
  event: ChurchEvent;
  church: Pick<Church, 'name' | 'tagline' | 'contactEmail' | 'contactPhone' | 'headquartersLocation' | 'logoUrl'> | null;
  branchName: string;
  recipientFirstName: string;
  variant: 'invitation' | 'reminder_48h' | 'reminder_24h' | 'update' | 'cancellation' | 'test';
  changeSummary?: string[];
  logoAbsoluteUrl?: string;
  rsvpUrl?: string;
  icsDownloadUrl?: string;
  preferencesUrl?: string;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeEmailUrl(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

function formatReadableDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const d = new Date(`${dateStr}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function getEmailSubjectAndHeading(
  variant: EventEmailTemplateInput['variant'],
  eventTitle: string
): { subject: string; heading: string; intro: string } {
  switch (variant) {
    case 'reminder_48h':
      return {
        subject: `Reminder (48 Hours): ${eventTitle} — GraceLove Chapel`,
        heading: 'Coming Up in 48 Hours',
        intro:
          'This is a friendly reminder that the upcoming GraceLove Chapel programme below begins in 48 hours. We look forward to welcoming you.',
      };
    case 'reminder_24h':
      return {
        subject: `Final Reminder (Tomorrow): ${eventTitle} — GraceLove Chapel`,
        heading: 'Final Reminder: Tomorrow!',
        intro:
          'We are excited to gather together tomorrow. Please review the programme details and timing below before attending.',
      };
    case 'update':
      return {
        subject: `Event Update: ${eventTitle} — GraceLove Chapel`,
        heading: 'Important Event Update',
        intro:
          'Please note that details for the following GraceLove Chapel event have been updated. Review the changes highlighted below.',
      };
    case 'cancellation':
      return {
        subject: `Event Cancelled: ${eventTitle} — GraceLove Chapel`,
        heading: 'Event Cancellation Notice',
        intro:
          'We regret to inform you that the programme below has been cancelled. An updated calendar cancellation file is attached where supported.',
      };
    case 'test':
      return {
        subject: `[TEST PREVIEW] Invitation: ${eventTitle} — GraceLove Chapel`,
        heading: "You're Invited! (Test Preview)",
        intro:
          'GraceLove Chapel warmly invites you to join us for an upcoming programme. We look forward to sharing this special time of worship and fellowship with you.',
      };
    case 'invitation':
    default:
      return {
        subject: `You're Invited: ${eventTitle} — GraceLove Chapel`,
        heading: "You're Invited!",
        intro:
          'GraceLove Chapel warmly invites you to join us for an upcoming programme. We look forward to sharing this special time of worship and fellowship with you.',
      };
  }
}

export function buildEventEmailHtml(input: EventEmailTemplateInput): {
  subject: string;
  html: string;
  text: string;
} {
  const { event, church, branchName, recipientFirstName, variant } = input;
  const churchName = church?.name || 'GraceLove Chapel';
  const tagline = church?.tagline || 'Reaping Souls for Christ';
  const firstName = recipientFirstName.trim() || 'Member';
  const { subject, heading, intro } = getEmailSubjectAndHeading(variant, event.title);

  const safeTitle = escapeHtml(event.title);
  const safeFirstName = escapeHtml(firstName);
  const safeBranch = escapeHtml(branchName);
  const safeDescription = event.description?.trim()
    ? escapeHtml(event.description.trim()).replace(/\n/g, '<br />')
    : '';
  const safeVenue = event.venue?.trim() ? escapeHtml(event.venue.trim()) : '';
  const safeOrganizer = event.organizer?.trim() ? escapeHtml(event.organizer.trim()) : '';
  const safeContactEmail = (event.contactEmail || church?.contactEmail || '').trim();
  const safeContactPhone = (event.contactPhone || church?.contactPhone || '').trim();
  const safeDateLabel = escapeHtml(formatReadableDate(event.startDate));
  const safeEndDateLabel =
    event.endDate && event.endDate !== event.startDate
      ? escapeHtml(formatReadableDate(event.endDate))
      : '';
  const safeTimeWindow = escapeHtml(
    formatEventTimeWindow(event.startTime, event.endTime, event.timezone || DEFAULT_EVENT_TIMEZONE)
  );

  const posterUrl = sanitizeEmailUrl(event.posterUrl);
  const logoUrl = sanitizeEmailUrl(input.logoAbsoluteUrl || church?.logoUrl);
  const rsvpUrl = sanitizeEmailUrl(input.rsvpUrl);
  const icsUrl = sanitizeEmailUrl(input.icsDownloadUrl);
  const prefsUrl = sanitizeEmailUrl(input.preferencesUrl);
  const calendarUrl = buildGoogleCalendarUrl(eventToCalendarInput(event, branchName, rsvpUrl || undefined));
  const safeCalendarUrl = escapeHtml(calendarUrl);

  const isCancelled = variant === 'cancellation' || event.publicationStatus === 'cancelled';

  const changeListHtml =
    input.changeSummary && input.changeSummary.length > 0
      ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;background:#FFF8E3;border:1px solid #FEBF29;border-radius:8px;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;color:#8A6100;text-transform:uppercase;letter-spacing:0.06em;">What Changed</p>
              <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:#172B18;">
                ${input.changeSummary.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
              </ul>
            </td>
          </tr>
        </table>
      `
      : '';

  const posterHtml = posterUrl
    ? `
      <tr>
        <td style="padding:0 28px 20px 28px;">
          <img src="${escapeHtml(posterUrl)}" alt="${safeTitle}" style="display:block;width:100%;max-width:584px;height:auto;border-radius:10px;border:1px solid #E2E8E2;" />
        </td>
      </tr>
    `
    : '';

  const detailRows: string[] = [
    `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;width:110px;vertical-align:top;">Date</td><td style="padding:8px 0;font-size:14px;font-weight:600;color:#172B18;">${safeDateLabel}${safeEndDateLabel ? ` – ${safeEndDateLabel}` : ''}</td></tr>`,
    `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;vertical-align:top;border-top:1px solid #E2E8E2;">Time</td><td style="padding:8px 0;font-size:14px;font-weight:600;color:#172B18;border-top:1px solid #E2E8E2;">${safeTimeWindow}</td></tr>`,
  ];

  if (safeVenue) {
    detailRows.push(
      `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;vertical-align:top;border-top:1px solid #E2E8E2;">Venue</td><td style="padding:8px 0;font-size:14px;font-weight:600;color:#172B18;border-top:1px solid #E2E8E2;">${safeVenue}</td></tr>`
    );
  }
  detailRows.push(
    `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;vertical-align:top;border-top:1px solid #E2E8E2;">Branch</td><td style="padding:8px 0;font-size:14px;font-weight:600;color:#172B18;border-top:1px solid #E2E8E2;">${safeBranch}</td></tr>`
  );
  if (safeOrganizer) {
    detailRows.push(
      `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;vertical-align:top;border-top:1px solid #E2E8E2;">Organizer</td><td style="padding:8px 0;font-size:14px;color:#172B18;border-top:1px solid #E2E8E2;">${safeOrganizer}</td></tr>`
    );
  }
  if (event.maxAttendance && event.maxAttendance > 0) {
    detailRows.push(
      `<tr><td style="padding:8px 0;font-size:13px;color:#64748B;vertical-align:top;border-top:1px solid #E2E8E2;">Capacity</td><td style="padding:8px 0;font-size:14px;color:#172B18;border-top:1px solid #E2E8E2;">${event.maxAttendance} attendees</td></tr>`
    );
  }

  const actionsHtml = isCancelled
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px 0;">
        <tr>
          ${icsUrl ? `<td style="padding-right:10px;padding-bottom:8px;"><a href="${escapeHtml(icsUrl)}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#06602B;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;">Download Cancellation (.ics)</a></td>` : ''}
        </tr>
      </table>
    `
    : `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px 0;">
        <tr>
          ${rsvpUrl ? `<td style="padding-right:10px;padding-bottom:8px;"><a href="${escapeHtml(rsvpUrl)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#06602B;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:600;">RSVP Now</a></td>` : ''}
          <td style="padding-right:10px;padding-bottom:8px;"><a href="${safeCalendarUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#FEBF29;color:#172B18;text-decoration:none;font-size:13px;font-weight:700;">Add to Google Calendar</a></td>
        </tr>
      </table>
      ${icsUrl ? `<p style="margin:8px 0 0 0;font-size:12px;color:#64748B;">Prefer Apple Calendar or Outlook? <a href="${escapeHtml(icsUrl)}" style="color:#06602B;font-weight:600;text-decoration:underline;">Download Calendar Invitation (.ics)</a></p>` : ''}
    `;

  const contactLines = [
    safeContactEmail ? `Email: ${escapeHtml(safeContactEmail)}` : '',
    safeContactPhone ? `Phone: ${escapeHtml(safeContactPhone)}` : '',
    church?.headquartersLocation ? escapeHtml(church.headquartersLocation) : '',
  ].filter(Boolean);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F7F5;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#172B18;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F7F5;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background-color:#FFFFFF;border:1px solid #E2E8E2;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:${isCancelled ? '#991B1B' : '#06602B'};padding:22px 28px;border-bottom:4px solid #FEBF29;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(churchName)}" style="display:inline-block;height:40px;width:auto;background:#FFFFFF;padding:4px 8px;border-radius:6px;margin-bottom:6px;" />` : ''}
                    <div style="font-size:18px;font-weight:700;color:#FFFFFF;letter-spacing:-0.01em;">${escapeHtml(churchName)}</div>
                    <div style="font-size:12px;color:#FEBF29;font-weight:500;margin-top:2px;">${escapeHtml(tagline)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px 14px 28px;">
              <p style="margin:0 0 10px 0;font-size:14px;color:#172B18;">Dear <strong>${safeFirstName}</strong>,</p>
              <h1 style="margin:0 0 10px 0;font-size:24px;line-height:1.25;font-weight:700;color:${isCancelled ? '#991B1B' : '#06602B'};letter-spacing:-0.02em;">${escapeHtml(heading)}</h1>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#475569;">${escapeHtml(intro)}</p>
              ${changeListHtml}
            </td>
          </tr>
          ${posterHtml}
          <tr>
            <td style="padding:0 28px 24px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F7F5;border:1px solid #E2E8E2;border-radius:10px;">
                <tr>
                  <td style="padding:20px 22px;">
                    <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#06602B;">${escapeHtml(event.category)}</p>
                    <h2 style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#172B18;line-height:1.3;">${safeTitle}</h2>
                    ${safeDescription ? `<p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#334155;">${safeDescription}</p>` : ''}
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${detailRows.join('')}
                    </table>
                  </td>
                </tr>
              </table>
              ${actionsHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#FAFBFA;border-top:1px solid #E2E8E2;padding:20px 28px;">
              ${contactLines.length > 0 ? `<p style="margin:0 0 8px 0;font-size:12px;color:#475569;line-height:1.5;">${contactLines.join(' &middot; ')}</p>` : ''}
              <p style="margin:0 0 6px 0;font-size:12px;font-weight:600;color:#06602B;">${escapeHtml(churchName)} &mdash; ${escapeHtml(tagline)}</p>
              <p style="margin:0;font-size:11px;color:#64748B;line-height:1.5;">
                This invitation was sent privately to your registered email address.${prefsUrl ? ` <a href="${escapeHtml(prefsUrl)}" style="color:#06602B;text-decoration:underline;">Manage email preferences or unsubscribe</a>.` : ''}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `${churchName} — ${tagline}`,
    '',
    `Dear ${firstName},`,
    '',
    heading,
    intro,
    '',
    `Event: ${event.title}`,
    `Category: ${event.category}`,
    `Date: ${formatReadableDate(event.startDate)}${event.endDate && event.endDate !== event.startDate ? ` – ${formatReadableDate(event.endDate)}` : ''}`,
    `Time: ${formatEventTimeWindow(event.startTime, event.endTime, event.timezone || DEFAULT_EVENT_TIMEZONE)}`,
    event.venue ? `Venue: ${event.venue}` : '',
    `Branch: ${branchName}`,
    event.organizer ? `Organizer: ${event.organizer}` : '',
    event.description ? `\n${event.description}` : '',
    '',
    input.changeSummary && input.changeSummary.length > 0
      ? `What changed:\n${input.changeSummary.map((c) => `- ${c}`).join('\n')}\n`
      : '',
    !isCancelled && rsvpUrl ? `RSVP: ${rsvpUrl}` : '',
    !isCancelled ? `Add to Google Calendar: ${calendarUrl}` : '',
    icsUrl ? `Download Calendar (.ics): ${icsUrl}` : '',
    prefsUrl ? `Manage Email Preferences: ${prefsUrl}` : '',
  ].filter(Boolean);

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}
