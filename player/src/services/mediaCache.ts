import * as RNFS from '@dr.pogodin/react-native-fs';
import {NativeModules} from 'react-native';
import {
  deleteMediaRecords,
  getAllMediaRecords,
  upsertMediaRecord,
  verifyMediaHeader,
} from './manifestStore';
import type {
  BackendPlaylistItem,
  CachedMediaRecord,
  CacheStorageStats,
  LocalManifestItem,
  LocalPlaylistManifest,
} from '../types/player';

export const MIN_FREE_SPACE_BUFFER_BYTES = 50 * 1024 * 1024; // 50 MB safety reserve

export const MEDIA_CACHE_DIR = `${RNFS.DocumentDirectoryPath}/flashads_media`;
export const MEDIA_TEMP_DIR = `${MEDIA_CACHE_DIR}/tmp`;

export type MediaCacheErrorCode =
  | 'URL_EXPIRED'
  | 'INSUFFICIENT_STORAGE'
  | 'DOWNLOAD_INTERRUPTED'
  | 'VERIFICATION_FAILED'
  | 'INVALID_MEDIA_URL';

export class MediaCacheError extends Error {
  readonly code: MediaCacheErrorCode;
  readonly statusCode?: number;

  constructor(code: MediaCacheErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = 'MediaCacheError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function isDebugRuntime(): boolean {
  const nativeEnv = NativeModules.FlashAdsEnv as {isDebug?: boolean} | undefined;
  return typeof nativeEnv?.isDebug === 'boolean' ? nativeEnv.isDebug : __DEV__;
}

function sanitizeSegment(input: string, fallback: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

function resolveFileExtension(item: BackendPlaylistItem): string {
  const fromName = item.fileName.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1]?.toLowerCase();
  if (fromName) {
    return `.${fromName}`;
  }
  const mime = item.mimeType.toLowerCase();
  if (mime.includes('png')) {
    return '.png';
  }
  if (mime.includes('webp')) {
    return '.webp';
  }
  if (mime.includes('gif')) {
    return '.gif';
  }
  if (mime.includes('webm')) {
    return '.webm';
  }
  if (mime.includes('quicktime')) {
    return '.mov';
  }
  if (item.fileType === 'video' || mime.includes('mp4')) {
    return '.mp4';
  }
  return '.jpg';
}

/**
 * Deterministic app-private file path keyed by backend contentId and stable metadata
 * so duplicate media across playlist updates or order changes is reused without re-downloading.
 */
export function buildCachedFilePath(item: BackendPlaylistItem): string {
  const safeId = sanitizeSegment(item.contentId, 'item');
  const ext = resolveFileExtension(item);
  const rawBase = item.fileName.replace(/\.[^.]+$/, '');
  const safeBase = sanitizeSegment(rawBase, item.fileType);
  return `${MEDIA_CACHE_DIR}/${safeId}_${safeBase}${ext}`;
}

export async function ensureCacheDirectories(): Promise<void> {
  if (!(await RNFS.exists(MEDIA_CACHE_DIR))) {
    await RNFS.mkdir(MEDIA_CACHE_DIR);
  }
  if (!(await RNFS.exists(MEDIA_TEMP_DIR))) {
    await RNFS.mkdir(MEDIA_TEMP_DIR);
  }
}

export async function cleanupIncompleteTempFiles(): Promise<void> {
  try {
    if (!(await RNFS.exists(MEDIA_TEMP_DIR))) {
      return;
    }
    const entries = await RNFS.readDir(MEDIA_TEMP_DIR);
    for (const entry of entries) {
      if (entry.isFile()) {
        await RNFS.unlink(entry.path).catch(() => {});
      }
    }
  } catch {
    // Non-fatal temp cleanup failure
  }
}

export async function verifyFileOnDisk(
  localPath: string,
  expectedSize = 0,
): Promise<{valid: boolean; size: number}> {
  try {
    const fileExists = await RNFS.exists(localPath);
    if (!fileExists) {
      return {valid: false, size: 0};
    }
    const info = await RNFS.stat(localPath);
    const size = Number(info.size) || 0;
    if (size <= 0) {
      return {valid: false, size: 0};
    }
    if (expectedSize > 0 && size !== expectedSize) {
      return {valid: false, size};
    }
    return {valid: true, size};
  } catch {
    return {valid: false, size: 0};
  }
}

export async function verifyManifestPlayableItems(
  manifest: LocalPlaylistManifest | null,
): Promise<LocalManifestItem[]> {
  if (!manifest || manifest.items.length === 0) {
    return [];
  }
  const verified: LocalManifestItem[] = [];
  for (const item of manifest.items) {
    if (item.downloadStatus !== 'verified') {
      continue;
    }
    const check = await verifyFileOnDisk(item.localPath, item.fileSize);
    if (check.valid) {
      verified.push(item);
    }
  }
  return verified;
}

export async function isManifestCompletelyIntact(
  manifest: LocalPlaylistManifest | null,
): Promise<boolean> {
  if (!manifest || manifest.items.length === 0) {
    return false;
  }
  const playable = await verifyManifestPlayableItems(manifest);
  return playable.length === manifest.items.length;
}

export async function findReusableCachedMedia(
  item: BackendPlaylistItem,
  existingRecords: CachedMediaRecord[],
): Promise<CachedMediaRecord | null> {
  const targetPath = buildCachedFilePath(item);
  const record = existingRecords.find(
    r =>
      r.contentId === item.contentId &&
      r.fileName === item.fileName &&
      r.mimeType === item.mimeType &&
      r.downloadStatus === 'verified' &&
      r.localPath === targetPath,
  );

  if (!record) {
    return null;
  }

  if (
    typeof item.fileSize === 'number' &&
    item.fileSize > 0 &&
    record.expectedSize > 0 &&
    item.fileSize !== record.expectedSize
  ) {
    return null;
  }

  const check = await verifyFileOnDisk(record.localPath, record.expectedSize);
  if (!check.valid) {
    return null;
  }

  return {
    ...record,
    fileSize: check.size,
    lastVerifiedAt: new Date().toISOString(),
  };
}

async function checkFreeSpaceOrThrow(
  requiredBytes: number,
  fileName: string,
): Promise<void> {
  const fsInfo = await RNFS.getFSInfo();
  const freeSpace = Number(fsInfo.freeSpace) || 0;
  const minimumNeeded = Math.max(0, requiredBytes) + MIN_FREE_SPACE_BUFFER_BYTES;

  if (freeSpace < minimumNeeded) {
    throw new MediaCacheError(
      'INSUFFICIENT_STORAGE',
      `Insufficient storage to cache ${fileName}. Previous playlist preserved.`,
    );
  }
}

export async function downloadAndVerifyMediaItem(
  item: BackendPlaylistItem,
  options?: {
    onProgress?: (percent: number, bytesWritten: number, contentLength: number) => void;
    shouldAbort?: () => boolean;
  },
): Promise<CachedMediaRecord> {
  const allowedUrl = isDebugRuntime()
    ? /^https?:\/\//i.test(item.fileUrl || '')
    : /^https:\/\//i.test(item.fileUrl || '');
  if (!item.fileUrl || !allowedUrl) {
    throw new MediaCacheError(
      'INVALID_MEDIA_URL',
      `Media URL missing or insecure for ${item.fileName}.`,
    );
  }

  await ensureCacheDirectories();

  const knownSize =
    typeof item.fileSize === 'number' && item.fileSize > 0 ? item.fileSize : 0;
  await checkFreeSpaceOrThrow(knownSize, item.fileName);

  const finalPath = buildCachedFilePath(item);
  const partPath = `${MEDIA_TEMP_DIR}/${sanitizeSegment(item.contentId, 'item')}_${Date.now()}.part`;
  const backupPath = `${finalPath}.bak`;
  const nowIso = new Date().toISOString();

  const existingCheck = await verifyFileOnDisk(finalPath, knownSize);
  if (!existingCheck.valid) {
    await upsertMediaRecord({
      contentId: item.contentId,
      fileName: item.fileName,
      fileType: item.fileType,
      mimeType: item.mimeType,
      orientation: item.orientation,
      localPath: finalPath,
      fileSize: 0,
      expectedSize: knownSize,
      downloadStatus: 'downloading',
      errorMessage: null,
      downloadedAt: nowIso,
      lastVerifiedAt: nowIso,
    });
  }

  let expectedLength = knownSize;
  let abortedReason: MediaCacheError | null = null;
  let jobId = -1;
  let stopRequested = false;

  const requestStop = () => {
    stopRequested = true;
    if (jobId >= 0) {
      RNFS.stopDownload(jobId);
    }
  };

  try {
    const task = RNFS.downloadFile({
      fromUrl: item.fileUrl,
      toFile: partPath,
      connectionTimeout: 15000,
      readTimeout: 30000,
      progressDivider: 5,
      progressInterval: 200,
      begin: res => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          abortedReason = new MediaCacheError(
            'URL_EXPIRED',
            `Authorized media URL expired for ${item.fileName}.`,
            res.statusCode,
          );
          requestStop();
          return;
        }

        const headerLen = Number(res.contentLength) || 0;
        if (headerLen > 0) {
          expectedLength = headerLen;
        }

        if (expectedLength > 0) {
          RNFS.getFSInfo()
            .then(fs => {
              const free = Number(fs.freeSpace) || 0;
              if (free < expectedLength + MIN_FREE_SPACE_BUFFER_BYTES) {
                abortedReason = new MediaCacheError(
                  'INSUFFICIENT_STORAGE',
                  `Not enough free device storage for ${item.fileName}.`,
                );
                requestStop();
              }
            })
            .catch(() => {});
        }
      },
      progress: res => {
        if (options?.shouldAbort?.()) {
          abortedReason = new MediaCacheError(
            'DOWNLOAD_INTERRUPTED',
            `Download aborted for ${item.fileName}.`,
          );
          requestStop();
          return;
        }
        const total = Number(res.contentLength) || expectedLength;
        const written = Number(res.bytesWritten) || 0;
        const percent = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
        options?.onProgress?.(percent, written, total);
      },
    });

    jobId = task.jobId;
    if (stopRequested) {
      RNFS.stopDownload(jobId);
    }
    const downloadResult = await task.promise;

    if (abortedReason) {
      throw abortedReason;
    }

    if (downloadResult.statusCode === 401 || downloadResult.statusCode === 403) {
      throw new MediaCacheError(
        'URL_EXPIRED',
        `Authorized media URL expired for ${item.fileName}.`,
        downloadResult.statusCode,
      );
    }

    if (downloadResult.statusCode < 200 || downloadResult.statusCode >= 300) {
      throw new MediaCacheError(
        'DOWNLOAD_INTERRUPTED',
        `Download failed with HTTP ${downloadResult.statusCode} for ${item.fileName}.`,
        downloadResult.statusCode,
      );
    }

    const verified = await verifyFileOnDisk(partPath, expectedLength);
    if (!verified.valid) {
      throw new MediaCacheError(
        'VERIFICATION_FAILED',
        `Downloaded file verification failed for ${item.fileName}.`,
      );
    }

    const headerCheck = await verifyMediaHeader(partPath, item.fileType);
    if (!headerCheck.valid) {
      throw new MediaCacheError(
        'VERIFICATION_FAILED',
        headerCheck.reason ||
          `Downloaded file header is not a valid ${item.fileType}: ${item.fileName}.`,
      );
    }

    // Atomic replacement: preserve old valid file as .bak until move completes
    const hadPrevious = await RNFS.exists(finalPath);
    if (hadPrevious) {
      if (await RNFS.exists(backupPath)) {
        await RNFS.unlink(backupPath).catch(() => {});
      }
      await RNFS.moveFile(finalPath, backupPath);
    }
    try {
      await RNFS.moveFile(partPath, finalPath);
      if (hadPrevious) {
        await RNFS.unlink(backupPath).catch(() => {});
      }
    } catch (moveErr) {
      if (hadPrevious && (await RNFS.exists(backupPath))) {
        await RNFS.moveFile(backupPath, finalPath).catch(() => {});
      }
      throw moveErr;
    }

    const verifiedAt = new Date().toISOString();
    const record: CachedMediaRecord = {
      contentId: item.contentId,
      fileName: item.fileName,
      fileType: item.fileType,
      mimeType: item.mimeType,
      orientation: item.orientation,
      localPath: finalPath,
      fileSize: verified.size,
      expectedSize: expectedLength > 0 ? expectedLength : verified.size,
      downloadStatus: 'verified',
      errorMessage: null,
      downloadedAt: verifiedAt,
      lastVerifiedAt: verifiedAt,
    };

    await upsertMediaRecord(record);
    return record;
  } catch (err) {
    await RNFS.unlink(partPath).catch(() => {});
    const cacheErr =
      err instanceof MediaCacheError
        ? err
        : new MediaCacheError(
            'DOWNLOAD_INTERRUPTED',
            err instanceof Error
              ? err.message
              : `Interrupted download for ${item.fileName}.`,
          );

    const failIso = new Date().toISOString();
    const intactExisting = await verifyFileOnDisk(finalPath);
    if (!intactExisting.valid) {
      await upsertMediaRecord({
        contentId: item.contentId,
        fileName: item.fileName,
        fileType: item.fileType,
        mimeType: item.mimeType,
        orientation: item.orientation,
        localPath: finalPath,
        fileSize: 0,
        expectedSize: expectedLength,
        downloadStatus: 'failed',
        errorMessage: cacheErr.message,
        downloadedAt: failIso,
        lastVerifiedAt: failIso,
      }).catch(() => {});
    }

    throw cacheErr;
  }
}

/**
 * Safely deletes obsolete cached files and SQLite media rows that are NOT
 * referenced by the active verified playlist manifest.
 */
export async function pruneObsoleteMedia(
  activeManifest: LocalPlaylistManifest | null,
): Promise<number> {
  const protectedPaths = new Set(
    (activeManifest?.items || []).map(item => item.localPath),
  );
  const protectedIds = new Set(
    (activeManifest?.items || []).map(item => item.contentId),
  );

  let removedCount = 0;

  try {
    const records = await getAllMediaRecords();
    const obsoleteIds: string[] = [];

    for (const record of records) {
      if (protectedPaths.has(record.localPath)) {
        continue;
      }
      if (await RNFS.exists(record.localPath)) {
        await RNFS.unlink(record.localPath).catch(() => {});
        removedCount += 1;
      }
      // Never delete active contentId metadata row
      if (!protectedIds.has(record.contentId)) {
        obsoleteIds.push(record.contentId);
      }
    }

    if (obsoleteIds.length > 0) {
      await deleteMediaRecords(obsoleteIds);
    }

    if (await RNFS.exists(MEDIA_CACHE_DIR)) {
      const entries = await RNFS.readDir(MEDIA_CACHE_DIR);
      for (const entry of entries) {
        if (entry.isFile() && !protectedPaths.has(entry.path)) {
          await RNFS.unlink(entry.path).catch(() => {});
          removedCount += 1;
        }
      }
    }
  } catch {
    // Cleanup failure never interrupts active playback
  }

  return removedCount;
}

export async function clearAllCachedMedia(): Promise<void> {
  await cleanupIncompleteTempFiles();
  try {
    if (await RNFS.exists(MEDIA_CACHE_DIR)) {
      const entries = await RNFS.readDir(MEDIA_CACHE_DIR);
      for (const entry of entries) {
        if (entry.isFile()) {
          await RNFS.unlink(entry.path).catch(() => {});
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function getCacheStorageStats(
  activeManifest: LocalPlaylistManifest | null,
): Promise<CacheStorageStats> {
  let freeSpaceBytes = 0;
  try {
    const fs = await RNFS.getFSInfo();
    freeSpaceBytes = Number(fs.freeSpace) || 0;
  } catch {
    freeSpaceBytes = 0;
  }

  const verifiedItems = await verifyManifestPlayableItems(activeManifest);
  const uniqueSizes = new Map<string, number>();
  for (const item of verifiedItems) {
    if (!uniqueSizes.has(item.localPath)) {
      uniqueSizes.set(item.localPath, item.fileSize);
    }
  }

  let totalBytes = 0;
  for (const bytes of uniqueSizes.values()) {
    totalBytes += bytes;
  }

  return {
    totalBytes,
    verifiedFileCount: uniqueSizes.size,
    freeSpaceBytes,
  };
}
