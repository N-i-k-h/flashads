import mongoose from 'mongoose';
import { Playlist } from '../models/Playlist.js';
import { Content } from '../models/Content.js';
import { Screen } from '../models/Screen.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';
import { assertResourceOwnership } from '../middleware/authMiddleware.js';
import { getFileUrl } from '../services/storageService.js';
import { recordActivity } from '../utils/activityLogger.js';
import { runWithTransactionFallback } from '../utils/transaction.js';

async function serializePlaylist(playlistDoc) {
  const populated =
    typeof playlistDoc.populate === 'function'
      ? await playlistDoc.populate([
          { path: 'items.contentId' },
          { path: 'assignedScreens', select: 'screenName pairingStatus deviceStatus' },
        ])
      : playlistDoc;

  const sortedItems = [...(populated.items || [])].sort((a, b) => a.order - b.order);

  const items = await Promise.all(
    sortedItems
      .filter((item) => item.contentId && item.contentId.deletionStatus !== 'pending_storage_delete')
      .map(async (item) => {
        const content = item.contentId;
        const resolvedUrl = content.storageKey ? await getFileUrl(content.storageKey) : '';

        return {
          id: String(item._id),
          contentId: String(content._id),
          fileName: content.fileName,
          title: content.title,
          fileType: content.fileType,
          mimeType: content.mimeType,
          fileUrl: resolvedUrl,
          thumbnailUrl: content.fileType === 'image' ? resolvedUrl : '',
          orientation: content.orientation || 'landscape',
          duration:
            content.fileType === 'video'
              ? content.duration ?? null
              : item.duration ?? content.duration ?? 10,
          durationExact:
            content.fileType === 'video' ? content.durationExact ?? null : null,
          durationDetected: Boolean(content.durationDetected),
          order: item.order,
          createdAt: item.createdAt,
        };
      })
  );

  const totalDuration = items.reduce((sum, i) => sum + (i.duration || 0), 0);

  return {
    id: String(populated._id),
    name: populated.name,
    description: populated.description || '',
    items,
    totalDuration,
    assignedScreens: (populated.assignedScreens || []).map((s) =>
      typeof s === 'object' && s._id
        ? {
            id: String(s._id),
            screenName: s.screenName,
            pairingStatus: s.pairingStatus,
            deviceStatus: s.deviceStatus,
          }
        : String(s)
    ),
    createdAt: populated.createdAt,
    updatedAt: populated.updatedAt,
  };
}

async function validateAndNormalizeItems(rawItems, admin, ip) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  const seenContentIds = new Set();
  for (const item of rawItems) {
    if (!mongoose.Types.ObjectId.isValid(item.contentId)) {
      throw new AppError(`Invalid contentId: ${item.contentId}`, 400, 'INVALID_CONTENT_ID');
    }
    const idStr = String(item.contentId);
    if (seenContentIds.has(idStr)) {
      throw new AppError(
        'Duplicate content assignments are not allowed in the same playlist.',
        409,
        'DUPLICATE_PLAYLIST_ITEM'
      );
    }
    seenContentIds.add(idStr);
  }

  const contents = await Content.find({
    _id: { $in: Array.from(seenContentIds) },
    deletionStatus: { $ne: 'pending_storage_delete' },
  }).select('uploadedBy fileType duration');
  if (contents.length !== seenContentIds.size) {
    throw new AppError('One or more referenced content items do not exist.', 400, 'CONTENT_NOT_FOUND');
  }
  const contentById = new Map();
  for (const c of contents) {
    assertResourceOwnership(c.uploadedBy, admin, 'content', c._id, ip);
    contentById.set(String(c._id), c);
  }

  return rawItems.map((item, idx) => {
    const content = contentById.get(String(item.contentId));
    const isVideo = content?.fileType === 'video';
    const videoDuration =
      typeof content?.duration === 'number' && content.duration >= 1
        ? Math.min(3600, Math.round(content.duration))
        : null;
    const imageDuration = Math.min(
      3600,
      Math.max(1, Number(item.duration) || Number(content?.duration) || 10)
    );
    return {
      ...(item.id && mongoose.Types.ObjectId.isValid(item.id)
        ? { _id: new mongoose.Types.ObjectId(item.id) }
        : {}),
      contentId: item.contentId,
      order: item.order ?? idx + 1,
      duration: isVideo ? videoDuration : imageDuration,
    };
  });
}

export async function createPlaylist(req, res, next) {
  try {
    const { name, description, items, assignedScreens } = req.validatedBody;
    const normalizedItems = await validateAndNormalizeItems(items, req.admin, req.ip);

    const uniqueScreenIds = [...new Set(assignedScreens)];
    if (uniqueScreenIds.length > 0) {
      const screens = await Screen.find({ _id: { $in: uniqueScreenIds } }).select('createdBy');
      if (screens.length !== uniqueScreenIds.length) {
        return next(new AppError('One or more assigned screens do not exist.', 400, 'SCREEN_NOT_FOUND'));
      }
      for (const s of screens) {
        assertResourceOwnership(s.createdBy, req.admin, 'screen', s._id, req.ip);
      }
    }

    const playlist = await runWithTransactionFallback(async (session) => {
      const opt = session ? { session } : {};
      const [created] = await Playlist.create(
        [
          {
            name,
            description,
            items: normalizedItems,
            assignedScreens: uniqueScreenIds,
            isDefault: false,
            createdBy: req.admin._id,
          },
        ],
        opt
      );

      if (uniqueScreenIds.length > 0) {
        // Remove these screens from any previous playlists so reverse references stay consistent
        await Playlist.updateMany(
          { _id: { $ne: created._id }, assignedScreens: { $in: uniqueScreenIds } },
          { $pull: { assignedScreens: { $in: uniqueScreenIds } } },
          opt
        );
        await Screen.updateMany(
          { _id: { $in: uniqueScreenIds } },
          { $set: { assignedPlaylist: created._id } },
          opt
        );
      }
      return created;
    });

    void recordActivity({
      actor: req.admin,
      action: 'playlist_created',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `${normalizedItems.length} item(s), ${uniqueScreenIds.length} screen(s) assigned.`,
    });

    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 201, { playlist: serialized }, 'Playlist created successfully.');
  } catch (error) {
    next(error);
  }
}

export async function listPlaylists(req, res, next) {
  try {
    const filter = req.admin.role === 'superadmin' ? {} : { createdBy: req.admin._id };
    const docs = await Playlist.find(filter).sort({ updatedAt: -1 });
    const playlists = await Promise.all(docs.map(serializePlaylist));
    return sendSuccess(res, 200, { playlists });
  } catch (error) {
    next(error);
  }
}

export async function getPlaylistById(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized });
  } catch (error) {
    next(error);
  }
}

export async function updatePlaylist(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const { name, description, items } = req.validatedBody;
    if (name !== undefined) playlist.name = name;
    if (description !== undefined) playlist.description = description;
    if (items !== undefined) {
      const existingByContentId = new Map(
        playlist.items.map((item) => [String(item.contentId), item])
      );
      const normalized = await validateAndNormalizeItems(items, req.admin, req.ip);
      playlist.items = normalized.map((item, idx) => {
        const prev = existingByContentId.get(String(item.contentId));
        return {
          _id: prev?._id || item._id || new mongoose.Types.ObjectId(),
          contentId: item.contentId,
          order: idx + 1,
          duration: item.duration,
          createdAt: prev?.createdAt || new Date(),
        };
      });
    }

    await playlist.save();
    void recordActivity({
      actor: req.admin,
      action: 'playlist_updated',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `${playlist.items.length} item(s) in playlist.`,
    });
    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized }, 'Playlist updated successfully.');
  } catch (error) {
    next(error);
  }
}

export async function deletePlaylist(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const force = req.query.force === 'true' || req.body?.force === true;
    const assignedScreens = await runWithTransactionFallback(async (session) => {
      const opt = session ? { session } : {};
      const current = await Playlist.findById(playlist._id, null, opt);
      if (!current) {
        throw new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND');
      }
      const linkedScreens = await Screen.find(
        {
          $or: [
            { assignedPlaylist: current._id },
            { _id: { $in: current.assignedScreens || [] } },
          ],
        },
        'screenName',
        opt
      );

      if (linkedScreens.length > 0 && !force) {
        throw new AppError(
          `Playlist is currently assigned to ${linkedScreens.length} screen(s): ${linkedScreens
            .map((s) => s.screenName)
            .join(', ')}. Confirm deletion to unassign those screens first.`,
          409,
          'PLAYLIST_IN_USE',
          {
            screens: linkedScreens.map((s) => ({
              id: String(s._id),
              screenName: s.screenName,
            })),
          }
        );
      }

      if (linkedScreens.length > 0) {
        await Screen.updateMany(
          { assignedPlaylist: current._id },
          { $set: { assignedPlaylist: null } },
          opt
        );
      }
      await Playlist.deleteOne({ _id: current._id }, opt);
      return linkedScreens;
    });

    void recordActivity({
      actor: req.admin,
      action: 'playlist_deleted',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details:
        assignedScreens.length > 0
          ? `Unassigned from ${assignedScreens.length} screen(s) and deleted.`
          : 'Playlist deleted.',
    });

    return sendSuccess(res, 200, { id: String(playlist._id) }, 'Playlist deleted successfully.');
  } catch (error) {
    next(error);
  }
}

export async function addPlaylistItem(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const { contentId, duration } = req.validatedBody;
    const content = await Content.findOne({
      _id: contentId,
      deletionStatus: { $ne: 'pending_storage_delete' },
    });
    if (!content) {
      return next(new AppError('Referenced content does not exist.', 404, 'CONTENT_NOT_FOUND'));
    }
    assertResourceOwnership(content.uploadedBy, req.admin, 'content', content._id, req.ip);

    const duplicate = playlist.items.some((i) => String(i.contentId) === String(content._id));
    if (duplicate) {
      return next(
        new AppError('This media item is already in the playlist.', 409, 'DUPLICATE_PLAYLIST_ITEM')
      );
    }

    const nextOrder = playlist.items.length + 1;
    const isVideo = content.fileType === 'video';
    const resolvedDuration = isVideo
      ? typeof content.duration === 'number' && content.duration >= 1
        ? Math.min(3600, Math.round(content.duration))
        : null
      : duration || content.duration || 10;
    playlist.items.push({
      contentId: content._id,
      order: nextOrder,
      duration: resolvedDuration,
    });

    await playlist.save();
    void recordActivity({
      actor: req.admin,
      action: 'playlist_item_added',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `Added ${content.fileName}.`,
    });
    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized }, 'Item added to playlist.');
  } catch (error) {
    next(error);
  }
}

export async function removePlaylistItem(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const targetId = req.params.contentId;
    const beforeCount = playlist.items.length;
    const remaining = playlist.items
      .filter((item) => String(item.contentId) !== targetId && String(item._id) !== targetId)
      .sort((a, b) => a.order - b.order)
      .map((item, idx) => ({
        _id: item._id,
        contentId: item.contentId,
        order: idx + 1,
        duration: item.duration,
        createdAt: item.createdAt,
      }));

    if (remaining.length === beforeCount) {
      return next(new AppError('Playlist item not found.', 404, 'PLAYLIST_ITEM_NOT_FOUND'));
    }

    playlist.items = remaining;
    await playlist.save();

    void recordActivity({
      actor: req.admin,
      action: 'playlist_item_removed',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `${remaining.length} item(s) remaining.`,
    });

    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized }, 'Item removed from playlist.');
  } catch (error) {
    next(error);
  }
}

export async function reorderPlaylistItems(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const { items: reorderedInput } = req.validatedBody;
    const existingByContentId = new Map(
      playlist.items.map((item) => [String(item.contentId), item])
    );

    if (reorderedInput.length !== playlist.items.length) {
      return next(
        new AppError(
          'Reorder payload must include every item currently in the playlist.',
          400,
          'INVALID_REORDER'
        )
      );
    }

    const contentDocs = await Content.find({
      _id: { $in: playlist.items.map((item) => item.contentId) },
    }).select('fileType duration');
    const contentMetaById = new Map(contentDocs.map((c) => [String(c._id), c]));

    const seen = new Set();
    const updatedItems = reorderedInput.map((entry, idx) => {
      const idStr = String(entry.contentId);
      if (seen.has(idStr) || !existingByContentId.has(idStr)) {
        throw new AppError(
          `Invalid or duplicate contentId in reorder payload: ${idStr}`,
          400,
          'INVALID_REORDER'
        );
      }
      seen.add(idStr);
      const prev = existingByContentId.get(idStr);
      const meta = contentMetaById.get(idStr);
      const isVideo = meta?.fileType === 'video';
      return {
        _id: prev._id,
        contentId: prev.contentId,
        order: idx + 1,
        duration: isVideo
          ? typeof meta?.duration === 'number' && meta.duration >= 1
            ? Math.min(3600, Math.round(meta.duration))
            : null
          : entry.duration ?? prev.duration ?? 10,
        createdAt: prev.createdAt,
      };
    });

    playlist.items = updatedItems;
    await playlist.save();

    void recordActivity({
      actor: req.admin,
      action: 'playlist_reordered',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `Updated order of ${updatedItems.length} item(s).`,
    });

    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized }, 'Playlist order updated.');
  } catch (error) {
    next(error);
  }
}

export async function assignPlaylistToScreens(req, res, next) {
  try {
    const playlist = await Playlist.findById(req.params.id);
    if (!playlist) {
      return next(new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND'));
    }
    assertResourceOwnership(playlist.createdBy, req.admin, 'playlist', playlist._id, req.ip);

    const uniqueScreenIds = [...new Set(req.validatedBody.screenIds)];
    if (uniqueScreenIds.length > 0) {
      const screens = await Screen.find({ _id: { $in: uniqueScreenIds } }).select('createdBy');
      if (screens.length !== uniqueScreenIds.length) {
        return next(new AppError('One or more screen IDs do not exist.', 404, 'SCREEN_NOT_FOUND'));
      }
      for (const s of screens) {
        assertResourceOwnership(s.createdBy, req.admin, 'screen', s._id, req.ip);
      }
    }

    await runWithTransactionFallback(async (session) => {
      const opt = session ? { session } : {};
      await Screen.updateMany(
        { assignedPlaylist: playlist._id, _id: { $nin: uniqueScreenIds } },
        { $set: { assignedPlaylist: null } },
        opt
      );

      if (uniqueScreenIds.length > 0) {
        await Playlist.updateMany(
          { _id: { $ne: playlist._id }, assignedScreens: { $in: uniqueScreenIds } },
          { $pull: { assignedScreens: { $in: uniqueScreenIds } } },
          opt
        );
        await Screen.updateMany(
          { _id: { $in: uniqueScreenIds } },
          { $set: { assignedPlaylist: playlist._id } },
          opt
        );
      }

      const freshPlaylist = await Playlist.findById(playlist._id, null, opt);
      if (!freshPlaylist) {
        throw new AppError('Playlist not found.', 404, 'PLAYLIST_NOT_FOUND');
      }
      freshPlaylist.assignedScreens = uniqueScreenIds;
      await freshPlaylist.save(opt);
      playlist.assignedScreens = freshPlaylist.assignedScreens;
      playlist.updatedAt = freshPlaylist.updatedAt;
    });

    void recordActivity({
      actor: req.admin,
      action: 'playlist_assigned',
      entityType: 'playlist',
      entityId: playlist._id,
      entityName: playlist.name,
      details: `Assigned to ${uniqueScreenIds.length} screen(s).`,
    });

    const serialized = await serializePlaylist(playlist);
    return sendSuccess(res, 200, { playlist: serialized }, 'Playlist screen assignments updated.');
  } catch (error) {
    next(error);
  }
}
