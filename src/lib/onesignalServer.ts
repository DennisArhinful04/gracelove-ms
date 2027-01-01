/**
 * Server-side OneSignal REST API integration (strictly no Firebase Cloud Messaging).
 * ONESIGNAL_REST_API_KEY MUST remain server-side only and never be returned to the browser.
 */

export const ONESIGNAL_NOTIFICATIONS_ENDPOINT = 'https://api.onesignal.com/notifications';

export type NotificationCategory =
  | 'birthday'
  | 'church_announcement'
  | 'department_announcement'
  | 'meeting_reminder'
  | 'event_reminder'
  | 'admin_alert'
  | 'member_admin';

export const NOTIFICATION_CATEGORY_META: Record<
  NotificationCategory,
  { label: string; description: string; prefKey: string }
> = {
  birthday: {
    label: 'Birthday reminders',
    description: 'Daily 6:00 AM Africa/Accra alerts for members celebrating birthdays in your scope.',
    prefKey: 'birthdayRemindersEnabled',
  },
  church_announcement: {
    label: 'Church announcements',
    description: 'Important church-wide notices published by leadership.',
    prefKey: 'churchAnnouncementsEnabled',
  },
  department_announcement: {
    label: 'Department announcements',
    description: 'Updates scoped to your assigned ministry department(s).',
    prefKey: 'departmentAnnouncementsEnabled',
  },
  meeting_reminder: {
    label: 'Meeting reminders',
    description: 'Reminders ahead of scheduled church or department meetings.',
    prefKey: 'meetingRemindersEnabled',
  },
  event_reminder: {
    label: 'Event reminders',
    description: 'Alerts for upcoming church services, conferences, and special events.',
    prefKey: 'eventRemindersEnabled',
  },
  admin_alert: {
    label: 'Administrative alerts',
    description: 'High-priority leadership and system oversight notifications.',
    prefKey: 'adminAlertsEnabled',
  },
  member_admin: {
    label: 'Member administrative alerts',
    description: 'New registrations, follow-up reminders, and member record notices.',
    prefKey: 'memberAdminAlertsEnabled',
  },
};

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

export interface ParsedOneSignalConfig {
  configured: boolean;
  appId: string;
  restApiKey: string;
  missingVars: string[];
}

export function parseOneSignalConfig(
  env: Record<string, string | undefined> = process.env
): ParsedOneSignalConfig {
  const appId = stripOuterQuotes(env.ONESIGNAL_APP_ID || env.VITE_ONESIGNAL_APP_ID || '');
  const restApiKey = stripOuterQuotes(env.ONESIGNAL_REST_API_KEY || '');

  const missingVars: string[] = [];
  if (!appId) missingVars.push('ONESIGNAL_APP_ID');
  if (!restApiKey) missingVars.push('ONESIGNAL_REST_API_KEY');

  return {
    configured: missingVars.length === 0,
    appId,
    restApiKey,
    missingVars,
  };
}

/**
 * Safe public view of OneSignal config for frontend initialization.
 * Never includes ONESIGNAL_REST_API_KEY.
 */
export function getPublicOneSignalConfig(
  env: Record<string, string | undefined> = process.env
): {
  provider: 'onesignal';
  configured: boolean;
  appId: string;
  sdkReady: boolean;
  missingPublicConfig: boolean;
  scheduleTimezone: 'Africa/Accra';
  defaultSendHourAccra: number;
} {
  const cfg = parseOneSignalConfig(env);
  return {
    provider: 'onesignal',
    configured: cfg.configured,
    appId: cfg.appId,
    sdkReady: Boolean(cfg.appId),
    missingPublicConfig: !cfg.appId,
    scheduleTimezone: 'Africa/Accra',
    defaultSendHourAccra: 6,
  };
}

/**
 * Formats the birthday alert payload without exposing sensitive member details
 * (no phone number, email, home address, or date of birth year).
 */
export function buildBirthdayAlertContent(args: {
  memberName: string;
  departmentNames: string[];
  daysBefore: number;
  memberId?: string;
  appBaseUrl?: string;
}): { title: string; message: string; url: string } {
  const cleanName = String(args.memberName || 'Church Member').trim().slice(0, 80);
  const deptLabel =
    args.departmentNames && args.departmentNames.length > 0
      ? args.departmentNames.join(', ').slice(0, 80)
      : 'General Congregation';

  const safeBase = sanitizeAppUrl(args.appBaseUrl);
  const url = `${safeBase}/birthdays`;

  if (args.daysBefore === 0) {
    return {
      title: '🎂 Birthday Alert!',
      message: `Today is ${cleanName}'s birthday! They belong to the ${deptLabel} department. Remember to celebrate and reach out to them.`,
      url,
    };
  }

  const when = args.daysBefore === 1 ? 'tomorrow' : `in ${args.daysBefore} days`;
  return {
    title: '🎂 Upcoming Birthday Reminder',
    message: `${cleanName} (${deptLabel}) celebrates their birthday ${when}. Remember to celebrate and reach out to them.`,
    url,
  };
}

export function sanitizeAppUrl(raw?: string): string {
  const fallback = '';
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) return fallback;
  return trimmed;
}

export interface OneSignalSendRequest {
  externalUserIds?: string[];
  subscriptionIds?: string[];
  title: string;
  message: string;
  url?: string;
  category: NotificationCategory;
  idempotencyKey?: string;
  data?: Record<string, string | number | boolean>;
}

export interface OneSignalPayload {
  app_id: string;
  target_channel: 'push';
  headings: { en: string };
  contents: { en: string };
  url?: string;
  include_aliases?: { external_id: string[] };
  include_subscription_ids?: string[];
  data: Record<string, string | number | boolean>;
  external_id?: string;
}

export function buildOneSignalPayload(
  appId: string,
  req: OneSignalSendRequest
): OneSignalPayload {
  const cleanExternalIds = Array.from(
    new Set((req.externalUserIds || []).map((x) => x.trim()).filter(Boolean))
  );
  const cleanSubIds = Array.from(
    new Set((req.subscriptionIds || []).map((x) => x.trim()).filter(Boolean))
  );

  const payload: OneSignalPayload = {
    app_id: appId,
    target_channel: 'push',
    headings: { en: req.title.slice(0, 120) },
    contents: { en: req.message.slice(0, 320) },
    data: {
      category: req.category,
      ...(req.data || {}),
    },
  };

  if (req.url && (/^https?:\/\//i.test(req.url) || req.url.startsWith('/'))) {
    payload.url = req.url;
  }
  if (req.idempotencyKey) {
    payload.external_id = req.idempotencyKey.slice(0, 120);
  }
  if (cleanSubIds.length > 0) {
    payload.include_subscription_ids = cleanSubIds;
  } else if (cleanExternalIds.length > 0) {
    payload.include_aliases = { external_id: cleanExternalIds };
  }

  return payload;
}

export interface OneSignalSendResult {
  sent: boolean;
  configured: boolean;
  providerMessageId?: string;
  invalidSubscriptionIds: string[];
  statusCode?: number;
  errorMessage?: string;
  attempts: number;
}

function extractInvalidSubscriptions(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const rec = body as Record<string, unknown>;
  const errors = rec.errors as Record<string, unknown> | undefined;
  const list =
    (Array.isArray(errors?.invalid_aliases) ? errors.invalid_aliases : null) ||
    (Array.isArray(errors?.invalid_player_ids) ? errors.invalid_player_ids : null) ||
    [];
  return list.map((x) => String(x)).filter(Boolean);
}

/**
 * Sends a push notification via OneSignal REST API with bounded retry on transient 5xx/network errors.
 */
export async function sendOneSignalNotification(
  req: OneSignalSendRequest,
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    maxAttempts?: number;
  }
): Promise<OneSignalSendResult> {
  const cfg = parseOneSignalConfig(options?.env || process.env);
  if (!cfg.configured) {
    return {
      sent: false,
      configured: false,
      invalidSubscriptionIds: [],
      errorMessage: `OneSignal is not configured on the server (missing: ${cfg.missingVars.join(', ')}).`,
      attempts: 0,
    };
  }

  const hasTargets =
    Boolean(req.externalUserIds?.some((x) => x.trim())) ||
    Boolean(req.subscriptionIds?.some((x) => x.trim()));
  if (!hasTargets) {
    return {
      sent: false,
      configured: true,
      invalidSubscriptionIds: [],
      errorMessage: 'No target users or device subscriptions provided.',
      attempts: 0,
    };
  }

  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const maxAttempts = Math.max(1, Math.min(3, options?.maxAttempts ?? 2));
  const payload = buildOneSignalPayload(cfg.appId, req);

  let lastError = 'OneSignal request failed.';
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetchFn(ONESIGNAL_NOTIFICATIONS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Key ${cfg.restApiKey}`,
        },
        body: JSON.stringify(payload),
      });
      lastStatus = response.status;
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const invalidSubscriptionIds = extractInvalidSubscriptions(body);

      if (response.ok) {
        const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined;
        const errorsObj = body.errors;
        if (!id && errorsObj) {
          return {
            sent: false,
            configured: true,
            invalidSubscriptionIds,
            statusCode: response.status,
            errorMessage: 'OneSignal accepted the request but no subscribed devices matched the recipient.',
            attempts: attempt,
          };
        }
        return {
          sent: true,
          configured: true,
          providerMessageId: id,
          invalidSubscriptionIds,
          statusCode: response.status,
          attempts: attempt,
        };
      }

      // Do not retry 4xx client/auth errors
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        return {
          sent: false,
          configured: true,
          invalidSubscriptionIds,
          statusCode: response.status,
          errorMessage: `OneSignal rejected the notification (HTTP ${response.status}). Check your OneSignal App ID and REST API key.`,
          attempts: attempt,
        };
      }

      lastError = `OneSignal temporary error (HTTP ${response.status}).`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling OneSignal API.';
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }

  return {
    sent: false,
    configured: true,
    invalidSubscriptionIds: [],
    statusCode: lastStatus,
    errorMessage: lastError,
    attempts: maxAttempts,
  };
}

/**
 * Checks whether a notification category is allowed for the given user role.
 */
export function isCategoryAllowedForRole(
  category: NotificationCategory,
  role: string | null | undefined
): boolean {
  if (!role) return false;
  if (role === 'super_admin' || role === 'head_pastor') return true;
  if (role === 'branch_pastor') {
    return true;
  }
  if (role === 'general_secretary') {
    return [
      'birthday',
      'church_announcement',
      'department_announcement',
      'meeting_reminder',
      'event_reminder',
      'member_admin',
    ].includes(category);
  }
  if (role === 'department_head') {
    return [
      'birthday',
      'church_announcement',
      'department_announcement',
      'meeting_reminder',
      'event_reminder',
    ].includes(category);
  }
  if (role === 'financial_secretary') {
    return ['church_announcement', 'meeting_reminder', 'event_reminder', 'admin_alert'].includes(
      category
    );
  }
  // Ordinary member
  return ['church_announcement', 'department_announcement', 'meeting_reminder', 'event_reminder'].includes(
    category
  );
}
