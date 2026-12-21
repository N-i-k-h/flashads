import mongoose from 'mongoose';
import { Playlist } from '../models/Playlist.js';
import { Screen } from '../models/Screen.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';
import { assertResourceOwnership } from '../middleware/authMiddleware.js';
import {
  computeEffectiveDeviceStatus,
  revokeScreenPairing,
  rotateDeviceCredential,
  verifyPlayerPairingCode,
} from '../services/pairingService.js';
import { getFileUrl } from '../services/storageService.js';

export async function verifyCode(req, res, next) {
  try {
    const { code, deviceId } = req.validatedBody;
    const result = await verifyPlayerPairingCode({ code, deviceId, ip: req.ip });
    return sendSuccess(res, 200, result, 'Screen verified and paired successfully.');
  } catch (error) {
    next(error);
  }
}

export async function heartbeat(req, res, next) {
  try {
    const screen = req.playerScreen;
    const now = new Date();
    // Atomic conditional update prevents a heartbeat from flipping a revoked screen back to online
    const result = await Screen.updateOne(
      {
        _id: screen._id,
        pairingStatus: 'verified',
        deviceTokenHash: req.deviceTokenHash,
      },
      {
        $set: {
          lastSeen: now,
          deviceStatus: 'online',
        },
      }
    );

    if (result.matchedCount === 0) {
      return next(new AppError('Invalid or revoked device credentials.', 401, 'DEVICE_UNAUTHORIZED'));
    }

    return sendSuccess(res, 200, {
      ok: true,
      screenId: String(screen._id),
      pairingStatus: 'verified',
      deviceStatus: 'online',
      lastSeen: now.toISOString(),
    });
  } catch (error) {
    next(error);
  }
}

export async function rotateToken(req, res, next) {
  try {
    const idempotencyKey =
      (typeof req.headers['x-rotation-idempotency-key'] === 'string'
        ? req.headers['x-rotation-idempotency-key'].trim()
        : '') ||
      (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '');

    const credentials = await rotateDeviceCredential(
      req.playerScreen,
      req.deviceTokenHash,
      req.ip,
      { idempotencyKey, isRecovery: Boolean(req.isRotationRecovery) }
    );
    return sendSuccess(res, 200, { deviceCredentials: credentials }, 'Device token rotated.');
  } catch (error) {
    next(error);
  }
}

export async function getPlayerPlaylist(req, res, next) {
  try {
    const screen = req.playerScreen;
    const effectiveStatus = computeEffectiveDeviceStatus(screen);

    if (!screen.assignedPlaylist) {
      return sendSuccess(res, 200, {
        screen: {
          id: String(screen._id),
          screenName: screen.screenName,
          orientation: screen.orientation,
          pairingStatus: screen.pairingStatus,
          deviceStatus: effectiveStatus,
        },
        playlist: null,
      });
    }

    const playlist = await Playlist.findById(screen.assignedPlaylist).populate('items.contentId');
    if (!playlist) {
      return sendSuccess(res, 200, {
        screen: {
          id: String(screen._id),
          screenName: screen.screenName,
          orientation: screen.orientation,
          pairingStatus: screen.pairingStatus,
          deviceStatus: effectiveStatus,
        },
        playlist: null,
      });
    }

    const sortedItems = [...playlist.items].sort((a, b) => a.order - b.order);
    const items = await Promise.all(
      sortedItems
        .filter((item) => item.contentId && item.contentId.deletionStatus !== 'pending_storage_delete')
        .map(async (item) => {
          const content = item.contentId;
          const fileUrl = content.storageKey ? await getFileUrl(content.storageKey) : '';

          return {
            id: String(item._id),
            contentId: String(content._id),
            fileName: content.fileName,
            fileType: content.fileType,
            mimeType: content.mimeType,
            fileSize: content.fileSize || 0,
            fileUrl,
            thumbnailUrl: content.fileType === 'image' ? fileUrl : '',
            orientation: content.orientation || 'landscape',
            duration:
              content.fileType === 'video'
                ? content.duration ?? null
                : item.duration ?? content.duration ?? 10,
            durationExact:
              content.fileType === 'video' ? content.durationExact ?? null : null,
            durationDetected: Boolean(content.durationDetected),
            order: item.order,
          };
        })
    );

    return sendSuccess(res, 200, {
      screen: {
        id: String(screen._id),
        screenName: screen.screenName,
        orientation: screen.orientation,
        pairingStatus: screen.pairingStatus,
        deviceStatus: effectiveStatus,
      },
      playlist: {
        id: String(playlist._id),
        name: playlist.name,
        items,
        totalDuration: items.reduce((sum, i) => sum + (i.duration || 0), 0),
        updatedAt: playlist.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function revokePlayer(req, res, next) {
  try {
    if (req.playerScreen) {
      const screen = await revokeScreenPairing(req.playerScreen, { ip: req.ip });
      return sendSuccess(res, 200, { screen }, 'Device revoked successfully.');
    }

    const targetScreenId = req.body?.screenId;
    if (!targetScreenId || !mongoose.Types.ObjectId.isValid(targetScreenId)) {
      return next(new AppError('Valid screenId is required to revoke.', 400, 'INVALID_ID'));
    }

    const targetScreen = await Screen.findById(targetScreenId).select('+pairingCodeHash +deviceTokenHash');
    if (!targetScreen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }

    assertResourceOwnership(targetScreen.createdBy, req.admin, 'screen', targetScreen._id, req.ip);

    const serialized = await revokeScreenPairing(targetScreen, {
      adminId: String(req.admin._id),
      ip: req.ip,
    });
    return sendSuccess(res, 200, { screen: serialized }, 'Device revoked successfully.');
  } catch (error) {
    next(error);
  }
}
