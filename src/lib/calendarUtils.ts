import type { ChurchEvent } from '../types/chms';

export const DEFAULT_EVENT_TIMEZONE = 'Africa/Accra';

export interface CalendarEventInput {
  id: string;
  title: string;
  description?: string;
  startDate: string; // YYYY-MM-DD
  startTime?: string; // HH:mm
  endDate?: string; // YYYY-MM-DD
  endTime?: string; // HH:mm
  venue?: string;
  branchName?: string;
  organizer?: string;
  timezone?: string;
  cancelled?: boolean;
  sequence?: number;
  url?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function parseTimeParts(timeStr?: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function addDays(dateStr: string, days: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function addHoursToDateTime(
  dateStr: string,
  timeStr: string,
  hoursToAdd: number
): { date: string; time: string } {
  const dp = parseDateParts(dateStr);
  const tp = parseTimeParts(timeStr);
  if (!dp || !tp) return { date: dateStr, time: timeStr };
  const d = new Date(Date.UTC(dp.year, dp.month - 1, dp.day, tp.hour + hoursToAdd, tp.minute));
  return {
    date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    time: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`,
  };
}

function toCompactDate(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function toCompactDateTimeUTC(dateStr: string, timeStr: string): string {
  const dp = parseDateParts(dateStr);
  const tp = parseTimeParts(timeStr);
  if (!dp || !tp) return `${toCompactDate(dateStr)}T000000Z`;
  // Africa/Accra is permanently GMT (UTC+0, no DST).
  return `${dp.year}${pad2(dp.month)}${pad2(dp.day)}T${pad2(tp.hour)}${pad2(tp.minute)}00Z`;
}

export function resolveEventDateBounds(input: CalendarEventInput): {
  isAllDay: boolean;
  startToken: string;
  endToken: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
} {
  const safeStartDate = parseDateParts(input.startDate) ? input.startDate.trim() : '2026-01-01';
  const safeEndDate =
    input.endDate && parseDateParts(input.endDate) && input.endDate.trim() >= safeStartDate
      ? input.endDate.trim()
      : safeStartDate;

  const startTp = parseTimeParts(input.startTime);
  if (!startTp) {
    // RFC-5545 and Google Calendar all-day end date is exclusive (+1 day)
    return {
      isAllDay: true,
      startToken: toCompactDate(safeStartDate),
      endToken: toCompactDate(addDays(safeEndDate, 1)),
      startDate: safeStartDate,
      endDate: safeEndDate,
      startTime: null,
      endTime: null,
    };
  }

  const normalizedStartTime = `${pad2(startTp.hour)}:${pad2(startTp.minute)}`;
  const endTp = parseTimeParts(input.endTime);

  let computedEndDate = safeEndDate;
  let computedEndTime = endTp ? `${pad2(endTp.hour)}:${pad2(endTp.minute)}` : '';

  if (!computedEndTime) {
    const added = addHoursToDateTime(safeStartDate, normalizedStartTime, 2);
    if (safeEndDate === safeStartDate) {
      computedEndDate = added.date;
      computedEndTime = added.time;
    } else {
      computedEndTime = added.time;
    }
  } else if (computedEndDate === safeStartDate && computedEndTime <= normalizedStartTime) {
    const added = addHoursToDateTime(safeStartDate, normalizedStartTime, 2);
    computedEndDate = added.date;
    computedEndTime = added.time;
  }

  return {
    isAllDay: false,
    startToken: toCompactDateTimeUTC(safeStartDate, normalizedStartTime),
    endToken: toCompactDateTimeUTC(computedEndDate, computedEndTime),
    startDate: safeStartDate,
    endDate: computedEndDate,
    startTime: normalizedStartTime,
    endTime: computedEndTime,
  };
}

export function buildGoogleCalendarUrl(input: CalendarEventInput): string {
  const bounds = resolveEventDateBounds(input);
  const timezone = input.timezone || DEFAULT_EVENT_TIMEZONE;
  const locationParts = [input.venue?.trim(), input.branchName?.trim()].filter(Boolean);
  const detailLines = [
    input.description?.trim(),
    input.branchName ? `Branch: ${input.branchName.trim()}` : '',
    input.organizer ? `Organizer: ${input.organizer.trim()}` : '',
    input.url ? `Event details: ${input.url.trim()}` : '',
    'GraceLove Chapel — Reaping Souls for Christ',
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: input.title.trim() || 'GraceLove Chapel Event',
    dates: `${bounds.startToken}/${bounds.endToken}`,
    details: detailLines.join('\n\n'),
    ctz: timezone,
  });

  if (locationParts.length > 0) {
    params.set('location', locationParts.join(', '));
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  const maxLen = 73;
  if (line.length <= maxLen) return line;
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const sliceLen = cursor === 0 ? maxLen : maxLen - 1;
    parts.push((cursor === 0 ? '' : ' ') + line.slice(cursor, cursor + sliceLen));
    cursor += sliceLen;
  }
  return parts.join('\r\n');
}

function toIcsUtcStamp(date: Date = new Date()): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

export function generateIcsContent(
  input: CalendarEventInput,
  now: Date = new Date()
): string {
  const bounds = resolveEventDateBounds(input);
  const timezone = input.timezone || DEFAULT_EVENT_TIMEZONE;
  const locationParts = [input.venue?.trim(), input.branchName?.trim()].filter(Boolean);
  const detailLines = [
    input.description?.trim(),
    input.branchName ? `Branch: ${input.branchName.trim()}` : '',
    input.organizer ? `Organizer: ${input.organizer.trim()}` : '',
    input.url ? `Event details & RSVP: ${input.url.trim()}` : '',
    'GraceLove Chapel — Reaping Souls for Christ',
  ].filter(Boolean);

  const safeUidId = input.id.replace(/[^a-zA-Z0-9._-]/g, '-');
  const status = input.cancelled ? 'CANCELLED' : 'CONFIRMED';
  const method = input.cancelled ? 'CANCEL' : 'REQUEST';
  const sequence = Math.max(0, Math.floor(input.sequence ?? (input.cancelled ? 1 : 0)));

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GraceLove Chapel//ChMS Events//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    `X-WR-TIMEZONE:${timezone}`,
    'BEGIN:VTIMEZONE',
    `TZID:${timezone}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0000',
    'TZOFFSETTO:+0000',
    'TZNAME:GMT',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${safeUidId}@gracelovechapel.org`,
    `DTSTAMP:${toIcsUtcStamp(now)}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${status}`,
  ];

  if (bounds.isAllDay) {
    lines.push(`DTSTART;VALUE=DATE:${bounds.startToken}`);
    lines.push(`DTEND;VALUE=DATE:${bounds.endToken}`);
  } else {
    lines.push(`DTSTART:${bounds.startToken}`);
    lines.push(`DTEND:${bounds.endToken}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(input.title.trim() || 'GraceLove Chapel Event')}`);
  lines.push(`DESCRIPTION:${escapeIcsText(detailLines.join('\n\n'))}`);
  if (locationParts.length > 0) {
    lines.push(`LOCATION:${escapeIcsText(locationParts.join(', '))}`);
  }
  if (input.url) {
    lines.push(`URL:${input.url.trim()}`);
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');

  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function eventToCalendarInput(
  ev: ChurchEvent,
  branchName?: string,
  eventUrl?: string
): CalendarEventInput {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description,
    startDate: ev.startDate,
    startTime: ev.startTime,
    endDate: ev.endDate,
    endTime: ev.endTime,
    venue: ev.venue,
    branchName,
    organizer: ev.organizer,
    timezone: ev.timezone || DEFAULT_EVENT_TIMEZONE,
    cancelled: ev.publicationStatus === 'cancelled' || ev.status === 'cancelled',
    sequence: ev.calendarSequence || 0,
    url: eventUrl,
  };
}

export function downloadIcsFile(filename: string, content: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.ics$/i, '') + '.ics';
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatEventTimeWindow(
  startTime?: string,
  endTime?: string,
  timezone = DEFAULT_EVENT_TIMEZONE
): string {
  const tzLabel = timezone === 'Africa/Accra' ? 'GMT' : timezone;
  if (!startTime) return `All day (${tzLabel})`;
  if (endTime) return `${startTime} – ${endTime} ${tzLabel}`;
  return `${startTime} ${tzLabel}`;
}
