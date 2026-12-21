export type RuntimeDeviceCategory =
  | 'android_phone'
  | 'android_tv'
  | 'android_tv_box'
  | 'android_signage_display';

export interface RuntimeDeviceInfo {
  runtimeCategory: RuntimeDeviceCategory;
  runtimeLabel: string;
  useTvInterface: boolean;
  isUiModeTelevision: boolean;
  hasLeanback: boolean;
  hasTelevisionFeature: boolean;
  hasTouchscreen: boolean;
  hasTelephony: boolean;
  smallestWidthDp: number;
  manufacturer: string;
  model: string;
  detectedAt: string;
}

export type ScreenOrientation = 'landscape' | 'portrait';

export type PairingStatus = 'pending' | 'verified' | 'revoked';

export type DeviceStatus = 'online' | 'offline';

export interface PairedScreenInfo {
  id: string;
  screenName: string;
  description?: string;
  pairingStatus: PairingStatus;
  deviceStatus: DeviceStatus;
  deviceId: string | null;
  orientation: ScreenOrientation;
  resolution: string;
  deviceCategory?: string;
  deviceType?: string;
  pairingDate?: string | null;
}

export interface DeviceCredentialsPayload {
  screenId: string;
  screenName: string;
  deviceId: string;
  deviceToken: string;
  pairedAt: string;
}

export interface StoredDeviceCredentials extends DeviceCredentialsPayload {
  adminAssignedCategory: string;
  orientation: ScreenOrientation;
  resolution: string;
  runtimeDevice: RuntimeDeviceInfo;
  rotatedAt?: string;
  pendingRotationKey?: string;
  pendingRotationFromToken?: string;
}

export interface RotateTokenResponseData {
  deviceCredentials: {
    screenId: string;
    deviceId: string | null;
    deviceToken: string;
    rotatedAt: string;
    recovered?: boolean;
  };
}

export interface VerifyPairingResponseData {
  screen: PairedScreenInfo;
  deviceCredentials: DeviceCredentialsPayload;
}

export interface HeartbeatResponseData {
  ok: boolean;
  screenId: string;
  pairingStatus: PairingStatus;
  deviceStatus: DeviceStatus;
  lastSeen: string;
}

export type MediaFileType = 'image' | 'video';

export type MediaDownloadStatus =
  | 'pending'
  | 'downloading'
  | 'verified'
  | 'failed';

export interface BackendPlaylistItem {
  id: string;
  contentId: string;
  fileName: string;
  fileType: MediaFileType;
  mimeType: string;
  fileUrl: string;
  thumbnailUrl?: string;
  orientation: ScreenOrientation;
  duration: number | null;
  durationExact?: number | null;
  durationDetected?: boolean;
  order: number;
  fileSize?: number;
}

export interface CachedMediaRecord {
  contentId: string;
  fileName: string;
  fileType: MediaFileType;
  mimeType: string;
  orientation: ScreenOrientation;
  localPath: string;
  fileSize: number;
  expectedSize: number;
  downloadStatus: MediaDownloadStatus;
  errorMessage?: string | null;
  downloadedAt: string;
  lastVerifiedAt: string;
}

export interface LocalManifestItem {
  id: string;
  contentId: string;
  order: number;
  duration: number;
  fileName: string;
  fileType: MediaFileType;
  mimeType: string;
  orientation: ScreenOrientation;
  localPath: string;
  fileSize: number;
  downloadStatus: MediaDownloadStatus;
}

export interface LocalPlaylistManifest {
  playlistId: string;
  playlistName: string;
  playlistUpdatedAt: string;
  totalDuration: number;
  syncedAt: string;
  items: LocalManifestItem[];
}

export interface CacheStorageStats {
  totalBytes: number;
  verifiedFileCount: number;
  freeSpaceBytes: number;
}

export interface SyncProgressInfo {
  phase:
    | 'checking'
    | 'downloading'
    | 'verifying'
    | 'activating'
    | 'cleaning'
    | 'completed'
    | 'idle'
    | 'offline'
    | 'error';
  currentItemIndex: number;
  totalItems: number;
  completedFiles: number;
  totalFiles: number;
  currentFileName: string | null;
  currentItemPercent: number;
  overallPercent: number;
  message: string;
}

export interface SyncResult {
  status:
    | 'up_to_date'
    | 'synced'
    | 'synced_empty'
    | 'offline'
    | 'sync_failed'
    | 'insufficient_storage'
    | 'revoked';
  manifest: LocalPlaylistManifest | null;
  downloadedCount: number;
  removedCount: number;
  message: string;
  hasChanges?: boolean;
  error?: PlayerApiError;
}

export interface PlayerPlaylistSummary {
  screen: {
    id: string;
    screenName: string;
    orientation: ScreenOrientation;
    pairingStatus: PairingStatus;
    deviceStatus: DeviceStatus;
    deviceCategory?: string;
    deviceType?: string;
  };
  playlist: {
    id: string;
    name: string;
    items: BackendPlaylistItem[];
    totalDuration: number;
    updatedAt: string;
  } | null;
}

export type PairingErrorKind =
  | 'VALIDATION_ERROR'
  | 'INVALID_CODE'
  | 'CODE_EXPIRED'
  | 'CODE_ALREADY_USED'
  | 'SCREEN_REVOKED'
  | 'TOO_MANY_ATTEMPTS'
  | 'TOKEN_ROTATION_CONFLICT'
  | 'DEVICE_UNAUTHORIZED'
  | 'DEVICE_REVOKED'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR';

export interface PlayerApiError {
  kind: PairingErrorKind;
  statusCode: number;
  message: string;
  hasBackendAuthCode?: boolean;
  retryAfterSeconds?: number;
}
