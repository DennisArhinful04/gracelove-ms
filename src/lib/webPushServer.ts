import * as webpush from 'web-push';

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

export interface ParsedVapidConfig {
  configured: boolean;
  publicKey: string;
  privateKey: string;
  subject: string;
  missingVars: string[];
}

export function parseVapidConfig(
  env: Record<string, string | undefined> = process.env
): ParsedVapidConfig {
  const publicKey = stripOuterQuotes(env.VAPID_PUBLIC_KEY || env.NEXT_PUBLIC_VAPID_KEY || '');
  const privateKey = stripOuterQuotes(env.VAPID_PRIVATE_KEY || '');
  const subject = stripOuterQuotes(env.VAPID_SUBJECT || 'mailto:gracelovechapelghana@gmail.com');

  const missingVars: string[] = [];
  if (!publicKey) missingVars.push('VAPID_PUBLIC_KEY');
  if (!privateKey) missingVars.push('VAPID_PRIVATE_KEY');

  const configured = missingVars.length === 0;
  return {
    configured,
    publicKey,
    privateKey,
    subject,
    missingVars,
  };
}

let vapidInitialized = false;

export function configureWebPush(): boolean {
  const cfg = parseVapidConfig(process.env);
  if (!cfg.configured) {
    vapidInitialized = false;
    return false;
  }
  try {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidInitialized = true;
    return true;
  } catch (err) {
    console.error('[WebPush] Failed to configure VAPID keys:', err);
    vapidInitialized = false;
    return false;
  }
}

export interface SendPushNotificationResult {
  sent: boolean;
  expired: boolean;
  statusCode?: number;
  errorMessage?: string;
}

export async function sendWebPushNotification(args: {
  subscriptionJsonString: string;
  payload: {
    title: string;
    body: string;
    icon?: string;
    badge?: string;
    url?: string;
    tag?: string;
    data?: Record<string, unknown>;
  };
}): Promise<SendPushNotificationResult> {
  if (!vapidInitialized) {
    const ok = configureWebPush();
    if (!ok) {
      return { sent: false, expired: false, errorMessage: 'VAPID keys not configured on server.' };
    }
  }

  let subObj: unknown;
  try {
    subObj = JSON.parse(args.subscriptionJsonString);
  } catch {
    return { sent: false, expired: true, errorMessage: 'Invalid push subscription JSON format.' };
  }

  const payloadString = JSON.stringify(args.payload);

  try {
    await webpush.sendNotification(subObj as never, payloadString);
    return { sent: true, expired: false };
  } catch (err: unknown) {
    let statusCode = 500;
    let message = 'Push notification delivery failed';
    if (err && typeof err === 'object') {
      const e = err as { statusCode?: number; message?: unknown; body?: unknown };
      if (typeof e.statusCode === 'number') statusCode = e.statusCode;
      if (typeof e.message === 'string') message = e.message;
    }

    // 404 or 410 indicates the push subscription has expired or unsubscribed
    const expired = statusCode === 404 || statusCode === 410 || /expired|unsubscribed|not found/i.test(message);
    return {
      sent: false,
      expired,
      statusCode,
      errorMessage: message,
    };
  }
}
