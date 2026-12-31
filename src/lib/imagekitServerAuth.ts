import crypto from 'node:crypto';
import ImageKit from '@imagekit/nodejs';

export interface ParsedImageKitConfig {
  configured: boolean;
  publicKey: string;
  privateKey: string;
  urlEndpoint: string;
  missingVars: string[];
  invalidVars: string[];
}

export interface ImageKitSignedAuthResponse {
  configured: true;
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
  urlEndpoint: string;
  folder: string;
  fileName: string;
  useUniqueFileName: boolean;
  tags: string[];
}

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

/**
 * Parses and validates ImageKit server-only environment configuration.
 * Never call from browser/client modules.
 */
export function parseImageKitConfig(
  env: Record<string, string | undefined> = process.env
): ParsedImageKitConfig {
  const publicKey = stripOuterQuotes(env.IMAGEKIT_PUBLIC_KEY || '');
  const privateKey = stripOuterQuotes(env.IMAGEKIT_PRIVATE_KEY || '');
  const rawEndpoint = stripOuterQuotes(env.IMAGEKIT_URL_ENDPOINT || '').replace(/\/+$/, '');
  const validEndpoint = /^https:\/\/[^\s]+$/i.test(rawEndpoint) ? rawEndpoint : '';

  const missingVars: string[] = [];
  const invalidVars: string[] = [];

  if (!publicKey) missingVars.push('IMAGEKIT_PUBLIC_KEY');
  if (!privateKey) missingVars.push('IMAGEKIT_PRIVATE_KEY');
  if (!rawEndpoint) missingVars.push('IMAGEKIT_URL_ENDPOINT');
  else if (!validEndpoint) invalidVars.push('IMAGEKIT_URL_ENDPOINT');

  return {
    configured: missingVars.length === 0 && invalidVars.length === 0,
    publicKey,
    privateKey,
    urlEndpoint: validEndpoint,
    missingVars,
    invalidVars,
  };
}

let cachedSignature = '';
let cachedClient: ImageKit | null = null;

/**
 * Returns a cached official @imagekit/nodejs SDK client initialized with the server privateKey.
 */
export function getOrCreateImageKitClient(cfg: ParsedImageKitConfig): ImageKit | null {
  if (!cfg.configured) return null;
  const sig = `${cfg.publicKey}|${cfg.urlEndpoint}|${cfg.privateKey.length}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = new ImageKit({
      privateKey: cfg.privateKey,
    });
    cachedSignature = sig;
  }
  return cachedClient;
}

/**
 * Generates short-lived ImageKit client-upload authentication parameters via @imagekit/nodejs.
 * Guarantees privateKey is never included in the returned response object.
 */
export function buildImageKitSignedAuthPayload(args: {
  client: ImageKit;
  config: ParsedImageKitConfig;
  target: { folder: string; fileName: string };
  ownerType: 'user' | 'member';
  token?: string;
  expire?: number;
}): ImageKitSignedAuthResponse {
  const token = args.token || crypto.randomUUID();
  const expire =
    typeof args.expire === 'number' && Number.isFinite(args.expire)
      ? Math.floor(args.expire)
      : Math.floor(Date.now() / 1000) + 600; // 10-minute short-lived upload signature

  const authParams = args.client.helper.getAuthenticationParameters(token, expire);

  return {
    configured: true,
    token: authParams.token,
    expire: authParams.expire,
    signature: authParams.signature,
    publicKey: args.config.publicKey,
    urlEndpoint: args.config.urlEndpoint,
    folder: args.target.folder,
    fileName: args.target.fileName,
    useUniqueFileName: false,
    tags: ['gracelove-chapel', `owner-${args.ownerType}`],
  };
}
