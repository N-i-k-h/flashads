import crypto from 'node:crypto';

function getSecretPepper() {
  const pepper = process.env.TOKEN_HASH_PEPPER?.trim() || process.env.JWT_SECRET?.trim();
  if (!pepper || pepper.length < 16) {
    throw new Error('JWT_SECRET (or TOKEN_HASH_PEPPER) must be configured with at least 16 characters.');
  }
  return pepper;
}

/**
 * One-way HMAC-SHA256 hash for pairing codes, refresh tokens, and device tokens.
 * Secrets are never stored in plain text in MongoDB.
 */
export function hashSecretValue(value) {
  return crypto.createHmac('sha256', getSecretPepper()).update(String(value)).digest('hex');
}

export function generateOpaqueDeviceToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function generateOpaqueRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

export function generateCsrfToken() {
  return crypto.randomBytes(24).toString('hex');
}
