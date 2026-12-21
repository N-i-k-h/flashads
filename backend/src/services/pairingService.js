import crypto from 'node:crypto';
import { Screen } from '../models/Screen.js';
import { generateSixDigitCode } from '../utils/generatePairingCode.js';
import { generateOpaqueDeviceToken, hashSecretValue } from '../utils/hashToken.js';
import { AppError } from '../utils/apiResponse.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_PAIRING_ATTEMPTS = 5;
export const HEARTBEAT_OFFLINE_THRESHOLD_MS = 60 * 1000; // 60 seconds

/**
 * Generates a cryptographically random unique 6-digit pairing code and returns
 * both plain code (for one-time admin display) and its HMAC hash + 10m TTL.
 */
export async function issueUniquePairingCodePayload() {
  const now = new Date();
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const code = generateSixDigitCode();
    const codeHash = hashSecretValue(code);
    const conflict = await Screen.exists({
      pairingCodeHash: codeHash,
      pairingStatus: 'pending',
      pairingCodeUsed: false,
      pairingCodeExpiresAt: { $gt: now },
    });
    if (!conflict) {
      return {
        plainCode: code,
        pairingCodeHash: codeHash,
        pairingCodeExpiresAt: new Date(now.getTime() + PAIRING_CODE_TTL_MS),
      };
    }
  }
  throw new AppError('Unable to allocate a unique 6-digit pairing code. Please retry.', 500, 'CODE_GENERATION_FAILED');
}

export async function regenerateCodeForScreen(screen, actorMeta = {}) {
  const { plainCode, pairingCodeHash, pairingCodeExpiresAt } = await issueUniquePairingCodePayload();

  screen.pairingCodeHash = pairingCodeHash;
  screen.pairingCodeExpiresAt = pairingCodeExpiresAt;
  screen.pairingCodeUsed = false;
  screen.pairingAttempts = 0;
  screen.pairingStatus = 'pending';
  screen.deviceTokenHash = null;
  screen.deviceId = null;
  screen.deviceStatus = 'offline';

  await screen.save();

  logSecurityEvent('PAIRING_CODE_GENERATED', {
    screenId: String(screen._id),
    adminId: actorMeta.adminId || null,
    ip: actorMeta.ip || null,
  });

  return {
    screen: serializeAdminScreen(screen),
    verificationCode: {
      code: plainCode,
      expiresAt: pairingCodeExpiresAt.toISOString(),
    },
  };
}

/**
 * Atomically verifies a 6-digit pairing code to prevent concurrent replay/race conditions:
 * - Only pending, unused, unexpired codes with attempts < MAX_PAIRING_ATTEMPTS match atomically
 * - Invalidates the pairing code immediately upon verification
 * - Issues a 32-byte cryptographically random deviceToken and stores only its hash
 */
export async function verifyPlayerPairingCode({ code, deviceId, ip }) {
  const normalized = String(code || '').trim();
  if (!/^\d{6}$/.test(normalized)) {
    throw new AppError('Invalid Verification Code.', 400, 'INVALID_CODE');
  }

  const now = new Date();
  const codeHash = hashSecretValue(normalized);
  const plainDeviceToken = generateOpaqueDeviceToken();
  const deviceTokenHash = hashSecretValue(plainDeviceToken);
  const resolvedDeviceId =
    deviceId?.trim() || `DEV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  // Atomic check-and-consume prevents race conditions between two concurrent requests
  const pairedScreen = await Screen.findOneAndUpdate(
    {
      pairingCodeHash: codeHash,
      pairingStatus: 'pending',
      pairingCodeUsed: false,
      pairingCodeExpiresAt: { $gt: now },
      pairingAttempts: { $lt: MAX_PAIRING_ATTEMPTS },
    },
    {
      $set: {
        pairingCodeUsed: true,
        pairingCodeHash: null,
        pairingAttempts: 0,
        pairingStatus: 'verified',
        pairingDate: now,
        lastAuthenticatedAt: now,
        lastSeen: now,
        deviceStatus: 'online',
        deviceId: resolvedDeviceId,
        deviceTokenHash,
      },
    },
    { returnDocument: 'after' }
  );

  if (pairedScreen) {
    logSecurityEvent('SCREEN_PAIRED_SUCCESS', {
      screenId: String(pairedScreen._id),
      deviceId: resolvedDeviceId,
      ip,
    });

    return {
      screen: serializeAdminScreen(pairedScreen),
      deviceCredentials: {
        screenId: String(pairedScreen._id),
        screenName: pairedScreen.screenName,
        deviceId: resolvedDeviceId,
        deviceToken: plainDeviceToken,
        pairedAt: now.toISOString(),
      },
    };
  }

  // Inspect failure reason safely without leaking secret hashes or plain codes
  const matched = await Screen.findOne({ pairingCodeHash: codeHash }).select('+pairingCodeHash');
  if (!matched) {
    logSecurityEvent('PAIRING_FAILED_UNKNOWN_CODE', { ip }, 'warn');
    throw new AppError('Invalid Verification Code.', 401, 'INVALID_CODE');
  }

  if (matched.pairingStatus === 'revoked') {
    logSecurityEvent('PAIRING_FAILED_REVOKED', { screenId: String(matched._id), ip }, 'warn');
    throw new AppError('Invalid Verification Code.', 403, 'SCREEN_REVOKED');
  }

  if (matched.pairingCodeUsed || matched.pairingStatus !== 'pending') {
    logSecurityEvent('PAIRING_REPLAY_BLOCKED', { screenId: String(matched._id), ip }, 'warn');
    throw new AppError('Invalid Verification Code.', 401, 'CODE_ALREADY_USED');
  }

  // Increment failed attempts atomically on expired/locked codes
  const updatedAttempt = await Screen.findByIdAndUpdate(
    matched._id,
    { $inc: { pairingAttempts: 1 } },
    { returnDocument: 'after' }
  );

  if (updatedAttempt && updatedAttempt.pairingAttempts >= MAX_PAIRING_ATTEMPTS) {
    await Screen.updateOne(
      { _id: matched._id },
      { $set: { pairingCodeHash: null, pairingCodeUsed: true } }
    );
    logSecurityEvent('PAIRING_CODE_LOCKED', { screenId: String(matched._id), ip }, 'warn');
    throw new AppError(
      'Maximum verification attempts exceeded. Generate a new code in the admin dashboard.',
      429,
      'TOO_MANY_ATTEMPTS'
    );
  }

  logSecurityEvent('PAIRING_FAILED_EXPIRED', { screenId: String(matched._id), ip }, 'warn');
  throw new AppError('Invalid Verification Code.', 401, 'CODE_EXPIRED');
}

export const ROTATION_GRACE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes for lost-response recovery

/**
 * Atomically rotates a verified device's token and returns the new token once.
 * Supports one-time idempotent recovery when a dropped rotation response is retried
 * within ROTATION_GRACE_WINDOW_MS using the previous token + matching idempotency key.
 */
export async function rotateDeviceCredential(
  screen,
  currentTokenHash,
  ip,
  { idempotencyKey = '', isRecovery = false } = {}
) {
  const nextPlainToken = generateOpaqueDeviceToken();
  const nextTokenHash = hashSecretValue(nextPlainToken);
  const rotatedAt = new Date();
  const normalizedKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
  const pendingRotationKeyHash =
    normalizedKey.length >= 16 ? hashSecretValue(normalizedKey) : null;

  let updated;
  if (isRecovery && pendingRotationKeyHash) {
    updated = await Screen.findOneAndUpdate(
      {
        _id: screen._id,
        pairingStatus: 'verified',
        previousDeviceTokenHash: currentTokenHash,
        pendingRotationKeyHash,
        previousTokenGraceUntil: { $gt: rotatedAt },
      },
      {
        $set: {
          deviceTokenHash: nextTokenHash,
          previousDeviceTokenHash: null,
          pendingRotationKeyHash: null,
          previousTokenGraceUntil: null,
          lastAuthenticatedAt: rotatedAt,
        },
      },
      { returnDocument: 'after' }
    );
  } else {
    updated = await Screen.findOneAndUpdate(
      {
        _id: screen._id,
        pairingStatus: 'verified',
        deviceTokenHash: currentTokenHash,
      },
      {
        $set: {
          deviceTokenHash: nextTokenHash,
          previousDeviceTokenHash: pendingRotationKeyHash ? currentTokenHash : null,
          pendingRotationKeyHash,
          previousTokenGraceUntil: pendingRotationKeyHash
            ? new Date(rotatedAt.getTime() + ROTATION_GRACE_WINDOW_MS)
            : null,
          lastAuthenticatedAt: rotatedAt,
        },
      },
      { returnDocument: 'after' }
    );
  }

  if (!updated) {
    logSecurityEvent(
      'DEVICE_TOKEN_ROTATION_CONFLICT',
      { screenId: String(screen._id), deviceId: screen.deviceId, ip },
      'warn'
    );
    throw new AppError(
      'Device token was already rotated or revoked. Retry authentication.',
      409,
      'TOKEN_ROTATION_CONFLICT'
    );
  }

  logSecurityEvent(isRecovery ? 'DEVICE_TOKEN_ROTATION_RECOVERED' : 'DEVICE_TOKEN_ROTATED', {
    screenId: String(updated._id),
    deviceId: updated.deviceId,
    ip,
  });

  return {
    screenId: String(updated._id),
    deviceId: updated.deviceId,
    deviceToken: nextPlainToken,
    rotatedAt: rotatedAt.toISOString(),
    recovered: Boolean(isRecovery),
  };
}

/**
 * Revokes a screen and invalidates all active pairing codes and device tokens.
 */
export async function revokeScreenPairing(screen, actorMeta = {}) {
  screen.pairingStatus = 'revoked';
  screen.deviceStatus = 'offline';
  screen.deviceTokenHash = null;
  screen.previousDeviceTokenHash = null;
  screen.pendingRotationKeyHash = null;
  screen.previousTokenGraceUntil = null;
  screen.pairingCodeHash = null;
  screen.pairingCodeUsed = true;

  await screen.save();

  logSecurityEvent(
    'DEVICE_REVOKED',
    {
      screenId: String(screen._id),
      adminId: actorMeta.adminId || null,
      ip: actorMeta.ip || null,
    },
    'warn'
  );

  return serializeAdminScreen(screen);
}

export function computeEffectiveDeviceStatus(screenDoc) {
  if (screenDoc.pairingStatus !== 'verified') {
    return 'offline';
  }
  if (!screenDoc.lastSeen) {
    return screenDoc.deviceStatus || 'offline';
  }
  const ageMs = Date.now() - new Date(screenDoc.lastSeen).getTime();
  return ageMs <= HEARTBEAT_OFFLINE_THRESHOLD_MS ? 'online' : 'offline';
}

export function serializeAdminScreen(screenDoc) {
  const obj = typeof screenDoc.toObject === 'function' ? screenDoc.toObject() : { ...screenDoc };
  delete obj.pairingCodeHash;
  delete obj.deviceTokenHash;

  const effectiveDeviceStatus = computeEffectiveDeviceStatus(obj);

  return {
    id: String(obj._id),
    screenName: obj.screenName,
    description: obj.description || '',
    pairingStatus: obj.pairingStatus,
    pairingCodeExpiresAt: obj.pairingCodeExpiresAt ? new Date(obj.pairingCodeExpiresAt).toISOString() : null,
    pairingCodeUsed: Boolean(obj.pairingCodeUsed),
    deviceStatus: effectiveDeviceStatus,
    deviceId: obj.deviceId || null,
    lastSeen: obj.lastSeen ? new Date(obj.lastSeen).toISOString() : null,
    lastAuthenticatedAt: obj.lastAuthenticatedAt ? new Date(obj.lastAuthenticatedAt).toISOString() : null,
    pairingDate: obj.pairingDate ? new Date(obj.pairingDate).toISOString() : null,
    registrationDate: obj.registrationDate
      ? new Date(obj.registrationDate).toISOString()
      : new Date(obj.createdAt).toISOString(),
    orientation: obj.orientation || 'landscape',
    resolution: obj.resolution || '1920 x 1080',
    defaultImageDuration: obj.defaultImageDuration || 10,
    operatingHours: obj.operatingHours || {
      start: '07:00',
      end: '22:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
    assignedPlaylist:
      obj.assignedPlaylist && typeof obj.assignedPlaylist === 'object' && obj.assignedPlaylist._id
        ? {
            id: String(obj.assignedPlaylist._id),
            name: obj.assignedPlaylist.name,
            itemCount: Array.isArray(obj.assignedPlaylist.items) ? obj.assignedPlaylist.items.length : 0,
            totalDuration: Array.isArray(obj.assignedPlaylist.items)
              ? obj.assignedPlaylist.items.reduce((sum, item) => sum + (item.duration || 0), 0)
              : 0,
          }
        : obj.assignedPlaylist
        ? { id: String(obj.assignedPlaylist), name: null }
        : null,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
}
