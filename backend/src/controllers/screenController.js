import { Screen } from '../models/Screen.js';
import { Playlist } from '../models/Playlist.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';
import { assertResourceOwnership } from '../middleware/authMiddleware.js';
import { recordActivity } from '../utils/activityLogger.js';
import { runWithTransactionFallback } from '../utils/transaction.js';
import {
  issueUniquePairingCodePayload,
  regenerateCodeForScreen,
  revokeScreenPairing,
  serializeAdminScreen,
} from '../services/pairingService.js';

export async function createScreen(req, res, next) {
  try {
    const payload = req.validatedBody;
    const { plainCode, pairingCodeHash, pairingCodeExpiresAt } =
      await issueUniquePairingCodePayload();

    const screen = await runWithTransactionFallback(async (session) => {
      const opt = session ? { session } : {};
      const [createdScreen] = await Screen.create(
        [
          {
            screenName: payload.screenName,
            description: payload.description || '',
            orientation: payload.orientation,
            resolution:
              payload.resolution ||
              (payload.orientation === 'portrait' ? '1080 x 1920' : '1920 x 1080'),
            defaultImageDuration: payload.defaultImageDuration || 10,
            operatingHours: payload.operatingHours,
            pairingCodeHash,
            pairingCodeExpiresAt,
            pairingCodeUsed: false,
            pairingAttempts: 0,
            pairingStatus: 'pending',
            deviceStatus: 'offline',
            registrationDate: new Date(),
            createdBy: req.admin._id,
          },
        ],
        opt
      );

      const [defaultPlaylist] = await Playlist.create(
        [
          {
            name: `${createdScreen.screenName} Playlist`,
            description: `Default playback sequence for ${createdScreen.screenName}`,
            items: [],
            assignedScreens: [createdScreen._id],
            isDefault: true,
            createdBy: req.admin._id,
          },
        ],
        opt
      );

      createdScreen.assignedPlaylist = defaultPlaylist._id;
      await createdScreen.save(opt);
      return createdScreen;
    });

    await screen.populate('assignedPlaylist', 'name items');
    void recordActivity({
      actor: req.admin,
      action: 'screen_created',
      entityType: 'screen',
      entityId: screen._id,
      entityName: screen.screenName,
      details: `${screen.orientation} (${screen.resolution})`,
    });

    return sendSuccess(
      res,
      201,
      {
        screen: serializeAdminScreen(screen),
        verificationCode: {
          code: plainCode,
          expiresAt: pairingCodeExpiresAt.toISOString(),
        },
      },
      'Screen registered with 6-digit verification code.'
    );
  } catch (error) {
    next(error);
  }
}

export async function listScreens(req, res, next) {
  try {
    const { q, deviceStatus, pairingStatus, sort } = req.validatedQuery;

    const filter = {};
    if (req.admin.role !== 'superadmin') {
      filter.createdBy = req.admin._id;
    }
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { screenName: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
      ];
    }
    if (pairingStatus === 'pending' || pairingStatus === 'verified' || pairingStatus === 'revoked') {
      filter.pairingStatus = pairingStatus;
    }

    const docs = await Screen.find(filter).populate('assignedPlaylist', 'name items');
    let screens = docs.map(serializeAdminScreen);

    if (deviceStatus === 'online' || deviceStatus === 'offline') {
      screens = screens.filter((s) => s.deviceStatus === deviceStatus);
    }

    if (sort === 'name-asc') {
      screens.sort((a, b) => a.screenName.localeCompare(b.screenName));
    } else if (sort === 'name-desc') {
      screens.sort((a, b) => b.screenName.localeCompare(a.screenName));
    } else if (sort === 'last-seen') {
      screens.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
    } else if (sort === 'status') {
      screens.sort((a, b) => a.deviceStatus.localeCompare(b.deviceStatus));
    }

    return sendSuccess(res, 200, { screens });
  } catch (error) {
    next(error);
  }
}

export async function getScreenById(req, res, next) {
  try {
    const screen = await Screen.findById(req.params.id).populate('assignedPlaylist', 'name items');
    if (!screen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }
    assertResourceOwnership(screen.createdBy, req.admin, 'screen', screen._id, req.ip);

    return sendSuccess(res, 200, { screen: serializeAdminScreen(screen) });
  } catch (error) {
    next(error);
  }
}

export async function updateScreen(req, res, next) {
  try {
    const screen = await Screen.findById(req.params.id);
    if (!screen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }
    assertResourceOwnership(screen.createdBy, req.admin, 'screen', screen._id, req.ip);

    const updates = { ...req.validatedBody };

    const hasPlaylistChange = Object.prototype.hasOwnProperty.call(updates, 'assignedPlaylist');
    if (hasPlaylistChange) {
      const nextPlaylistId = updates.assignedPlaylist;
      const previousPlaylistId = screen.assignedPlaylist ? String(screen.assignedPlaylist) : null;

      if (nextPlaylistId) {
        const targetPl = await Playlist.findById(nextPlaylistId);
        if (!targetPl) {
          return next(new AppError('Assigned playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
        }
        assertResourceOwnership(targetPl.createdBy, req.admin, 'playlist', targetPl._id, req.ip);
      }

      await runWithTransactionFallback(async (session) => {
        const opt = session ? { session } : {};
        if (nextPlaylistId) {
          await Playlist.updateOne(
            { _id: nextPlaylistId },
            { $addToSet: { assignedScreens: screen._id } },
            opt
          );
        }
        if (previousPlaylistId && previousPlaylistId !== String(nextPlaylistId || '')) {
          await Playlist.updateOne(
            { _id: previousPlaylistId },
            { $pull: { assignedScreens: screen._id } },
            opt
          );
        }
        Object.assign(screen, updates);
        await screen.save(opt);
      });
    } else {
      Object.assign(screen, updates);
      await screen.save();
    }
    await screen.populate('assignedPlaylist', 'name items');
    void recordActivity({
      actor: req.admin,
      action: 'screen_updated',
      entityType: 'screen',
      entityId: screen._id,
      entityName: screen.screenName,
      details: `${screen.orientation} (${screen.resolution})`,
    });

    return sendSuccess(res, 200, { screen: serializeAdminScreen(screen) }, 'Screen updated successfully.');
  } catch (error) {
    next(error);
  }
}

export async function deleteScreen(req, res, next) {
  try {
    const screen = await Screen.findById(req.params.id);
    if (!screen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }
    assertResourceOwnership(screen.createdBy, req.admin, 'screen', screen._id, req.ip);

    const screenId = screen._id;
    const screenName = screen.screenName;
    const candidatePlaylistId = screen.assignedPlaylist;

    const deletedDefaultPlaylistId = await runWithTransactionFallback(async (session) => {
      let deletedId = null;
      const opt = session ? { session } : {};
      await Playlist.updateMany(
        { assignedScreens: screenId },
        { $pull: { assignedScreens: screenId } },
        opt
      );
      await Screen.deleteOne({ _id: screenId }, opt);

      if (candidatePlaylistId) {
        const remainingScreenCount = await Screen.countDocuments(
          { assignedPlaylist: candidatePlaylistId },
          opt
        );
        if (remainingScreenCount === 0) {
          const pl = await Playlist.findById(candidatePlaylistId, null, opt);
          const isUnreferencedEmptyDefault =
            pl &&
            (pl.assignedScreens?.length || 0) === 0 &&
            (pl.items?.length || 0) === 0 &&
            (pl.isDefault === true ||
              (pl.isDefault === undefined &&
                (pl.description === `Default playback sequence for ${screenName}` ||
                  pl.name === `${screenName} Playlist`)));
          if (isUnreferencedEmptyDefault) {
            await Playlist.deleteOne({ _id: pl._id }, opt);
            deletedId = String(pl._id);
          }
        }
      }
      return deletedId;
    });

    void recordActivity({
      actor: req.admin,
      action: 'screen_deleted',
      entityType: 'screen',
      entityId: screenId,
      entityName: screenName,
      details: deletedDefaultPlaylistId
        ? 'Screen deleted and unreferenced default playlist cleaned up.'
        : 'Screen deleted; shared playlists preserved.',
    });

    return sendSuccess(
      res,
      200,
      {
        id: String(screenId),
        deletedDefaultPlaylistId,
      },
      'Screen deleted successfully.'
    );
  } catch (error) {
    next(error);
  }
}

export async function generateScreenCode(req, res, next) {
  try {
    const screen = await Screen.findById(req.params.id).select('+pairingCodeHash +deviceTokenHash');
    if (!screen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }
    assertResourceOwnership(screen.createdBy, req.admin, 'screen', screen._id, req.ip);

    const result = await regenerateCodeForScreen(screen, {
      adminId: String(req.admin._id),
      ip: req.ip,
    });
    return sendSuccess(res, 200, result, 'New 6-digit verification code generated.');
  } catch (error) {
    next(error);
  }
}

export async function revokeScreen(req, res, next) {
  try {
    const screen = await Screen.findById(req.params.id).select('+pairingCodeHash +deviceTokenHash');
    if (!screen) {
      return next(new AppError('Screen not found.', 404, 'SCREEN_NOT_FOUND'));
    }
    assertResourceOwnership(screen.createdBy, req.admin, 'screen', screen._id, req.ip);

    const serialized = await revokeScreenPairing(screen, {
      adminId: String(req.admin._id),
      ip: req.ip,
    });
    void recordActivity({
      actor: req.admin,
      action: 'screen_revoked',
      entityType: 'screen',
      entityId: screen._id,
      entityName: screen.screenName,
      details: 'Device credentials revoked.',
    });
    return sendSuccess(res, 200, { screen: serialized }, 'Screen device revoked.');
  } catch (error) {
    next(error);
  }
}
