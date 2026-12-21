import path from 'node:path';
import mongoose from 'mongoose';
import { Content } from '../models/Content.js';
import { Playlist } from '../models/Playlist.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';
import { assertResourceOwnership } from '../middleware/authMiddleware.js';
import { recordActivity } from '../utils/activityLogger.js';
import { removeTempFile } from '../middleware/uploadMiddleware.js';
import { extractVideoDurationFromFile } from '../utils/videoDuration.js';
import {
  deleteFile,
  ensureStorageConfigured,
  getFileUrl,
  uploadFile,
} from '../services/storageService.js';

function isStandaloneTxError(err) {
  return (
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    /transaction numbers are only allowed on a replica set/i.test(err?.message || '')
  );
}

async function serializeContent(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  let resolvedUrl = '';
  if (obj.storageKey) {
    resolvedUrl = await getFileUrl(obj.storageKey);
  }

  return {
    id: String(obj._id),
    title: obj.title,
    originalFileName: obj.originalFileName,
    fileName: obj.fileName,
    fileType: obj.fileType,
    mimeType: obj.mimeType,
    fileSize: obj.fileSize,
    fileUrl: resolvedUrl,
    thumbnailUrl: obj.fileType === 'image' ? resolvedUrl : '',
    duration: obj.duration ?? null,
    durationExact: obj.durationExact ?? null,
    durationDetected: Boolean(obj.durationDetected),
    orientation: obj.orientation || 'landscape',
    resolution: obj.resolution || '',
    uploadedBy: obj.uploadedBy ? String(obj.uploadedBy) : null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

export async function uploadContent(req, res, next) {
  let uploadedStorageKey = null;
  try {
    if (!req.file) {
      return next(
        new AppError('Please attach an image or video file under field "file".', 400, 'FILE_REQUIRED')
      );
    }

    ensureStorageConfigured();

    const verifiedType =
      req.verifiedFileType || (req.file.mimetype.startsWith('image/') ? 'image' : 'video');
    const verifiedMime = req.verifiedMimeType || req.file.mimetype;
    const isImage = verifiedType === 'image';
    const rawBaseTitle =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 200)
        : path.basename(req.file.originalname, path.extname(req.file.originalname)).slice(0, 200);
    const baseTitle = rawBaseTitle || req.file.originalname.slice(0, 200);
    const parsedDuration = Number(req.body?.duration);
    let duration = null;
    let durationExact = null;
    let durationDetected = false;
    if (isImage) {
      duration =
        Number.isFinite(parsedDuration) && parsedDuration >= 1
          ? Math.min(3600, Math.round(parsedDuration))
          : 10;
    } else {
      const probed = await extractVideoDurationFromFile(req.file.path, verifiedMime);
      if (probed.detected && probed.durationSeconds !== null) {
        duration = probed.durationSeconds;
        durationExact = probed.durationExact;
        durationDetected = true;
      } else {
        // Never silently fabricate a hardcoded 15-second duration when metadata extraction fails
        duration = null;
        durationExact = null;
        durationDetected = false;
      }
    }
    const orientation = req.body?.orientation === 'portrait' ? 'portrait' : 'landscape';
    const resolution =
      typeof req.body?.resolution === 'string' ? req.body.resolution.trim().slice(0, 40) : '';

    const { storageKey } = await uploadFile({
      filePath: req.file.path,
      buffer: req.file.buffer,
      fileSize: req.file.size,
      originalName: req.file.originalname,
      mimeType: verifiedMime,
      folder: `content/${verifiedType}s`,
    });
    uploadedStorageKey = storageKey;

    // Never persist expiring signed R2 URLs in MongoDB; resolve dynamically on read
    const created = await Content.create({
      title: baseTitle,
      originalFileName: req.file.originalname.slice(0, 200),
      fileName: req.file.originalname.slice(0, 200),
      fileType: verifiedType,
      mimeType: verifiedMime,
      fileSize: req.file.size,
      storageKey,
      fileUrl: '',
      thumbnailUrl: '',
      duration,
      durationExact,
      durationDetected,
      orientation,
      resolution,
      deletionStatus: 'active',
      uploadedBy: req.admin._id,
    });

    void recordActivity({
      actor: req.admin,
      action: 'content_uploaded',
      entityType: 'content',
      entityId: created._id,
      entityName: created.fileName,
      details: `${created.fileType} (${created.fileSize} bytes)`,
    });
    const serialized = await serializeContent(created);
    return sendSuccess(res, 201, { content: serialized }, 'Media uploaded successfully.');
  } catch (error) {
    if (uploadedStorageKey) {
      try {
        await deleteFile(uploadedStorageKey);
      } catch {
        // Best-effort rollback of newly uploaded orphan
      }
    }
    next(error);
  } finally {
    if (req.file?.path) {
      await removeTempFile(req.file.path);
    }
  }
}

export async function listContent(req, res, next) {
  try {
    const { q, fileType, sort, page, limit } = req.validatedQuery;

    const filter = { deletionStatus: { $ne: 'pending_storage_delete' } };
    if (req.admin.role !== 'superadmin') {
      filter.uploadedBy = req.admin._id;
    }
    if (fileType === 'image' || fileType === 'video') {
      filter.fileType = fileType;
    }
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { fileName: { $regex: escaped, $options: 'i' } },
        { title: { $regex: escaped, $options: 'i' } },
      ];
    }

    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      'name-asc': { fileName: 1 },
      'name-desc': { fileName: -1 },
      'size-desc': { fileSize: -1 },
    };
    const sortObj = sortMap[sort] || sortMap.newest;

    const [docs, total] = await Promise.all([
      Content.find(filter)
        .sort(sortObj)
        .skip((page - 1) * limit)
        .limit(limit),
      Content.countDocuments(filter),
    ]);

    const items = await Promise.all(docs.map(serializeContent));

    return sendSuccess(res, 200, {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getContentById(req, res, next) {
  try {
    const doc = await Content.findOne({
      _id: req.params.id,
      deletionStatus: { $ne: 'pending_storage_delete' },
    });
    if (!doc) {
      return next(new AppError('Content item not found.', 404, 'CONTENT_NOT_FOUND'));
    }
    assertResourceOwnership(doc.uploadedBy, req.admin, 'content', doc._id, req.ip);

    const serialized = await serializeContent(doc);
    return sendSuccess(res, 200, { content: serialized });
  } catch (error) {
    next(error);
  }
}

export async function updateContent(req, res, next) {
  try {
    const doc = await Content.findOne({
      _id: req.params.id,
      deletionStatus: { $ne: 'pending_storage_delete' },
    });
    if (!doc) {
      return next(new AppError('Content item not found.', 404, 'CONTENT_NOT_FOUND'));
    }
    assertResourceOwnership(doc.uploadedBy, req.admin, 'content', doc._id, req.ip);

    const updates = { ...req.validatedBody };
    if (doc.fileType === 'video' && updates.duration !== undefined) {
      return next(
        new AppError(
          'Video duration is detected automatically from the media file and cannot be edited.',
          400,
          'VIDEO_DURATION_READONLY'
        )
      );
    }
    if (updates.fileName && !updates.title) {
      const stripped = updates.fileName.replace(/\.[^/.]+$/, '').trim();
      updates.title = stripped || updates.fileName.trim();
    }

    Object.assign(doc, updates);
    await doc.save();

    void recordActivity({
      actor: req.admin,
      action: 'content_updated',
      entityType: 'content',
      entityId: doc._id,
      entityName: doc.fileName,
      details: 'Updated media metadata.',
    });
    const serialized = await serializeContent(doc);
    return sendSuccess(res, 200, { content: serialized }, 'Content updated successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * Safely detaches a Content document from playlists and marks it pending_storage_delete
 * BEFORE deleting the R2 object, so DB failures never lose media and R2 failures stay retryable.
 */
export async function deleteContent(req, res, next) {
  try {
    const doc = await Content.findById(req.params.id);
    if (!doc) {
      return next(new AppError('Content item not found.', 404, 'CONTENT_NOT_FOUND'));
    }
    assertResourceOwnership(doc.uploadedBy, req.admin, 'content', doc._id, req.ip);

    if (doc.storageKey) {
      ensureStorageConfigured();
    }

    const force = req.query.force === 'true' || req.body?.detachFromPlaylists === true;

    let detachedCount = 0;

    const detachAndMark = async (session) => {
      const opts = session ? { session } : {};
      const current = await Content.findById(doc._id, null, opts);
      if (!current) {
        throw new AppError('Content item not found.', 404, 'CONTENT_NOT_FOUND');
      }

      const referencingPlaylists = await Playlist.find(
        { 'items.contentId': current._id },
        null,
        opts
      );

      if (referencingPlaylists.length > 0 && !force && current.deletionStatus === 'active') {
        throw new AppError(
          `Content is currently assigned to ${referencingPlaylists.length} playlist(s): ${referencingPlaylists
            .map((p) => p.name)
            .join(', ')}. Confirm removal to detach it from those playlists.`,
          409,
          'CONTENT_IN_USE',
          { playlists: referencingPlaylists.map((p) => ({ id: String(p._id), name: p.name })) }
        );
      }

      // First mark content pending_storage_delete so concurrent playlist mutations reject it
      await Content.updateOne(
        { _id: current._id },
        {
          $set: {
            deletionStatus: 'pending_storage_delete',
            storageDeletePendingAt: current.storageDeletePendingAt || new Date(),
          },
        },
        opts
      );

      // Detach from every referencing playlist while preserving remaining item IDs & createdAt
      let localDetached = 0;
      for (const pl of referencingPlaylists) {
        pl.items = pl.items
          .filter((item) => String(item.contentId) !== String(current._id))
          .sort((a, b) => a.order - b.order)
          .map((item, idx) => ({
            _id: item._id,
            contentId: item.contentId,
            order: idx + 1,
            duration: item.duration,
            createdAt: item.createdAt,
          }));
        await pl.save(opts);
        localDetached += 1;
      }

      detachedCount = localDetached;
      return current;
    };

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await detachAndMark(session);
      });
    } catch (txErr) {
      if (isStandaloneTxError(txErr)) {
        await detachAndMark(null);
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    // DB references are now safely detached. Attempt R2 deletion only afterwards.
    if (doc.storageKey) {
      try {
        await deleteFile(doc.storageKey);
      } catch (storageErr) {
        await Content.updateOne(
          { _id: doc._id },
          {
            $inc: { storageDeleteAttempts: 1 },
            $set: {
              storageDeleteError: String(storageErr?.code || storageErr?.name || 'STORAGE_DELETE_FAILED').slice(0, 200),
              storageDeletePendingAt: new Date(),
            },
          }
        );
        return sendSuccess(
          res,
          202,
          { id: String(doc._id), pendingStorageDelete: true },
          'Content removed from playlists and queued for storage cleanup retry.'
        );
      }
    }

    await Content.deleteOne({ _id: doc._id });

    void recordActivity({
      actor: req.admin,
      action: 'content_deleted',
      entityType: 'content',
      entityId: doc._id,
      entityName: doc.fileName,
      details:
        detachedCount > 0
          ? `Detached from ${detachedCount} playlist(s) and deleted.`
          : 'Media deleted.',
    });
    return sendSuccess(
      res,
      200,
      { id: String(doc._id), pendingStorageDelete: false },
      'Content deleted successfully.'
    );
  } catch (error) {
    next(error);
  }
}

/**
 * Retries Cloudflare R2 object deletions for records left in pending_storage_delete.
 */
export async function retryPendingStorageDeletions(limit = 20) {
  const pending = await Content.find({ deletionStatus: 'pending_storage_delete' })
    .sort({ storageDeletePendingAt: 1 })
    .limit(limit);
  let deleted = 0;
  for (const doc of pending) {
    try {
      if (doc.storageKey) {
        await deleteFile(doc.storageKey);
      }
      await Content.deleteOne({ _id: doc._id });
      deleted += 1;
    } catch (err) {
      await Content.updateOne(
        { _id: doc._id },
        {
          $inc: { storageDeleteAttempts: 1 },
          $set: {
            storageDeleteError: String(err?.code || err?.name || 'STORAGE_DELETE_FAILED').slice(0, 200),
          },
        }
      );
    }
  }
  return deleted;
}
