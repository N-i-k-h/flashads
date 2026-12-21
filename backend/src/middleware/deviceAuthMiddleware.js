import { Screen } from '../models/Screen.js';
import { AppError } from '../utils/apiResponse.js';
import { hashSecretValue } from '../utils/hashToken.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

/**
 * Authenticates player device endpoints using Bearer device token or x-device-token header.
 * Strictly blocks pending or revoked screens from accessing playlists or heartbeats.
 * On POST /rotate-token only, permits one-time idempotent recovery if a matching
 * X-Rotation-Idempotency-Key accompanies the previous token inside its grace window.
 */
export async function requireDeviceAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken =
      typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'].trim() : '';
    const deviceToken = bearer || headerToken;

    if (!deviceToken) {
      logSecurityEvent('DEVICE_UNAUTHORIZED', { ip: req.ip, path: req.originalUrl }, 'warn');
      return next(new AppError('Device authentication token is required.', 401, 'DEVICE_UNAUTHORIZED'));
    }

    const tokenHash = hashSecretValue(deviceToken);
    let screen = await Screen.findOne({ deviceTokenHash: tokenHash }).select(
      '+deviceTokenHash +previousDeviceTokenHash +pendingRotationKeyHash'
    );
    let isRotationRecovery = false;

    if (!screen && req.method === 'POST' && req.path === '/rotate-token') {
      const recoveryKey =
        (typeof req.headers['x-rotation-idempotency-key'] === 'string'
          ? req.headers['x-rotation-idempotency-key'].trim()
          : '') ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '');
      if (recoveryKey.length >= 16) {
        const recoveryKeyHash = hashSecretValue(recoveryKey);
        const now = new Date();
        screen = await Screen.findOne({
          pairingStatus: 'verified',
          previousDeviceTokenHash: tokenHash,
          pendingRotationKeyHash: recoveryKeyHash,
          previousTokenGraceUntil: { $gt: now },
        }).select('+deviceTokenHash +previousDeviceTokenHash +pendingRotationKeyHash');
        if (screen) {
          isRotationRecovery = true;
        }
      }
    }

    if (!screen) {
      logSecurityEvent('DEVICE_INVALID_TOKEN', { ip: req.ip, path: req.originalUrl }, 'warn');
      return next(new AppError('Invalid or revoked device credentials.', 401, 'DEVICE_UNAUTHORIZED'));
    }

    if (screen.pairingStatus === 'revoked') {
      logSecurityEvent(
        'REVOKED_DEVICE_ACCESS_BLOCKED',
        { ip: req.ip, screenId: String(screen._id), path: req.originalUrl },
        'warn'
      );
      return next(
        new AppError(
          'This device has been revoked by an administrator. Playback is blocked.',
          403,
          'DEVICE_REVOKED'
        )
      );
    }

    if (screen.pairingStatus !== 'verified') {
      logSecurityEvent(
        'UNAUTHENTICATED_SCREEN_BLOCKED',
        { ip: req.ip, screenId: String(screen._id), path: req.originalUrl },
        'warn'
      );
      return next(
        new AppError(
          'Screen is not verified. Complete 6-digit pairing before accessing content.',
          403,
          'SCREEN_UNAUTHENTICATED'
        )
      );
    }

    req.playerScreen = screen;
    req.deviceTokenHash = tokenHash;
    req.isRotationRecovery = isRotationRecovery;
    next();
  } catch (error) {
    next(error);
  }
}
