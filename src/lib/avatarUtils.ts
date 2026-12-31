/**
 * Pure utilities for member & user profile photographs and circular initials avatars.
 * Uses ImageKit CDN URLs & file identifiers (`ik:<fileId>`) instead of Firebase Storage.
 * Strictly validates JPG/JPEG/PNG/WebP up to 5 MB and never stores base64 in Firestore.
 */

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number];

export const ALLOWED_AVATAR_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024; // 5 MB source upload cap
export const OPTIMIZED_AVATAR_DIMENSION = 400; // 400x400 px crisp avatar
export const OPTIMIZED_AVATAR_QUALITY = 0.85;
export const IMAGEKIT_FOLDER_PREFIX = '/gracelove-chapel';
export const IMAGEKIT_UPLOAD_ENDPOINT = 'https://upload.imagekit.io/api/v1/files/upload';

export interface AvatarValidationResult {
  valid: boolean;
  error?: string;
  extension?: string;
}

/**
 * Validates file MIME type, filename extension, and size before reading/uploading.
 */
export function validateAvatarFile(file: {
  name?: string;
  type?: string;
  size?: number;
}): AvatarValidationResult {
  const name = (file.name || '').trim();
  const mime = (file.type || '').trim().toLowerCase();
  const size = typeof file.size === 'number' ? file.size : 0;

  if (size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }

  if (size > MAX_AVATAR_FILE_BYTES) {
    const mb = (size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Image is too large (${mb} MB). Maximum allowed size is 5 MB.`,
    };
  }

  const extMatch = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  const mimeOk = (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(mime);
  const extOk = ext ? ALLOWED_AVATAR_EXTENSIONS.has(ext) : false;

  if (!mimeOk && !extOk) {
    return {
      valid: false,
      error: 'Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP photo.',
    };
  }

  if (mime && !mimeOk) {
    return {
      valid: false,
      error: 'Unsupported image MIME type. Only JPG, PNG, and WebP images are allowed.',
    };
  }

  return {
    valid: true,
    extension: ext || (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'),
  };
}

/**
 * Extracts 1–2 uppercase initials for a professional default circular avatar.
 */
export function getInitials(name?: string | null): string {
  const cleaned = (name || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'GC';
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

/**
 * GraceLove-aligned fallback avatar palette (greens, deep sage, warm amber/gold).
 */
const AVATAR_TONES: ReadonlyArray<{ bg: string; fg: string }> = [
  { bg: '#06602B', fg: '#FEBF29' },
  { bg: '#0D7A39', fg: '#FFFFFF' },
  { bg: '#172B18', fg: '#FEBF29' },
  { bg: '#1E5631', fg: '#ECF4EF' },
  { bg: '#8A6100', fg: '#FFFFFF' },
  { bg: '#2C6E49', fg: '#FFFFFF' },
];

export function getAvatarTone(seed?: string | null): { bg: string; fg: string } {
  const str = (seed || 'gracelove').trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

/**
 * Builds deterministic, sanitized ImageKit upload folder & filename for a profile photo.
 */
export function buildImageKitUploadTarget(
  ownerType: 'user' | 'member',
  ownerId: string,
  versionTs: number = Date.now(),
  extension: string = 'webp'
): { folder: string; fileName: string } {
  const safeId = String(ownerId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('A valid profile ID is required to upload a profile photograph.');
  }
  const safeExt = ALLOWED_AVATAR_EXTENSIONS.has(extension.toLowerCase())
    ? extension.toLowerCase()
    : 'webp';

  if (ownerType === 'user') {
    return {
      folder: `${IMAGEKIT_FOLDER_PREFIX}/users`,
      fileName: `user-${safeId}-${versionTs}.${safeExt}`,
    };
  }
  return {
    folder: `${IMAGEKIT_FOLDER_PREFIX}/members`,
    fileName: `member-${safeId}-${versionTs}.${safeExt}`,
  };
}

/**
 * Prefixes an ImageKit fileId cleanly for storage inside Firestore's `photoStoragePath` field.
 */
export function formatImageKitFileIdentifier(fileId: string): string {
  const clean = String(fileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,120}$/.test(clean)) {
    throw new Error('Invalid ImageKit file identifier.');
  }
  return `ik:${clean}`;
}

/**
 * Extracts a verified ImageKit fileId from a stored `ik:<fileId>` value.
 * Returns null for legacy Firebase Storage paths or empty strings so cleanup stays safe.
 */
export function extractImageKitFileId(storedIdentifier?: string | null): string | null {
  if (!storedIdentifier || typeof storedIdentifier !== 'string') return null;
  const trimmed = storedIdentifier.trim();
  if (!trimmed.startsWith('ik:')) return null;
  const fileId = trimmed.slice(3).trim();
  if (!/^[a-zA-Z0-9_-]{6,120}$/.test(fileId)) return null;
  return fileId;
}

/**
 * Blocks javascript: and base64 data: URIs from being persisted or rendered as profile photo URLs.
 */
export function isSafeAvatarUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (/^data:/i.test(trimmed) || /^javascript:/i.test(trimmed)) return false;
  return /^https?:\/\/.+/i.test(trimmed) || /^\/assets\/.+/i.test(trimmed);
}

/**
 * Returns true if the URL belongs to ImageKit's CDN (`ik.imagekit.io` or `.imagekit.io`).
 */
export function isImageKitUrl(url?: string | null): boolean {
  if (!isSafeAvatarUrl(url)) return false;
  const trimmed = url!.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === 'ik.imagekit.io' || host.endsWith('.imagekit.io');
  } catch {
    return false;
  }
}

/**
 * Appends responsive circular-avatar ImageKit optimization parameters (`f-auto, q-85, fo-face`)
 * when rendering an ImageKit URL. Non-ImageKit URLs (e.g. Google OAuth photos) are untouched.
 */
export function buildOptimizedImageKitAvatarUrl(
  url?: string | null,
  dimensionPx: number = 128
): string | null {
  if (!isSafeAvatarUrl(url)) return null;
  const trimmed = url!.trim();
  if (!isImageKitUrl(trimmed)) return trimmed;

  const size = Math.max(32, Math.min(800, Math.round(dimensionPx || 128)));
  try {
    const parsed = new URL(trimmed);
    if (!parsed.searchParams.has('tr')) {
      parsed.searchParams.set('tr', `w-${size},h-${size},c-at_max,fo-face,f-auto,q-85`);
    }
    const result = parsed.toString();
    return result.length <= 1000 ? result : trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Pure geometry helper that computes source crop rectangle on an image
 * given normalized pan offsets (-1..1) and zoom (>= 1).
 */
export function computeSquareCropRect(args: {
  naturalWidth: number;
  naturalHeight: number;
  zoom: number;
  offsetX: number; // -1 to 1
  offsetY: number; // -1 to 1
}): { sx: number; sy: number; sSize: number } {
  const { naturalWidth, naturalHeight } = args;
  const zoom = Math.max(1, Math.min(4, Number.isFinite(args.zoom) ? args.zoom : 1));
  const ox = Math.max(-1, Math.min(1, Number.isFinite(args.offsetX) ? args.offsetX : 0));
  const oy = Math.max(-1, Math.min(1, Number.isFinite(args.offsetY) ? args.offsetY : 0));

  const baseSize = Math.min(naturalWidth, naturalHeight);
  const sSize = Math.max(1, baseSize / zoom);
  const maxShiftX = Math.max(0, (naturalWidth - sSize) / 2);
  const maxShiftY = Math.max(0, (naturalHeight - sSize) / 2);

  const centerX = naturalWidth / 2 + ox * maxShiftX;
  const centerY = naturalHeight / 2 + oy * maxShiftY;

  const sx = Math.max(0, Math.min(naturalWidth - sSize, centerX - sSize / 2));
  const sy = Math.max(0, Math.min(naturalHeight - sSize, centerY - sSize / 2));

  return { sx, sy, sSize };
}

export interface FormattedImageKitError {
  code: string;
  httpStatus: number | null;
  serverMessage: string | null;
  userMessage: string;
}

/**
 * Formats ImageKit authentication, upload, or verification errors clearly without
 * fabricating success or hiding upstream HTTP error reasons.
 */
export function formatImageKitUploadError(
  error: unknown,
  httpStatus: number | null = null
): FormattedImageKitError {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    message?: unknown;
    error?: unknown;
    help?: unknown;
    missingVars?: unknown;
    invalidVars?: unknown;
  };

  const code =
    typeof errObj.code === 'string' && errObj.code.trim()
      ? errObj.code.trim()
      : 'imagekit/upload-failed';

  const helpSuffix =
    typeof errObj.help === 'string' && errObj.help.trim()
      ? ` (${errObj.help.trim()})`
      : '';

  const rawServerMsg =
    typeof errObj.error === 'string' && errObj.error.trim()
      ? `${errObj.error.trim()}${helpSuffix}`
      : typeof errObj.message === 'string' && errObj.message.trim()
      ? `${errObj.message.trim()}${helpSuffix}`
      : error instanceof Error
      ? error.message
      : String(error || 'Unknown ImageKit error');

  const statusTag = httpStatus !== null ? `HTTP ${httpStatus}` : '';
  const detailParts = [code, statusTag].filter(Boolean).join(', ');

  if (code === 'IMAGEKIT_NOT_CONFIGURED' || httpStatus === 503) {
    const missing = Array.isArray(errObj.missingVars)
      ? errObj.missingVars.filter((v): v is string => typeof v === 'string' && Boolean(v))
      : [];
    const invalid = Array.isArray(errObj.invalidVars)
      ? errObj.invalidVars.filter((v): v is string => typeof v === 'string' && Boolean(v))
      : [];
    const detailNotes: string[] = [];
    if (missing.length > 0) detailNotes.push(`Missing: ${missing.join(', ')}`);
    if (invalid.length > 0) detailNotes.push(`Invalid format: ${invalid.join(', ')}`);
    return {
      code: 'IMAGEKIT_NOT_CONFIGURED',
      httpStatus: httpStatus ?? 503,
      serverMessage: rawServerMsg,
      userMessage:
        detailNotes.length > 0
          ? `ImageKit profile image hosting is not configured on the server (${detailNotes.join('; ')}). Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY, and IMAGEKIT_URL_ENDPOINT in environment variables.`
          : 'ImageKit profile image hosting is not configured on the server yet. Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY, and IMAGEKIT_URL_ENDPOINT in environment variables.',
    };
  }

  if (httpStatus === 401) {
    return {
      code,
      httpStatus,
      serverMessage: rawServerMsg,
      userMessage: `ImageKit upload authorization failed (${detailParts}): ${rawServerMsg}. Sign in again and retry.`,
    };
  }

  if (httpStatus === 403) {
    return {
      code,
      httpStatus,
      serverMessage: rawServerMsg,
      userMessage: `Permission denied for profile photograph upload (${detailParts}): ${rawServerMsg}`,
    };
  }

  if (httpStatus === 413 || /max|5\s*mb|size/i.test(rawServerMsg)) {
    return {
      code,
      httpStatus,
      serverMessage: rawServerMsg,
      userMessage: `Image rejected (${detailParts || 'size limit'}): ${rawServerMsg}`,
    };
  }

  if (httpStatus === 429) {
    return {
      code,
      httpStatus,
      serverMessage: rawServerMsg,
      userMessage: `ImageKit rate or free-tier quota limit reached (${detailParts}). Wait a moment before retrying.`,
    };
  }

  return {
    code,
    httpStatus,
    serverMessage: rawServerMsg,
    userMessage: `Profile photo upload failed${detailParts ? ` (${detailParts})` : ''}: ${rawServerMsg}`,
  };
}
