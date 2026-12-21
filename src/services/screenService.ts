import { apiClient, playerApiClient } from './api';
import {
  OperatingHours,
  PlayerDeviceSession,
  Playlist,
  Screen,
  ScreenOrientation,
  ScreenStatus,
  VerificationCodePayload,
} from '../types';

export const PLAYER_SESSIONS_STORAGE_KEY = 'flashads_player_sessions_v1';

interface BackendScreen {
  id: string;
  screenName: string;
  description?: string;
  pairingStatus: 'pending' | 'verified' | 'revoked';
  pairingCodeExpiresAt?: string | null;
  pairingCodeUsed?: boolean;
  deviceStatus: 'online' | 'offline';
  deviceId?: string | null;
  lastSeen?: string | null;
  lastAuthenticatedAt?: string | null;
  pairingDate?: string | null;
  registrationDate?: string | null;
  orientation?: ScreenOrientation;
  resolution?: string;
  defaultImageDuration?: number;
  operatingHours?: OperatingHours;
  assignedPlaylist?: {
    id: string;
    name: string | null;
    itemCount?: number;
    totalDuration?: number;
  } | null;
}

function formatDate(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatLastSeen(iso?: string | null): string {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return 'Never';
  if (diffMs < 60 * 1000) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return formatDate(iso) || 'Never';
}

export function deriveScreenStatus(s: BackendScreen): ScreenStatus {
  if (s.pairingStatus === 'pending') return 'pending_verification';
  if (s.pairingStatus === 'revoked') return 'revoked';
  if (s.deviceStatus === 'online') return 'online';
  if (!s.lastSeen) return 'verified';
  return 'offline';
}

export function mapBackendScreen(
  s: BackendScreen,
  activeCode?: VerificationCodePayload | null
): Screen {
  return {
    id: s.id,
    name: s.screenName,
    description: s.description || '',
    orientation: s.orientation || 'landscape',
    status: deriveScreenStatus(s),
    verificationStatus: s.pairingStatus,
    deviceStatus: s.deviceStatus,
    lastSeen: formatLastSeen(s.lastSeen),
    lastSeenAt: s.lastSeen || null,
    registeredDate: formatDate(s.registrationDate) || 'Today',
    pairingDate: formatDate(s.pairingDate),
    lastAuthenticatedAt: formatDateTime(s.lastAuthenticatedAt),
    pairedDeviceId: s.deviceId || undefined,
    pairingCodeExpiresAt: s.pairingCodeExpiresAt || null,
    activeVerificationCode: activeCode ?? null,
    resolution: s.resolution || (s.orientation === 'portrait' ? '1080 x 1920' : '1920 x 1080'),
    assignedPlaylistId: s.assignedPlaylist?.id || null,
    assignedPlaylistName: s.assignedPlaylist?.name || null,
    assignedPlaylistItemCount: s.assignedPlaylist?.itemCount ?? 0,
    assignedPlaylistDuration: s.assignedPlaylist?.totalDuration ?? 0,
    defaultImageDuration: s.defaultImageDuration || 10,
    operatingHours: s.operatingHours,
  };
}

export function formatTimeRemaining(expiresAtIso: string, nowMs: number = Date.now()): {
  isExpired: boolean;
  label: string;
  secondsLeft: number;
} {
  const diffMs = Date.parse(expiresAtIso) - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { isExpired: true, label: 'Expired', secondsLeft: 0 };
  }
  const totalSeconds = Math.ceil(diffMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return {
    isExpired: false,
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    secondsLeft: totalSeconds,
  };
}

// ---------------------------------------------------------------------------
// Admin Screen APIs
// ---------------------------------------------------------------------------

export async function fetchScreensList(params?: {
  q?: string;
  deviceStatus?: string;
  pairingStatus?: string;
  sort?: string;
}): Promise<Screen[]> {
  const response = await apiClient.get('/screens', { params });
  const { screens } = response.data.data as { screens: BackendScreen[] };
  return screens.map((s) => mapBackendScreen(s));
}

export async function fetchScreenById(id: string): Promise<Screen> {
  const response = await apiClient.get(`/screens/${encodeURIComponent(id)}`);
  const { screen } = response.data.data as { screen: BackendScreen };
  return mapBackendScreen(screen);
}

export async function createScreenApi(payload: {
  screenName: string;
  description?: string;
  orientation: ScreenOrientation;
  resolution?: string;
  defaultImageDuration?: number;
}): Promise<{ screen: Screen; verificationCode: VerificationCodePayload }> {
  const response = await apiClient.post('/screens', payload);
  const { screen, verificationCode } = response.data.data as {
    screen: BackendScreen;
    verificationCode: VerificationCodePayload;
  };
  return {
    screen: mapBackendScreen(screen, verificationCode),
    verificationCode,
  };
}

export async function updateScreenApi(
  id: string,
  updates: {
    screenName?: string;
    description?: string;
    orientation?: ScreenOrientation;
    resolution?: string;
    defaultImageDuration?: number;
    operatingHours?: OperatingHours;
    assignedPlaylist?: string | null;
  }
): Promise<Screen> {
  const response = await apiClient.patch(`/screens/${encodeURIComponent(id)}`, updates);
  const { screen } = response.data.data as { screen: BackendScreen };
  return mapBackendScreen(screen);
}

export async function deleteScreenApi(id: string): Promise<void> {
  await apiClient.delete(`/screens/${encodeURIComponent(id)}`);
}

export async function generateScreenCodeApi(id: string): Promise<{
  screen: Screen;
  verificationCode: VerificationCodePayload;
}> {
  const response = await apiClient.post(`/screens/${encodeURIComponent(id)}/generate-code`);
  const { screen, verificationCode } = response.data.data as {
    screen: BackendScreen;
    verificationCode: VerificationCodePayload;
  };
  return {
    screen: mapBackendScreen(screen, verificationCode),
    verificationCode,
  };
}

export async function revokeScreenApi(id: string): Promise<Screen> {
  const response = await apiClient.post(`/screens/${encodeURIComponent(id)}/revoke`);
  const { screen } = response.data.data as { screen: BackendScreen };
  return mapBackendScreen(screen, null);
}

// ---------------------------------------------------------------------------
// Player Device APIs (Real Backend Endpoints)
// ---------------------------------------------------------------------------

export async function verifyPlayerCodeApi(
  code: string,
  deviceId?: string
): Promise<{ screen: Screen; session: PlayerDeviceSession }> {
  const response = await playerApiClient.post('/player/verify-code', {
    code,
    ...(deviceId ? { deviceId } : {}),
  });
  const { screen, deviceCredentials } = response.data.data as {
    screen: BackendScreen;
    deviceCredentials: PlayerDeviceSession;
  };
  savePlayerSession(deviceCredentials);
  return {
    screen: mapBackendScreen(screen),
    session: deviceCredentials,
  };
}

export async function sendPlayerHeartbeatApi(deviceToken: string): Promise<{
  ok: boolean;
  screenId: string;
  pairingStatus: 'pending' | 'verified' | 'revoked';
  deviceStatus: 'online' | 'offline';
  lastSeen: string;
}> {
  const response = await playerApiClient.post(
    '/player/heartbeat',
    {},
    { headers: { Authorization: `Bearer ${deviceToken}` } }
  );
  return response.data.data;
}

export async function fetchPlayerPlaylistApi(deviceToken: string): Promise<{
  screen: {
    id: string;
    screenName: string;
    orientation: ScreenOrientation;
    pairingStatus: 'pending' | 'verified' | 'revoked';
    deviceStatus: 'online' | 'offline';
  };
  playlist: Playlist | null;
}> {
  const response = await playerApiClient.get('/player/playlist', {
    headers: { Authorization: `Bearer ${deviceToken}` },
  });
  const { screen, playlist } = response.data.data as {
    screen: {
      id: string;
      screenName: string;
      orientation: ScreenOrientation;
      pairingStatus: 'pending' | 'verified' | 'revoked';
      deviceStatus: 'online' | 'offline';
    };
    playlist: {
      id: string;
      name: string;
      items: Array<{
        id: string;
        contentId: string;
        fileName: string;
        fileType: 'image' | 'video';
        fileUrl: string;
        thumbnailUrl?: string;
        orientation: ScreenOrientation;
        duration: number;
        order: number;
      }>;
      totalDuration: number;
      updatedAt: string;
    } | null;
  };

  return {
    screen,
    playlist: playlist
      ? {
          id: playlist.id,
          name: playlist.name,
          screenId: screen.id,
          totalDuration: playlist.totalDuration,
          updatedAt: playlist.updatedAt,
          items: playlist.items.map((item) => ({
            id: item.id,
            mediaAssetId: item.contentId,
            filename: item.fileName,
            type: item.fileType,
            url: item.fileUrl,
            thumbnailUrl: item.thumbnailUrl || item.fileUrl,
            orientation: item.orientation || 'landscape',
            durationSeconds:
              typeof item.duration === 'number' && item.duration > 0
                ? item.duration
                : item.fileType === 'image'
                ? 10
                : null,
            order: item.order,
          })),
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Player Browser Credential Storage (Holds real backend-issued deviceToken)
// ---------------------------------------------------------------------------

export function getStoredPlayerSessions(): Record<string, PlayerDeviceSession> {
  try {
    // Clean up any legacy localStorage device token persistence
    localStorage.removeItem(PLAYER_SESSIONS_STORAGE_KEY);
    const raw = sessionStorage.getItem(PLAYER_SESSIONS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getPlayerSessionForScreen(screenId: string): PlayerDeviceSession | null {
  const sessions = getStoredPlayerSessions();
  return sessions[screenId] || null;
}

export function savePlayerSession(session: PlayerDeviceSession): void {
  try {
    const sessions = getStoredPlayerSessions();
    sessions[session.screenId] = session;
    sessionStorage.setItem(PLAYER_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage errors
  }
}

export function clearPlayerSessionForScreen(screenId: string): void {
  try {
    const sessions = getStoredPlayerSessions();
    delete sessions[screenId];
    sessionStorage.setItem(PLAYER_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage errors
  }
}
