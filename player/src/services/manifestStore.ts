import {NativeModules} from 'react-native';
import type {CachedMediaRecord, LocalPlaylistManifest} from '../types/player';

interface MediaHeaderCheckResult {
  valid: boolean;
  detectedType?: string;
  reason?: string;
}

interface NativeFlashAdsManifestDb {
  getActiveManifest(): Promise<LocalPlaylistManifest | null>;
  activateManifest(manifestJson: string): Promise<boolean>;
  clearActiveManifest(): Promise<boolean>;
  upsertMediaRecord(recordJson: string): Promise<boolean>;
  getAllMediaRecords(): Promise<CachedMediaRecord[]>;
  deleteMediaRecords(contentIdsJson: string): Promise<boolean>;
  clearAll(): Promise<boolean>;
  verifyMediaHeader?(
    filePath: string,
    expectedType: string,
  ): Promise<MediaHeaderCheckResult>;
}

const fallbackMediaMap = new Map<string, CachedMediaRecord>();
let fallbackManifest: LocalPlaylistManifest | null = null;

function getNativeDb(): NativeFlashAdsManifestDb | undefined {
  return NativeModules.FlashAdsManifestDb as NativeFlashAdsManifestDb | undefined;
}

/**
 * Persists and atomically swaps active playlist manifests and cached media
 * metadata inside Android app-private SQLite (`flashads_cache.db`), with an
 * isolated fallback map for Jest/non-native test environments.
 */
export async function getActiveManifest(): Promise<LocalPlaylistManifest | null> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    return nativeDb.getActiveManifest();
  }
  return fallbackManifest
    ? {
        ...fallbackManifest,
        items: fallbackManifest.items.map(item => ({...item})),
      }
    : null;
}

export async function activateManifest(
  manifest: LocalPlaylistManifest,
): Promise<void> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    await nativeDb.activateManifest(JSON.stringify(manifest));
    return;
  }
  fallbackManifest = {
    ...manifest,
    items: manifest.items.map(item => ({...item})),
  };
}

export async function clearActiveManifest(): Promise<void> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    await nativeDb.clearActiveManifest();
    return;
  }
  fallbackManifest = null;
}

export async function upsertMediaRecord(
  record: CachedMediaRecord,
): Promise<void> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    await nativeDb.upsertMediaRecord(JSON.stringify(record));
    return;
  }
  fallbackMediaMap.set(record.contentId, {...record});
}

export async function getAllMediaRecords(): Promise<CachedMediaRecord[]> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    return nativeDb.getAllMediaRecords();
  }
  return Array.from(fallbackMediaMap.values()).map(item => ({...item}));
}

export async function deleteMediaRecords(contentIds: string[]): Promise<void> {
  if (contentIds.length === 0) {
    return;
  }
  const nativeDb = getNativeDb();
  if (nativeDb) {
    await nativeDb.deleteMediaRecords(JSON.stringify(contentIds));
    return;
  }
  for (const id of contentIds) {
    fallbackMediaMap.delete(id);
  }
}

export async function clearManifestDatabase(): Promise<void> {
  const nativeDb = getNativeDb();
  if (nativeDb) {
    await nativeDb.clearAll();
    return;
  }
  fallbackManifest = null;
  fallbackMediaMap.clear();
}

export async function verifyMediaHeader(
  filePath: string,
  expectedType: 'image' | 'video',
): Promise<MediaHeaderCheckResult> {
  const nativeDb = getNativeDb();
  if (nativeDb?.verifyMediaHeader) {
    return nativeDb.verifyMediaHeader(filePath, expectedType);
  }
  return {valid: true, detectedType: expectedType};
}
