/**
 * Server-side Brevo transactional email client (REST API v3).
 * BREVO_API_KEY and sender configuration MUST remain strictly server-side.
 */

export const BREVO_EMAIL_API_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const DEFAULT_BREVO_SENDER_NAME = 'GraceLove Chapel';

function stripOuterQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isValidEmailAddress(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const email = raw.trim();
  if (email.length < 5 || email.length > 254) return false;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email);
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractBareEmail(raw: string): string {
  const cleaned = stripOuterQuotes(raw);
  const angleMatch = cleaned.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : cleaned).trim();
  return isValidEmailAddress(candidate) ? candidate : '';
}

export interface ParsedBrevoConfig {
  configured: boolean;
  apiKey: string;
  senderEmail: string;
  senderName: string;
  missingVars: string[];
}

export function parseBrevoConfig(
  env: Record<string, string | undefined> = process.env
): ParsedBrevoConfig {
  const apiKey = stripOuterQuotes(env.BREVO_API_KEY || '');
  const senderEmail = extractBareEmail(
    env.BREVO_SENDER_EMAIL || env.EMAIL_FROM_ADDRESS || env.EMAIL_FROM || ''
  );
  const senderName =
    stripOuterQuotes(env.BREVO_SENDER_NAME || env.EMAIL_FROM_NAME || '') ||
    DEFAULT_BREVO_SENDER_NAME;

  const missingVars: string[] = [];
  if (!apiKey) missingVars.push('BREVO_API_KEY');
  if (!senderEmail) missingVars.push('BREVO_SENDER_EMAIL');

  return {
    configured: missingVars.length === 0,
    apiKey,
    senderEmail,
    senderName,
    missingVars,
  };
}

/**
 * Safe status object for the frontend UI (never exposes API keys or secrets).
 */
export function getPublicBrevoStatus(
  env: Record<string, string | undefined> = process.env
): { configured: boolean } {
  const cfg = parseBrevoConfig(env);
  return { configured: cfg.configured };
}

export interface BirthdayEmailContent {
  subject: string;
  htmlContent: string;
  textContent: string;
}

export function buildBirthdayEmailContent(args: {
  firstName: string;
  lastName?: string;
  branchName?: string;
  isTest?: boolean;
}): BirthdayEmailContent {
  const rawFirst = String(args.firstName || 'Valued Member').trim().slice(0, 60);
  const rawFull = [rawFirst, String(args.lastName || '').trim()].filter(Boolean).join(' ').slice(0, 100);
  const safeFirst = escapeHtml(rawFirst);
  const safeBranch = escapeHtml(String(args.branchName || '').trim().slice(0, 80));

  const subject = args.isTest
    ? 'Test Birthday Greeting — GraceLove Chapel'
    : `Happy Birthday, ${rawFirst}! — GraceLove Chapel`;

  const branchLineText = args.branchName ? ` (${args.branchName})` : '';
  const testBannerHtml = args.isTest
    ? `<p style="margin:0 0 16px;padding:10px 14px;background:#FFF8E3;border:1px solid #FEBF29;border-radius:8px;font-size:13px;color:#5C4100;">This is a test birthday email confirming your Brevo configuration is working.</p>`
    : '';
  const testBannerText = args.isTest
    ? '[Test email confirming your Brevo birthday email configuration is working.]\n\n'
    : '';

  const textContent = [
    testBannerText + `Dear ${rawFull},`,
    '',
    `Happy Birthday from everyone at GraceLove Chapel${branchLineText}!`,
    '',
    'We thank God for your life and pray that this new year brings abundant grace, good health, joy, peace, and continued spiritual growth.',
    '',
    'May the Lord bless you and keep you, and make His face shine upon you.',
    '',
    'With love and blessings,',
    'GraceLove Chapel',
    'Reaping Souls for Christ',
  ].join('\n');

  const htmlContent = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px 12px;background:#F5F7F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#172B18;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8E2;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="background:#06602B;padding:28px 32px;text-align:center;">
          <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#FEBF29;">GraceLove Chapel</p>
          <h1 style="margin:8px 0 0;font-size:26px;line-height:1.25;font-weight:700;color:#FFFFFF;">Happy Birthday, ${safeFirst}!</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;font-size:15px;line-height:1.65;color:#172B18;">
          ${testBannerHtml}
          <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(rawFull)}</strong>,</p>
          <p style="margin:0 0 16px;">
            Warm birthday wishes from your church family at <strong>GraceLove Chapel</strong>${safeBranch ? ` (${safeBranch})` : ''}!
          </p>
          <p style="margin:0 0 16px;">
            We thank God for your life and pray that this new year brings abundant grace, good health, joy, peace, and continued spiritual growth.
          </p>
          <blockquote style="margin:20px 0;padding:14px 18px;background:#F8FCF9;border:1px solid #D5E8DB;border-radius:10px;font-style:italic;color:#06602B;font-size:14px;">
            &ldquo;The Lord bless you and keep you; the Lord make his face shine on you and be gracious to you.&rdquo;
            <span style="display:block;margin-top:6px;font-style:normal;font-size:12px;font-weight:600;color:#475569;">&mdash; Numbers 6:24&ndash;25</span>
          </blockquote>
          <p style="margin:20px 0 0;">
            With love and blessings,<br />
            <strong>GraceLove Chapel</strong><br />
            <span style="font-size:13px;color:#64748B;">Reaping Souls for Christ</span>
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 32px;background:#FAFBFA;border-top:1px solid #E2E8E2;text-align:center;font-size:12px;color:#64748B;">
          Sent with care by GraceLove Chapel
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, htmlContent, textContent };
}

export interface SendBrevoEmailRequest {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent: string;
}

export interface SendBrevoEmailResult {
  sent: boolean;
  configured: boolean;
  messageId?: string;
  statusCode?: number;
  error?: string;
}

export async function sendBrevoEmail(
  req: SendBrevoEmailRequest,
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  }
): Promise<SendBrevoEmailResult> {
  const cfg = parseBrevoConfig(options?.env || process.env);
  if (!cfg.configured) {
    return {
      sent: false,
      configured: false,
      error: 'Email service is not configured yet.',
    };
  }

  const recipientEmail = req.toEmail.trim();
  if (!isValidEmailAddress(recipientEmail)) {
    return {
      sent: false,
      configured: true,
      error: 'Invalid recipient email address.',
    };
  }

  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const payload = {
    sender: {
      name: cfg.senderName,
      email: cfg.senderEmail,
    },
    to: [
      {
        email: recipientEmail,
        ...(req.toName && req.toName.trim() ? { name: req.toName.trim().slice(0, 120) } : {}),
      },
    ],
    subject: req.subject.slice(0, 200),
    htmlContent: req.htmlContent,
    textContent: req.textContent,
  };

  try {
    const response = await fetchFn(BREVO_EMAIL_API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'api-key': cfg.apiKey,
      },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      console.error('Brevo email request failed:', {
        status: response.status,
        code: body.code,
        message: body.message,
      });
      return {
        sent: false,
        configured: true,
        statusCode: response.status,
        error: 'Unable to send email through Brevo. Please verify your API key and sender email.',
      };
    }

    const messageId =
      typeof body.messageId === 'string' && body.messageId.trim()
        ? body.messageId.trim()
        : undefined;

    return {
      sent: true,
      configured: true,
      messageId,
      statusCode: response.status,
    };
  } catch (err) {
    console.error('Brevo email network error:', err);
    return {
      sent: false,
      configured: true,
      error: 'Could not reach Brevo email service. Please try again.',
    };
  }
}
