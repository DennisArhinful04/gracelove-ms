import crypto from 'node:crypto';

const SCRYPT_KEY_LENGTH = 64;

/**
 * Hashes an Admin Access password using scrypt with a unique random 16-byte salt.
 */
export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a candidate password against a stored scrypt hash using constant-time comparison.
 * Also safely verifies legacy SHA-256 hex hashes if any exist in older deployments.
 */
export function verifyAdminPasswordHash(candidate: string, storedHash: string): boolean {
  if (!candidate || !storedHash) return false;

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derived = crypto.scryptSync(candidate, salt, SCRYPT_KEY_LENGTH);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  // Legacy SHA-256 fallback (constant-time)
  try {
    const derived = crypto.createHash('sha256').update(candidate).digest();
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Compares two plaintext secrets (e.g. env-configured override password) in constant time.
 */
export function timingSafeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Generates a high-entropy opaque session token and its SHA-256 storage hash.
 */
export function generateOpaqueSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}
