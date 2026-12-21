import NetInfo from '@react-native-community/netinfo';
import {
  activateManifest,
  clearActiveManifest,
  getActiveManifest,
  getAllMediaRecords,
  upsertMediaRecord,
} from './manifestStore';
import {
  cleanupIncompleteTempFiles,
  downloadAndVerifyMediaItem,
  findReusableCachedMedia,
  MediaCacheError,
  pruneObsoleteMedia,
  verifyFileOnDisk,
  verifyManifestPlayableItems,
} from './mediaCache';
import {fetchPlayerScreenState, isAuthRejectedError} from './playerApi';
import type {
  BackendPlaylistItem,
  CachedMediaRecord,
  LocalManifestItem,
  LocalPlaylistManifest,
  PlayerApiError,
  PlayerPlaylistSummary,
  SyncProgressInfo,
  SyncResult,
} from '../types/player';

const MAX_TRANSIENT_DOWNLOAD_ATTEMPTS = 2;

let inFlightSyncPromise: Promise<SyncResult> | null = null;

export async function checkNetworkOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    if (state.isConnected === false || state.isInternetReachable === false) {
      return false;
    }
    return state.isConnected === true;
  } catch {
    return true;
  }
}

export function buildManifestSignature(
  manifest: LocalPlaylistManifest | null,
): string {
  if (!manifest) {
    return 'none';
  }
  const sortedItems = [...manifest.items].sort((a, b) => a.order - b.order);
  const itemsSig = sortedItems
    .map(
      item =>
        `${item.id}:${item.contentId}:${item.order}:${item.duration}:${item.fileSize}:${item.localPath}`,
    )
    .join('|');
  return `${manifest.playlistId}::${manifest.playlistUpdatedAt}::${itemsSig}`;
}

function areManifestsEquivalent(
  current: LocalPlaylistManifest | null,
  playlist: NonNullable<Awaited<ReturnType<typeof fetchPlayerScreenState>>['playlist']>,
): boolean {
  if (!current) {
    return false;
  }
  if (
    current.playlistId !== playlist.id ||
    current.playlistUpdatedAt !== String(playlist.updatedAt) ||
    current.playlistName !== playlist.name ||
    current.items.length !== playlist.items.length
  ) {
    return false;
  }

  const sortedLocal = [...current.items].sort((a, b) => a.order - b.order);
  const sortedRemote = [...playlist.items].sort((a, b) => a.order - b.order);
  for (let i = 0; i < sortedRemote.length; i += 1) {
    const remoteItem = sortedRemote[i];
    const localItem = sortedLocal[i];
    if (
      !localItem ||
      localItem.id !== remoteItem.id ||
      localItem.contentId !== remoteItem.contentId ||
      localItem.order !== remoteItem.order ||
      localItem.duration !== remoteItem.duration ||
      localItem.fileName !== remoteItem.fileName ||
      localItem.fileType !== remoteItem.fileType ||
      localItem.mimeType !== remoteItem.mimeType ||
      localItem.orientation !== (remoteItem.orientation || 'landscape') ||
      (typeof remoteItem.fileSize === 'number' &&
        remoteItem.fileSize > 0 &&
        localItem.fileSize !== remoteItem.fileSize) ||
      localItem.downloadStatus !== 'verified'
    ) {
      return false;
    }
  }
  return true;
}

async function allItemsIntactOnDisk(
  manifest: LocalPlaylistManifest | null,
): Promise<boolean> {
  if (!manifest) {
    return false;
  }
  for (const item of manifest.items) {
    const check = await verifyFileOnDisk(item.localPath, item.fileSize);
    if (!check.valid) {
      return false;
    }
  }
  return true;
}

function emitProgress(
  onProgress: ((info: SyncProgressInfo) => void) | undefined,
  info: SyncProgressInfo,
): void {
  onProgress?.(info);
}

async function performSynchronizePlaylist(options: {
  deviceToken: string;
  prefetchedState?: PlayerPlaylistSummary | null;
  background?: boolean;
  onProgress?: (info: SyncProgressInfo) => void;
  shouldAbort?: () => boolean;
}): Promise<SyncResult> {
  const isBackground = Boolean(options.background);
  const previousManifest = await getActiveManifest();
  if (!isBackground) {
    await cleanupIncompleteTempFiles();
  }
  const prevTotal = previousManifest?.items.length ?? 0;

  if (options.shouldAbort?.()) {
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: 'Synchronization cancelled. Previous playlist preserved.',
    };
  }

  const online = await checkNetworkOnline();
  if (options.shouldAbort?.()) {
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: 'Synchronization cancelled. Previous playlist preserved.',
    };
  }

  if (!online) {
    if (!isBackground) {
      emitProgress(options.onProgress, {
        phase: 'offline',
        currentItemIndex: 0,
        totalItems: prevTotal,
        completedFiles: 0,
        totalFiles: prevTotal,
        currentFileName: null,
        currentItemPercent: 0,
        overallPercent: 100,
        message: previousManifest
          ? 'Offline — playing cached playlist.'
          : 'Offline — waiting for connectivity to sync.',
      });
    }
    return {
      status: 'offline',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: 'Offline mode active.',
    };
  }

  // Silent background checks avoid flashing "Checking for playlist updates..." banners
  if (!isBackground) {
    emitProgress(options.onProgress, {
      phase: 'checking',
      currentItemIndex: 0,
      totalItems: prevTotal,
      completedFiles: 0,
      totalFiles: prevTotal,
      currentFileName: null,
      currentItemPercent: 0,
      overallPercent: 5,
      message: 'Checking for playlist updates...',
    });
  }

  let remoteState: PlayerPlaylistSummary;
  try {
    remoteState =
      options.prefetchedState ??
      (await fetchPlayerScreenState(options.deviceToken));
  } catch (err) {
    if (isAuthRejectedError(err)) {
      return {
        status: 'revoked',
        manifest: previousManifest,
        downloadedCount: 0,
        removedCount: 0,
        hasChanges: false,
        message: err.message,
        error: err,
      };
    }
    const apiErr = err as PlayerApiError;
    const isNetworkDown = apiErr?.kind === 'NETWORK_ERROR' || apiErr?.statusCode === 0;
    if (!isBackground) {
      emitProgress(options.onProgress, {
        phase: isNetworkDown ? 'offline' : 'error',
        currentItemIndex: 0,
        totalItems: prevTotal,
        completedFiles: 0,
        totalFiles: prevTotal,
        currentFileName: null,
        currentItemPercent: 0,
        overallPercent: isNetworkDown ? 100 : 0,
        message: previousManifest
          ? isNetworkDown
            ? 'Server unreachable — preserving cached playlist.'
            : 'Update check failed — preserving cached playlist.'
          : apiErr.message,
      });
    }
    return {
      status: isNetworkDown ? 'offline' : 'sync_failed',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: apiErr.message || 'Server unavailable.',
      error: apiErr,
    };
  }

  if (options.shouldAbort?.()) {
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: 'Synchronization cancelled. Previous playlist preserved.',
    };
  }

  let activeRemotePlaylist = remoteState.playlist;
  if (!activeRemotePlaylist || activeRemotePlaylist.items.length === 0) {
    if (options.shouldAbort?.()) {
      return {
        status: 'sync_failed',
        manifest: previousManifest,
        downloadedCount: 0,
        removedCount: 0,
        hasChanges: false,
        message: 'Synchronization cancelled.',
      };
    }
    const hadPrevious = Boolean(previousManifest && previousManifest.items.length > 0);
    if (hadPrevious || previousManifest !== null) {
      await clearActiveManifest();
    }
    const removedCount = hadPrevious || previousManifest !== null
      ? await pruneObsoleteMedia(null)
      : 0;
    if (!isBackground || hadPrevious) {
      emitProgress(options.onProgress, {
        phase: 'idle',
        currentItemIndex: 0,
        totalItems: 0,
        completedFiles: 0,
        totalFiles: 0,
        currentFileName: null,
        currentItemPercent: 100,
        overallPercent: 100,
        message: 'No advertisements currently assigned to this screen.',
      });
    }
    return {
      status: 'synced_empty',
      manifest: null,
      downloadedCount: 0,
      removedCount,
      hasChanges: hadPrevious,
      message: 'No playlist items assigned.',
    };
  }

  const sortedRemoteItems = [...activeRemotePlaylist.items].sort(
    (a, b) => a.order - b.order,
  );
  const totalFiles = sortedRemoteItems.length;

  if (
    areManifestsEquivalent(previousManifest, activeRemotePlaylist) &&
    (await allItemsIntactOnDisk(previousManifest))
  ) {
    if (!isBackground) {
      emitProgress(options.onProgress, {
        phase: 'completed',
        currentItemIndex: totalFiles,
        totalItems: totalFiles,
        completedFiles: totalFiles,
        totalFiles,
        currentFileName: null,
        currentItemPercent: 100,
        overallPercent: 100,
        message: 'Playlist is up to date',
      });
    }
    return {
      status: 'up_to_date',
      manifest: previousManifest,
      downloadedCount: 0,
      removedCount: 0,
      hasChanges: false,
      message: 'Playlist up to date.',
    };
  }

  if (isBackground) {
    await cleanupIncompleteTempFiles();
  }

  let existingRecords = await getAllMediaRecords();
  const refreshedItemIds = new Set<string>();
  let workingItems = sortedRemoteItems;
  let downloadedCount = 0;
  let completedFiles = 0;
  const stagedItems: LocalManifestItem[] = [];

  for (let idx = 0; idx < workingItems.length; idx += 1) {
    if (options.shouldAbort?.()) {
      return {
        status: 'sync_failed',
        manifest: previousManifest,
        downloadedCount,
        removedCount: 0,
        message: 'Synchronization interrupted. Previous playlist preserved.',
      };
    }

    let item: BackendPlaylistItem = workingItems[idx];

    const reusable = await findReusableCachedMedia(item, existingRecords);
    if (reusable) {
      await upsertMediaRecord(reusable);
      stagedItems.push({
        id: item.id,
        contentId: item.contentId,
        order: item.order,
        duration: item.fileType === 'video' ? item.duration || 0 : item.duration || 10,
        fileName: item.fileName,
        fileType: item.fileType,
        mimeType: item.mimeType,
        orientation: item.orientation || 'landscape',
        localPath: reusable.localPath,
        fileSize: reusable.fileSize,
        downloadStatus: 'verified',
      });
      completedFiles += 1;
      emitProgress(options.onProgress, {
        phase: 'verifying',
        currentItemIndex: idx + 1,
        totalItems: workingItems.length,
        completedFiles,
        totalFiles: workingItems.length,
        currentFileName: item.fileName,
        currentItemPercent: 100,
        overallPercent: Math.round((completedFiles / workingItems.length) * 90),
        message: `Verified cached asset ${completedFiles} of ${workingItems.length}`,
      });
      continue;
    }

    let downloadedRecord: CachedMediaRecord | null = null;
    let lastError: MediaCacheError | null = null;
    let maxAttempts = MAX_TRANSIENT_DOWNLOAD_ATTEMPTS;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        emitProgress(options.onProgress, {
          phase: 'downloading',
          currentItemIndex: idx + 1,
          totalItems: workingItems.length,
          completedFiles,
          totalFiles: workingItems.length,
          currentFileName: item.fileName,
          currentItemPercent: 0,
          overallPercent: Math.round((completedFiles / workingItems.length) * 90),
          message: `Downloading ${item.fileName} (${completedFiles}/${workingItems.length})...`,
        });

        downloadedRecord = await downloadAndVerifyMediaItem(item, {
          shouldAbort: options.shouldAbort,
          onProgress: itemPct => {
            const base = (completedFiles / workingItems.length) * 90;
            const slice = (itemPct / 100) * (90 / workingItems.length);
            emitProgress(options.onProgress, {
              phase: 'downloading',
              currentItemIndex: idx + 1,
              totalItems: workingItems.length,
              completedFiles,
              totalFiles: workingItems.length,
              currentFileName: item.fileName,
              currentItemPercent: itemPct,
              overallPercent: Math.min(95, Math.round(base + slice)),
              message: `Downloading ${item.fileName} (${itemPct}%)`,
            });
          },
        });
        downloadedCount += 1;
        lastError = null;
        break;
      } catch (err) {
        const cacheErr =
          err instanceof MediaCacheError
            ? err
            : new MediaCacheError('DOWNLOAD_INTERRUPTED', 'Download failed.');
        lastError = cacheErr;

        if (cacheErr.code === 'INSUFFICIENT_STORAGE') {
          emitProgress(options.onProgress, {
            phase: 'error',
            currentItemIndex: idx + 1,
            totalItems: workingItems.length,
            completedFiles,
            totalFiles: workingItems.length,
            currentFileName: item.fileName,
            currentItemPercent: 0,
            overallPercent: Math.round((completedFiles / workingItems.length) * 90),
            message: cacheErr.message,
          });
          return {
            status: 'insufficient_storage',
            manifest: previousManifest,
            downloadedCount,
            removedCount: 0,
            message: cacheErr.message,
          };
        }

        if (cacheErr.code === 'URL_EXPIRED' && !refreshedItemIds.has(item.id)) {
          refreshedItemIds.add(item.id);
          try {
            const refreshedState = await fetchPlayerScreenState(
              options.deviceToken,
            );
            if (refreshedState.playlist?.items?.length) {
              activeRemotePlaylist = refreshedState.playlist;
              workingItems = [...refreshedState.playlist.items].sort(
                (a, b) => a.order - b.order,
              );
              const refreshedMatch = workingItems.find(
                w => w.id === item.id || w.contentId === item.contentId,
              );
              if (refreshedMatch) {
                item = refreshedMatch;
                if (attempt >= maxAttempts) {
                  maxAttempts = attempt + 1;
                }
                continue;
              }
            }
          } catch (refreshErr) {
            if (isAuthRejectedError(refreshErr)) {
              return {
                status: 'revoked',
                manifest: previousManifest,
                downloadedCount,
                removedCount: 0,
                message: refreshErr.message,
                error: refreshErr,
              };
            }
          }
          break;
        }

        if (cacheErr.code === 'INVALID_MEDIA_URL' || cacheErr.code === 'URL_EXPIRED') {
          break;
        }

        const stillOnline = await checkNetworkOnline();
        if (!stillOnline) {
          break;
        }
      }
    }

    if (!downloadedRecord || lastError) {
      const stillOnline = await checkNetworkOnline();
      const failureMsg =
        lastError?.message ||
        `Failed to cache ${item.fileName}. Previous playlist preserved.`;
      emitProgress(options.onProgress, {
        phase: stillOnline ? 'error' : 'offline',
        currentItemIndex: idx + 1,
        totalItems: workingItems.length,
        completedFiles,
        totalFiles: workingItems.length,
        currentFileName: item.fileName,
        currentItemPercent: 0,
        overallPercent: Math.round((completedFiles / workingItems.length) * 90),
        message: failureMsg,
      });
      return {
        status: stillOnline ? 'sync_failed' : 'offline',
        manifest: previousManifest,
        downloadedCount,
        removedCount: 0,
        message: failureMsg,
      };
    }

    completedFiles += 1;
    existingRecords = await getAllMediaRecords();
    stagedItems.push({
      id: item.id,
      contentId: item.contentId,
      order: item.order,
      duration: item.fileType === 'video' ? item.duration || 0 : item.duration || 10,
      fileName: item.fileName,
      fileType: item.fileType,
      mimeType: item.mimeType,
      orientation: item.orientation || 'landscape',
      localPath: downloadedRecord.localPath,
      fileSize: downloadedRecord.fileSize,
      downloadStatus: 'verified',
    });

    emitProgress(options.onProgress, {
      phase: 'verifying',
      currentItemIndex: idx + 1,
      totalItems: workingItems.length,
      completedFiles,
      totalFiles: workingItems.length,
      currentFileName: item.fileName,
      currentItemPercent: 100,
      overallPercent: Math.round((completedFiles / workingItems.length) * 90),
      message: `Verified ${completedFiles} of ${workingItems.length} files`,
    });
  }

  if (options.shouldAbort?.()) {
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount,
      removedCount: 0,
      message: 'Synchronization aborted before activation. Previous playlist preserved.',
    };
  }

  emitProgress(options.onProgress, {
    phase: 'activating',
    currentItemIndex: stagedItems.length,
    totalItems: stagedItems.length,
    completedFiles,
    totalFiles: stagedItems.length,
    currentFileName: null,
    currentItemPercent: 100,
    overallPercent: 95,
    message: 'Activating updated offline playlist...',
  });

  const nextManifest: LocalPlaylistManifest = {
    playlistId: activeRemotePlaylist.id,
    playlistName: activeRemotePlaylist.name,
    playlistUpdatedAt: String(activeRemotePlaylist.updatedAt),
    totalDuration: stagedItems.reduce((sum, i) => sum + (i.duration || 0), 0),
    syncedAt: new Date().toISOString(),
    items: stagedItems,
  };

  const verifiedItems = await verifyManifestPlayableItems(nextManifest);
  if (verifiedItems.length !== nextManifest.items.length) {
    emitProgress(options.onProgress, {
      phase: 'error',
      currentItemIndex: stagedItems.length,
      totalItems: stagedItems.length,
      completedFiles: verifiedItems.length,
      totalFiles: stagedItems.length,
      currentFileName: null,
      currentItemPercent: 0,
      overallPercent: 0,
      message: 'Final media verification failed. Previous playlist preserved.',
    });
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount,
      removedCount: 0,
      message: 'Final media verification failed. Previous playlist preserved.',
    };
  }

  if (options.shouldAbort?.()) {
    return {
      status: 'sync_failed',
      manifest: previousManifest,
      downloadedCount,
      removedCount: 0,
      message: 'Synchronization aborted before activation. Previous playlist preserved.',
    };
  }

  await activateManifest(nextManifest);

  emitProgress(options.onProgress, {
    phase: 'cleaning',
    currentItemIndex: stagedItems.length,
    totalItems: stagedItems.length,
    completedFiles: stagedItems.length,
    totalFiles: stagedItems.length,
    currentFileName: null,
    currentItemPercent: 100,
    overallPercent: 98,
    message: 'Cleaning obsolete cached media...',
  });

  const removedCount = await pruneObsoleteMedia(nextManifest);

  emitProgress(options.onProgress, {
    phase: 'completed',
    currentItemIndex: stagedItems.length,
    totalItems: stagedItems.length,
    completedFiles: stagedItems.length,
    totalFiles: stagedItems.length,
    currentFileName: null,
    currentItemPercent: 100,
    overallPercent: 100,
    message: 'Download Completed',
  });

  return {
    status: 'synced',
    manifest: nextManifest,
    downloadedCount,
    removedCount,
    hasChanges: true,
    message: `Synchronized ${stagedItems.length} items.`,
  };
}

/**
 * Serializes direct callers behind an internal mutex so two concurrent syncs can never
 * delete each other's active `.part` files or race on SQLite manifest activation.
 */
export async function synchronizePlaylist(options: {
  deviceToken: string;
  prefetchedState?: PlayerPlaylistSummary | null;
  background?: boolean;
  onProgress?: (info: SyncProgressInfo) => void;
  shouldAbort?: () => boolean;
}): Promise<SyncResult> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }
  const run = performSynchronizePlaylist(options);
  inFlightSyncPromise = run;
  try {
    return await run;
  } finally {
    if (inFlightSyncPromise === run) {
      inFlightSyncPromise = null;
    }
  }
}
