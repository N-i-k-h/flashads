import crypto from 'node:crypto';

/**
 * Generates a cryptographically random 6-digit numeric pairing code (100000 - 999999).
 */
export function generateSixDigitCode() {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}
