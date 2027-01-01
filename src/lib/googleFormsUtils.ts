import type { EventPaymentStatus, EventRegistrationAnswer } from '../types/chms';

export interface ParsedGoogleFormInput {
  formId: string;
  normalizedUrl: string;
  isPublicResponderLink: boolean;
  isShortLink: boolean;
}

const GOOGLE_FORM_ID_RE = /^[a-zA-Z0-9_-]{15,120}$/;

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractGoogleFormInfo(rawUrlOrId: string): ParsedGoogleFormInput {
  const trimmed = (rawUrlOrId || '').trim();
  if (!trimmed) {
    return {
      formId: '',
      normalizedUrl: '',
      isPublicResponderLink: false,
      isShortLink: false,
    };
  }

  if (GOOGLE_FORM_ID_RE.test(trimmed) && !trimmed.includes('/') && !trimmed.includes('.')) {
    return {
      formId: trimmed,
      normalizedUrl: `https://docs.google.com/forms/d/${trimmed}/viewform`,
      isPublicResponderLink: false,
      isShortLink: false,
    };
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();

    if (host === 'forms.gle') {
      return {
        formId: '',
        normalizedUrl: trimmed,
        isPublicResponderLink: false,
        isShortLink: true,
      };
    }

    // Public published form URL: https://docs.google.com/forms/d/e/1FAIpQL.../viewform
    if (/\/forms\/d\/e\/[a-zA-Z0-9_-]+/i.test(url.pathname)) {
      return {
        formId: '',
        normalizedUrl: trimmed,
        isPublicResponderLink: true,
        isShortLink: false,
      };
    }

    // Editor / API Form ID URL: https://docs.google.com/forms/d/<FORM_ID>/edit or /viewform
    const directMatch = url.pathname.match(/\/forms\/d\/([a-zA-Z0-9_-]{15,120})/i);
    if (directMatch && directMatch[1] && directMatch[1] !== 'e') {
      return {
        formId: directMatch[1],
        normalizedUrl: trimmed,
        isPublicResponderLink: false,
        isShortLink: false,
      };
    }

    // Multi-account path: /forms/u/0/d/<FORM_ID>/edit
    const userPathMatch = url.pathname.match(/\/forms\/u\/\d+\/d\/([a-zA-Z0-9_-]{15,120})/i);
    if (userPathMatch && userPathMatch[1] && userPathMatch[1] !== 'e') {
      return {
        formId: userPathMatch[1],
        normalizedUrl: trimmed,
        isPublicResponderLink: false,
        isShortLink: false,
      };
    }
  } catch {
    // Fall through cleanly for partial/invalid strings
  }

  return {
    formId: '',
    normalizedUrl: trimmed,
    isPublicResponderLink: false,
    isShortLink: false,
  };
}

export function isValidGoogleFormId(rawId: string): boolean {
  return GOOGLE_FORM_ID_RE.test((rawId || '').trim());
}

export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      current = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

export interface ParsedCsvRegistrationRow {
  respondentName: string;
  respondentEmail: string;
  respondentPhone: string;
  paymentStatus: EventPaymentStatus;
  amountPaidGHS: number;
  paymentReference: string;
  submittedAt: string;
  answers: EventRegistrationAnswer[];
}

export function inferPaymentStatusFromText(
  raw: string,
  requiresPayment: boolean
): EventPaymentStatus {
  const val = (raw || '').trim().toLowerCase();
  if (!val) return requiresPayment ? 'unpaid' : 'not_required';
  if (/(^|\b)(waived|exempt|scholarship|free)($|\b)/i.test(val)) return 'waived';
  if (
    /(^|\b)(paid|yes|completed|confirmed|settled|momo|mobile money|cash|transfer)($|\b)/i.test(
      val
    ) &&
    !/(unpaid|not paid|pending|no\b)/i.test(val)
  ) {
    return 'paid';
  }
  if (/(unpaid|not paid|pending|no|owe|owing|later)/i.test(val)) {
    return 'unpaid';
  }
  return requiresPayment ? 'unpaid' : 'not_required';
}

export function parseRegistrationsCsv(
  csvText: string,
  requiresPayment: boolean,
  registrationFeeGHS: number
): ParsedCsvRegistrationRow[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];

  const headers = matrix[0];
  const findCol = (patterns: RegExp[]): number =>
    headers.findIndex((h) => patterns.some((re) => re.test(h.trim())));

  const nameIdx = findCol([
    /^full\s*name/i,
    /^name$/i,
    /respondent\s*name/i,
    /member\s*name/i,
    /attendee/i,
  ]);
  const firstNameIdx = findCol([/^first\s*name/i]);
  const lastNameIdx = findCol([/^last\s*name/i, /^surname/i]);
  const emailIdx = findCol([/email/i, /e-mail/i]);
  const phoneIdx = findCol([/phone/i, /telephone/i, /mobile/i, /whatsapp/i, /contact/i]);
  const paymentIdx = findCol([/payment\s*status/i, /paid\??/i, /have\s*you\s*paid/i, /^payment$/i]);
  const amountIdx = findCol([/amount/i, /fee/i, /ghs/i, /cedi/i]);
  const refIdx = findCol([/reference/i, /momo/i, /receipt/i, /transaction\s*id/i]);
  const timestampIdx = findCol([/^timestamp$/i, /submitted/i, /date/i]);

  const parsed: ParsedCsvRegistrationRow[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => !c.trim())) continue;

    let name = nameIdx >= 0 ? (cells[nameIdx] || '').trim() : '';
    if (!name && (firstNameIdx >= 0 || lastNameIdx >= 0)) {
      name = [
        firstNameIdx >= 0 ? cells[firstNameIdx] || '' : '',
        lastNameIdx >= 0 ? cells[lastNameIdx] || '' : '',
      ]
        .join(' ')
        .trim();
    }

    const email = emailIdx >= 0 ? (cells[emailIdx] || '').trim() : '';
    const phone = phoneIdx >= 0 ? (cells[phoneIdx] || '').trim() : '';
    if (!name) {
      name = email || phone || `Respondent #${r}`;
    }

    const rawPayText = paymentIdx >= 0 ? cells[paymentIdx] || '' : '';
    const rawAmtText = amountIdx >= 0 ? (cells[amountIdx] || '').replace(/[^0-9.]/g, '') : '';
    const parsedAmt = rawAmtText ? Number(rawAmtText) : 0;
    const refText = refIdx >= 0 ? (cells[refIdx] || '').trim() : '';

    let paymentStatus = inferPaymentStatusFromText(rawPayText, requiresPayment);
    if (parsedAmt > 0 && paymentStatus === 'unpaid') {
      paymentStatus = 'paid';
    }
    const amountPaidGHS =
      Number.isFinite(parsedAmt) && parsedAmt > 0
        ? Math.round((parsedAmt + Number.EPSILON) * 100) / 100
        : paymentStatus === 'paid' && registrationFeeGHS > 0
        ? registrationFeeGHS
        : 0;

    const submittedAt =
      timestampIdx >= 0 && cells[timestampIdx]
        ? cells[timestampIdx].trim()
        : new Date().toISOString();

    const answers: EventRegistrationAnswer[] = headers.map((header, idx) => ({
      question: header || `Column ${idx + 1}`,
      answer: (cells[idx] || '').trim(),
    })).filter((item) => item.answer.length > 0);

    parsed.push({
      respondentName: name.slice(0, 120),
      respondentEmail: email.slice(0, 160),
      respondentPhone: phone.slice(0, 40),
      paymentStatus,
      amountPaidGHS,
      paymentReference: refText.slice(0, 80),
      submittedAt,
      answers,
    });
  }

  return parsed;
}
