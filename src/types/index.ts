export type ScreenOrientation = 'landscape' | 'portrait';
export type ScreenStatus =
  | 'pending_verification'
  | 'verified'
  | 'online'
  | 'offline'
  | 'revoked';
export type VerificationStatus = 'pending' | 'verified' | 'revoked';
export type MediaType = 'image' | 'video';

export interface OperatingHours {
  start: string;
  end: string;
  days: string[];
}

export interface VerificationCodePayload {
  code: string;
  expiresAt: string;
}

export interface PlayerDeviceSession {
  deviceId: string;
  deviceToken: string;
  screenId: string;
  screenName: string;
  pairedAt: string;
  lastHeartbeatAt?: string;
}

export interface Screen {
  id: string;
  name: string;
  description?: string;
  orientation: ScreenOrientation;
  status: ScreenStatus;
  verificationStatus: VerificationStatus;
  deviceStatus: 'online' | 'offline';
  lastSeen: string;
  lastSeenAt?: string | null;
  registeredDate: string;
  pairingDate?: string;
  lastAuthenticatedAt?: string;
  pairedDeviceId?: string;
  pairingCodeExpiresAt?: string | null;
  activeVerificationCode?: VerificationCodePayload | null;
  thumbnail?: string;
  resolution?: string;
  assignedPlaylistId?: string | null;
  assignedPlaylistName?: string | null;
  assignedPlaylistItemCount?: number;
  assignedPlaylistDuration?: number;
  defaultImageDuration?: number;
  operatingHours?: OperatingHours;
}

export interface MediaAsset {
  id: string;
  filename: string;
  title?: string;
  type: MediaType;
  mimeType?: string;
  url: string;
  thumbnailUrl: string;
  orientation: ScreenOrientation;
  durationSeconds?: number | null;
  durationExact?: number | null;
  durationDetected?: boolean;
  sizeBytes: number;
  uploadDate: string;
  createdAt?: string;
  resolution?: string;
  storageKey?: string;
}

export interface PlaylistItem {
  id: string;
  mediaAssetId: string;
  filename: string;
  type: MediaType;
  url: string;
  thumbnailUrl: string;
  orientation: ScreenOrientation;
  durationSeconds: number | null;
  durationExact?: number | null;
  durationDetected?: boolean;
  order: number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  screenId?: string;
  assignedScreenIds?: string[];
  assignedScreens?: Array<{
    id: string;
    screenName: string;
    pairingStatus?: string;
    deviceStatus?: string;
  }>;
  items: PlaylistItem[];
  totalDuration: number;
  createdAt?: string;
  updatedAt: string;
}

export interface ContentPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardActivityItem {
  id: string;
  actorName: string;
  action: string;
  entityType: 'screen' | 'playlist' | 'content' | 'auth';
  entityId: string | null;
  entityName: string;
  details: string;
  createdAt: string;
}

export interface DashboardRecentContentItem {
  id: string;
  title: string;
  fileName: string;
  fileType: MediaType;
  fileSize: number;
  duration: number;
  orientation: ScreenOrientation;
  thumbnailUrl: string;
  createdAt: string;
}

export interface DashboardRecentPlaylistItem {
  id: string;
  name: string;
  itemCount: number;
  totalDuration: number;
  assignedScreenCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface DashboardScreenItem {
  id: string;
  screenName: string;
  orientation: ScreenOrientation;
  resolution: string;
  pairingStatus: VerificationStatus;
  deviceStatus: 'online' | 'offline';
  lastSeen: string | null;
  assignedPlaylistName: string | null;
}

export interface DashboardSummary {
  totalContent: number;
  totalImages: number;
  totalVideos: number;
  totalScreens: number;
  onlineScreens: number;
  offlineScreens: number;
  pairedScreens: number;
  pendingScreens: number;
  revokedScreens: number;
  totalPlaylists: number;
  activePlaylists?: number;
  recentContent?: DashboardRecentContentItem[];
  recentPlaylists?: DashboardRecentPlaylistItem[];
  recentActivity?: DashboardActivityItem[];
  screens?: DashboardScreenItem[];
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  status?: string;
  avatar?: string;
  lastActive?: string;
}
