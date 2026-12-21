import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Admin } from '../models/Admin.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { hashSecretValue } from '../utils/hashToken.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const emailArg = process.argv.find((arg) => arg.startsWith('--email='));
const email = emailArg ? emailArg.slice('--email='.length).trim().toLowerCase() : '';

if (!email) {
  console.error('Usage: node src/scripts/createPasswordReset.js --email=admin@example.com');
  process.exit(1);
}

await connectDatabase();
try {
  const admin = await Admin.findOne({ email });
  if (!admin) {
    console.error('[PasswordReset] No admin account found for that email.');
    process.exitCode = 1;
  } else {
    const ttlMinutes = Math.max(5, Number(process.env.PASSWORD_RESET_TTL_MINUTES) || 30);
    const plainToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSecretValue(plainToken);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    await PasswordResetToken.updateMany(
      { adminId: admin._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );
    await PasswordResetToken.create({
      tokenHash,
      adminId: admin._id,
      expiresAt,
      requestedByIp: 'cli',
    });

    const baseUrl = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim();
    console.log(`[PasswordReset] Single-use reset token created (expires ${expiresAt.toISOString()}).`);
    console.log(`[PasswordReset] Reset URL: ${baseUrl}/reset-password?token=${plainToken}`);
  }
} finally {
  await disconnectDatabase();
}
